// 課題一覧のスマホ・モバイル用カードリストビュー
"use client";

import React from "react";
import { ArrowUp, FolderTree, Paperclip, Pin } from "lucide-react";
import { Issue, SystemSettings } from "@/types";
import { TypeBadge } from "@/components/IssueBadge";
import { useUser } from "@/components/UserContext";
import CommentPreviewBadge from "@/components/CommentPreviewBadge";
import RelatedIssuesBadge from "@/components/RelatedIssuesBadge";
import IssueAlertBadge from "@/components/IssueAlertBadge";
import { formatDueDateDisplay } from "@/lib/dateUtils";
import { buildIssueRowMeta, QuickViewMode } from "./issueListUtils";
import IssueListEmptyState from "./IssueListEmptyState";

interface IssueListMobileViewProps {
  isLoading: boolean;
  quickView: QuickViewMode;
  totalDisplayedCount: number;
  paginatedIssues: Issue[];
  issueById: Map<number, Issue>;
  childrenByParentId: Map<number, Issue[]>;
  settings: SystemSettings | null | undefined;
  onSelectIssue: (issue: Issue) => void;
  onTogglePin?: (issueId: number, nextPinned: boolean) => void;
}

export default function IssueListMobileView({
  isLoading,
  quickView,
  totalDisplayedCount,
  paginatedIssues,
  issueById,
  childrenByParentId,
  settings,
  onSelectIssue,
  onTogglePin,
}: IssueListMobileViewProps) {
  const { isMinimalUi } = useUser();

  return (
    <div
      className={`md:hidden divide-y ${
        isMinimalUi ? "divide-[var(--min-border-subtle)]" : "divide-slate-100"
      }`}
    >
      {isLoading ? (
        <div className="py-12 text-center text-slate-400">
          <div className="flex flex-col items-center justify-center gap-2 animate-pulse">
            <div className="w-8 h-8 rounded-full bg-slate-200" />
            <div className="h-4 w-32 bg-slate-200 rounded" />
          </div>
        </div>
      ) : totalDisplayedCount === 0 ? (
        <div className="py-12 text-center text-slate-400">
          <IssueListEmptyState quickView={quickView} />
        </div>
      ) : (
        paginatedIssues.map((issue, index) => {
          const {
            dueInfo,
            isClosed,
            isPinned,
            issueAlert,
            nonOverdueAlert,
            isChild,
            isParent,
            childrenCount,
            hasUnclosedChildren,
            completedChildrenCount,
          } = buildIssueRowMeta(issue, issueById, childrenByParentId, settings);

          const isHighPriorityActive = issue.priority === "high" && !isClosed;

          // 行の背景色（新UIではPC版テーブルと同様にパステル塗り分けを廃止してダーク／ライト背景に統一）
          const rowBgClass = isMinimalUi
            ? isClosed
              ? "bg-transparent opacity-55 hover:bg-[var(--min-surface-subtle)]"
              : "bg-transparent hover:bg-[var(--min-surface-subtle)]"
            : isClosed
            ? "bg-slate-50/60 text-slate-400"
            : issueAlert?.level === "critical"
            ? "bg-rose-50/20"
            : issueAlert?.level === "warning"
            ? "bg-amber-50/20"
            : issueAlert?.level === "caution"
            ? "bg-purple-50/15"
            : isPinned
            ? "bg-amber-50/40"
            : isParent
            ? "bg-indigo-50/30"
            : isChild
            ? "bg-white"
            : "hover:bg-indigo-50/40";

          return (
            <div
              key={`mobile-${issue.id}`}
              className={`p-3 transition-colors ${rowBgClass}`}
            >
              {/* 上段メタ行 */}
              <div className="flex items-center gap-1.5 flex-wrap text-xs mb-1.5">
                {isPinned && (
                  <Pin className="w-3.5 h-3.5 text-amber-500 fill-amber-400 rotate-[-15deg] shrink-0" />
                )}
                <div className="shrink-0">
                  <TypeBadge type={issue.issue_type} showLabel={false} />
                </div>
                <a
                  href={`/issues/${issue.issue_key}`}
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey) {
                      e.preventDefault();
                      onSelectIssue(issue);
                    }
                  }}
                  className={`font-mono font-bold hover:underline cursor-pointer shrink-0 ${
                    isMinimalUi
                      ? isClosed
                        ? "text-[var(--min-text-subtle)]"
                        : "text-[var(--min-text-muted)]"
                      : isClosed
                      ? "text-slate-400"
                      : "text-indigo-600"
                  }`}
                >
                  {issue.issue_key}
                </a>
                {nonOverdueAlert && (
                  <div className="shrink-0">
                    <IssueAlertBadge alert={nonOverdueAlert} size="sm" />
                  </div>
                )}
                {isParent && (
                  <span
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${
                      hasUnclosedChildren
                        ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                        : "bg-slate-100 text-slate-500 border-slate-200"
                    }`}
                    title={`子課題: ${completedChildrenCount}/${childrenCount} 完了`}
                  >
                    <FolderTree className="w-2.5 h-2.5" />
                    <span>
                      子 {completedChildrenCount}/{childrenCount}
                    </span>
                  </span>
                )}
                {issue.priority === "high" && (
                  <span
                    className={
                      isMinimalUi
                        ? isHighPriorityActive
                          ? "inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-500/12 text-[var(--min-danger)] shrink-0"
                          : "inline-flex items-center text-[11px] font-normal text-[var(--min-text-muted)] shrink-0"
                        : isHighPriorityActive
                        ? "inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-600 border border-rose-200 shrink-0"
                        : "inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-normal text-slate-400 shrink-0"
                    }
                    title="優先度: 高"
                  >
                    <ArrowUp className="w-3 h-3 shrink-0" />
                    <span>高</span>
                  </span>
                )}
                {issue.due_date && (
                  <span
                    className={
                      isMinimalUi
                        ? `text-[11px] font-mono tabular-nums shrink-0 ${
                            dueInfo.isOverdue && !isClosed
                              ? "text-[var(--min-danger)] font-medium"
                              : dueInfo.isToday && !isClosed
                              ? "text-[var(--min-warning)] font-medium"
                              : "text-[var(--min-text-muted)]"
                          }`
                        : `text-[10px] px-1.5 py-0.2 rounded font-semibold shrink-0 ${
                            dueInfo.isOverdue && !isClosed
                              ? "bg-rose-100 text-rose-700 font-bold"
                              : dueInfo.isToday && !isClosed
                              ? "bg-amber-100 text-amber-800 font-bold"
                              : "text-slate-500 bg-slate-100"
                          }`
                    }
                  >
                    {dueInfo.isOverdue && !isClosed
                      ? `期限超過 (${formatDueDateDisplay(issue.due_date)})`
                      : dueInfo.isToday && !isClosed
                      ? "本日締切"
                      : `期日: ${formatDueDateDisplay(issue.due_date)}`}
                  </span>
                )}
                {!isClosed && onTogglePin && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onTogglePin(issue.id, !isPinned);
                    }}
                    title={
                      isPinned
                        ? "ピン留め（上部固定）を解除"
                        : "一覧の最上部に固定（通知なし・完了で自動解除）"
                    }
                    aria-label={
                      isPinned
                        ? `${issue.issue_key}のピン留めを解除`
                        : `${issue.issue_key}を上部にピン留め`
                    }
                    aria-pressed={isPinned}
                    className={`ml-auto p-1 rounded-md transition-all cursor-pointer shrink-0 ${
                      isPinned
                        ? "text-amber-500 hover:text-amber-600 hover:bg-amber-100/70"
                        : "text-slate-300 hover:text-amber-500 hover:bg-amber-50"
                    }`}
                  >
                    <Pin
                      className={`w-3.5 h-3.5 transition-transform ${
                        isPinned ? "fill-amber-400 rotate-[-15deg] scale-110" : ""
                      }`}
                    />
                  </button>
                )}
              </div>

              {/* 中段: 件名タイトル */}
              <div className="w-full mb-1.5">
                <button
                  type="button"
                  onClick={() => onSelectIssue(issue)}
                  className={`text-left font-normal text-sm transition-colors cursor-pointer w-full break-words break-all [overflow-wrap:anywhere] leading-snug ${
                    isMinimalUi
                      ? isClosed
                        ? "text-[var(--min-text-muted)] line-through"
                        : "text-[var(--min-text)] hover:opacity-80"
                      : isClosed
                      ? "text-slate-400 line-through"
                      : "text-slate-800 hover:text-indigo-600"
                  }`}
                >
                  {issue.title}
                </button>
              </div>

              {/* 下段: 担当者情報、コメント数バッジ、添付ファイルバッジ */}
              <div
                className={`flex items-center justify-between text-xs pt-0.5 ${
                  isMinimalUi ? "text-[var(--min-text-muted)]" : "text-slate-500"
                }`}
              >
                <span className="truncate">
                  担当:{" "}
                  <strong
                    className={
                      isMinimalUi
                        ? "text-[var(--min-text-secondary)] font-medium"
                        : "text-slate-700 font-medium"
                    }
                  >
                    {issue.assignee_name || "未割当"}
                  </strong>
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {Boolean(issue.comment_count && issue.comment_count > 0) && (
                    <CommentPreviewBadge
                      issueId={issue.id}
                      commentCount={issue.comment_count}
                      latestCommentContent={issue.latest_comment_content}
                      latestCommentCreatedAt={issue.latest_comment_created_at}
                      latestCommentUserName={issue.latest_comment_user_name}
                      latestCommentUserColor={issue.latest_comment_user_color}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onSelectIssue(issue);
                      }}
                      placement={index < 2 ? "bottom" : "top"}
                    />
                  )}
                  {Boolean(issue.related_count && issue.related_count > 0) && (
                    <RelatedIssuesBadge
                      relatedCount={issue.related_count}
                      relatedKeys={issue.related_issue_keys}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onSelectIssue(issue);
                      }}
                      placement={index < 2 ? "bottom" : "top"}
                    />
                  )}
                  {Boolean(issue.attachment_count && issue.attachment_count > 0) && (
                    <span
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200"
                      title={`添付ファイル ${issue.attachment_count}件`}
                    >
                      <Paperclip className="w-3 h-3 text-slate-500" />
                      <span>{issue.attachment_count}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
