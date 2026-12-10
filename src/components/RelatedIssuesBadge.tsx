// 課題一覧・ボードカード用の関連課題リンク件数バッジ＆ホバープレビューコンポーネント
"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Link2 } from "lucide-react";
import { useUser } from "./UserContext";

interface RelatedIssuesBadgeProps {
  /** 閲覧可能な関連課題件数（0件以下は非表示） */
  relatedCount?: number;
  /** ホバー時に表示する関連課題キー一覧 */
  relatedKeys?: string[];
  /** クリック時のハンドラ（例: 課題詳細モーダルを開く） */
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  /** ポップオーバーの優先表示位置 */
  placement?: "top" | "bottom";
  /** バッジサイズ（ボードカード等の省スペース表示向け） */
  compact?: boolean;
}

/** 複数案件・複数タスクに波及する「ハブ課題」として視覚強調するしきい値 */
const HUB_HIGHLIGHT_THRESHOLD = 3;

export default function RelatedIssuesBadge({
  relatedCount = 0,
  relatedKeys = [],
  onClick,
  placement = "top",
  compact = false,
}: RelatedIssuesBadgeProps) {
  const { isMinimalUi } = useUser();
  const [isOpen, setIsOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; actualPlacement: "top" | "bottom" }>({
    top: 0,
    left: 0,
    actualPlacement: placement,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const isHub = relatedCount >= HUB_HIGHLIGHT_THRESHOLD;

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  // トリガー要素からポップオーバー座標を安全に計算（画面端はみ出し防止）
  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popupWidth = 260;
    const estimatedHeight = 100;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = rect.left + rect.width / 2 - popupWidth / 2;
    if (left < 8) left = 8;
    if (left + popupWidth > vw - 8) left = Math.max(8, vw - popupWidth - 8);

    let actualPlacement = placement;
    if (placement === "top" && rect.top < estimatedHeight + 16) {
      actualPlacement = "bottom";
    } else if (placement === "bottom" && rect.bottom + estimatedHeight + 16 > vh) {
      actualPlacement = "top";
    }

    const top = actualPlacement === "top" ? rect.top - 8 : rect.bottom + 8;
    setPos({ top, left, actualPlacement });
  }, [placement]);

  const handleMouseEnter = () => {
    clearTimers();
    openTimerRef.current = window.setTimeout(() => {
      updatePosition();
      setIsOpen(true);
    }, 120);
  };

  const handleMouseLeave = () => {
    clearTimers();
    closeTimerRef.current = window.setTimeout(() => {
      setIsOpen(false);
    }, 140);
  };

  if (!relatedCount || relatedCount <= 0) {
    return null;
  }

  const tooltipText =
    relatedKeys.length > 0
      ? `関連課題 ${relatedCount}件: ${relatedKeys.slice(0, 8).join(", ")}${
          relatedKeys.length > 8 ? ` 他${relatedKeys.length - 8}件` : ""
        }`
      : `関連課題 ${relatedCount}件`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          setIsOpen(false);
          onClick?.(e);
        }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onFocus={handleMouseEnter}
        onBlur={handleMouseLeave}
        title={tooltipText}
        aria-label={tooltipText}
        className={`inline-flex items-center gap-0.5 rounded border transition-colors cursor-pointer shrink-0 tabular-nums ${
          compact ? "px-1.5 py-0.5 text-[10px]" : "px-1.5 py-0.5 text-[11px]"
        } ${
          isMinimalUi
            ? "bg-[var(--min-surface-subtle)] text-[var(--min-text-muted)] border-[var(--min-border)] font-medium hover:bg-[var(--min-surface-hover)] hover:text-[var(--min-text)]"
            : isHub
            ? "bg-indigo-100 text-indigo-800 border-indigo-300 font-bold ring-1 ring-indigo-200/70 hover:bg-indigo-200/80"
            : "bg-slate-100 text-slate-600 border-slate-200 font-medium hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200"
        }`}
      >
        <Link2
          className={`w-3 h-3 shrink-0 ${
            isMinimalUi ? "text-[var(--min-text-subtle)]" : isHub ? "text-indigo-700" : "text-slate-500"
          }`}
        />
        <span>{relatedCount}</span>
      </button>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="tooltip"
            onMouseEnter={clearTimers}
            onMouseLeave={handleMouseLeave}
            style={{
              position: "fixed",
              top: `${pos.top}px`,
              left: `${pos.left}px`,
              width: "260px",
              transform: pos.actualPlacement === "top" ? "translateY(-100%)" : "none",
            }}
            className={
              isMinimalUi
                ? "z-[9999] bg-[var(--min-surface)] rounded-lg shadow-lg border border-[var(--min-border)] p-2.5 text-left pointer-events-auto text-[var(--min-text)]"
                : "z-[9999] bg-white rounded-xl shadow-xl border border-slate-200 p-2.5 text-left pointer-events-auto animate-fadeIn"
            }
          >
            <div
              className={`flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b ${
                isMinimalUi ? "border-[var(--min-border-subtle)]" : "border-slate-100"
              }`}
            >
              <span
                className={`inline-flex items-center gap-1 text-[11px] ${
                  isMinimalUi ? "font-medium text-[var(--min-text-secondary)]" : "font-bold text-slate-700"
                }`}
              >
                {!isMinimalUi && <Link2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                <span>関連課題 ({relatedCount}件)</span>
              </span>
              {!isMinimalUi && isHub && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                  複数関連
                </span>
              )}
            </div>

            {relatedKeys.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {relatedKeys.slice(0, 12).map((key) => (
                  <Link
                    key={key}
                    href={`/issues/${encodeURIComponent(key)}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsOpen(false);
                    }}
                    title={`課題 [${key}] を開く`}
                    className={
                      isMinimalUi
                        ? "font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--min-surface-subtle)] text-[var(--min-text)] border border-[var(--min-border)] hover:bg-[var(--min-surface-hover)] hover:border-[var(--min-text-muted)] hover:underline transition-colors cursor-pointer"
                        : "font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300 hover:underline transition-colors cursor-pointer"
                    }
                  >
                    {key}
                  </Link>
                ))}
                {relatedKeys.length > 12 && (
                  <span className="text-[10px] text-slate-400 self-center pl-0.5">
                    +{relatedKeys.length - 12}件
                  </span>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">クリックして関連課題一覧を表示</p>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
