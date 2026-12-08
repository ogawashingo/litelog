// ガントチャートのバー操作・期間更新・ステータス即時更新カスタムフック
"use client";

import React, { useState, useCallback, useEffect } from "react";
import { Issue, IssueStatus, Project, User, canManageIssues } from "@/types";
import { formatDateString } from "@/lib/dateUtils";
import {
  ParentDueDateWarningInfo,
  isExceedingParentDueDate,
} from "../ParentDueDateConfirmModal";
import { DragState, calculateDraggedDates } from "./ganttUtils";

interface UseGanttDateActionsParams {
  issues: Issue[];
  currentProject: Project | null;
  currentUser: User | null;
  startDate: Date;
  today: Date;
  todayStr: string;
  cellWidth: number;
  onRefresh: () => void;
  onOpenReviewModal: (issue: Issue) => void;
}

export interface PendingGanttDateUpdate {
  issueId: number;
  startDate: string | null;
  dueDate: string | null;
  warning: ParentDueDateWarningInfo;
}

export function useGanttDateActions({
  issues,
  currentProject,
  currentUser,
  startDate,
  today,
  todayStr,
  cellWidth,
  onRefresh,
  onOpenReviewModal,
}: UseGanttDateActionsParams) {
  // ドラッグ操作による日付変更 State
  const [dragState, setDragState] = useState<DragState | null>(null);
  // 子課題の期限延長に伴う親課題期限延長の確認モーダル保留ステート
  const [pendingDateUpdate, setPendingDateUpdate] =
    useState<PendingGanttDateUpdate | null>(null);
  const [isUpdatingDate, setIsUpdatingDate] = useState(false);

  // 課題の状態即時変更
  const handleQuickStatusChange = useCallback(
    async (issueId: number, newStatus: IssueStatus) => {
      if (currentProject?.is_archived) return;
      const targetIssue = issues.find((i) => i.id === issueId);
      // 一般メンバーが「処理済み」に変更する場合はレビュー依頼モーダルを起動（Admin/PMOはスキップ許可）
      if (
        newStatus === "resolved" &&
        targetIssue &&
        targetIssue.status !== "resolved" &&
        !canManageIssues(currentUser)
      ) {
        onOpenReviewModal(targetIssue);
        return;
      }
      if (newStatus === "closed") {
        const unclosedChildren = issues.filter(
          (i) => i.parent_id === issueId && i.status !== "closed"
        );
        if (unclosedChildren.length > 0) {
          alert(
            `未完了の子課題が ${unclosedChildren.length} 件存在するため、親課題を完了にすることはできません。`
          );
          return;
        }
      }

      try {
        const res = await fetch(`/api/issues/${issueId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: newStatus, actorId: currentUser?.id || null }),
        });
        if (res.ok) {
          onRefresh();
        } else {
          const data = await res.json().catch(() => ({}));
          alert(data.error || "状態の変更に失敗しました");
          onRefresh();
        }
      } catch (err) {
        console.error("ステータス変更エラー:", err);
      }
    },
    [currentProject?.is_archived, issues, currentUser, onOpenReviewModal, onRefresh]
  );

  // バーのドラッグ開始
  const handleBarMouseDown = useCallback(
    (
      e: React.MouseEvent,
      issue: Issue,
      mode: "move" | "resize-start" | "resize-end"
    ) => {
      if (currentProject?.is_archived) return;
      e.stopPropagation();
      e.preventDefault();

      const startStr = issue.start_date || issue.due_date || todayStr;
      const dueStr = issue.due_date || issue.start_date || todayStr;

      setDragState({
        issueId: issue.id,
        mode,
        startX: e.clientX,
        initialStartDate: startStr,
        initialDueDate: dueStr,
        currentStartDate: startStr,
        currentDueDate: dueStr,
      });
    },
    [currentProject?.is_archived, todayStr]
  );

  // マウス移動（ドラッグ中のプレビュー計算）
  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!dragState) return;

      const deltaX = e.clientX - dragState.startX;
      const nextDates = calculateDraggedDates(dragState, deltaX, cellWidth, today);
      if (nextDates) {
        setDragState((prev) => (prev ? { ...prev, ...nextDates } : null));
      }
    },
    [dragState, cellWidth, today]
  );

  // ガントチャートからの期間更新API実行
  const executeDateUpdate = useCallback(
    async (
      issueId: number,
      nextStartDate: string | null,
      nextDueDate: string | null,
      extendParentDueDate = false
    ) => {
      try {
        setIsUpdatingDate(true);
        await fetch(`/api/issues/${issueId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            startDate: nextStartDate,
            dueDate: nextDueDate,
            extendParentDueDate,
            actorId: currentUser?.id || null,
          }),
        });
        onRefresh();
      } catch (err) {
        console.error("ガントチャート期間更新エラー:", err);
      } finally {
        setIsUpdatingDate(false);
      }
    },
    [currentUser, onRefresh]
  );

  // 子課題の期限日が親課題の期限日を超える場合は確認モーダルを出し、そうでなければ即更新
  const requestDateUpdateWithParentCheck = useCallback(
    async (issueId: number, nextStartDate: string | null, nextDueDate: string | null) => {
      const targetIssue = issues.find((i) => i.id === issueId);
      if (targetIssue && targetIssue.parent_id && nextDueDate) {
        const parentIssue = issues.find((i) => i.id === targetIssue.parent_id);
        const parentDueDate = parentIssue?.due_date ?? targetIssue.parent_due_date ?? null;
        if (isExceedingParentDueDate(parentDueDate, nextDueDate)) {
          setPendingDateUpdate({
            issueId,
            startDate: nextStartDate,
            dueDate: nextDueDate,
            warning: {
              parentIssueKey: parentIssue?.issue_key ?? targetIssue.parent_issue_key,
              parentTitle: parentIssue?.title ?? targetIssue.parent_title,
              parentDueDate: parentDueDate!,
              newChildDueDate: nextDueDate,
              childIssueKey: targetIssue.issue_key,
            },
          });
          return;
        }
      }
      await executeDateUpdate(issueId, nextStartDate, nextDueDate, false);
    },
    [issues, executeDateUpdate]
  );

  // マウスアップ（ドラッグ終了時にAPIで日付保存）
  const handleMouseUp = useCallback(async () => {
    if (!dragState) return;

    const {
      issueId,
      currentStartDate,
      currentDueDate,
      initialStartDate,
      initialDueDate,
    } = dragState;
    setDragState(null);

    if (currentStartDate === initialStartDate && currentDueDate === initialDueDate) {
      return;
    }

    await requestDateUpdateWithParentCheck(issueId, currentStartDate, currentDueDate);
  }, [dragState, requestDateUpdateWithParentCheck]);

  useEffect(() => {
    if (dragState) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
      };
    }
  }, [dragState, handleMouseMove, handleMouseUp]);

  // 日付未設定の行でクリックして設定
  const handleSetDefaultDates = useCallback(
    async (issue: Issue) => {
      const targetStr = formatDateString(startDate > today ? startDate : today);
      await requestDateUpdateWithParentCheck(issue.id, targetStr, targetStr);
    },
    [startDate, today, requestDateUpdateWithParentCheck]
  );

  const confirmExtendBoth = useCallback(async () => {
    if (!pendingDateUpdate) return;
    const { issueId, startDate: s, dueDate: d } = pendingDateUpdate;
    setPendingDateUpdate(null);
    await executeDateUpdate(issueId, s, d, true);
  }, [pendingDateUpdate, executeDateUpdate]);

  const confirmChildOnly = useCallback(async () => {
    if (!pendingDateUpdate) return;
    const { issueId, startDate: s, dueDate: d } = pendingDateUpdate;
    setPendingDateUpdate(null);
    await executeDateUpdate(issueId, s, d, false);
  }, [pendingDateUpdate, executeDateUpdate]);

  const cancelPendingDateUpdate = useCallback(() => {
    setPendingDateUpdate(null);
  }, []);

  return {
    dragState,
    pendingDateUpdate,
    isUpdatingDate,
    handleQuickStatusChange,
    handleBarMouseDown,
    handleSetDefaultDates,
    confirmExtendBoth,
    confirmChildOnly,
    cancelPendingDateUpdate,
  };
}
