// 課題詳細の即時属性変更・完了確定・レビュー依頼・添付ファイル操作フック
"use client";

import React from "react";
import {
  Attachment,
  Issue,
  IssuePriority,
  IssueResolution,
  IssueStatus,
  IssueType,
  RESOLUTION_LABELS,
  User,
} from "@/types";
import { createApiError } from "@/lib/clientError";
import { validateAttachmentBatchMeta } from "@/lib/attachmentPolicy";
import { notifyNotificationsUpdated, showToast } from "@/lib/clientEvents";

interface UseIssueQuickMutationsOptions {
  activeIssue: Issue | null;
  setActiveIssue: React.Dispatch<React.SetStateAction<Issue | null>>;
  currentUser: User | null;
  canClose: boolean;
  hasUnclosedChildren: boolean;
  unclosedChildrenCount: number;
  setIsCompleteModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setEditStatus: React.Dispatch<React.SetStateAction<IssueStatus>>;
  setEditResolution: React.Dispatch<React.SetStateAction<IssueResolution | null>>;
  setEditType: React.Dispatch<React.SetStateAction<IssueType>>;
  setEditPriority: React.Dispatch<React.SetStateAction<IssuePriority>>;
  setEditAssigneeId: React.Dispatch<React.SetStateAction<string>>;
  setEditDueDate: React.Dispatch<React.SetStateAction<string>>;
  setAttachments: React.Dispatch<React.SetStateAction<Attachment[]>>;
  reloadIssueData: () => Promise<void>;
  refreshUsers: () => Promise<void>;
  onUpdated?: () => void;
}

export function useIssueQuickMutations({
  activeIssue,
  setActiveIssue,
  currentUser,
  canClose,
  hasUnclosedChildren,
  unclosedChildrenCount,
  setIsCompleteModalOpen,
  setEditStatus,
  setEditResolution,
  setEditType,
  setEditPriority,
  setEditAssigneeId,
  setEditDueDate,
  setAttachments,
  reloadIssueData,
  refreshUsers,
  onUpdated,
}: UseIssueQuickMutationsOptions) {
  // 完了確定処理（完了理由選択モーダルからの確定・取り消しトースト付き）
  const executeCloseWithResolution = async (resolution: IssueResolution | null) => {
    if (!activeIssue) return;
    const targetIssueId = activeIssue.id;
    const targetIssueKey = activeIssue.issue_key;
    const previousStatus = activeIssue.status;
    const previousResolution = activeIssue.resolution ?? null;

    try {
      setActiveIssue((prev) =>
        prev
          ? {
              ...prev,
              status: "closed",
              resolution: resolution || null,
              is_pinned: 0,
              pinned_at: null,
            }
          : null
      );
      setEditStatus("closed");
      setEditResolution(resolution || null);

      const res = await fetch(`/api/issues/${targetIssueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "closed",
          resolution: resolution || null,
          actorId: currentUser?.id || null,
        }),
      });

      if (res.ok) {
        notifyNotificationsUpdated();
        await refreshUsers();
        onUpdated?.();

        // 完了トースト通知を表示（元に戻すアクション付き）
        const resolutionLabel = resolution
          ? RESOLUTION_LABELS[resolution] || resolution
          : "理由なし";
        showToast({
          message: `${targetIssueKey} を完了にしました（${resolutionLabel}）`,
          type: "success",
          action: {
            label: "元に戻す",
            onClick: async () => {
              try {
                const revertRes = await fetch(`/api/issues/${targetIssueId}`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    status: previousStatus,
                    resolution: previousResolution,
                    actorId: currentUser?.id || null,
                  }),
                });
                if (revertRes.ok) {
                  setActiveIssue((prev) =>
                    prev && prev.id === targetIssueId
                      ? { ...prev, status: previousStatus, resolution: previousResolution }
                      : prev
                  );
                  setEditStatus(previousStatus);
                  setEditResolution(previousResolution);
                  notifyNotificationsUpdated();
                  await refreshUsers();
                  onUpdated?.();
                  showToast({
                    message: `${targetIssueKey} の完了を取り消しました`,
                    type: "info",
                  });
                } else {
                  const errData = await revertRes.json().catch(() => ({}));
                  showToast({
                    message: errData.error || "完了の取り消しに失敗しました",
                    type: "error",
                  });
                }
              } catch (revertErr) {
                console.error("完了取り消しエラー:", revertErr);
                showToast({
                  message: "完了の取り消しに失敗しました",
                  type: "error",
                });
              }
            },
          },
        });
      } else {
        const data = await res.json().catch(() => ({}));
        showToast({
          message: data.error || "状態の変更に失敗しました",
          type: "error",
        });
        setActiveIssue((prev) =>
          prev
            ? { ...prev, status: previousStatus, resolution: previousResolution }
            : null
        );
        setEditStatus(previousStatus);
        setEditResolution(previousResolution);
        onUpdated?.();
      }
    } catch (err) {
      console.error("完了処理エラー:", err);
      showToast({
        message: "完了処理中にエラーが発生しました",
        type: "error",
      });
      setActiveIssue((prev) =>
        prev
          ? { ...prev, status: previousStatus, resolution: previousResolution }
          : null
      );
      setEditStatus(previousStatus);
      setEditResolution(previousResolution);
      onUpdated?.();
    }
  };

  // ステータス即時変更
  const handleQuickStatusChange = async (newStatus: IssueStatus) => {
    if (!activeIssue) return;
    if (newStatus === "closed") {
      if (!canClose) {
        alert(
          "課題を完了にできるのは、課題の作成者または管理者のみです。\n作業完了時は「処理済み」を選択してレビューを依頼してください。"
        );
        return;
      }
      if (hasUnclosedChildren) {
        alert(
          `未完了の子課題が ${unclosedChildrenCount} 件存在するため、親課題を完了にすることはできません。`
        );
        return;
      }
      // 完了理由選択ダイアログを起動
      setIsCompleteModalOpen(true);
      return;
    }

    const previousStatus = activeIssue.status;
    const previousResolution = activeIssue.resolution ?? null;

    try {
      // 完了以外のステータスへの変更時は、完了理由をnullにクリア
      setActiveIssue((prev) =>
        prev
          ? {
              ...prev,
              status: newStatus,
              resolution: null,
            }
          : null
      );
      setEditStatus(newStatus);
      setEditResolution(null);

      const res = await fetch(`/api/issues/${activeIssue.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: newStatus,
          resolution: null,
          actorId: currentUser?.id || null,
        }),
      });
      if (res.ok) {
        notifyNotificationsUpdated();
        await refreshUsers();
        onUpdated?.();
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "状態の変更に失敗しました");
        setActiveIssue((prev) =>
          prev
            ? { ...prev, status: previousStatus, resolution: previousResolution }
            : null
        );
        setEditStatus(previousStatus);
        setEditResolution(previousResolution);
      }
    } catch (err) {
      console.error("ステータス変更エラー:", err);
      setActiveIssue((prev) =>
        prev
          ? { ...prev, status: previousStatus, resolution: previousResolution }
          : null
      );
      setEditStatus(previousStatus);
      setEditResolution(previousResolution);
    }
  };

  // レビュー・確認依頼モーダル経由での処理済みステータス更新
  const handleReviewRequestSubmit = async (data: {
    reviewerId: number;
    changeAssignee: boolean;
    comment: string;
  }) => {
    if (!activeIssue) return;
    const res = await fetch(`/api/issues/${activeIssue.id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: data.comment,
        status: "resolved",
        resolution: null,
        ...(data.changeAssignee ? { assigneeId: data.reviewerId } : {}),
      }),
    });
    if (!res.ok) {
      throw await createApiError(res, "レビュー依頼の送信に失敗しました");
    }

    await reloadIssueData();
    await refreshUsers();
    onUpdated?.();
    notifyNotificationsUpdated();
  };

  // 完了理由即時変更
  const handleQuickResolutionChange = async (newResolution: IssueResolution | null) => {
    if (!activeIssue) return;
    const previousResolution = activeIssue.resolution || null;
    try {
      setActiveIssue((prev) => (prev ? { ...prev, resolution: newResolution } : null));
      setEditResolution(newResolution);
      const res = await fetch(`/api/issues/${activeIssue.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resolution: newResolution,
          actorId: currentUser?.id || null,
        }),
      });
      if (res.ok) {
        notifyNotificationsUpdated();
        await refreshUsers();
        onUpdated?.();
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "完了理由の変更に失敗しました");
        setActiveIssue((prev) => (prev ? { ...prev, resolution: previousResolution } : null));
        setEditResolution(previousResolution);
      }
    } catch (err) {
      console.error("完了理由変更エラー:", err);
      setActiveIssue((prev) => (prev ? { ...prev, resolution: previousResolution } : null));
      setEditResolution(previousResolution);
    }
  };

  // 添付ファイル直接追加
  const handleDirectFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!activeIssue || !files || files.length === 0) return;

    const fileList = Array.from(files);
    // 送信前にクライアント側で件数・サイズ・拡張子・MIMEタイプを検証
    const preCheck = validateAttachmentBatchMeta(
      fileList.map((file) => ({
        name: file.name,
        size: file.size,
        type: file.type,
      }))
    );
    if (!preCheck.ok) {
      alert(preCheck.error);
      e.target.value = "";
      return;
    }

    try {
      const formData = new FormData();
      formData.append("issueId", String(activeIssue.id));
      for (const file of fileList) {
        formData.append("file", file);
      }

      const res = await fetch("/api/attachments", {
        method: "POST",
        body: formData,
      });

      if (res.ok) {
        const data = await res.json();
        const newAtts: Attachment[] = data.attachments || [data];
        setAttachments((prev) => [...prev, ...newAtts]);
        onUpdated?.();
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "ファイルのアップロードに失敗しました");
      }
    } catch (err) {
      console.error("添付ファイルアップロードエラー:", err);
      alert("通信エラーによりアップロードに失敗しました");
    } finally {
      e.target.value = "";
    }
  };

  // 添付ファイル削除
  const handleDeleteAttachment = async (attachmentId: number) => {
    if (!confirm("この添付ファイルを削除しますか？")) return;
    try {
      const res = await fetch(`/api/attachments/${attachmentId}`, { method: "DELETE" });
      if (res.ok) {
        setAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
        onUpdated?.();
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "添付ファイルの削除に失敗しました");
      }
    } catch (err) {
      console.error("添付ファイル削除エラー:", err);
      alert("通信エラーにより削除できませんでした");
    }
  };

  // 種別即時変更
  const handleQuickTypeChange = async (newType: IssueType) => {
    if (!activeIssue) return;
    const previousType = activeIssue.issue_type;
    if (newType === previousType) return;
    try {
      setActiveIssue((prev) => (prev ? { ...prev, issue_type: newType } : null));
      setEditType(newType);
      const res = await fetch(`/api/issues/${activeIssue.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          issueType: newType,
          actorId: currentUser?.id || null,
        }),
      });
      if (res.ok) {
        notifyNotificationsUpdated();
        await refreshUsers();
        onUpdated?.();
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "種別の変更に失敗しました");
        setActiveIssue((prev) => (prev ? { ...prev, issue_type: previousType } : null));
        setEditType(previousType);
      }
    } catch (err) {
      console.error("種別変更エラー:", err);
      setActiveIssue((prev) => (prev ? { ...prev, issue_type: previousType } : null));
      setEditType(previousType);
    }
  };

  // 優先度即時変更
  const handleQuickPriorityChange = async (newPriority: IssuePriority) => {
    if (!activeIssue) return;
    try {
      setActiveIssue((prev) => (prev ? { ...prev, priority: newPriority } : null));
      setEditPriority(newPriority);
      const res = await fetch(`/api/issues/${activeIssue.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          priority: newPriority,
          actorId: currentUser?.id || null,
        }),
      });
      if (res.ok) {
        await refreshUsers();
        onUpdated?.();
      }
    } catch (err) {
      console.error("優先度変更エラー:", err);
    }
  };

  // 担当者即時変更
  const handleQuickAssigneeChange = async (newAssigneeIdStr: string) => {
    if (!activeIssue) return;
    try {
      const targetAssigneeId = newAssigneeIdStr ? Number(newAssigneeIdStr) : null;
      setActiveIssue((prev) => (prev ? { ...prev, assignee_id: targetAssigneeId } : null));
      setEditAssigneeId(newAssigneeIdStr);
      const res = await fetch(`/api/issues/${activeIssue.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assigneeId: targetAssigneeId,
          actorId: currentUser?.id || null,
        }),
      });
      if (res.ok) {
        await reloadIssueData();
        notifyNotificationsUpdated();
        await refreshUsers();
        onUpdated?.();
      }
    } catch (err) {
      console.error("担当者変更エラー:", err);
    }
  };

  // 期限日即時変更のAPI送信処理
  const executeQuickDueDateChange = async (
    newDueDate: string | null,
    extendParentDueDate = false
  ) => {
    if (!activeIssue) return;
    const previousDueDate = activeIssue.due_date || null;
    if ((newDueDate || null) === previousDueDate && !extendParentDueDate) return;

    try {
      setActiveIssue((prev) => (prev ? { ...prev, due_date: newDueDate } : null));
      setEditDueDate(newDueDate || "");
      const res = await fetch(`/api/issues/${activeIssue.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dueDate: newDueDate,
          extendParentDueDate,
          actorId: currentUser?.id || null,
        }),
      });
      if (res.ok) {
        await reloadIssueData();
        notifyNotificationsUpdated();
        await refreshUsers();
        onUpdated?.();
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "期限日の変更に失敗しました");
        setActiveIssue((prev) => (prev ? { ...prev, due_date: previousDueDate } : null));
        setEditDueDate(previousDueDate || "");
      }
    } catch (err) {
      console.error("期限日変更エラー:", err);
      setActiveIssue((prev) => (prev ? { ...prev, due_date: previousDueDate } : null));
      setEditDueDate(previousDueDate || "");
    }
  };

  return {
    executeCloseWithResolution,
    handleQuickStatusChange,
    handleReviewRequestSubmit,
    handleQuickResolutionChange,
    handleDirectFileUpload,
    handleDeleteAttachment,
    handleQuickTypeChange,
    handleQuickPriorityChange,
    handleQuickAssigneeChange,
    executeQuickDueDateChange,
  };
}
