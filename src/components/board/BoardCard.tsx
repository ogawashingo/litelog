// かんばんボードの単一課題カードコンポーネント
"use client";

import React, { useState, useRef } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Clock,
  CornerDownRight,
  FolderTree,
  Paperclip,
  Pin,
} from "lucide-react";
import { Issue, User } from "@/types";
import { PriorityBadge, ResolutionBadge, TypeBadge } from "@/components/IssueBadge";
import { useUser } from "@/components/UserContext";
import CommentPreviewBadge from "@/components/CommentPreviewBadge";
import RelatedIssuesBadge from "@/components/RelatedIssuesBadge";
import { getUserInitials } from "@/lib/userUtils";
import { getBoardDueInfo } from "./boardUtils";

interface BoardCardProps {
  issue: Issue;
  allIssues: Issue[];
  parentMap: Map<number, Issue>;
  childrenMap: Map<number, Issue[]>;
  currentUser: User | null;
  isArchived: boolean;
  isDragging: boolean;
  pinningIssueId: number | null;
  onDragStart: (e: React.DragEvent, issueId: number) => void;
  onDragEnd: () => void;
  onSelectIssue: (issue: Issue) => void;
  onTogglePin: (e: React.MouseEvent, issue: Issue) => void;
}

export default function BoardCard({
  issue,
  allIssues,
  parentMap,
  childrenMap,
  currentUser,
  isArchived,
  isDragging,
  pinningIssueId,
  onDragStart,
  onDragEnd,
  onSelectIssue,
  onTogglePin,
}: BoardCardProps) {
  const { isMinimalUi } = useUser();
  const isClosed = issue.status === "closed";

  // 長い件名のホバー全文プレビュー用ステート（2行を超えて省略されている場合のみ表示）
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [titleTooltipPos, setTitleTooltipPos] = useState<{
    top: number;
    left: number;
    placedBottom: boolean;
  } | null>(null);

  const handleTitleMouseEnter = () => {
    const el = titleRef.current;
    if (!el) return;
    // 2行以内に収まって省略されていない件名には吹き出しを出さない
    if (el.scrollHeight <= el.clientHeight + 1) return;
    const rect = el.getBoundingClientRect();
    const tooltipWidth = 300;
    const placedBottom = rect.top < 120;
    let left = rect.left;
    if (left + tooltipWidth > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - tooltipWidth - 12);
    }
    setTitleTooltipPos({
      top: placedBottom ? rect.bottom + 6 : rect.top - 6,
      left,
      placedBottom,
    });
  };

  const handleTitleMouseLeave = () => {
    setTitleTooltipPos(null);
  };
  const isPinned = !isClosed && Boolean(issue.is_pinned);
  const isPinningThis = pinningIssueId === issue.id;
  const dueInfo = getBoardDueInfo(issue.due_date, isClosed);

  // 親子関係の判定
  const children = childrenMap.get(issue.id) || [];
  const childrenCount = children.length;
  const isParent = childrenCount > 0;
  const completedChildrenCount = children.filter((c) => c.status === "closed").length;
  const unclosedChildrenCount = childrenCount - completedChildrenCount;
  const hasUnclosedChildren = unclosedChildrenCount > 0;
  const isChild = Boolean(issue.parent_id);
  const parentIssue = issue.parent_id ? parentMap.get(issue.parent_id) : null;

  // カードの背景色・枠線（新UIでは色塗り・影を廃したフラット＆シャープカード）
  const cardStyleClass = isMinimalUi
    ? "bg-[var(--min-surface)] border-[var(--min-border)]"
    : isPinned
    ? "bg-amber-50/45 border-amber-300/90 ring-1 ring-amber-200/70"
    : isParent && hasUnclosedChildren
    ? "bg-indigo-50/25 border-indigo-200/90 shadow-indigo-50/50"
    : "bg-white border-slate-200/90";

  return (
    <div
      draggable={!isArchived}
      onDragStart={(e) => !isArchived && onDragStart(e, issue.id)}
      onDragEnd={onDragEnd}
      onClick={() => onSelectIssue(issue)}
      className={`${
        isMinimalUi
          ? "rounded-md p-3 border transition-colors hover:border-[var(--min-text-muted)]"
          : "rounded-xl p-3 border shadow-xs hover:shadow-md transition-all hover:border-indigo-400"
      } ${
        isArchived ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
      } group relative ${cardStyleClass} ${
        isDragging ? "opacity-40 scale-95 border-indigo-500 shadow-lg" : ""
      }`}
    >
      {/* カード上部: 種別バッジ＆課題キー */}
      <div className="flex items-center justify-between gap-1 mb-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <TypeBadge type={issue.issue_type} />
          <ResolutionBadge resolution={issue.resolution} />
          <div className="flex items-center gap-1 min-w-0 flex-wrap">
            {/* 自身の課題キー */}
            <a
              href={`/issues/${issue.issue_key}`}
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey) {
                  e.preventDefault();
                  onSelectIssue(issue);
                }
              }}
              title={
                isChild
                  ? `親課題: ${issue.parent_issue_key || parentIssue?.issue_key || ""} ${
                      issue.parent_title || parentIssue?.title || ""
                    }`
                  : undefined
              }
              className="font-mono text-xs font-bold text-slate-700 group-hover:text-indigo-600 transition-colors hover:underline cursor-pointer truncate"
            >
              {issue.issue_key}
            </a>

            {/* 親課題の場合: 子課題進捗バッジ */}
            {isParent && (
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold border whitespace-nowrap shrink-0 ${
                  hasUnclosedChildren
                    ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                    : "bg-slate-100 text-slate-500 border-slate-200"
                }`}
                title={
                  hasUnclosedChildren
                    ? `子課題: ${completedChildrenCount}/${childrenCount} 完了（未完了 ${unclosedChildrenCount}件）`
                    : `子課題: ${completedChildrenCount}/${childrenCount} すべて完了`
                }
              >
                <FolderTree className="w-3 h-3 shrink-0" />
                <span>
                  {completedChildrenCount}/{childrenCount}
                </span>
              </span>
            )}

            {/* 子課題の場合: ↳ 親課題キー */}
            {isChild && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const p = parentIssue || allIssues.find((i) => i.id === issue.parent_id);
                  if (p) {
                    onSelectIssue(p);
                  }
                }}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-slate-200/90 bg-slate-100/80 font-mono text-[11px] font-semibold text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 transition-colors cursor-pointer truncate max-w-[130px] shrink-0"
                title={`親課題: ${issue.parent_issue_key || parentIssue?.issue_key || ""} ${
                  issue.parent_title || parentIssue?.title || ""
                }`}
              >
                <CornerDownRight className="w-3 h-3 text-indigo-500 shrink-0" />
                <span className="truncate">{issue.parent_issue_key || parentIssue?.issue_key}</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!isClosed && currentUser && (
            <button
              type="button"
              draggable={false}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => onTogglePin(e, issue)}
              disabled={pinningIssueId !== null}
              title={
                isPinned
                  ? "ピン留め（上部固定）を解除"
                  : "この列の最上部に固定（通知なし・完了で自動解除）"
              }
              aria-label={
                isPinned
                  ? `${issue.issue_key}のピン留めを解除`
                  : `${issue.issue_key}を上部にピン留め`
              }
              aria-pressed={isPinned}
              className={`p-1 rounded-md transition-all cursor-pointer disabled:opacity-50 spring-bounce hover:scale-115 active:scale-90 ${
                isPinned
                  ? "text-amber-500 hover:text-amber-600 hover:bg-amber-100/70"
                  : "text-slate-300 opacity-50 group-hover:opacity-100 hover:text-amber-500 hover:bg-amber-50"
              } ${isPinningThis ? "animate-pulse" : ""}`}
            >
              <Pin
                className={`w-3.5 h-3.5 transition-transform ${
                  isPinned ? "fill-amber-400 rotate-[-15deg] scale-110" : ""
                }`}
              />
            </button>
          )}
          <PriorityBadge priority={issue.priority} />
        </div>
      </div>

      {/* カード件名（2行で省略された場合のみホバーで即座に件名全文の吹き出しを表示） */}
      <h4
        ref={titleRef}
        onMouseEnter={handleTitleMouseEnter}
        onMouseLeave={handleTitleMouseLeave}
        className={`text-sm line-clamp-2 leading-snug mb-2 transition-colors ${
          isMinimalUi
            ? "font-medium text-[var(--min-text)]"
            : "font-semibold text-slate-800 group-hover:text-indigo-900"
        }`}
      >
        {issue.title}
      </h4>

      {titleTooltipPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="tooltip"
            style={{
              top: titleTooltipPos.top,
              left: titleTooltipPos.left,
              transform: titleTooltipPos.placedBottom ? "none" : "translateY(-100%)",
            }}
            className={`fixed z-[100] w-[300px] max-w-[calc(100vw-24px)] p-2.5 rounded-lg shadow-xl border text-xs leading-relaxed break-words pointer-events-none ${
              isMinimalUi
                ? "bg-[var(--min-surface)] border-[var(--min-border)] text-[var(--min-text)]"
                : "bg-white border-slate-200 text-slate-800"
            }`}
          >
            {issue.title}
          </div>,
          document.body
        )}

      {/* カード下部: 期限日・担当者アバター */}
      <div className="flex items-center justify-between gap-1.5 text-xs pt-2 border-t border-slate-100 text-slate-500">
        {/* 期限日 ＆ コメントバッジ（新UIではカレンダー・警告アイコンを撤廃しテキストのみ） */}
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          {dueInfo ? (
            <span
              className={`flex items-center gap-1 shrink-0 ${
                isMinimalUi
                  ? dueInfo.isOverdue
                    ? "text-[var(--min-danger)] font-medium font-mono tabular-nums"
                    : dueInfo.isToday
                    ? "text-[var(--min-warning)] font-medium font-mono tabular-nums"
                    : "text-[var(--min-text-muted)] font-mono tabular-nums"
                  : dueInfo.color
              }`}
              title={dueInfo.fullDate}
            >
              {!isMinimalUi &&
                (dueInfo.isOverdue ? (
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                ) : dueInfo.isToday ? (
                  <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                ) : (
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                ))}
              <span className="whitespace-nowrap">{dueInfo.label}</span>
            </span>
          ) : issue.status === "in_progress" ? (
            <span
              className={
                isMinimalUi
                  ? "text-xs text-[var(--min-warning)] shrink-0 whitespace-nowrap"
                  : "flex items-center gap-1 shrink-0 text-orange-700 font-semibold bg-orange-50 px-1.5 py-0.5 rounded border border-dashed border-orange-300 whitespace-nowrap"
              }
              title="処理中の課題に期限日が未設定です（設定を推奨）"
            >
              {!isMinimalUi && <AlertTriangle className="w-3.5 h-3.5 text-orange-600 shrink-0" />}
              <span>期限日なし</span>
            </span>
          ) : (
            <span className="text-slate-400 text-xs shrink-0 whitespace-nowrap">
              {isMinimalUi ? "—" : "期限日なし"}
            </span>
          )}

          {/* コメント件数バッジ ＆ ホバープレビュー */}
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
              placement="top"
            />
          )}

          {/* 関連課題件数バッジ */}
          {Boolean(issue.related_count && issue.related_count > 0) && (
            <RelatedIssuesBadge
              relatedCount={issue.related_count}
              relatedKeys={issue.related_issue_keys}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onSelectIssue(issue);
              }}
              placement="top"
              compact
            />
          )}

          {/* 添付ファイル件数バッジ */}
          {Boolean(issue.attachment_count && issue.attachment_count > 0) && (
            <span
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200 shrink-0"
              title={`添付ファイル ${issue.attachment_count}件`}
            >
              <Paperclip className="w-3 h-3 text-slate-500 shrink-0" />
              <span>{issue.attachment_count}</span>
            </span>
          )}
        </div>

        {/* 担当者表示（新UIでは丸アイコンを撤廃し、名前テキストのみ） */}
        <div
          className="flex items-center gap-1 shrink-0 ml-auto"
          title={issue.assignee_name ? `担当者: ${issue.assignee_name}` : "担当者: 未割当"}
        >
          {isMinimalUi ? (
            <span className="text-xs text-[var(--min-text-muted)] max-w-[96px] truncate">
              {issue.assignee_name || "未割当"}
            </span>
          ) : (
            <>
              <div
                style={{
                  backgroundColor: issue.assignee_id
                    ? issue.assignee_color || "#4f46e5"
                    : "#cbd5e1",
                }}
                className="w-5.5 h-5.5 rounded-full text-white flex items-center justify-center text-[10px] font-bold shadow-2xs shrink-0"
              >
                {getUserInitials(issue.assignee_name)}
              </div>
              <span className="text-xs text-slate-600 font-medium max-w-[65px] truncate hidden 2xl:inline">
                {issue.assignee_name || "未割当"}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
