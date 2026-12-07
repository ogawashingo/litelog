// 課題詳細（モーダル・個別ページ）共通の個人用ウォッチメモバー
"use client";

import React, { useState, useEffect } from "react";
import { Eye, StickyNote, Pencil, Check, X } from "lucide-react";
import { IssueWatcher } from "@/types";

interface IssueWatchNoteBarProps {
  isWatched: boolean;
  watchNote: string | null | undefined;
  watchers: IssueWatcher[];
  isSaving: boolean;
  onSaveNote: (note: string) => Promise<boolean>;
}

export default function IssueWatchNoteBar({
  isWatched,
  watchNote,
  watchers,
  isSaving,
  onSaveNote,
}: IssueWatchNoteBarProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftNote, setDraftNote] = useState(watchNote || "");

  useEffect(() => {
    setDraftNote(watchNote || "");
    setIsEditing(false);
  }, [watchNote, isWatched]);

  if (!isWatched) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onSaveNote(draftNote);
    if (ok) {
      setIsEditing(false);
    }
  };

  const watcherNames = watchers
    .map((w) => w.user_name)
    .filter((name): name is string => Boolean(name));

  return (
    <div className="bg-teal-50/70 border border-teal-200/80 rounded-lg px-3 py-2 text-xs text-teal-900 flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 font-semibold text-teal-800 min-w-0 flex-wrap">
          <Eye className="w-3.5 h-3.5 text-teal-600 shrink-0" />
          <span>ウォッチ中</span>
          <span className="text-[10px] font-medium px-1.5 py-0.2 rounded-full bg-teal-100/90 text-teal-800 border border-teal-200/80 shrink-0">
            更新・コメント時に通知
          </span>
          {watcherNames.length > 0 && (
            <span
              className="text-[11px] font-normal text-teal-700/80 truncate"
              title={`ウォッチャー: ${watcherNames.join("、")}`}
            >
              ({watcherNames.length}人: {watcherNames.slice(0, 3).join("、")}
              {watcherNames.length > 3 ? ` 他${watcherNames.length - 3}人` : ""})
            </span>
          )}
        </div>
        {!isEditing && (
          <button
            type="button"
            onClick={() => {
              setDraftNote(watchNote || "");
              setIsEditing(true);
            }}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-900 hover:bg-teal-100/80 px-2 py-0.5 rounded transition-colors cursor-pointer shrink-0"
          >
            <Pencil className="w-3 h-3" />
            <span>{watchNote ? "メモを編集" : "ウォッチメモを追加"}</span>
          </button>
        )}
      </div>

      {isEditing ? (
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row sm:items-center gap-1.5 w-full min-w-0">
          <input
            type="text"
            value={draftNote}
            onChange={(e) => setDraftNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.nativeEvent.isComposing || e.keyCode === 229)) {
                e.preventDefault();
              } else if (e.key === "Escape") {
                setIsEditing(false);
                setDraftNote(watchNote || "");
              }
            }}
            placeholder="自分だけに見える備忘録メモを入力（例：来週リリース後に再確認）"
            maxLength={500}
            autoFocus
            className="w-full sm:flex-1 min-w-0 text-xs bg-white border border-teal-300 rounded-md px-2.5 py-1 text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-teal-400/50"
          />
          <div className="flex items-center justify-end gap-1.5 shrink-0">
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              <span>保存</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsEditing(false);
                setDraftNote(watchNote || "");
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-300 text-slate-600 text-xs hover:bg-slate-50 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>取消</span>
            </button>
          </div>
        </form>
      ) : watchNote ? (
        <div className="flex items-start gap-1.5 text-xs text-teal-900 bg-white/80 border border-teal-200/70 rounded-md px-2.5 py-1.5">
          <StickyNote className="w-3.5 h-3.5 text-teal-600 shrink-0 mt-0.5" />
          <span className="break-words whitespace-pre-wrap">{watchNote}</span>
        </div>
      ) : null}
    </div>
  );
}
