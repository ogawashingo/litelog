// 課題詳細（モーダル・パーマリンクページ）共通のヘッダーアクションボタン群
"use client";

import React from "react";
import { Archive, Check, Copy, Edit2, Eye, Link as LinkIcon, Pin, Trash2 } from "lucide-react";
import { Issue, User } from "@/types";

interface IssueDetailHeaderActionsProps {
  variant: "modal" | "page";
  issue: Issue;
  currentUser: User | null;
  isProjectArchived: boolean;
  isEditing: boolean;
  isSaving: boolean;
  canDelete: boolean;
  isTogglingWatch: boolean;
  isTogglingPin: boolean;
  isCopiedUrl: boolean;
  onToggleWatch: () => void;
  onTogglePin: () => void;
  onCopyLink: () => void;
  onOpenDuplicateModal: () => void;
  onStartEdit: () => void;
  onSaveEdit: () => void;
  onDelete: () => void;
}

export default function IssueDetailHeaderActions({
  variant,
  issue,
  currentUser,
  isProjectArchived,
  isEditing,
  isSaving,
  canDelete,
  isTogglingWatch,
  isTogglingPin,
  isCopiedUrl,
  onToggleWatch,
  onTogglePin,
  onCopyLink,
  onOpenDuplicateModal,
  onStartEdit,
  onSaveEdit,
  onDelete,
}: IssueDetailHeaderActionsProps) {
  const isModal = variant === "modal";
  const labelVisibilityClass = isModal ? "hidden sm:inline" : "";
  const buttonPaddingClass = isModal ? "px-2 sm:px-2.5 py-1" : "px-2.5 py-1.5";
  const isWatched = Boolean(issue.is_watched);
  const isPinned = Boolean(issue.is_pinned);

  return (
    <>
      {/* ウォッチボタン（ログインユーザー向け・完了課題も対象） */}
      {currentUser && (
        <button
          type="button"
          onClick={onToggleWatch}
          disabled={isTogglingWatch}
          className={`flex items-center gap-1 text-xs font-semibold ${buttonPaddingClass} rounded-lg border transition-all cursor-pointer spring-bounce disabled:opacity-50 ${
            isWatched
              ? "bg-teal-50 border-teal-300 text-teal-700 hover:bg-teal-100"
              : "bg-white border-slate-300 text-slate-600 hover:bg-teal-50 hover:border-teal-300 hover:text-teal-700"
          }`}
          title={
            isWatched
              ? "この課題のウォッチ（更新通知）を解除"
              : "この課題をウォッチ（担当外でも更新・コメント時に通知）"
          }
          aria-pressed={isWatched}
        >
          <Eye className={`w-3.5 h-3.5 shrink-0 ${isWatched ? "text-teal-600" : ""}`} />
          <span className={labelVisibilityClass}>{isWatched ? "ウォッチ中" : "ウォッチ"}</span>
          {Number(issue.watch_count || 0) > 0 && (
            <span
              className={`text-[10px] font-bold ${isModal ? "px-1" : "px-1.5"} rounded-full ${
                isWatched ? "bg-teal-200/80 text-teal-900" : "bg-slate-200 text-slate-700"
              }`}
            >
              {issue.watch_count}
            </span>
          )}
        </button>
      )}

      {/* 個人ピン留めボタン（未完了課題のみ表示） */}
      {issue.status !== "closed" && currentUser && (
        <button
          type="button"
          onClick={onTogglePin}
          disabled={isTogglingPin}
          className={`flex items-center gap-1 text-xs font-semibold ${buttonPaddingClass} rounded-lg border transition-all cursor-pointer spring-bounce disabled:opacity-50 ${
            isPinned
              ? "bg-amber-50 border-amber-300 text-amber-700 hover:bg-amber-100"
              : "bg-white border-slate-300 text-slate-600 hover:bg-amber-50 hover:border-amber-300 hover:text-amber-700"
          }`}
          title={
            isPinned
              ? "ピン留め（上部固定）を解除"
              : "一覧・ボードの最上部に固定（通知なし・完了で自動解除）"
          }
          aria-pressed={isPinned}
        >
          <Pin
            className={`w-3.5 h-3.5 shrink-0 transition-transform ${
              isPinned ? "text-amber-500 fill-amber-400 rotate-[-15deg] scale-110" : ""
            }`}
          />
          <span className={labelVisibilityClass}>{isPinned ? "ピン中" : "ピン"}</span>
        </button>
      )}

      {/* URLコピーボタン */}
      <button
        type="button"
        onClick={onCopyLink}
        className={`flex items-center gap-1.5 text-xs font-semibold ${
          isModal ? "px-2 sm:px-3 py-1" : "px-2.5 py-1.5"
        } rounded-lg border transition-all cursor-pointer spring-bounce ${
          isCopiedUrl
            ? "bg-emerald-600 border-emerald-600 text-white shadow-xs font-bold scale-[1.02]"
            : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50 hover:border-slate-400"
        }`}
        title={isModal ? "課題の一意URLをコピー" : "この課題のURLをコピーして共有"}
      >
        {isCopiedUrl ? (
          <>
            <Check className="w-3.5 h-3.5 text-white shrink-0 stroke-[3] animate-check-pop" />
            <span className={isModal ? "text-[11px] sm:text-xs" : ""}>コピー完了！</span>
          </>
        ) : (
          <>
            <LinkIcon className="w-3.5 h-3.5 shrink-0" />
            <span className={labelVisibilityClass}>URLコピー</span>
          </>
        )}
      </button>

      {/* 課題複製ボタン */}
      {currentUser && !isEditing && (
        <button
          type="button"
          onClick={onOpenDuplicateModal}
          className={`flex items-center gap-1 text-xs font-semibold ${buttonPaddingClass} rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-700 transition-colors cursor-pointer`}
          title="この課題を複製"
        >
          <Copy className="w-3.5 h-3.5 shrink-0" />
          <span className={labelVisibilityClass}>複製</span>
        </button>
      )}

      {/* 編集・保存・削除 または アーカイブ表示 */}
      {isProjectArchived ? (
        <span
          className={`inline-flex items-center gap-1 text-xs font-bold ${
            isModal ? "px-2 sm:px-2.5 py-1 rounded shrink-0" : "px-2.5 py-1 rounded-lg"
          } bg-slate-200 text-slate-700 border border-slate-300`}
        >
          <Archive className="w-3.5 h-3.5 shrink-0" />
          <span className={labelVisibilityClass}>アーカイブ（読み取り専用）</span>
        </span>
      ) : (
        <>
          {!isEditing ? (
            <button
              type="button"
              onClick={onStartEdit}
              className={`flex items-center gap-1 text-xs font-semibold ${
                isModal
                  ? "px-2 sm:px-2.5 py-1 rounded"
                  : "px-2.5 sm:px-3 py-1.5 rounded-lg"
              } bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer`}
            >
              <Edit2 className="w-3.5 h-3.5 shrink-0" />
              <span className={labelVisibilityClass}>編集</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSaveEdit}
              disabled={isSaving}
              className={`flex items-center gap-1 text-xs font-semibold ${
                isModal
                  ? "px-2.5 sm:px-3 py-1 rounded bg-gradient-to-r from-indigo-600 to-violet-600 text-white hover:from-indigo-700 hover:to-violet-700"
                  : "px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
              } transition-colors cursor-pointer`}
            >
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{isSaving ? (isModal ? "保存中" : "保存中...") : "保存"}</span>
            </button>
          )}

          {canDelete && (
            <button
              type="button"
              onClick={onDelete}
              className={`p-1.5 ${
                isModal
                  ? "rounded text-gray-400 shrink-0"
                  : "rounded-lg text-slate-400"
              } hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer`}
              title="課題を削除（作成者または管理者のみ）"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </>
      )}
    </>
  );
}
