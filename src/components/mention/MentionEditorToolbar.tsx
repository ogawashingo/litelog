// リッチテキストエディタの書式ツールバー＆プレビュー切替ヘッダーコンポーネント
"use client";

import React from "react";
import {
  Bold,
  Italic,
  Strikethrough,
  Heading,
  List,
  ListOrdered,
  CheckSquare,
  Quote,
  Code,
  FileCode,
  Link as LinkIcon,
  AtSign,
  Eye,
  Edit3,
  HelpCircle,
  Paperclip,
  Loader2,
} from "lucide-react";
import { ATTACHMENT_ACCEPT_ATTR, ATTACHMENT_POLICY_HINT } from "@/lib/attachmentPolicy";
import MarkdownHelpPopover from "./MarkdownHelpPopover";

interface MentionEditorToolbarProps {
  activeTab: "edit" | "preview";
  onChangeTab: (tab: "edit" | "preview") => void;
  showHelp: boolean;
  onToggleHelp: () => void;
  onCloseHelp: () => void;
  disabled: boolean;
  isUploading: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onUploadFiles: (files: File[]) => void;
  onBold: () => void;
  onItalic: () => void;
  onStrike: () => void;
  onHeading: () => void;
  onUnorderedList: () => void;
  onOrderedList: () => void;
  onTaskList: () => void;
  onQuote: () => void;
  onInlineCode: () => void;
  onCodeBlock: () => void;
  onLink: () => void;
  onTriggerMention: () => void;
}

export default function MentionEditorToolbar({
  activeTab,
  onChangeTab,
  showHelp,
  onToggleHelp,
  onCloseHelp,
  disabled,
  isUploading,
  fileInputRef,
  onUploadFiles,
  onBold,
  onItalic,
  onStrike,
  onHeading,
  onUnorderedList,
  onOrderedList,
  onTaskList,
  onQuote,
  onInlineCode,
  onCodeBlock,
  onLink,
  onTriggerMention,
}: MentionEditorToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 rounded-t-lg select-none">
      {/* 左側: 書式ツールバー（編集モード時のみ有効） */}
      <div className="flex flex-wrap items-center gap-0.5">
        {activeTab === "edit" ? (
          <>
            <button
              type="button"
              onClick={onBold}
              title="太字 (Cmd/Ctrl+B)"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-colors"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onItalic}
              title="斜体 (Cmd/Ctrl+I)"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-colors"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onStrike}
              title="取り消し線"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-colors"
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>
            <div className="w-[1px] h-3.5 bg-slate-300 mx-1 self-center" />
            <button
              type="button"
              onClick={onHeading}
              title="見出し"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-colors"
            >
              <Heading className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onUnorderedList}
              title="箇条書きリスト"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-colors"
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onOrderedList}
              title="番号付きリスト"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-colors"
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onTaskList}
              title="タスク・チェックリスト"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-colors"
            >
              <CheckSquare className="w-3.5 h-3.5" />
            </button>
            <div className="w-[1px] h-3.5 bg-slate-300 mx-1 self-center" />
            <button
              type="button"
              onClick={onQuote}
              title="引用"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-colors"
            >
              <Quote className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onInlineCode}
              title="インラインコード"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-colors"
            >
              <Code className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onCodeBlock}
              title="コードブロック"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-colors"
            >
              <FileCode className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onLink}
              title="リンク挿入 (Cmd/Ctrl+K)"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded transition-colors"
            >
              <LinkIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onTriggerMention}
              title="メンバーをメンション (@)"
              disabled={disabled}
              className="p-1 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors"
            >
              <AtSign className="w-3.5 h-3.5" />
            </button>
            <div className="w-[1px] h-3.5 bg-slate-300 mx-1 self-center" />
            <input
              type="file"
              ref={fileInputRef}
              className="hidden"
              accept={ATTACHMENT_ACCEPT_ATTR}
              multiple
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadFiles(Array.from(e.target.files));
                  e.target.value = "";
                }
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title={`ファイル・画像を添付（ドラッグ＆ドロップ、Cmd+V貼り付け対応 / ${ATTACHMENT_POLICY_HINT}）`}
              disabled={disabled || isUploading}
              className="flex items-center gap-1 px-1.5 py-0.5 text-xs text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors"
            >
              {isUploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
              ) : (
                <Paperclip className="w-3.5 h-3.5" />
              )}
              <span className="text-[11px] font-medium hidden sm:inline">添付</span>
            </button>
          </>
        ) : (
          <span className="text-[11px] font-medium text-slate-500 py-0.5 px-1">
            プレビュー表示中（Markdownがレンダリングされています）
          </span>
        )}
      </div>

      {/* 右側: 編集 / プレビュー切替タブ & ヘルプ */}
      <div className="flex items-center gap-1 ml-auto">
        <div className="flex items-center bg-slate-200/70 p-0.5 rounded-md text-xs">
          <button
            type="button"
            onClick={() => onChangeTab("edit")}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
              activeTab === "edit"
                ? "bg-white text-indigo-700 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Edit3 className="w-3 h-3" />
            <span>編集</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab("preview")}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
              activeTab === "preview"
                ? "bg-white text-indigo-700 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>プレビュー</span>
          </button>
        </div>

        {/* 書式ヘルプボタン */}
        <div className="relative">
          <button
            type="button"
            onClick={onToggleHelp}
            title="Markdown書式ガイド"
            className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-200/70 rounded transition-colors"
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>

          {/* ヘルプポップオーバー */}
          {showHelp && <MarkdownHelpPopover onClose={onCloseHelp} />}
        </div>
      </div>
    </div>
  );
}
