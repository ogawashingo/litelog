// 課題詳細のピン留め・ウォッチ・関連課題リンク操作フック
"use client";

import React, { useState, useCallback } from "react";
import { Issue, IssueWatcher, RelatedIssue, User } from "@/types";
import { notifyWatchesUpdated, showToast } from "@/lib/clientEvents";

interface UseIssueSocialActionsOptions {
  activeIssue: Issue | null;
  setActiveIssue: React.Dispatch<React.SetStateAction<Issue | null>>;
  currentUser: User | null;
  watchers: IssueWatcher[];
  setWatchers: React.Dispatch<React.SetStateAction<IssueWatcher[]>>;
  setRelatedIssues: React.Dispatch<React.SetStateAction<RelatedIssue[]>>;
  onUpdated?: () => void;
}

export function useIssueSocialActions({
  activeIssue,
  setActiveIssue,
  currentUser,
  watchers,
  setWatchers,
  setRelatedIssues,
  onUpdated,
}: UseIssueSocialActionsOptions) {
  const [isTogglingPin, setIsTogglingPin] = useState(false);
  const [isTogglingWatch, setIsTogglingWatch] = useState(false);
  const [isSavingWatchNote, setIsSavingWatchNote] = useState(false);

  // 個人ピン留めトグル処理
  const handleTogglePin = async () => {
    if (!currentUser || !activeIssue || activeIssue.status === "closed" || isTogglingPin) return;
    const nextPinned = !Boolean(activeIssue.is_pinned);
    const prevPinned = activeIssue.is_pinned;
    const prevPinnedAt = activeIssue.pinned_at;
    try {
      setIsTogglingPin(true);
      setActiveIssue((prev) =>
        prev
          ? {
              ...prev,
              is_pinned: nextPinned ? 1 : 0,
              pinned_at: nextPinned ? new Date().toISOString() : null,
            }
          : null
      );
      const res = await fetch(`/api/issues/${activeIssue.id}/pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_pinned: nextPinned }),
      });
      if (res.ok) {
        const data = await res.json();
        setActiveIssue((prev) =>
          prev ? { ...prev, is_pinned: data.is_pinned, pinned_at: data.pinned_at } : null
        );
        onUpdated?.();
      } else {
        const errData = await res.json().catch(() => ({}));
        setActiveIssue((prev) =>
          prev ? { ...prev, is_pinned: prevPinned, pinned_at: prevPinnedAt } : null
        );
        showToast({
          message: errData.error || "ピン留めの更新に失敗しました",
          type: "error",
        });
      }
    } catch (err) {
      console.error("ピン留め更新エラー:", err);
      setActiveIssue((prev) =>
        prev ? { ...prev, is_pinned: prevPinned, pinned_at: prevPinnedAt } : null
      );
    } finally {
      setIsTogglingPin(false);
    }
  };

  // ウォッチ登録・解除トグル処理
  const handleToggleWatch = async () => {
    if (!currentUser || !activeIssue || isTogglingWatch) return;
    const nextWatched = !Boolean(activeIssue.is_watched);
    const prevWatched = activeIssue.is_watched;
    const prevNote = activeIssue.watch_note;
    const prevCount = activeIssue.watch_count ?? watchers.length;

    try {
      setIsTogglingWatch(true);
      setActiveIssue((prev) =>
        prev
          ? {
              ...prev,
              is_watched: nextWatched ? 1 : 0,
              watch_note: nextWatched ? prev.watch_note ?? "" : null,
              watch_count: Math.max(0, prevCount + (nextWatched ? 1 : -1)),
            }
          : null
      );

      const res = await fetch(`/api/issues/${activeIssue.id}/watch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_watched: nextWatched }),
      });

      if (res.ok) {
        const data = await res.json();
        setActiveIssue((prev) =>
          prev
            ? {
                ...prev,
                is_watched: data.is_watched,
                watch_note: data.watch_note,
                watch_count: data.watch_count,
              }
            : null
        );
        if (Array.isArray(data.watchers)) {
          setWatchers(data.watchers);
        }
        notifyWatchesUpdated();
        onUpdated?.();
        showToast({
          message: nextWatched
            ? `[${activeIssue.issue_key}] をウォッチしました`
            : `[${activeIssue.issue_key}] のウォッチを解除しました`,
          type: nextWatched ? "success" : "info",
        });
      } else {
        const errData = await res.json().catch(() => ({}));
        setActiveIssue((prev) =>
          prev
            ? {
                ...prev,
                is_watched: prevWatched,
                watch_note: prevNote,
                watch_count: prevCount,
              }
            : null
        );
        showToast({
          message: errData.error || "ウォッチ設定の更新に失敗しました",
          type: "error",
        });
      }
    } catch (err) {
      console.error("ウォッチ更新エラー:", err);
      setActiveIssue((prev) =>
        prev
          ? {
              ...prev,
              is_watched: prevWatched,
              watch_note: prevNote,
              watch_count: prevCount,
            }
          : null
      );
    } finally {
      setIsTogglingWatch(false);
    }
  };

  // ウォッチメモの保存処理
  const handleSaveWatchNote = async (note: string): Promise<boolean> => {
    if (!currentUser || !activeIssue || isSavingWatchNote) return false;
    try {
      setIsSavingWatchNote(true);
      const res = await fetch(`/api/issues/${activeIssue.id}/watch`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_watched: true, note }),
      });
      if (res.ok) {
        const data = await res.json();
        setActiveIssue((prev) =>
          prev
            ? {
                ...prev,
                is_watched: data.is_watched,
                watch_note: data.watch_note,
                watch_count: data.watch_count,
              }
            : null
        );
        if (Array.isArray(data.watchers)) {
          setWatchers(data.watchers);
        }
        notifyWatchesUpdated();
        onUpdated?.();
        showToast({
          message: "ウォッチメモを保存しました",
          type: "success",
        });
        return true;
      } else {
        const errData = await res.json().catch(() => ({}));
        showToast({
          message: errData.error || "ウォッチメモの保存に失敗しました",
          type: "error",
        });
        return false;
      }
    } catch (err) {
      console.error("ウォッチメモ保存エラー:", err);
      showToast({
        message: "ウォッチメモの保存に失敗しました",
        type: "error",
      });
      return false;
    } finally {
      setIsSavingWatchNote(false);
    }
  };

  // 関連課題の追加（操作元・関連先の両プロジェクトへのアクセス権チェックはサーバー側で強制）
  const handleAddRelatedIssue = useCallback(
    async (targetIdOrKey: string | number): Promise<{ ok: boolean; error?: string }> => {
      if (!activeIssue) return { ok: false, error: "対象の課題が選択されていません" };
      const raw = String(targetIdOrKey).trim();
      if (!raw) return { ok: false, error: "課題キーを入力してください" };

      const payload = /^\d+$/.test(raw)
        ? { targetIssueId: Number(raw) }
        : { targetIssueKey: raw };

      try {
        const res = await fetch(`/api/issues/${activeIssue.id}/links`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data.error || "関連課題の追加に失敗しました" };
        }
        if (Array.isArray(data.relatedIssues)) {
          setRelatedIssues(data.relatedIssues);
        }
        showToast({
          message: data.targetIssueKey
            ? `関連課題 [${data.targetIssueKey}] を追加しました`
            : "関連課題を追加しました",
          type: "success",
        });
        onUpdated?.();
        return { ok: true };
      } catch (err) {
        console.error("関連課題追加エラー:", err);
        return { ok: false, error: "関連課題の追加に失敗しました" };
      }
    },
    [activeIssue, setRelatedIssues, onUpdated]
  );

  // 関連課題の解除
  const handleRemoveRelatedIssue = useCallback(
    async (targetIssueId: number): Promise<boolean> => {
      if (!activeIssue) return false;
      try {
        const res = await fetch(
          `/api/issues/${activeIssue.id}/links?targetIssueId=${encodeURIComponent(String(targetIssueId))}`,
          { method: "DELETE" }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showToast({
            message: data.error || "関連課題の解除に失敗しました",
            type: "error",
          });
          return false;
        }
        if (Array.isArray(data.relatedIssues)) {
          setRelatedIssues(data.relatedIssues);
        } else {
          setRelatedIssues((prev) => prev.filter((item) => item.id !== targetIssueId));
        }
        showToast({
          message: "関連課題のリンクを解除しました",
          type: "info",
        });
        onUpdated?.();
        return true;
      } catch (err) {
        console.error("関連課題解除エラー:", err);
        showToast({
          message: "関連課題の解除に失敗しました",
          type: "error",
        });
        return false;
      }
    },
    [activeIssue, setRelatedIssues, onUpdated]
  );

  return {
    isTogglingPin,
    isTogglingWatch,
    isSavingWatchNote,
    handleTogglePin,
    handleToggleWatch,
    handleSaveWatchNote,
    handleAddRelatedIssue,
    handleRemoveRelatedIssue,
  };
}
