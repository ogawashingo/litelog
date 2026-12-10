// ヘッダー用ウォッチ一覧ドロップダウンコンポーネント
"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Eye,
  EyeOff,
  CheckCheck,
  ExternalLink,
  X,
  StickyNote,
  Check,
  Pencil,
} from "lucide-react";
import { WatchedIssue } from "@/types";
import { ISSUE_STATUS_CONFIG } from "./IssueBadge";
import { useUser } from "./UserContext";
import { formatTimestamp } from "@/lib/dateUtils";
import { WATCHES_UPDATED_EVENT, showToast } from "@/lib/clientEvents";

interface WatchDropdownProps {
  onSelectIssue?: (issueKey: string) => void;
  placement?: "header" | "sidebar";
}

export default function WatchDropdown({
  onSelectIssue,
  placement = "header",
}: WatchDropdownProps) {
  const router = useRouter();
  const { currentUser, settings } = useUser();
  const [isOpen, setIsOpen] = useState(false);
  const [watches, setWatches] = useState<WatchedIssue[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // ウォッチメモのインライン編集状態
  const [editingIssueId, setEditingIssueId] = useState<number | null>(null);
  const [editingNote, setEditingNote] = useState("");
  const [isSavingNote, setIsSavingNote] = useState(false);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const portalPanelRef = useRef<HTMLDivElement>(null);

  // ウォッチ一覧・未読件数の取得
  const fetchWatches = useCallback(async () => {
    if (!currentUser) return;
    try {
      const url = unreadOnly ? "/api/watches?unread=true&limit=50" : "/api/watches?limit=50";
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setWatches(data.watches || []);
        setUnreadCount(data.unreadCount || 0);
        setTotalCount(data.totalCount || 0);
      }
    } catch (err) {
      console.error("ウォッチ一覧の取得に失敗しました:", err);
    }
  }, [currentUser, unreadOnly]);

  // 初回ロード・60秒間隔ポーリング・フォーカス復帰・カスタムイベント連動
  useEffect(() => {
    fetchWatches();

    const interval = setInterval(fetchWatches, 60000);
    const handleSync = () => {
      fetchWatches();
    };
    window.addEventListener("focus", handleSync);
    window.addEventListener(WATCHES_UPDATED_EVENT, handleSync);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleSync);
      window.removeEventListener(WATCHES_UPDATED_EVENT, handleSync);
    };
  }, [fetchWatches]);

  // ドロップダウン開閉トグル
  const handleToggle = () => {
    if (!isOpen) {
      fetchWatches();
    } else {
      setEditingIssueId(null);
    }
    setIsOpen(!isOpen);
  };

  // 外側クリックおよびESCキーで閉じる
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const inTrigger = dropdownRef.current?.contains(target);
      const inPanel = portalPanelRef.current?.contains(target);
      if (!inTrigger && !inPanel) {
        setIsOpen(false);
        setEditingIssueId(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (editingIssueId !== null) {
          setEditingIssueId(null);
        } else {
          setIsOpen(false);
        }
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, editingIssueId]);

  // ウォッチ課題クリック（既読化＆課題を開く）
  const handleItemClick = async (item: WatchedIssue) => {
    if (editingIssueId === item.issue_id) return;

    if (item.is_read === 0) {
      try {
        await fetch("/api/watches", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ issueId: item.issue_id }),
        });
        setWatches((prev) =>
          unreadOnly
            ? prev.filter((w) => w.issue_id !== item.issue_id)
            : prev.map((w) => (w.issue_id === item.issue_id ? { ...w, is_read: 1 } : w))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      } catch (err) {
        console.error("ウォッチ既読化エラー:", err);
      }
    }

    setIsOpen(false);
    setEditingIssueId(null);

    if (onSelectIssue) {
      onSelectIssue(item.issue_key);
    } else {
      router.push(`/issues/${encodeURIComponent(item.issue_key)}`);
    }
  };

  // すべて既読にする
  const handleMarkAllAsRead = async () => {
    if (unreadCount === 0 || isLoading) return;
    setIsLoading(true);
    try {
      const res = await fetch("/api/watches", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      if (res.ok) {
        setWatches((prev) => (unreadOnly ? [] : prev.map((w) => ({ ...w, is_read: 1 }))));
        setUnreadCount(0);
      }
    } catch (err) {
      console.error("ウォッチ全件既読化エラー:", err);
    } finally {
      setIsLoading(false);
    }
  };

  // ウォッチ解除
  const handleRemoveWatch = async (e: React.MouseEvent, item: WatchedIssue) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/issues/${item.issue_id}/watch`, {
        method: "DELETE",
      });
      if (res.ok) {
        setWatches((prev) => prev.filter((w) => w.issue_id !== item.issue_id));
        setTotalCount((prev) => Math.max(0, prev - 1));
        if (item.is_read === 0) {
          setUnreadCount((prev) => Math.max(0, prev - 1));
        }
        showToast({
          message: `[${item.issue_key}] のウォッチを解除しました`,
          type: "info",
        });
      }
    } catch (err) {
      console.error("ウォッチ解除エラー:", err);
    }
  };

  // メモ編集開始
  const handleStartEditNote = (e: React.MouseEvent, item: WatchedIssue) => {
    e.stopPropagation();
    setEditingIssueId(item.issue_id);
    setEditingNote(item.note || "");
  };

  // メモ保存
  const handleSaveNote = async (e: React.MouseEvent | React.FormEvent, issueId: number) => {
    e.stopPropagation();
    e.preventDefault();
    if (isSavingNote) return;
    setIsSavingNote(true);
    try {
      const res = await fetch(`/api/issues/${issueId}/watch`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_watched: true, note: editingNote }),
      });
      if (res.ok) {
        const data = await res.json();
        setWatches((prev) =>
          prev.map((w) => (w.issue_id === issueId ? { ...w, note: data.watch_note || "" } : w))
        );
        setEditingIssueId(null);
        setEditingNote("");
      } else {
        const errData = await res.json().catch(() => ({}));
        showToast({
          message: errData.error || "メモの保存に失敗しました",
          type: "error",
        });
      }
    } catch (err) {
      console.error("ウォッチメモ保存エラー:", err);
    } finally {
      setIsSavingNote(false);
    }
  };

  if (!currentUser) return null;

  return (
    <div ref={dropdownRef} className="relative shrink-0">
      {/* ウォッチアイコンボタン（サイドバー配置時はテーマ変数色、ヘッダー配置時は白系） */}
      <button
        type="button"
        onClick={handleToggle}
        className={`relative p-2 rounded-lg transition-all cursor-pointer flex items-center justify-center group spring-bounce ${
          placement === "sidebar"
            ? isOpen
              ? "bg-[var(--min-surface-hover)] text-[var(--min-text)]"
              : "text-[var(--min-text-muted)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface-hover)]"
            : isOpen
            ? "bg-white/20 text-white"
            : "text-white/80 hover:text-white hover:bg-white/10"
        }`}
        title={
          totalCount > 0
            ? `ウォッチ一覧（更新通知を受け取る課題・${totalCount}件）`
            : "ウォッチ一覧（更新通知を受け取る課題）"
        }
        aria-label="ウォッチ一覧を開く"
        aria-expanded={isOpen}
      >
        <Eye className="w-4 h-4 sm:w-4.5 sm:h-4.5 stroke-[2.2]" />
        {unreadCount > 0 && (
          <span
            className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center border-2 shadow-xs animate-in zoom-in-75 ${
              placement === "sidebar"
                ? "bg-[var(--min-accent)] text-[var(--min-accent-fg)] border-[var(--min-sidebar-bg)]"
                : "bg-teal-500 text-white border-slate-900 font-extrabold"
            }`}
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {/* モバイル用半透明オーバーレイ（ヘッダー配置時のみ） */}
      {isOpen && placement !== "sidebar" && (
        <div
          className="fixed inset-0 bg-black/25 z-40 sm:hidden animate-in fade-in duration-150"
          onClick={() => {
            setIsOpen(false);
            setEditingIssueId(null);
          }}
          aria-hidden="true"
        />
      )}

      {/* ドロップダウン本体（サイドバー配置時は Portal で body 直下に最前面描画し、はみ出しを完全防止） */}
      {isOpen && (() => {
        const panel = (
          <div
            ref={portalPanelRef}
            className={
              placement === "sidebar"
                ? "minimal-popover-panel fixed left-3 right-3 bottom-3 max-w-md mx-auto md:mx-0 md:left-[calc(var(--min-sidebar-width,240px)+8px)] md:right-auto md:bottom-4 md:w-96 max-h-[min(560px,calc(100dvh-2rem))] flex flex-col bg-[var(--min-surface)] rounded-lg shadow-xl border border-[var(--min-border)] z-[100] text-[var(--min-text)] overflow-hidden"
                : "fixed top-[calc(var(--app-header-height,3.5rem)+0.5rem)] left-2.5 right-2.5 max-w-md mx-auto sm:max-w-none sm:absolute sm:top-full sm:left-auto sm:right-0 sm:mt-2 sm:w-96 max-h-[calc(100dvh-5.5rem)] sm:max-h-[85vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200/90 z-50 text-slate-800 animate-in fade-in zoom-in-95 duration-100 overflow-hidden"
            }
            role="dialog"
            aria-label="ウォッチ一覧"
          >
          {/* ヘッダー */}
          <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 bg-slate-50/90 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <Eye className="w-4 h-4 text-teal-600 shrink-0" />
              <span className="font-extrabold text-sm text-slate-900">ウォッチ</span>
              <span className="px-1.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200/80 text-slate-700">
                {totalCount}件
              </span>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-100 text-teal-800">
                  未読 {unreadCount}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setUnreadOnly((prev) => !prev)}
                className={`text-[11px] font-bold px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  unreadOnly
                    ? "bg-teal-600 text-white"
                    : "text-slate-600 hover:bg-slate-200/70"
                }`}
                title="未読のみ表示を切り替え"
              >
                未読のみ
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllAsRead}
                  disabled={isLoading}
                  className="flex items-center gap-1 text-[11px] font-bold text-teal-700 hover:text-teal-900 hover:bg-teal-50 px-2 py-1 rounded-md transition-colors cursor-pointer"
                  title="すべて既読にする"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline whitespace-nowrap">既読</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setEditingIssueId(null);
                }}
                className="sm:hidden text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 p-1 rounded-md transition-colors cursor-pointer"
                title="閉じる"
                aria-label="閉じる"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* ウォッチリスト本体 */}
          <div className="overflow-y-auto flex-1 divide-y divide-slate-100 max-h-[calc(100dvh-11rem)] sm:max-h-[460px] overscroll-contain">
            {watches.length === 0 ? (
              <div className="py-12 px-4 text-center">
                <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2">
                  <Eye className="w-5 h-5 opacity-60" />
                </div>
                <p className="text-xs font-bold text-slate-600">
                  {unreadOnly ? "未読のウォッチ課題はありません" : "ウォッチ中の課題はありません"}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                  課題詳細の「ウォッチ」を押すと、担当外の課題でも更新・コメント時に通知が届きます（一覧の上部固定は「ピン」を使います）
                </p>
              </div>
            ) : (
              watches.map((item) => {
                const isUnread = item.is_read === 0;
                const isEditingNote = editingIssueId === item.issue_id;
                const statusCfg = ISSUE_STATUS_CONFIG[item.status];

                return (
                  <div
                    key={item.watch_id}
                    onClick={() => handleItemClick(item)}
                    className={`px-3.5 sm:px-4 py-2.5 sm:py-3 transition-colors cursor-pointer group ${
                      isUnread
                        ? "bg-teal-50/50 hover:bg-teal-50/90"
                        : "hover:bg-slate-50/90"
                    }`}
                  >
                    {/* 上段: プロジェクトドット・課題キー・状態・時刻・操作ボタン */}
                    <div className="flex items-center justify-between gap-1.5 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isUnread && (
                          <span
                            className="w-2 h-2 rounded-full bg-teal-600 shrink-0"
                            title="未読の更新あり"
                          />
                        )}
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: item.project_color || "#4f46e5" }}
                        />
                        <span className="font-mono text-[11px] font-bold text-slate-700 shrink-0">
                          {item.issue_key}
                        </span>
                        {statusCfg && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full border shrink-0 ${statusCfg.bg} ${statusCfg.text} ${statusCfg.border}`}
                          >
                            {statusCfg.label}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <span className="text-[10px] text-slate-400 whitespace-nowrap mr-1">
                          {formatTimestamp(item.last_activity_at, settings)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleStartEditNote(e, item)}
                          className="p-1 rounded text-slate-400 hover:text-teal-700 hover:bg-teal-100/70 transition-colors cursor-pointer"
                          title="ウォッチメモを編集"
                          aria-label="ウォッチメモを編集"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleRemoveWatch(e, item)}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="ウォッチを解除"
                          aria-label="ウォッチを解除"
                        >
                          <EyeOff className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* 課題タイトル */}
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 group-hover:text-indigo-700 transition-colors">
                      <span className="truncate flex-1">{item.title}</span>
                      <ExternalLink className="w-3 h-3 text-slate-400 shrink-0 opacity-0 sm:group-hover:opacity-100 transition-opacity" />
                    </div>

                    {/* ウォッチメモ表示 / インライン編集 */}
                    {isEditingNote ? (
                      <form
                        onSubmit={(e) => handleSaveNote(e, item.issue_id)}
                        onClick={(e) => e.stopPropagation()}
                        className="mt-2 flex items-center gap-1.5 w-full min-w-0"
                      >
                        <input
                          type="text"
                          value={editingNote}
                          onChange={(e) => setEditingNote(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && (e.nativeEvent.isComposing || e.keyCode === 229)) {
                              e.preventDefault();
                            }
                          }}
                          placeholder="自分用のウォッチメモを入力..."
                          maxLength={500}
                          autoFocus
                          className="flex-1 min-w-0 w-full text-[11px] bg-white border border-teal-300 rounded-md px-2 py-1 focus:outline-hidden focus:ring-2 focus:ring-teal-400/50 text-slate-800"
                        />
                        <button
                          type="submit"
                          disabled={isSavingNote}
                          className="p-1.5 rounded-md bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer shrink-0"
                          title="メモを保存"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingIssueId(null);
                          }}
                          className="p-1.5 rounded-md bg-slate-100 text-slate-500 hover:bg-slate-200 cursor-pointer shrink-0"
                          title="キャンセル"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : item.note ? (
                      <div className="mt-1.5 flex items-start gap-1 text-[11px] text-teal-800 bg-teal-50/70 border border-teal-200/70 rounded-md px-2 py-1">
                        <StickyNote className="w-3 h-3 text-teal-600 shrink-0 mt-0.5" />
                        <span className="line-clamp-2 break-words">{item.note}</span>
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </div>
        );
        if (placement === "sidebar" && typeof document !== "undefined") {
          return createPortal(panel, document.body);
        }
        return panel;
      })()}
    </div>
  );
}
