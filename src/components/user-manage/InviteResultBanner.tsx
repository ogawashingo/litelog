// 招待リンク発行成功バナーコンポーネント
"use client";

import React from "react";
import { X, Check, Copy, Send } from "lucide-react";

export interface InviteResultInfo {
  url: string;
  userName: string;
  expiresAt: string;
}

interface InviteResultBannerProps {
  inviteResult: InviteResultInfo;
  copiedInvite: boolean;
  onCopy: () => void;
  onClose: () => void;
}

export default function InviteResultBanner({
  inviteResult,
  copiedInvite,
  onCopy,
  onClose,
}: InviteResultBannerProps) {
  return (
    <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2.5 animate-in fade-in duration-150">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-emerald-800 font-bold text-xs">
          <Send className="w-4 h-4 text-emerald-600" />
          「{inviteResult.userName}」さんの招待リンクを発行しました（24時間有効）
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-slate-600 text-xs cursor-pointer p-0.5"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex items-center gap-2 bg-white px-3 py-2 rounded-lg border border-emerald-200 shadow-2xs">
        <input
          type="text"
          readOnly
          value={inviteResult.url}
          className="w-full text-xs font-mono text-slate-700 bg-transparent outline-hidden select-all"
        />
        <button
          type="button"
          onClick={onCopy}
          className="flex items-center gap-1 px-3 py-1 text-xs font-bold rounded-md bg-emerald-600 hover:bg-emerald-700 text-white transition-colors shrink-0 cursor-pointer shadow-xs"
        >
          {copiedInvite ? (
            <>
              <Check className="w-3.5 h-3.5" /> コピー完了！
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" /> コピー
            </>
          )}
        </button>
      </div>
      <p className="text-[11px] text-emerald-700 leading-relaxed">
        💡 このURLをSlackやメール等で相手に送るだけで、本人が安全にパスワードと2要素認証を設定できます。（管理者がパスワードを決める必要はありません）
      </p>
    </div>
  );
}
