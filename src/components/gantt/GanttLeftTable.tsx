// ガントチャート左ペイン（課題一覧テーブル・ツリー展開・キー表示・状態変更）
"use client";

import React from "react";
import { ChevronRight, ChevronDown, CornerDownRight } from "lucide-react";
import { Issue, IssueStatus } from "@/types";
import { getUserInitials } from "@/lib/userUtils";
import { useUser } from "@/components/UserContext";
import { DisplayRow, ROW_HEIGHT } from "./ganttUtils";

interface GanttLeftTableProps {
  leftPaneWidth: number;
  leftTableScrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  displayRows: DisplayRow[];
  hoveredIssueId: number | null;
  onHoverIssue: (id: number | null) => void;
  collapsedParentIds: Set<number>;
  onToggleParentCollapse: (parentId: number) => void;
  withParentRelation: boolean;
  onOpenDetail: (issue: Issue) => void;
  onQuickStatusChange: (issueId: number, newStatus: IssueStatus) => void;
}

export default function GanttLeftTable({
  leftPaneWidth,
  leftTableScrollRef,
  onScroll,
  displayRows,
  hoveredIssueId,
  onHoverIssue,
  collapsedParentIds,
  onToggleParentCollapse,
  withParentRelation,
  onOpenDetail,
  onQuickStatusChange,
}: GanttLeftTableProps) {
  const { isMinimalUi } = useUser();
  const minimalStatusDotColor: Record<IssueStatus, string> = {
    open: "bg-[#C84B31]",
    in_progress: "bg-[#D97706]",
    resolved: "bg-[#2E7D5B]",
    closed: "bg-[#A8A29E]",
  };

  return (
    <div
      style={{ width: `min(${leftPaneWidth}px, 55%)` }}
      className={`shrink-0 flex flex-col select-none ${
        isMinimalUi ? "bg-[var(--min-surface)]" : "bg-white"
      }`}
    >
      {/* テーブルヘッダー（高さ: 52px = 右側の2段ヘッダーと正確に一致） */}
      <div
        className={
          isMinimalUi
            ? "h-[52px] bg-[var(--min-surface-subtle)] border-b border-[var(--min-border)] flex items-center px-2 text-xs font-medium text-[var(--min-text-subtle)]"
            : "h-[52px] bg-gray-50 border-b border-gray-200 flex items-center px-2 text-xs font-bold text-gray-600"
        }
      >
        <div className="w-[82px] shrink-0 pr-1.5 text-center">キー</div>
        <div className="flex-1 min-w-0 pr-1.5">件名</div>
        <div className="w-[32px] shrink-0 text-center">担当</div>
        <div className="w-[64px] shrink-0 text-center">状態</div>
      </div>

      {/* 課題一覧ボディ（タイムラインと連動して縦スクロール・ビューポート追従でフッターレス画面を最大活用） */}
      <div
        ref={leftTableScrollRef}
        onScroll={onScroll}
        className="overflow-y-auto overflow-x-hidden overscroll-contain max-h-[calc(100vh-var(--app-header-height,56px)-230px)] min-h-[300px] divide-y divide-gray-100"
      >
        {displayRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-400">
            表示する課題がありません
          </div>
        ) : (
          displayRows.map((row) => {
            const { issue, depth, hasChildren, childrenIssues } = row;
            const isHovered = hoveredIssueId === issue.id;
            const isClosed = issue.status === "closed";
            const isCollapsed = collapsedParentIds.has(issue.id);
            const unclosedChildren = childrenIssues.filter((c) => c.status !== "closed");
            const hasUnclosedChildren = unclosedChildren.length > 0;

            return (
              <div
                key={issue.id}
                onMouseEnter={() => onHoverIssue(issue.id)}
                onMouseLeave={() => onHoverIssue(null)}
                style={{ height: `${ROW_HEIGHT}px` }}
                className={
                  isMinimalUi
                    ? `group flex items-center px-2 text-sm transition-colors ${
                        isHovered ? "bg-[var(--min-surface-hover)]" : "hover:bg-[var(--min-surface-subtle)]"
                      }`
                    : `group flex items-center px-2 text-sm transition-colors ${
                        hasChildren ? "bg-slate-50/70 font-semibold" : ""
                      } ${isHovered ? "bg-indigo-50/70" : "hover:bg-slate-50/80"}`
                }
              >
                {/* 課題キー（新UIでは枠・背景を廃した等幅テキスト） */}
                <div className="w-[82px] shrink-0 pr-1.5 flex items-center">
                  <a
                    href={`/issues/${issue.issue_key}`}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey) {
                        e.preventDefault();
                        onOpenDetail(issue);
                      }
                    }}
                    title={issue.issue_key}
                    className={
                      isMinimalUi
                        ? `w-full text-left px-1 py-0.5 text-[11px] leading-tight font-mono truncate cursor-pointer transition-colors ${
                            isClosed
                              ? "text-[var(--min-text-subtle)]"
                              : "text-[var(--min-text-muted)] hover:text-[var(--min-text)] hover:underline"
                          }`
                        : `w-full text-center px-1 py-0.5 rounded-md border text-[11px] leading-tight font-mono font-semibold truncate cursor-pointer transition-colors ${
                            isClosed
                              ? "bg-slate-100/70 text-slate-400 border-slate-200/70 hover:text-slate-600 hover:bg-slate-100"
                              : "bg-slate-50/90 text-indigo-600 border-slate-200/80 hover:bg-indigo-50 hover:text-indigo-800 hover:border-indigo-200"
                          }`
                    }
                  >
                    {issue.issue_key}
                  </a>
                </div>

                {/* 件名（種別アイコンを省略し件名の表示幅を最大化・最大2行表示） */}
                <div className="flex-1 min-w-0 pr-1 flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1 min-w-0 flex-1">
                    {/* 親子ツリー表示時のインデント・矢印・折りたたみトグル（単独課題には余白を入れずヘッダー「件名」と左端を揃える） */}
                    {withParentRelation && (
                      <>
                        {depth > 0 ? (
                          <div className="flex items-center shrink-0 pl-1">
                            <CornerDownRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          </div>
                        ) : hasChildren ? (
                          <button
                            onClick={() => onToggleParentCollapse(issue.id)}
                            className="w-4 h-4 flex items-center justify-center rounded hover:bg-slate-200 text-slate-500 transition-colors cursor-pointer shrink-0"
                            title={isCollapsed ? "子課題を展開" : "子課題を折りたたむ"}
                          >
                            {isCollapsed ? (
                              <ChevronRight className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        ) : null}
                      </>
                    )}

                    {/* 課題名（最大2行表示で長い件名も視認可能・クリックで詳細モーダル） */}
                    <button
                      onClick={() => onOpenDetail(issue)}
                      className={`text-left flex-1 min-w-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-indigo-500 focus-visible:outline-offset-1 rounded-xs ${
                        isClosed
                          ? "line-through text-slate-400"
                          : hasChildren
                          ? "font-bold text-slate-900 hover:text-indigo-700"
                          : "font-medium text-slate-800 hover:text-indigo-700"
                      }`}
                      title={`[${issue.issue_key}] ${issue.title}`}
                    >
                      <span className="line-clamp-2 break-words text-[13px] leading-[1.35]">
                        {issue.title}
                      </span>
                    </button>
                  </div>

                  {/* 親課題の場合、子課題件数を表示 */}
                  {withParentRelation && depth === 0 && hasChildren && (
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={
                          isMinimalUi
                            ? "text-[11px] text-[var(--min-text-subtle)] tabular-nums"
                            : "text-[11px] bg-indigo-100 text-indigo-800 px-1.5 py-0.2 rounded-full font-bold"
                        }
                      >
                        {childrenIssues.length}
                      </span>
                    </div>
                  )}
                </div>

                {/* 担当者アバター */}
                {/* 担当者（新UIでは丸背景を外し、控えめなテキスト表示） */}
                <div className="w-[32px] shrink-0 flex items-center justify-center">
                  {isMinimalUi ? (
                    <span
                      className="text-[11px] text-[var(--min-text-muted)] truncate"
                      title={
                        issue.assignee_name ? `担当: ${issue.assignee_name}` : "担当: 未割当"
                      }
                    >
                      {issue.assignee_name ? getUserInitials(issue.assignee_name) : "—"}
                    </span>
                  ) : (
                    <div
                      style={{
                        backgroundColor: issue.assignee_id
                          ? issue.assignee_color || "#4f46e5"
                          : "#cbd5e1",
                      }}
                      className="w-5.5 h-5.5 rounded-full text-white flex items-center justify-center text-[10px] font-bold"
                      title={
                        issue.assignee_name ? `担当: ${issue.assignee_name}` : "担当: 未割当"
                      }
                    >
                      {getUserInitials(issue.assignee_name)}
                    </div>
                  )}
                </div>

                {/* 状態変更セレクター（新UIでは極小ドット＋枠なしフラットセレクト） */}
                <div className="w-[70px] shrink-0 text-center">
                  <div className="relative flex items-center w-full">
                    {isMinimalUi && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full left-1 absolute shrink-0 pointer-events-none ${minimalStatusDotColor[issue.status]}`}
                      />
                    )}
                    <select
                      value={issue.status}
                      onChange={(e) =>
                        onQuickStatusChange(issue.id, e.target.value as IssueStatus)
                      }
                      className={
                        isMinimalUi
                          ? "appearance-none w-full text-[11px] font-medium bg-transparent border border-transparent hover:bg-[var(--min-surface-hover)] rounded pl-3.5 pr-1 py-0.5 text-[var(--min-text)] focus:outline-hidden cursor-pointer"
                          : "w-full text-xs font-semibold bg-white border border-slate-300 rounded px-0.5 py-0.5 text-slate-700 focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                      }
                      title={
                        hasUnclosedChildren
                          ? `未完了の子課題が ${unclosedChildren.length} 件あるため完了にできません`
                          : undefined
                      }
                    >
                      <option value="open">未対応</option>
                      <option value="in_progress">処理中</option>
                      <option value="resolved">処理済み</option>
                      <option value="closed" disabled={hasUnclosedChildren}>
                        完了{hasUnclosedChildren ? " (不可)" : ""}
                      </option>
                    </select>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
