// Markdown記法ガイドポップオーバーコンポーネント
"use client";

import React from "react";
import { X } from "lucide-react";

interface MarkdownHelpPopoverProps {
  onClose: () => void;
}

const HELP_ITEMS: Array<{ syntax: string; label: string }> = [
  { syntax: "**太字**", label: "太字" },
  { syntax: "*斜体*", label: "斜体" },
  { syntax: "~~打ち消し~~", label: "取り消し" },
  { syntax: "# 見出し", label: "大見出し" },
  { syntax: "- 箇条書き", label: "リスト" },
  { syntax: "- [ ] タスク", label: "チェック" },
  { syntax: "> 引用", label: "引用枠" },
  { syntax: "`コード`", label: "インライン" },
  { syntax: "[表示名](URL)", label: "リンク" },
  { syntax: "![代替テキスト](URL)", label: "画像" },
  { syntax: "@ユーザーID", label: "メンション" },
];

export default function MarkdownHelpPopover({ onClose }: MarkdownHelpPopoverProps) {
  return (
    <div className="absolute right-0 top-full mt-1.5 w-64 p-3 bg-slate-900 text-white rounded-lg shadow-xl text-xs z-50 animate-in fade-in zoom-in-95 duration-100">
      <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-slate-700">
        <span className="font-semibold text-slate-200 text-[11px]">Markdown記法ガイド</span>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-white"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
      <div className="space-y-1.5 font-mono text-[11px] text-slate-300">
        {HELP_ITEMS.map((item) => (
          <div key={item.syntax} className="flex justify-between">
            <span>{item.syntax}</span>
            <span className="font-sans text-slate-400">{item.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
