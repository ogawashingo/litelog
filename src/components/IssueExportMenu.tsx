// 課題一覧のCSVダウンロード・Markdownコピー用ドロップダウンメニューコンポーネント
"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { Download, FileSpreadsheet, List, Table2, ChevronDown, Check } from "lucide-react";
import type { Issue } from "@/types";
import {
  buildExportFilename,
  buildIssuesCsv,
  buildIssuesMarkdownList,
  buildIssuesMarkdownTable,
} from "@/lib/issueExport";
import { showToast } from "@/lib/clientEvents";

interface IssueExportMenuProps {
  /** 現在の絞り込み・並び替え後の課題一覧（ページネーション前の全対象） */
  issues: Issue[];
  /** CSVファイル名の接頭辞（省略時は対象課題から自動判定） */
  filenamePrefix?: string;
  /** ボタンサイズ調整用の追加クラス */
  className?: string;
}

/**
 * クリップボードへテキストをコピーする（非HTTPSのLAN環境向けフォールバック付き）
 */
async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // フォールバックへ進む
    }
  }

  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
}

export default function IssueExportMenu({
  issues,
  filenamePrefix,
  className = "",
}: IssueExportMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [recentAction, setRecentAction] = useState<"csv" | "md-list" | "md-table" | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const MENU_WIDTH = 276;

  // ボタン位置からドロップダウンの表示座標を計算（右揃え＋画面端はみ出し防止）
  const updateMenuPosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const estimatedMenuHeight = 230;

    let left = rect.right - MENU_WIDTH;
    if (left < 8) left = 8;
    if (left + MENU_WIDTH > viewportWidth - 8) {
      left = Math.max(8, viewportWidth - MENU_WIDTH - 8);
    }

    let top = rect.bottom + 6;
    if (top + estimatedMenuHeight > viewportHeight - 8 && rect.top > estimatedMenuHeight + 8) {
      top = rect.top - estimatedMenuHeight - 6;
    }

    setMenuPos({ top, left });
  }, []);

  // 開閉時の位置計算および外クリック・Esc・リサイズ・スクロール監視
  useEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };
    const handleCloseOnViewportChange = () => {
      setIsOpen(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("resize", handleCloseOnViewportChange);
    window.addEventListener("scroll", handleCloseOnViewportChange, true);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("resize", handleCloseOnViewportChange);
      window.removeEventListener("scroll", handleCloseOnViewportChange, true);
    };
  }, [isOpen, updateMenuPosition]);

  // 完了マークの一時表示リセット
  useEffect(() => {
    if (!recentAction) return;
    const timer = window.setTimeout(() => setRecentAction(null), 1800);
    return () => window.clearTimeout(timer);
  }, [recentAction]);

  // 出力ファイル名用の接頭辞を自動決定（単一プロジェクトならプロジェクトキーを使用）
  const resolveFilenamePrefix = (): string => {
    if (filenamePrefix) return filenamePrefix;
    const keys = new Set(
      issues
        .map((i) => i.project_key || i.issue_key.split("-")[0])
        .filter((k): k is string => Boolean(k))
    );
    if (keys.size === 1) {
      return Array.from(keys)[0];
    }
    return "issues";
  };

  // CSVファイルダウンロード処理
  const handleDownloadCsv = () => {
    if (issues.length === 0) return;
    const baseUrl = typeof window !== "undefined" ? window.location.origin : "";
    const csvContent = buildIssuesCsv(issues, { baseUrl });
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const filename = buildExportFilename(resolveFilenamePrefix());

    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setRecentAction("csv");
    setIsOpen(false);
    showToast({
      type: "success",
      message: `${issues.length} 件の課題をCSVでダウンロードしました`,
      subMessage: `${filename}（Excel対応・UTF-8 BOM付）`,
      duration: 4000,
    });
  };

  // Markdownコピー処理（箇条書き / テーブル）
  const handleCopyMarkdown = async (format: "md-list" | "md-table") => {
    if (issues.length === 0) return;
    const baseUrl = typeof window !== "undefined" ? window.location.origin : "";
    const markdown =
      format === "md-list"
        ? buildIssuesMarkdownList(issues, { baseUrl })
        : buildIssuesMarkdownTable(issues, { baseUrl });

    const copied = await copyTextToClipboard(markdown);
    setIsOpen(false);

    if (copied) {
      setRecentAction(format);
      showToast({
        type: "success",
        message:
          format === "md-list"
            ? `${issues.length} 件をMarkdown（箇条書き）でコピーしました`
            : `${issues.length} 件をMarkdown（テーブル）でコピーしました`,
        subMessage: "Slack・日報・議事録・AIプロンプトへそのまま貼り付けできます",
        duration: 4000,
      });
    } else {
      showToast({
        type: "error",
        message: "クリップボードへのコピーに失敗しました",
        subMessage: "ブラウザの権限設定をご確認いただくか、CSVダウンロードをご利用ください",
        duration: 5000,
      });
    }
  };

  const isDisabled = issues.length === 0;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={isDisabled}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        title={
          isDisabled
            ? "出力対象の課題がありません"
            : `表示中の絞り込み結果（${issues.length}件）をCSVダウンロード・Markdownコピー`
        }
        className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-all ${
          isDisabled
            ? "bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed"
            : isOpen
            ? "bg-indigo-50 text-indigo-800 border-indigo-300 shadow-2xs cursor-pointer"
            : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50 hover:text-slate-900 hover:border-slate-400 cursor-pointer"
        } ${className}`}
      >
        {recentAction ? (
          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        ) : (
          <Download className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>出力</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 transition-transform shrink-0 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: "fixed",
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              width: `${MENU_WIDTH}px`,
            }}
            className="z-[9999] bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 text-slate-700 animate-fadeIn"
          >
            {/* 出力件数サマリーヘッダー */}
            <div className="px-3 py-1.5 border-b border-slate-100 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500">
                現在の絞り込み結果を出力
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 tabular-nums">
                {issues.length} 件
              </span>
            </div>

            {/* 1. CSVダウンロード */}
            <button
              type="button"
              role="menuitem"
              onClick={handleDownloadCsv}
              className="w-full px-3 py-2 text-left hover:bg-indigo-50/70 transition-colors flex items-start gap-2.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-800">
                  CSVでダウンロード
                </div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  Excel対応（UTF-8 BOM付・数式保護済）
                </div>
              </div>
            </button>

            <div className="my-1 border-t border-slate-100" />

            {/* 2. Markdown 箇条書きコピー */}
            <button
              type="button"
              role="menuitem"
              onClick={() => handleCopyMarkdown("md-list")}
              className="w-full px-3 py-2 text-left hover:bg-indigo-50/70 transition-colors flex items-start gap-2.5 cursor-pointer"
            >
              <List className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-800">
                  Markdown（箇条書き）をコピー
                </div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  朝会・日報・Slack貼り付け向け（リンク付）
                </div>
              </div>
            </button>

            {/* 3. Markdown テーブルコピー */}
            <button
              type="button"
              role="menuitem"
              onClick={() => handleCopyMarkdown("md-table")}
              className="w-full px-3 py-2 text-left hover:bg-indigo-50/70 transition-colors flex items-start gap-2.5 cursor-pointer"
            >
              <Table2 className="w-4 h-4 text-violet-600 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-800">
                  Markdown（テーブル）をコピー
                </div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  週次報告・Notion・AI要約プロンプト向け
                </div>
              </div>
            </button>
          </div>,
          document.body
        )}
    </>
  );
}
