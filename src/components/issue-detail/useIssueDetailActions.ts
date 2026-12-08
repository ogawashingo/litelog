// 課題詳細（モーダル・個別ページ）共通のコメント投稿・編集・削除・子課題クイック追加・課題削除・URLコピー管理フック
"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Comment,
  Issue,
  IssueResolution,
  IssueStatus,
  IssueType,
  RelatedIssue,
  User,
} from "@/types";
import { createApiError, getSafeErrorMessage } from "@/lib/clientError";
import { notifyNotificationsUpdated, showToast } from "@/lib/clientEvents";
import { copyTextToClipboard } from "@/lib/clipboard";
import {
  getCommentDraftKey,
  getDraft,
  setDraft,
  removeDraft,
} from "@/lib/draftStorage";
import {
  extractChecklistChildTitle,
  rewriteChecklistLineWithIssueKey,
} from "@/lib/issueDecomposition";

interface UseIssueDetailActionsOptions {
  /** 現在操作対象の課題（未ロード時は null） */
  activeIssue: Issue | null;
  /** ログイン中ユーザー */
  currentUser: User | null;
  /** 課題削除権限フラグ */
  canDelete: boolean;
  /** コメント一覧更新セッター */
  setComments: React.Dispatch<React.SetStateAction<Comment[]>>;
  /** 関連課題一覧更新セッター（コメント内課題キーからの自動登録同期用） */
  setRelatedIssues?: React.Dispatch<React.SetStateAction<RelatedIssue[]>>;
  /** コメント投稿等で課題自体（status / resolution）が更新された際の同期コールバック */
  onIssueSyncedFromComment: (updatedIssue: Issue) => void;
  /** チェックリスト昇格等で詳細説明が更新された際の編集フォーム同期コールバック */
  onDescriptionUpdated?: (nextDescription: string) => void;
  /** 子課題追加後などの課題データ再取得コールバック */
  onReloadIssueData: () => Promise<void>;
  /** ユーザー一覧再取得コールバック */
  refreshUsers: () => Promise<void>;
  /** モーダル用の親一覧更新通知コールバック（任意） */
  onUpdated?: () => void;
  /** 課題削除成功時のコールバック */
  onDeleteSuccess: () => void;
  /** コピーするURL文字列を返す関数 */
  getCopyUrl: (issue: Issue) => string;
}

export function useIssueDetailActions({
  activeIssue,
  currentUser,
  canDelete,
  setComments,
  setRelatedIssues,
  onIssueSyncedFromComment,
  onDescriptionUpdated,
  onReloadIssueData,
  refreshUsers,
  onUpdated,
  onDeleteSuccess,
  getCopyUrl,
}: UseIssueDetailActionsOptions) {
  // URLコピー表示State
  const [isCopiedUrl, setIsCopiedUrl] = useState(false);
  const [isPostingSuccess, setIsPostingSuccess] = useState(false);

  // コメント投稿・編集State
  const [newComment, setNewComment] = useState("");
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [hasCommentDraft, setHasCommentDraft] = useState(false);
  const [isCommentDraftRestored, setIsCommentDraftRestored] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editCommentContent, setEditCommentContent] = useState("");
  const [isSavingComment, setIsSavingComment] = useState(false);

  // 課題切り替え時にLocalStorageからコメント下書きを自動復元
  const activeIssueId = activeIssue?.id ?? null;
  const currentIssueIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (activeIssueId === null) {
      setNewComment("");
      setHasCommentDraft(false);
      setIsCommentDraftRestored(false);
      currentIssueIdRef.current = null;
      return;
    }

    if (currentIssueIdRef.current !== activeIssueId) {
      currentIssueIdRef.current = activeIssueId;
      const key = getCommentDraftKey(activeIssueId);
      const savedDraft = getDraft(key);
      if (savedDraft && savedDraft.trim().length > 0) {
        setNewComment(savedDraft);
        setHasCommentDraft(true);
        setIsCommentDraftRestored(true);
      } else {
        setNewComment("");
        setHasCommentDraft(false);
        setIsCommentDraftRestored(false);
      }
    }
  }, [activeIssueId]);

  // コメント入力内容のLocalStorageへの自動保存
  const isInitialMount = useRef(true);
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    if (activeIssueId === null) return;

    const key = getCommentDraftKey(activeIssueId);
    if (newComment && newComment.trim().length > 0) {
      setDraft(key, newComment);
      setHasCommentDraft(true);
    } else {
      removeDraft(key);
      setHasCommentDraft(false);
      setIsCommentDraftRestored(false);
    }
  }, [newComment, activeIssueId]);

  // 入力中の誤閉じ・リロード防止（beforeunloadガード）
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (newComment && newComment.trim().length > 0) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [newComment]);

  // コメント下書きの破棄
  const handleDiscardCommentDraft = () => {
    if (!activeIssue) return;
    const key = getCommentDraftKey(activeIssue.id);
    removeDraft(key);
    setNewComment("");
    setHasCommentDraft(false);
    setIsCommentDraftRestored(false);
  };

  // 子課題クイック追加State
  const [isAddingChild, setIsAddingChild] = useState(false);
  const [childTitle, setChildTitle] = useState("");
  const [childType, setChildType] = useState<IssueType>("task");
  const [childAssigneeId, setChildAssigneeId] = useState<string>("");
  const [isSubmittingChild, setIsSubmittingChild] = useState(false);
  const [childError, setChildError] = useState("");

  // チェックリスト行からの子課題昇格中行インデックス
  const [promotingChecklistLineIndex, setPromotingChecklistLineIndex] = useState<number | null>(null);

  // 課題URLをクリップボードにコピー（HTTPSおよびiOS SafariのHTTP環境両対応）
  const handleCopyLink = async () => {
    if (!activeIssue) return;
    try {
      const fullUrl = getCopyUrl(activeIssue);
      const success = await copyTextToClipboard(fullUrl);
      if (success) {
        setIsCopiedUrl(true);
        setTimeout(() => setIsCopiedUrl(false), 2000);
      }
    } catch (err) {
      console.error("URLコピー失敗:", err);
    }
  };

  // コメントの投稿
  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeIssue || isPostingComment || !newComment.trim()) return;

    try {
      setIsPostingComment(true);
      const res = await fetch(`/api/issues/${activeIssue.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: newComment.trim(),
          userId: currentUser?.id || null,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.comment) {
          setComments((prev) => [...prev, data.comment]);
        }
        if (data.issue) {
          onIssueSyncedFromComment(data.issue);
        }
        if (Array.isArray(data.relatedIssues) && setRelatedIssues) {
          setRelatedIssues(data.relatedIssues);
        }
        if (Array.isArray(data.autoLinkedKeys) && data.autoLinkedKeys.length > 0) {
          showToast({
            message: `関連課題を自動登録しました: ${data.autoLinkedKeys.join(", ")}`,
            type: "success",
          });
        }
        setNewComment("");
        setHasCommentDraft(false);
        setIsCommentDraftRestored(false);
        removeDraft(getCommentDraftKey(activeIssue.id));
        // 送信成功フィードバックを明示的に発火
        setIsPostingSuccess(true);
        setTimeout(() => setIsPostingSuccess(false), 1500);
        notifyNotificationsUpdated();
        await refreshUsers();
        onUpdated?.();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.error || "コメントの投稿に失敗しました");
      }
    } catch (err) {
      console.error("コメント投稿失敗:", err);
    } finally {
      setIsPostingComment(false);
    }
  };

  // コメント編集開始
  const handleStartEditComment = (comment: Comment) => {
    setEditingCommentId(comment.id);
    setEditCommentContent(comment.content);
  };

  // コメント編集キャンセル
  const handleCancelEditComment = () => {
    setEditingCommentId(null);
    setEditCommentContent("");
  };

  // コメント編集の保存
  const handleSaveEditComment = async (commentId: number) => {
    if (!activeIssue || !editCommentContent.trim() || isSavingComment) return;

    try {
      setIsSavingComment(true);
      const res = await fetch(`/api/issues/${activeIssue.id}/comments/${commentId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: editCommentContent.trim() }),
      });

      if (res.ok) {
        const updated = await res.json();
        setComments((prev) => prev.map((c) => (c.id === commentId ? updated : c)));
        setEditingCommentId(null);
        setEditCommentContent("");
        onUpdated?.();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.error || "コメントの更新に失敗しました");
      }
    } catch (err) {
      console.error("コメント更新エラー:", err);
      alert("コメントの更新に失敗しました");
    } finally {
      setIsSavingComment(false);
    }
  };

  // コメントの完全削除（管理者Adminのみ実行可能）
  const handleDeleteComment = async (commentId: number) => {
    if (!activeIssue) return;
    if (!confirm("このコメント（および編集履歴）を完全に削除しますか？\n※この操作は取り消せません。")) {
      return;
    }

    try {
      const res = await fetch(`/api/issues/${activeIssue.id}/comments/${commentId}`, {
        method: "DELETE",
      });

      if (res.ok) {
        setComments((prev) => prev.filter((c) => c.id !== commentId));
        if (editingCommentId === commentId) {
          setEditingCommentId(null);
          setEditCommentContent("");
        }
        onUpdated?.();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.error || "コメントの削除に失敗しました");
      }
    } catch (err) {
      console.error("コメント削除エラー:", err);
      alert("コメントの削除に失敗しました");
    }
  };

  // 課題の削除（作成者または管理者のみ実行可能）
  const handleDelete = async () => {
    if (!activeIssue) return;
    if (!canDelete) {
      alert("課題を削除できるのは、課題の作成者または管理者のみです。");
      return;
    }
    if (!confirm(`課題 [${activeIssue.issue_key}] 「${activeIssue.title}」を完全に削除しますか？`)) {
      return;
    }
    try {
      const actorQuery = currentUser?.id ? `?actorId=${currentUser.id}` : "";
      const res = await fetch(`/api/issues/${activeIssue.id}${actorQuery}`, { method: "DELETE" });
      if (res.ok) {
        await refreshUsers();
        onDeleteSuccess();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.error || "課題の削除に失敗しました");
      }
    } catch (err) {
      console.error("削除エラー:", err);
      alert("課題の削除に失敗しました");
    }
  };

  // 子課題のクイック追加
  const handleAddChildIssue = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeIssue || !childTitle.trim() || isSubmittingChild) return;

    try {
      setIsSubmittingChild(true);
      setChildError("");
      const res = await fetch("/api/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: activeIssue.project_id,
          parentId: activeIssue.id,
          title: childTitle.trim(),
          issueType: childType,
          assigneeId: childAssigneeId ? Number(childAssigneeId) : null,
          actorId: currentUser?.id || null,
          status: "open" as IssueStatus,
          priority: "medium",
        }),
      });

      if (!res.ok) {
        throw await createApiError(res, "子課題の作成に失敗しました");
      }

      // 入力欄をクリアして子課題一覧・最新情報を同期
      setChildTitle("");
      await onReloadIssueData();
      await refreshUsers();
      onUpdated?.();
    } catch (err: unknown) {
      console.error("子課題作成エラー:", err);
      setChildError(getSafeErrorMessage(err, "子課題の作成に失敗しました"));
    } finally {
      setIsSubmittingChild(false);
    }
  };

  // 詳細説明のチェックリスト行から1クリックで子課題を作成し、元の行を課題キーリンク付きへ書き換える
  const handlePromoteChecklistItem = async ({
    lineIndex,
    rawTaskText,
  }: {
    lineIndex: number;
    rawTaskText: string;
  }) => {
    if (!activeIssue || activeIssue.status === "closed" || promotingChecklistLineIndex !== null) {
      return;
    }

    const childTitleText = extractChecklistChildTitle(rawTaskText);
    if (!childTitleText) return;

    try {
      setPromotingChecklistLineIndex(lineIndex);

      // 1. 子課題を新規作成
      const createRes = await fetch("/api/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: activeIssue.project_id,
          parentId: activeIssue.id,
          title: childTitleText,
          issueType: "task" as IssueType,
          assigneeId: null,
          actorId: currentUser?.id || null,
          status: "open" as IssueStatus,
          priority: "medium",
        }),
      });

      if (!createRes.ok) {
        throw await createApiError(createRes, "チェックリストからの子課題作成に失敗しました");
      }

      const createdChild = (await createRes.json()) as Issue;
      const createdKey = createdChild?.issue_key;

      // 2. 親課題の説明欄の該当行を `[KEY-XX]` リンク付き表記へ書き換え
      let descriptionUpdated = false;
      if (createdKey) {
        const currentDescription = activeIssue.description || "";
        const nextDescription = rewriteChecklistLineWithIssueKey(
          currentDescription,
          lineIndex,
          createdKey
        );

        if (nextDescription !== currentDescription) {
          const patchRes = await fetch(`/api/issues/${activeIssue.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              description: nextDescription,
              actorId: currentUser?.id || null,
            }),
          });
          descriptionUpdated = patchRes.ok;
          if (descriptionUpdated) {
            onDescriptionUpdated?.(nextDescription);
          }
        }
      }

      notifyNotificationsUpdated();
      await onReloadIssueData();
      await refreshUsers();
      onUpdated?.();

      if (createdKey) {
        if (descriptionUpdated) {
          showToast({
            message: `子課題 [${createdKey}] を作成し、説明欄にリンクを追加しました`,
            type: "success",
          });
        } else {
          showToast({
            message: `子課題 [${createdKey}] を作成しました`,
            subMessage: "説明欄の自動書き換えはスキップされました",
            type: "info",
          });
        }
      }
    } catch (err: unknown) {
      console.error("チェックリスト子課題昇格エラー:", err);
      showToast({
        message: getSafeErrorMessage(err, "子課題の作成に失敗しました"),
        type: "error",
      });
    } finally {
      setPromotingChecklistLineIndex(null);
    }
  };

  return {
    isCopiedUrl,
    isPostingSuccess,
    handleCopyLink,
    newComment,
    setNewComment,
    isPostingComment,
    hasCommentDraft,
    isCommentDraftRestored,
    handleDiscardCommentDraft,
    editingCommentId,
    editCommentContent,
    setEditCommentContent,
    isSavingComment,
    handlePostComment,
    handleStartEditComment,
    handleCancelEditComment,
    handleSaveEditComment,
    handleDeleteComment,
    handleDelete,
    isAddingChild,
    setIsAddingChild,
    childTitle,
    setChildTitle,
    childType,
    setChildType,
    childAssigneeId,
    setChildAssigneeId,
    isSubmittingChild,
    childError,
    setChildError,
    handleAddChildIssue,
    promotingChecklistLineIndex,
    handlePromoteChecklistItem,
  };
}

/** コメント投稿レスポンスから status / resolution を同期する型ヘルパー */
export type SyncIssueStatusFn = (
  nextIssue: Issue,
  setStatus: (s: IssueStatus) => void,
  setResolution: (r: IssueResolution | null) => void
) => void;
