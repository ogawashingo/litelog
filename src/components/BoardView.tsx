// Backlog風かんばんボード（Board）コンポーネント
"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import { Search, Archive, SlidersHorizontal } from "lucide-react";
import { Project, Issue, IssueStatus, IssueType, IssuePriority, IssueResolution, RESOLUTION_LABELS, isArchivedProject, canManageIssues } from "@/types";
import { createApiError } from "@/lib/clientError";
import IssueDetailModal from "./IssueDetailModal";
import ReviewRequestModal from "./ReviewRequestModal";
import CompleteIssueModal from "./CompleteIssueModal";
import { useUser } from "./UserContext";
import { notifyNotificationsUpdated, showToast } from "@/lib/clientEvents";
import { calculateAssigneeCounts } from "@/lib/assigneeUtils";
import BoardCard from "./board/BoardCard";
import { BOARD_COLUMNS } from "./board/boardUtils";

interface BoardViewProps {
  currentProject: Project | null;
  issues: Issue[];
  onUpdateStatus: (issueId: number, newStatus: IssueStatus, resolution?: IssueResolution | null) => Promise<void>;
  onRefresh: () => Promise<void>;
  onSelectProjectKey?: (key: string) => void;
}

export default function BoardView({
  currentProject,
  issues,
  onUpdateStatus,
  onRefresh,
}: BoardViewProps) {
  const { users, currentUser, isMinimalUi } = useUser();

  // フィルター用State
  const [searchQuery, setSearchQuery] = useState("");
  const [filterAssignee, setFilterAssignee] = useState<string>("all");
  const [filterType, setFilterType] = useState<IssueType | "all">("all");
  const [filterPriority, setFilterPriority] = useState<IssuePriority | "all">("all");
  const [isMinimalFilterOpen, setIsMinimalFilterOpen] = useState(false);
  const minimalFilterRef = useRef<HTMLDivElement>(null);

  // 新UI用フィルターポップオーバーの外クリック・Escapeで閉じる
  useEffect(() => {
    if (!isMinimalFilterOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (minimalFilterRef.current && !minimalFilterRef.current.contains(e.target as Node)) {
        setIsMinimalFilterOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMinimalFilterOpen(false);
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMinimalFilterOpen]);

  // 全課題における親・子の関連マップを事前構築
  const { parentMap, childrenMap } = useMemo(() => {
    const pMap = new Map<number, Issue>();
    const cMap = new Map<number, Issue[]>();
    issues.forEach((issue) => {
      pMap.set(issue.id, issue);
      if (issue.parent_id) {
        const list = cMap.get(issue.parent_id) || [];
        list.push(issue);
        cMap.set(issue.parent_id, list);
      }
    });
    return { parentMap: pMap, childrenMap: cMap };
  }, [issues]);

  // ドラッグ＆ドロップ用State
  const [draggingIssueId, setDraggingIssueId] = useState<number | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<IssueStatus | null>(null);
  // ピン留め更新中の課題ID（連打防止）
  const [pinningIssueId, setPinningIssueId] = useState<number | null>(null);

  // 課題の個人別ピン留めトグル
  const handleTogglePin = async (e: React.MouseEvent, issue: Issue) => {
    e.stopPropagation();
    if (!currentUser || issue.status === "closed" || pinningIssueId !== null) return;
    const nextPinned = !Boolean(issue.is_pinned);
    try {
      setPinningIssueId(issue.id);
      const res = await fetch(`/api/issues/${issue.id}/pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_pinned: nextPinned }),
      });
      if (!res.ok) {
        throw await createApiError(res, "ピン留めの更新に失敗しました");
      }
      await onRefresh();
    } catch (err) {
      console.error("ピン留め更新エラー:", err);
      showToast({
        message: "ピン留めの更新に失敗しました",
        type: "error",
      });
    } finally {
      setPinningIssueId(null);
    }
  };

  // モーダル用State
  const [detailIssue, setDetailIssue] = useState<Issue | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [reviewTargetIssue, setReviewTargetIssue] = useState<Issue | null>(null);
  const [completeTargetIssue, setCompleteTargetIssue] = useState<Issue | null>(null);

  // ツールバー高さを測定し、レーンヘッダーのsticky topやカード一覧のmax-hを動的調整
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarHeight, setToolbarHeight] = useState(115);

  useEffect(() => {
    const updateHeight = () => {
      if (toolbarRef.current) {
        setToolbarHeight(toolbarRef.current.offsetHeight);
      }
    };
    updateHeight();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && toolbarRef.current) {
      ro = new ResizeObserver(updateHeight);
      ro.observe(toolbarRef.current);
    }
    window.addEventListener("resize", updateHeight);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("resize", updateHeight);
    };
  }, []);

  // 課題のドラッグ開始
  const handleDragStart = (e: React.DragEvent, issueId: number) => {
    e.dataTransfer.setData("text/plain", String(issueId));
    e.dataTransfer.effectAllowed = "move";
    setDraggingIssueId(issueId);
  };

  // ドラッグ終了
  const handleDragEnd = () => {
    setDraggingIssueId(null);
    setDragOverColumn(null);
  };

  // レーン上のドラッグ中
  const handleDragOver = (e: React.DragEvent, status: IssueStatus) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverColumn !== status) {
      setDragOverColumn(status);
    }
  };

  // レーンからドラッグが外れた
  const handleDragLeave = (e: React.DragEvent, status: IssueStatus) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    if (dragOverColumn === status) {
      setDragOverColumn(null);
    }
  };

  // ドロップ時のステータス更新
  const handleDrop = async (e: React.DragEvent, newStatus: IssueStatus) => {
    e.preventDefault();
    setDragOverColumn(null);
    if (isArchived) return;
    const issueIdStr = e.dataTransfer.getData("text/plain");
    const issueId = Number(issueIdStr) || draggingIssueId;

    if (!issueId) return;

    const targetIssue = issues.find((i) => i.id === issueId);
    if (!targetIssue || targetIssue.status === newStatus) {
      setDraggingIssueId(null);
      return;
    }

    // 完了レーンへ移動できるのは起票者・PMO・または管理者のみ（セルフ完了・クローズ防止）
    if (newStatus === "closed") {
      const canClose = Boolean(
        canManageIssues(currentUser) ||
        (targetIssue.created_by && currentUser?.id === targetIssue.created_by)
      );
      if (!canClose) {
        alert("課題を完了にできるのは、課題の作成者・PMO・または管理者のみです。\n作業が完了した場合は「処理済み」へ移動してレビューを依頼してください。");
        setDraggingIssueId(null);
        return;
      }

      // 未完了の子課題が存在する場合、親課題を完了レーンへ移動できないように制御
      const unclosedChildren = issues.filter(
        (i) => i.parent_id === issueId && i.status !== "closed"
      );
      if (unclosedChildren.length > 0) {
        alert(`未完了の子課題が ${unclosedChildren.length} 件存在するため、親課題を完了にすることはできません。`);
        setDraggingIssueId(null);
        return;
      }
    }

    // 処理済みレーンへの移動時は、こっそり処理済み放置を防ぐためレビュー依頼モーダルを起動（管理者AdminおよびPMOはスキップして即時更新）
    if (newStatus === "resolved" && !canManageIssues(currentUser)) {
      setReviewTargetIssue(targetIssue);
      setDraggingIssueId(null);
      return;
    }

    // 完了レーンへの移動時は、完了理由選択モーダルを起動
    if (newStatus === "closed") {
      setCompleteTargetIssue(targetIssue);
      setDraggingIssueId(null);
      return;
    }

    setDraggingIssueId(null);
    await onUpdateStatus(issueId, newStatus);
  };

  // レビュー・確認依頼モーダル経由での処理済みステータス更新
  const handleReviewRequestSubmit = async (data: {
    reviewerId: number;
    changeAssignee: boolean;
    comment: string;
  }) => {
    if (!reviewTargetIssue) return;
    const res = await fetch(`/api/issues/${reviewTargetIssue.id}/comments`, {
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
    setReviewTargetIssue(null);
    await onRefresh();
    notifyNotificationsUpdated();
  };



  // 担当者フィルター選択肢用の件数集計
  const assigneeCounts = useMemo(() => {
    return calculateAssigneeCounts(issues, currentUser?.id);
  }, [issues, currentUser?.id]);

  // フィルター後の課題一覧
  const filteredIssues = useMemo(() => {
    return issues.filter((issue) => {
      // 担当者フィルター
      if (filterAssignee === "me") {
        if (!currentUser || issue.assignee_id !== currentUser.id) return false;
      } else if (filterAssignee === "unassigned") {
        if (issue.assignee_id !== null && issue.assignee_id !== undefined) return false;
      } else if (filterAssignee !== "all") {
        if (issue.assignee_id !== Number(filterAssignee)) return false;
      }

      // 種別フィルター
      if (filterType !== "all" && issue.issue_type !== filterType) return false;

      // 優先度フィルター
      if (filterPriority !== "all" && issue.priority !== filterPriority) return false;

      // キーワード検索（課題キー、件名、説明文、担当者名）
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const inKey = issue.issue_key.toLowerCase().includes(query);
        const inTitle = issue.title.toLowerCase().includes(query);
        const inDesc = (issue.description || "").toLowerCase().includes(query);
        const inAssignee = (issue.assignee_name || "").toLowerCase().includes(query);
        if (!inKey && !inTitle && !inDesc && !inAssignee) return false;
      }

      return true;
    });
  }, [
    issues,
    filterAssignee,
    currentUser,
    filterType,
    filterPriority,
    searchQuery,
  ]);

  // レーン列ごとに個人ピン留めを最優先で上部にまとめ、各グループ内で親子関係を考慮して並べ替えた課題マップ
  const columnIssuesMap = useMemo(() => {
    // 同一グループ内で親課題の直下に同グループ内の子課題を連番順で並べるヘルパー
    const buildOrderedGroup = (group: Issue[]): Issue[] => {
      const groupIdSet = new Set(group.map((i) => i.id));
      const result: Issue[] = [];
      const addedSet = new Set<number>();

      group.forEach((item) => {
        if (addedSet.has(item.id)) return;
        // 親課題、または親がこのグループに不在の課題を先に追加
        if (!item.parent_id || !groupIdSet.has(item.parent_id)) {
          result.push(item);
          addedSet.add(item.id);
          // 同じグループにある子課題を親の直下に連番順で配置
          const children = (childrenMap.get(item.id) || []).filter((c) => groupIdSet.has(c.id));
          children.sort((a, b) => a.issue_number - b.issue_number);
          children.forEach((c) => {
            if (!addedSet.has(c.id)) {
              result.push(c);
              addedSet.add(c.id);
            }
          });
        }
      });

      // 残りの課題（親子が複雑な場合等のフォールバック）を追加
      group.forEach((item) => {
        if (!addedSet.has(item.id)) {
          result.push(item);
          addedSet.add(item.id);
        }
      });

      return result;
    };

    const map = new Map<IssueStatus, Issue[]>();
    BOARD_COLUMNS.forEach((col) => {
      const rawList = filteredIssues.filter((i) => i.status === col.status);
      if (col.status === "closed") {
        map.set(col.status, buildOrderedGroup(rawList));
      } else {
        // 未完了列では、ピン留め済み課題を必ず最上部にまとめ、未ピンの子課題が割り込まないように分離して整列
        const pinnedGroup = rawList.filter((i) => Boolean(i.is_pinned));
        const normalGroup = rawList.filter((i) => !Boolean(i.is_pinned));
        map.set(col.status, [...buildOrderedGroup(pinnedGroup), ...buildOrderedGroup(normalGroup)]);
      }
    });
    return map;
  }, [filteredIssues, childrenMap]);

  const isArchived = isArchivedProject(currentProject);

  return (
    <div className="space-y-3">
      {/* アーカイブ済みプロジェクトのリードオンリー注意バナー */}
      {isArchived && (
        <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-2.5 rounded-xl shadow-xs flex items-center gap-2 text-xs font-semibold animate-in fade-in duration-150">
          <Archive className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            このプロジェクトは<strong>アーカイブ</strong>されています。読み取り専用のため、カードの移動や課題の追加は行えません。
          </span>
        </div>
      )}

      {/* ボードヘッダー / フィルターツールバー（新UIでは枠・影なしのフラットヘッダー） */}
      <div
        ref={toolbarRef}
        className={
          isMinimalUi
            ? "md:sticky md:top-[var(--app-header-height,0px)] z-20 bg-[var(--min-bg)] border-b border-[var(--min-border)] px-0 pt-0 pb-3"
            : "md:sticky md:top-[var(--app-header-height,56px)] z-20 bg-white/95 backdrop-blur-md rounded-xl shadow-sm border border-indigo-100/80 p-3 sm:p-4 transition-shadow"
        }
      >
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* 左側: プロジェクト情報 */}
          <div className="flex items-center gap-2.5 min-w-0">
            {!isMinimalUi && (
              <div
                className="w-3.5 h-6 rounded-sm shrink-0"
                style={{ backgroundColor: currentProject?.color || "#4f46e5" }}
              />
            )}
            <h2
              className={
                isMinimalUi
                  ? "text-[22px] font-semibold tracking-tight leading-tight text-[var(--min-text)] flex items-baseline gap-2.5 min-w-0"
                  : "text-lg sm:text-xl font-bold text-slate-800 flex items-center gap-2 min-w-0"
              }
            >
              <span className="truncate">{currentProject ? currentProject.name : "すべてのプロジェクト"}</span>
              {currentProject && (
                <span
                  className={
                    isMinimalUi
                      ? "font-mono text-[13px] font-normal text-[var(--min-text-subtle)] tabular-nums shrink-0"
                      : "text-xs sm:text-sm font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200 shrink-0"
                  }
                >
                  {currentProject.key}
                </span>
              )}
              {isArchived && (
                <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded bg-slate-200 text-slate-700 shrink-0">
                  {!isMinimalUi && <Archive className="w-3 h-3" />}
                  <span>アーカイブ</span>
                </span>
              )}
            </h2>
          </div>

          {/* 右側: 検索・フィルターツールバー（新UI時は詳細フィルターを「絞り込み」1つに格納） */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* 検索入力 */}
            <div className="relative min-w-[130px] flex-1 sm:flex-none sm:w-40 lg:w-44 xl:w-48">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="課題を検索..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={
                  isMinimalUi
                    ? "w-full text-[13px] pl-8 pr-3 py-1 border border-[var(--min-border)] rounded bg-[var(--min-surface-subtle)] text-[var(--min-text)] placeholder:text-[var(--min-text-subtle)] focus:outline-hidden focus:border-[var(--min-text-muted)]"
                    : "w-full text-sm pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                }
              />
            </div>

            {isMinimalUi ? (
              <div className="relative" ref={minimalFilterRef}>
                {(() => {
                  const activeCount =
                    (filterAssignee !== "all" ? 1 : 0) +
                    (filterType !== "all" ? 1 : 0) +
                    (filterPriority !== "all" ? 1 : 0);
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setIsMinimalFilterOpen((v) => !v)}
                        aria-expanded={isMinimalFilterOpen}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[13px] transition-colors cursor-pointer ${
                          isMinimalFilterOpen || activeCount > 0
                            ? "bg-[var(--min-surface-hover)] text-[var(--min-text)] font-medium"
                            : "text-[var(--min-text-secondary)] hover:bg-[var(--min-surface-hover)]"
                        }`}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>絞り込み</span>
                        {activeCount > 0 && (
                          <span className="text-[11px] px-1.5 rounded bg-[var(--min-accent)] text-[var(--min-accent-fg)] tabular-nums">
                            {activeCount}
                          </span>
                        )}
                      </button>

                      {isMinimalFilterOpen && (
                        <>
                          {/* スマホ幅用：背景タップで閉じるオーバーレイ */}
                          <div
                            className="fixed inset-0 z-40 bg-black/25 sm:hidden"
                            onClick={() => setIsMinimalFilterOpen(false)}
                            aria-hidden="true"
                          />
                          <div className="fixed inset-x-3 top-16 z-50 w-auto max-h-[calc(100dvh-5rem)] overflow-y-auto sm:absolute sm:inset-x-auto sm:right-0 sm:top-9 sm:z-30 sm:w-72 sm:max-h-[80vh] rounded-lg sm:rounded bg-[var(--min-surface)] border border-[var(--min-border)] shadow-xl sm:shadow-lg p-3.5 space-y-3 text-xs text-[var(--min-text)]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium">ボード絞り込み</span>
                              <div className="flex items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFilterAssignee("all");
                                    setFilterType("all");
                                    setFilterPriority("all");
                                  }}
                                  className="text-[11px] text-[var(--min-text-muted)] hover:text-[var(--min-text)] cursor-pointer"
                                >
                                  リセット
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setIsMinimalFilterOpen(false)}
                                  className="sm:hidden text-[11px] font-medium text-[var(--min-text-muted)] hover:text-[var(--min-text)] cursor-pointer"
                                >
                                  閉じる
                                </button>
                              </div>
                            </div>
                          <div className="space-y-2">
                            <label className="block space-y-1">
                              <span className="text-[11px] text-[var(--min-text-muted)]">担当者</span>
                              <select
                                value={filterAssignee}
                                onChange={(e) => setFilterAssignee(e.target.value)}
                                className="w-full px-2 py-1.5 rounded border border-[var(--min-border)] bg-[var(--min-surface-subtle)] text-xs text-[var(--min-text)]"
                              >
                                <option value="all">すべて ({assigneeCounts.totalCount})</option>
                                {currentUser && (
                                  <option value="me">自分 ({assigneeCounts.myCount})</option>
                                )}
                                <option value="unassigned">
                                  未割当 ({assigneeCounts.unassignedCount})
                                </option>
                                {users.map((u) => (
                                  <option key={u.id} value={String(u.id)}>
                                    {u.name} ({assigneeCounts.userCountMap[u.id] || 0})
                                  </option>
                                ))}
                              </select>
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                              <label className="space-y-1">
                                <span className="text-[11px] text-[var(--min-text-muted)]">種別</span>
                                <select
                                  value={filterType}
                                  onChange={(e) => setFilterType(e.target.value as IssueType | "all")}
                                  className="w-full px-2 py-1.5 rounded border border-[var(--min-border)] bg-[var(--min-surface-subtle)] text-xs text-[var(--min-text)]"
                                >
                                  <option value="all">すべて</option>
                                  <option value="task">タスク</option>
                                  <option value="bug">バグ</option>
                                  <option value="request">要望</option>
                                  <option value="other">その他</option>
                                </select>
                              </label>
                              <label className="space-y-1">
                                <span className="text-[11px] text-[var(--min-text-muted)]">優先度</span>
                                <select
                                  value={filterPriority}
                                  onChange={(e) =>
                                    setFilterPriority(e.target.value as IssuePriority | "all")
                                  }
                                  className="w-full px-2 py-1.5 rounded border border-[var(--min-border)] bg-[var(--min-surface-subtle)] text-xs text-[var(--min-text)]"
                                >
                                  <option value="all">すべて</option>
                                  <option value="high">高</option>
                                  <option value="medium">中</option>
                                  <option value="low">低</option>
                                </select>
                              </label>
                            </div>
                          </div>
                        </div>
                        </>
                      )}
                    </>
                  );
                })()}
              </div>
            ) : (
              <>
                {/* 担当者フィルター */}
                <select
                  value={filterAssignee}
                  onChange={(e) => setFilterAssignee(e.target.value)}
                  className="text-sm bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="all">担当者: すべて ({assigneeCounts.totalCount}件)</option>
                  {currentUser && (
                    <option value="me">
                      担当者: 自分 ({currentUser.name}) ({assigneeCounts.myCount}件)
                    </option>
                  )}
                  <option value="unassigned">
                    担当者: 未割当 ({assigneeCounts.unassignedCount}件)
                  </option>
                  {users.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      担当者: {u.name} ({assigneeCounts.userCountMap[u.id] || 0}件)
                    </option>
                  ))}
                </select>

                {/* 種別フィルター */}
                <select
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value as IssueType | "all")}
                  className="text-sm bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="all">種別: すべて</option>
                  <option value="task">タスク</option>
                  <option value="bug">バグ</option>
                  <option value="request">要望</option>
                  <option value="other">その他</option>
                </select>

                {/* 優先度フィルター */}
                <select
                  value={filterPriority}
                  onChange={(e) => setFilterPriority(e.target.value as IssuePriority | "all")}
                  className="text-sm bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="all">優先度: すべて</option>
                  <option value="high">高</option>
                  <option value="medium">中</option>
                  <option value="low">低</option>
                </select>
              </>
            )}
          </div>
        </div>
      </div>

      {/* かんばんボード 4カラムレーン */}
      <div
        className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start"
        style={
          {
            "--board-lane-header-top": `calc(var(--app-header-height, 56px) + ${toolbarHeight + 12}px)`,
            "--board-lane-list-max-h": `calc(100vh - var(--app-header-height, 56px) - ${toolbarHeight + 90}px)`,
          } as React.CSSProperties
        }
      >
        {BOARD_COLUMNS.map((col) => {
          const columnIssues = columnIssuesMap.get(col.status) || [];
          const isOver = dragOverColumn === col.status;
          const minimalDotColor: Record<IssueStatus, string> = {
            open: "bg-[#C84B31]",
            in_progress: "bg-[#D97706]",
            resolved: "bg-[#2E7D5B]",
            closed: "bg-[#A8A29E]",
          };

          return (
            <div
              key={col.status}
              onDragOver={(e) => handleDragOver(e, col.status)}
              onDragLeave={(e) => handleDragLeave(e, col.status)}
              onDrop={(e) => handleDrop(e, col.status)}
              className={
                isMinimalUi
                  ? `flex flex-col bg-[var(--min-surface-subtle)] rounded-md border border-[var(--min-border-subtle)] md:min-h-[300px] transition-colors duration-150 ${
                      isOver ? "border-[var(--min-text-muted)] bg-[var(--min-surface-hover)]" : ""
                    }`
                  : `flex flex-col bg-slate-50/90 rounded-xl border-t-4 border border-indigo-100/80 md:min-h-[300px] transition-all duration-150 ${
                      col.headerBorder
                    } ${isOver ? "bg-indigo-50/70 ring-2 ring-indigo-500 border-indigo-400" : ""}`
              }
            >
              {/* レーンヘッダー */}
              <div
                className={
                  isMinimalUi
                    ? "flex items-center justify-between px-3 py-2.5 border-b border-[var(--min-border-subtle)] bg-[var(--min-surface-subtle)] rounded-t-md md:sticky md:top-[var(--board-lane-header-top)] md:z-10"
                    : "flex items-center justify-between p-3 border-b border-slate-200/80 bg-white rounded-t-lg md:sticky md:top-[var(--board-lane-header-top)] md:z-10 shadow-2xs"
                }
              >
                <div className="flex items-center gap-2">
                  {isMinimalUi && (
                    <span className={`w-2 h-2 rounded-full shrink-0 ${minimalDotColor[col.status]}`} />
                  )}
                  <span
                    className={
                      isMinimalUi
                        ? "font-medium text-[13px] text-[var(--min-text)]"
                        : "font-bold text-base text-slate-800"
                    }
                  >
                    {col.title}
                  </span>
                  <span
                    className={
                      isMinimalUi
                        ? "text-xs text-[var(--min-text-subtle)] tabular-nums"
                        : `text-xs font-bold px-2.5 py-0.5 rounded-full ${col.badgeBg} ${col.badgeText}`
                    }
                  >
                    {columnIssues.length}
                  </span>
                </div>
              </div>

              {/* カード一覧 */}
              <div className="p-2 space-y-2 flex-1 md:overflow-y-auto md:overscroll-y-contain md:max-h-[var(--board-lane-list-max-h)]">
                {columnIssues.length === 0 ? (
                  <div
                    className={
                      isMinimalUi
                        ? `h-24 border border-dashed rounded-md flex flex-col items-center justify-center p-3 text-center transition-colors ${
                            isOver
                              ? "border-[var(--min-text-muted)] text-[var(--min-text)]"
                              : "border-[var(--min-border)] text-[var(--min-text-subtle)]"
                          }`
                        : `h-28 border-2 border-dashed rounded-xl flex flex-col items-center justify-center p-3 text-center transition-colors ${
                            isOver
                              ? "border-indigo-400 bg-indigo-100/30 text-indigo-700"
                              : "border-slate-300 text-slate-400"
                          }`
                    }
                  >
                    <p className="text-sm">
                      {isOver ? "ここにドロップして移動" : "課題はありません"}
                    </p>
                  </div>
                ) : (
                  columnIssues.map((issue) => (
                    <BoardCard
                      key={issue.id}
                      issue={issue}
                      allIssues={issues}
                      parentMap={parentMap}
                      childrenMap={childrenMap}
                      currentUser={currentUser}
                      isArchived={isArchived}
                      isDragging={draggingIssueId === issue.id}
                      pinningIssueId={pinningIssueId}
                      onDragStart={handleDragStart}
                      onDragEnd={handleDragEnd}
                      onSelectIssue={(target) => {
                        setDetailIssue(target);
                        setIsDetailOpen(true);
                      }}
                      onTogglePin={handleTogglePin}
                    />
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 課題詳細・編集モーダル */}
      <IssueDetailModal
        isOpen={isDetailOpen}
        issue={detailIssue}
        onClose={() => {
          setIsDetailOpen(false);
          setDetailIssue(null);
        }}
        onUpdated={async () => {
          // モーダルを閉じずにボードの最新状態および詳細課題を同期更新
          await onRefresh();
          if (detailIssue) {
            try {
              const res = await fetch(`/api/issues/${detailIssue.id}`);
              if (res.ok) {
                const data = await res.json();
                if (data.issue) setDetailIssue(data.issue);
              }
            } catch (err) {
              console.error(err);
            }
          }
        }}
        onDeleted={async () => {
          await onRefresh();
          setIsDetailOpen(false);
          setDetailIssue(null);
        }}
        onSelectIssue={(issue) => setDetailIssue(issue)}
      />

      {/* レビュー・確認依頼モーダル（処理済みへのドロップ時ガード） */}
      {reviewTargetIssue && (
        <ReviewRequestModal
          isOpen={reviewTargetIssue !== null}
          issueKey={reviewTargetIssue.issue_key}
          issueTitle={reviewTargetIssue.title}
          reporterId={reviewTargetIssue.created_by}
          currentAssigneeId={reviewTargetIssue.assignee_id}
          users={users}
          currentUserId={currentUser?.id}
          onClose={() => setReviewTargetIssue(null)}
          onSubmit={handleReviewRequestSubmit}
        />
      )}

      {/* 課題完了時の完了理由選択モーダル（完了へのドロップ時） */}
      {completeTargetIssue && (
        <CompleteIssueModal
          isOpen={completeTargetIssue !== null}
          issueKey={completeTargetIssue.issue_key}
          issueTitle={completeTargetIssue.title}
          onClose={() => setCompleteTargetIssue(null)}
          onConfirm={async (resolution) => {
            const target = completeTargetIssue;
            const previousStatus = target.status;
            const previousResolution = target.resolution ?? null;
            setCompleteTargetIssue(null);
            await onUpdateStatus(target.id, "closed", resolution);

            const resolutionLabel = resolution ? RESOLUTION_LABELS[resolution] || resolution : "理由なし";
            showToast({
              message: `${target.issue_key} を完了にしました（${resolutionLabel}）`,
              type: "success",
              action: {
                label: "元に戻す",
                onClick: async () => {
                  await onUpdateStatus(target.id, previousStatus, previousResolution);
                  showToast({
                    message: `${target.issue_key} の完了を取り消しました`,
                    type: "info",
                  });
                },
              },
            });
          }}
        />
      )}
    </div>
  );
}
