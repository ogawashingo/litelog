// 課題詳細（モーダル・パーマリンクページ）共通の状態管理・API操作コントローラーフック
"use client";

import React, { useState, useMemo, useCallback } from "react";
import {
  Attachment,
  Comment,
  Issue,
  IssuePriority,
  IssueResolution,
  IssueStatus,
  IssueType,
  IssueWatcher,
  RelatedIssue,
  User,
  canDeleteIssue,
  canManageIssues,
} from "@/types";
import { notifyNotificationsUpdated, notifyWatchesUpdated } from "@/lib/clientEvents";
import {
  ParentDueDateWarningInfo,
  isExceedingParentDueDate,
} from "@/components/ParentDueDateConfirmModal";
import { useIssueEditDraft } from "@/hooks/useIssueEditDraft";
import { getSelectedEditParentInfo } from "./issueDetailUtils";
import { useIssueDetailActions } from "./useIssueDetailActions";
import { useIssueQuickMutations } from "./useIssueQuickMutations";
import { useIssueSocialActions } from "./useIssueSocialActions";

export type IssueHistoryTab = "description" | "title" | "dates" | "all";

interface UseIssueDetailControllerOptions {
  /** 現在表示中の課題（未ロード時は null） */
  activeIssue: Issue | null;
  /** 課題状態の更新セッター */
  setActiveIssue: React.Dispatch<React.SetStateAction<Issue | null>>;
  /** 全ユーザー一覧 */
  users: User[];
  /** ログイン中ユーザー */
  currentUser: User | null;
  /** ユーザー一覧再取得コールバック */
  refreshUsers: () => Promise<void>;
  /** 親一覧等の更新通知コールバック（任意） */
  onUpdated?: () => void;
  /** 課題詳細の再取得コールバック（省略時は内部デフォルト再取得を使用） */
  onReloadIssueData?: () => Promise<void>;
  /** 課題削除成功時のコールバック */
  onDeleteSuccess: () => void;
  /** URLコピー時のコピー文字列生成関数 */
  getCopyUrl: (issue: Issue) => string;
}

export function useIssueDetailController({
  activeIssue,
  setActiveIssue,
  users,
  currentUser,
  refreshUsers,
  onUpdated,
  onReloadIssueData,
  onDeleteSuccess,
  getCopyUrl,
}: UseIssueDetailControllerOptions) {
  // 関連データState
  const [comments, setComments] = useState<Comment[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [childrenIssues, setChildrenIssues] = useState<Issue[]>([]);
  const [relatedIssues, setRelatedIssues] = useState<RelatedIssue[]>([]);
  const [watchers, setWatchers] = useState<IssueWatcher[]>([]);
  const [availableParents, setAvailableParents] = useState<Issue[]>([]);
  const [projectMembers, setProjectMembers] = useState<User[]>([]);

  // モーダル・履歴・操作中State
  const [historyModalCommentId, setHistoryModalCommentId] = useState<number | null>(null);
  const [isIssueHistoryOpen, setIsIssueHistoryOpen] = useState(false);
  const [issueHistoryTab, setIssueHistoryTab] = useState<IssueHistoryTab>("description");
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [isCompleteModalOpen, setIsCompleteModalOpen] = useState(false);
  const [parentDueWarning, setParentDueWarning] = useState<ParentDueDateWarningInfo | null>(null);
  // 即時期限日変更で親課題期限超過確認待ちの期限日（undefined は保留なし）
  const [pendingQuickDueDate, setPendingQuickDueDate] = useState<string | null | undefined>(
    undefined
  );

  // 編集モード・フォームState
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editStatus, setEditStatus] = useState<IssueStatus>("open");
  const [editPriority, setEditPriority] = useState<IssuePriority>("medium");
  const [editResolution, setEditResolution] = useState<IssueResolution | null>(null);
  const [editType, setEditType] = useState<IssueType>("task");
  const [editAssigneeId, setEditAssigneeId] = useState<string>("");
  const [editParentId, setEditParentId] = useState<string>("");
  const [editStartDate, setEditStartDate] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editNotifyUserIds, setEditNotifyUserIds] = useState<number[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  // 課題オブジェクトから編集フォームの各項目を初期化・同期
  const syncEditFieldsFromIssue = useCallback((target: Issue) => {
    setEditTitle(target.title);
    setEditDescription(target.description || "");
    setEditStatus(target.status);
    setEditPriority(target.priority);
    setEditResolution(target.resolution || null);
    setEditType(target.issue_type);
    setEditAssigneeId(target.assignee_id ? String(target.assignee_id) : "");
    setEditParentId(target.parent_id ? String(target.parent_id) : "");
    setEditStartDate(target.start_date || "");
    setEditDueDate(target.due_date || "");
  }, []);

  // 同プロジェクト内の親課題候補およびプロジェクト参加メンバー一覧を取得
  const loadProjectContext = useCallback((projectId: number, excludeIssueId: number) => {
    fetch(`/api/issues?projectId=${projectId}`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) {
          setAvailableParents(data.filter((item: Issue) => item.id !== excludeIssueId));
        }
      })
      .catch((err) => console.error("親課題候補取得失敗:", err));

    fetch(`/api/projects/${projectId}/members`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.members)) {
          setProjectMembers(data.members);
        } else {
          setProjectMembers([]);
        }
      })
      .catch((err) => console.error("プロジェクトメンバー取得エラー:", err));
  }, []);

  // APIレスポンス（issue / comments / attachments / children）を状態へ反映
  const applyIssueDetailPayload = useCallback(
    (
      data: {
        issue?: Issue;
        comments?: Comment[];
        attachments?: Attachment[];
        children?: Issue[];
        relatedIssues?: RelatedIssue[];
        watchers?: IssueWatcher[];
      },
      options?: { syncAllEditFields?: boolean; loadContext?: boolean }
    ) => {
      if (data.issue) {
        setActiveIssue(data.issue);
        if (Number(data.issue.is_watched) === 1) {
          notifyWatchesUpdated();
        }
        if (options?.syncAllEditFields) {
          syncEditFieldsFromIssue(data.issue);
        } else {
          setEditPriority(data.issue.priority);
          setEditStatus(data.issue.status);
          setEditResolution(data.issue.resolution || null);
          setEditAssigneeId(data.issue.assignee_id ? String(data.issue.assignee_id) : "");
        }
        if (options?.loadContext && data.issue.project_id) {
          loadProjectContext(data.issue.project_id, data.issue.id);
        }
      }
      if (Array.isArray(data.comments)) {
        setComments(data.comments);
      }
      if (Array.isArray(data.attachments)) {
        setAttachments(data.attachments);
      }
      if (Array.isArray(data.children)) {
        setChildrenIssues(data.children);
      }
      if (Array.isArray(data.relatedIssues)) {
        setRelatedIssues(data.relatedIssues);
      }
      if (Array.isArray(data.watchers)) {
        setWatchers(data.watchers);
      }
    },
    [setActiveIssue, syncEditFieldsFromIssue, loadProjectContext]
  );

  // デフォルトの課題詳細再取得（外部から onReloadIssueData が指定されない場合に使用）
  const activeIssueId = activeIssue?.id ?? null;
  const defaultReloadIssueData = useCallback(async () => {
    if (!activeIssueId) return;
    try {
      const res = await fetch(`/api/issues/${activeIssueId}`);
      if (res.ok) {
        const data = await res.json();
        applyIssueDetailPayload(data);
      }
    } catch (err) {
      console.error("詳細再取得失敗:", err);
    }
  }, [activeIssueId, applyIssueDetailPayload]);

  const reloadIssueData = onReloadIssueData ?? defaultReloadIssueData;

  // プロジェクト参加メンバー候補（参加者＋Admin/PMO）
  const candidateUsers = useMemo(() => {
    if (projectMembers.length > 0) {
      const memberIds = new Set(projectMembers.map((m) => m.id));
      return users.filter(
        (u) =>
          memberIds.has(u.id) ||
          u.is_admin === 1 ||
          u.role_type === "admin" ||
          u.role_type === "pmo"
      );
    }
    return users;
  }, [projectMembers, users]);

  // 未完了の子課題件数および存在判定（親課題の完了制御用）
  const unclosedChildrenCount = useMemo(
    () => childrenIssues.filter((c) => c.status !== "closed").length,
    [childrenIssues]
  );
  const hasUnclosedChildren = unclosedChildrenCount > 0;

  // 権限判定
  const canClose = Boolean(
    canManageIssues(currentUser) ||
      (activeIssue?.created_by && currentUser?.id === activeIssue.created_by)
  );
  const canDelete = canDeleteIssue(currentUser, activeIssue);

  // 編集フォームで選択中の親課題情報（期限日超過チェック用）
  const selectedEditParentInfo = getSelectedEditParentInfo(
    editParentId,
    availableParents,
    activeIssue
  );
  const isEditExceedingParentDue = isExceedingParentDueDate(
    selectedEditParentInfo?.dueDate,
    editDueDate || null
  );

  // 課題編集（件名・詳細）の下書き自動保存・復元フック
  const {
    hasDraft: hasEditDraft,
    isDraftRestored: isEditDraftRestored,
    handleDiscardDraft: handleDiscardEditDraft,
    clearDraft: clearEditDraft,
  } = useIssueEditDraft({
    issueId: activeIssue?.id,
    isEditing,
    currentTitle: activeIssue?.title || "",
    currentDescription: activeIssue?.description || "",
    editTitle,
    setEditTitle,
    editDescription,
    setEditDescription,
  });

  // コメント・子課題追加・課題削除・URLコピー共通アクション
  const actions = useIssueDetailActions({
    activeIssue,
    currentUser,
    canDelete,
    setComments,
    setRelatedIssues,
    onIssueSyncedFromComment: (updatedIssue) => {
      setActiveIssue(updatedIssue);
      setEditStatus(updatedIssue.status);
      setEditResolution(updatedIssue.resolution || null);
    },
    onDescriptionUpdated: (nextDescription) => {
      setEditDescription(nextDescription);
    },
    onReloadIssueData: reloadIssueData,
    refreshUsers,
    onUpdated,
    onDeleteSuccess,
    getCopyUrl,
  });

  // 課題の更新を実際にAPI送信する
  const executeSaveEdit = async (extendParentDueDate: boolean) => {
    if (!activeIssue) return;
    const targetIssueId = activeIssue.id;
    try {
      setIsSaving(true);
      // 楽観的UI更新
      setActiveIssue((prev) =>
        prev
          ? {
              ...prev,
              title: editTitle.trim(),
              description: editDescription.trim(),
              status: editStatus,
              priority: editPriority,
              resolution: editResolution || null,
              issue_type: editType,
              assignee_id: editAssigneeId ? Number(editAssigneeId) : null,
              parent_id: editParentId ? Number(editParentId) : null,
              start_date: editStartDate || null,
              due_date: editDueDate || null,
            }
          : null
      );

      const res = await fetch(`/api/issues/${targetIssueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle.trim(),
          description: editDescription.trim(),
          status: editStatus,
          priority: editPriority,
          resolution: editResolution || null,
          issueType: editType,
          assigneeId: editAssigneeId ? Number(editAssigneeId) : null,
          parentId: editParentId ? Number(editParentId) : null,
          startDate: editStartDate || null,
          dueDate: editDueDate || null,
          extendParentDueDate,
          actorId: currentUser?.id || null,
          notifyUserIds: editNotifyUserIds,
        }),
      });

      if (res.ok) {
        clearEditDraft();
        setIsEditing(false);
        setEditNotifyUserIds([]);
        notifyNotificationsUpdated();
        await reloadIssueData();
        await refreshUsers();
        onUpdated?.();
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "課題の更新に失敗しました");
        // 最新データを再取得してロールバック
        await reloadIssueData();
      }
    } catch (err) {
      console.error("更新エラー:", err);
    } finally {
      setIsSaving(false);
    }
  };

  // 課題の更新を保存（権限・未完了子課題・親課題期限超過チェック付き）
  const handleSaveEdit = async () => {
    if (!activeIssue || !editTitle.trim()) return;

    if (editStatus === "closed") {
      if (!canClose) {
        alert("課題を完了にできるのは、課題の作成者または管理者のみです。");
        return;
      }
      if (hasUnclosedChildren) {
        alert(
          `未完了の子課題が ${unclosedChildrenCount} 件存在するため、親課題を完了にすることはできません。`
        );
        return;
      }
    }

    // 期限日または親課題が変更され、かつ親課題の期限日を超過している場合に確認モーダルを表示
    const dueChanged = (editDueDate || null) !== (activeIssue.due_date || null);
    const parentChanged =
      (editParentId ? Number(editParentId) : null) !== (activeIssue.parent_id || null);
    if (
      (dueChanged || parentChanged) &&
      selectedEditParentInfo?.dueDate &&
      editDueDate &&
      isExceedingParentDueDate(selectedEditParentInfo.dueDate, editDueDate)
    ) {
      setParentDueWarning({
        parentIssueKey: selectedEditParentInfo.issueKey,
        parentTitle: selectedEditParentInfo.title,
        parentDueDate: selectedEditParentInfo.dueDate,
        newChildDueDate: editDueDate,
        childIssueKey: activeIssue.issue_key,
      });
      return;
    }

    await executeSaveEdit(false);
  };

  // 即時属性変更・完了処理・レビュー依頼・添付ファイル操作サブフック
  const quickMutations = useIssueQuickMutations({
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
  });

  // ツールバーからの期限日即時変更（親課題の期限日を超過する場合は確認モーダルを表示）
  const handleQuickDueDateChange = async (nextDueDate: string | null) => {
    if (!activeIssue) return;
    if ((nextDueDate || null) === (activeIssue.due_date || null)) return;

    if (activeIssue.parent_id && nextDueDate) {
      const parentInfo = getSelectedEditParentInfo(
        String(activeIssue.parent_id),
        availableParents,
        activeIssue
      );
      if (parentInfo?.dueDate && isExceedingParentDueDate(parentInfo.dueDate, nextDueDate)) {
        setPendingQuickDueDate(nextDueDate);
        setParentDueWarning({
          parentIssueKey: parentInfo.issueKey,
          parentTitle: parentInfo.title,
          parentDueDate: parentInfo.dueDate,
          newChildDueDate: nextDueDate,
          childIssueKey: activeIssue.issue_key,
        });
        return;
      }
    }

    await quickMutations.executeQuickDueDateChange(nextDueDate, false);
  };

  // 親課題期限延長確認モーダルで確定された際の実行処理（編集保存 / 即時期限日変更の両対応）
  const handleConfirmParentDue = async (extendParentDueDate: boolean) => {
    setParentDueWarning(null);
    if (pendingQuickDueDate !== undefined) {
      const targetDueDate = pendingQuickDueDate;
      setPendingQuickDueDate(undefined);
      await quickMutations.executeQuickDueDateChange(targetDueDate, extendParentDueDate);
      return;
    }
    await executeSaveEdit(extendParentDueDate);
  };

  // 親課題期限延長確認モーダルのキャンセル処理
  const handleCancelParentDue = () => {
    setParentDueWarning(null);
    setPendingQuickDueDate(undefined);
  };

  // ピン留め・ウォッチ・関連課題操作サブフック
  const socialActions = useIssueSocialActions({
    activeIssue,
    setActiveIssue,
    currentUser,
    watchers,
    setWatchers,
    setRelatedIssues,
    onUpdated,
  });

  // 表示用の担当者・起票者名
  const currentAssignee = users.find((u) => u.id === Number(editAssigneeId));
  const creatorName =
    activeIssue?.creator_name ||
    (activeIssue?.created_by
      ? users.find((u) => u.id === Number(activeIssue.created_by))?.name
      : null) ||
    null;

  return {
    // 関連データ
    comments,
    setComments,
    attachments,
    setAttachments,
    childrenIssues,
    setChildrenIssues,
    relatedIssues,
    setRelatedIssues,
    watchers,
    availableParents,
    setAvailableParents,
    candidateUsers,
    // 履歴・モーダルState
    historyModalCommentId,
    setHistoryModalCommentId,
    isIssueHistoryOpen,
    setIsIssueHistoryOpen,
    issueHistoryTab,
    setIssueHistoryTab,
    isReviewModalOpen,
    setIsReviewModalOpen,
    isCompleteModalOpen,
    setIsCompleteModalOpen,
    parentDueWarning,
    setParentDueWarning,
    // 編集フォームState
    isEditing,
    setIsEditing,
    editTitle,
    setEditTitle,
    editDescription,
    setEditDescription,
    editStatus,
    setEditStatus,
    editPriority,
    setEditPriority,
    editResolution,
    setEditResolution,
    editType,
    setEditType,
    editAssigneeId,
    setEditAssigneeId,
    editParentId,
    setEditParentId,
    editStartDate,
    setEditStartDate,
    editDueDate,
    setEditDueDate,
    editNotifyUserIds,
    setEditNotifyUserIds,
    isSaving,
    hasEditDraft,
    isEditDraftRestored,
    handleDiscardEditDraft,
    // 派生値・権限
    unclosedChildrenCount,
    hasUnclosedChildren,
    canClose,
    canDelete,
    selectedEditParentInfo,
    isEditExceedingParentDue,
    currentAssignee,
    creatorName,
    // 同期・読み込みヘルパー
    syncEditFieldsFromIssue,
    loadProjectContext,
    applyIssueDetailPayload,
    reloadIssueData,
    // 編集保存アクション
    executeSaveEdit,
    handleSaveEdit,
    handleQuickDueDateChange,
    handleConfirmParentDue,
    handleCancelParentDue,
    // 即時属性変更・完了・添付ファイルアクション
    ...quickMutations,
    // ピン留め・ウォッチ・関連課題アクション
    ...socialActions,
    // コメント・子課題・URLコピー・削除アクション
    ...actions,
  };
}
