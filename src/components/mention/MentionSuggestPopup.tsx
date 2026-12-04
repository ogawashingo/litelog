// メンション候補サジェストポップアップコンポーネント（ダークテーマ対応・iOSタッチ最適化）
"use client";

import React from "react";
import { User } from "@/types";
import { getUserInitials } from "@/lib/userUtils";

interface MentionSuggestPopupProps {
  query: string;
  filteredUsers: User[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
  onInsertMention: (user: User) => void;
}

export default function MentionSuggestPopup({
  query,
  filteredUsers,
  selectedIndex,
  onSelectIndex,
  onInsertMention,
}: MentionSuggestPopupProps) {
  return (
    <div className="mention-suggest-popup absolute z-50 left-0 bottom-full mb-1.5 w-72 sm:w-80 max-h-56 overflow-y-auto bg-white rounded-xl shadow-xl border border-slate-200 py-1 text-xs animate-in fade-in zoom-in-95 duration-100 max-w-[calc(100vw-32px)] touch-pan-y">
      <div className="mention-suggest-header px-3 py-1.5 text-[10px] font-semibold text-slate-500 border-b border-slate-100 flex items-center justify-between bg-slate-50/80 sticky top-0 z-10 backdrop-blur-xs">
        <span>
          メンバーを選択 (@)
          {filteredUsers.length > 0 && ` (${filteredUsers.length}名)`}
        </span>
        <span className="text-[9px] text-slate-400">タップで挿入</span>
      </div>
      {filteredUsers.length === 0 ? (
        <div className="py-4 px-3 text-center text-slate-400 text-xs">
          「{query}」に一致するメンバーはいません
        </div>
      ) : (
        filteredUsers.map((user, index) => {
          const isSelected = index === selectedIndex;
          return (
            <button
              key={user.id}
              type="button"
              onMouseDown={(e) => {
                // タップ・クリック時にtextareaからフォーカスが外れるのを防ぐ
                e.preventDefault();
              }}
              onPointerDown={(e) => {
                // iOS Safari等でタップした際にblurやキーボード引っ込みを防ぐ
                e.preventDefault();
              }}
              onClick={(e) => {
                e.preventDefault();
                onInsertMention(user);
              }}
              onMouseEnter={() => onSelectIndex(index)}
              className={`mention-suggest-item w-full min-h-[44px] px-3 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer active:bg-indigo-100 touch-manipulation ${
                isSelected
                  ? "is-selected bg-indigo-50 text-indigo-900"
                  : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              <div
                style={{ backgroundColor: user.color || "#4f46e5" }}
                className="w-6 h-6 rounded-full text-white flex items-center justify-center font-bold text-[10px] shrink-0 shadow-2xs"
              >
                {getUserInitials(user.name)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`mention-user-name truncate ${
                      isSelected ? "font-bold text-indigo-900" : "font-semibold text-slate-800"
                    }`}
                  >
                    {user.name}
                  </span>
                  {user.login_id && (
                    <span
                      className={`mention-user-login text-[11px] font-mono truncate ${
                        isSelected ? "text-indigo-600 font-semibold" : "text-indigo-600/80"
                      }`}
                    >
                      @{user.login_id}
                    </span>
                  )}
                  {user.is_admin === 1 && (
                    <span className="inline-flex items-center gap-0.5 text-[9px] px-1 py-0.2 rounded bg-amber-100 text-amber-800 font-bold">
                      Admin
                    </span>
                  )}
                </div>
                {user.role && (
                  <div className="mention-user-role text-[10px] text-slate-400 truncate mt-0.5">
                    {user.role}
                  </div>
                )}
              </div>
            </button>
          );
        })
      )}
    </div>
  );
}
