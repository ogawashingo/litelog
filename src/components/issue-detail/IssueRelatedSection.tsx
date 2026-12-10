// 課題詳細（モーダル・個別ページ）共通の関連課題一覧＆追加・解除セクション（プロジェクト横断対応）
"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { Link2, Plus, Search, X, Loader2 } from "lucide-react";
import { Issue, RelatedIssue } from "@/types";
import { TypeBadge, StatusBadge } from "@/components/IssueBadge";
import { useUser } from "@/components/UserContext";
import { formatDueDateDisplay } from "@/lib/dateUtils";

interface IssueRelatedSectionProps {
  variant: "modal" | "page";
  currentIssueId: number;
  currentProjectId: number;
  relatedIssues: RelatedIssue[];
  isProjectArchived: boolean;
  onAddRelatedIssue: (targetIdOrKey: string | number) => Promise<{ ok: boolean; error?: string }>;
  onRemoveRelatedIssue: (targetIssueId: number) => Promise<boolean>;
  onSwitchIssue?: (target: { id: number; issue_key?: string | null }) => void;
}

export default function IssueRelatedSection({
  variant,
  currentIssueId,
  currentProjectId,
  relatedIssues,
  isProjectArchived,
  onAddRelatedIssue,
  onRemoveRelatedIssue,
  onSwitchIssue,
}: IssueRelatedSectionProps) {
  const { isMinimalUi } = useUser();
  const isModal = variant === "modal";

  const [isAdding, setIsAdding] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [candidates, setCandidates] = useState<Issue[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // 表示中の課題が切り替わったら追加フォームをリセット
  useEffect(() => {
    setIsAdding(false);
    setSearchQuery("");
    setCandidates([]);
    setErrorMsg("");
  }, [currentIssueId]);

  // 追加フォームを開いたときにフォーカス
  useEffect(() => {
    if (isAdding) {
      inputRef.current?.focus();
    }
  }, [isAdding]);

  // アクセス権のあるプロジェクト横断で課題候補をインクリメンタル検索
  useEffect(() => {
    if (!isAdding) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setCandidates([]);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        setIsSearching(true);
        const res = await fetch(
          `/api/issues?q=${encodeURIComponent(trimmed)}&limit=10`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          setCandidates([]);
          return;
        }
        const data = await res.json();
        const rawItems: Issue[] = Array.isArray(data)
          ? data
          : Array.isArray(data?.items)
          ? data.items
          : [];
        const linkedIds = new Set(relatedIssues.map((r) => r.id));
        const filtered = rawItems.filter(
          (item) => item.id !== currentIssueId && !linkedIds.has(item.id)
        );
        setCandidates(filtered);
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          console.error("関連課題候補の検索エラー:", err);
        }
      } finally {
        setIsSearching(false);
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isAdding, searchQuery, currentIssueId, relatedIssues]);

  // 候補選択または課題キー直接入力で関連課題を追加
  const handleSubmitAdd = async (targetIdOrKey: string | number) => {
    if (isSubmitting) return;
    setErrorMsg("");
    setIsSubmitting(true);
    try {
      const result = await onAddRelatedIssue(targetIdOrKey);
      if (result.ok) {
        setSearchQuery("");
        setCandidates([]);
        setIsAdding(false);
      } else {
        setErrorMsg(result.error || "関連課題の追加に失敗しました");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // フォーム送信（課題キーの直接入力に対応）
  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setErrorMsg("課題キーまたはキーワードを入力してください");
      return;
    }
    // 課題キー形式ならそのまま送信、そうでなければ先頭候補があれば選択
    if (/^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(trimmed)) {
      await handleSubmitAdd(trimmed.toUpperCase());
      return;
    }
    if (candidates.length === 1) {
      await handleSubmitAdd(candidates[0].id);
      return;
    }
    await handleSubmitAdd(trimmed);
  };

  // 関連課題の解除（誤操作防止のため確認ダイアログを表示）
  const handleRemove = async (e: React.MouseEvent, target: RelatedIssue) => {
    e.preventDefault();
    e.stopPropagation();
    if (removingId !== null) return;
    const confirmed = window.confirm(
      `関連課題 [${target.issue_key}] ${target.title} の紐づけを解除しますか？`
    );
    if (!confirmed) return;
    setRemovingId(target.id);
    try {
      await onRemoveRelatedIssue(target.id);
    } finally {
      setRemovingId(null);
    }
  };

  // 開始日・期限日の表示文字列を生成
  const formatPeriod = (startDate: string | null, dueDate: string | null): string | null => {
    if (startDate && dueDate) {
      return `${formatDueDateDisplay(startDate)}〜${formatDueDateDisplay(dueDate)}`;
    }
    if (dueDate) {
      return `〜${formatDueDateDisplay(dueDate)}`;
    }
    if (startDate) {
      return `${formatDueDateDisplay(startDate)}〜`;
    }
    return null;
  };

  return (
    <div
      className={
        isModal
          ? `space-y-2 ${relatedIssues.length === 0 && !isAdding ? "hidden sm:block" : ""}`
          : `space-y-2 pt-3 border-t border-slate-100 ${relatedIssues.length === 0 && !isAdding ? "hidden sm:block" : ""}`
      }
    >
      <div className="flex items-center justify-between">
        {isModal ? (
          <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            {!isMinimalUi && <Link2 className="w-3.5 h-3.5 text-indigo-600" />}
            <span>関連課題 ({relatedIssues.length})</span>
          </h4>
        ) : (
          <h3 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
            {!isMinimalUi && <Link2 className="w-3.5 h-3.5 text-indigo-600" />}
            <span>関連課題 ({relatedIssues.length})</span>
          </h3>
        )}
        <div className="flex items-center gap-2">
          {!isMinimalUi && isModal && relatedIssues.length > 0 && !isAdding && (
            <span className="text-[11px] text-slate-400">クリックで関連課題を開く</span>
          )}
          {!isProjectArchived && !isAdding && (
            <button
              type="button"
              onClick={() => {
                setIsAdding(true);
                setErrorMsg("");
              }}
              className={
                isModal
                  ? "inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded transition-colors cursor-pointer"
                  : "inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors cursor-pointer"
              }
            >
              <Plus className={isModal ? "w-3 h-3" : "w-3.5 h-3.5"} />
              <span>関連課題を追加</span>
            </button>
          )}
        </div>
      </div>

      {/* 関連課題一覧 */}
      {relatedIssues.length > 0 && (
        <div
          className={
            isMinimalUi
              ? "border-t border-b border-[var(--min-border)] divide-y divide-[var(--min-border-subtle)] text-xs"
              : isModal
              ? "bg-slate-50 border border-slate-200 rounded-lg divide-y divide-slate-200 overflow-hidden"
              : "divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs"
          }
        >
          {relatedIssues.map((item) => {
            const isCrossProject = item.project_id !== currentProjectId;
            const periodLabel = formatPeriod(item.start_date, item.due_date);

            const rowContent = (
              <>
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {!isMinimalUi && isCrossProject && (
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-white border border-slate-200 text-slate-600 shrink-0 max-w-[120px] truncate"
                      title={`プロジェクト: ${item.project_name}`}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.project_color || "#4f46e5" }}
                      />
                      <span className="truncate">{item.project_name}</span>
                    </span>
                  )}
                  <span className={isMinimalUi ? "w-10 shrink-0" : "shrink-0"}>
                    <TypeBadge type={item.issue_type} showLabel={false} />
                  </span>
                  {isModal ? (
                    <a
                      href={`/issues/${item.issue_key}`}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey) {
                          e.preventDefault();
                          e.stopPropagation();
                          onSwitchIssue?.(item);
                        }
                      }}
                      className={
                        isMinimalUi
                          ? "font-mono text-[11px] text-[var(--min-text-muted)] group-hover:text-[var(--min-text)] group-hover:underline w-20 shrink-0 truncate"
                          : "font-mono font-bold text-indigo-700 group-hover:text-indigo-900 group-hover:underline shrink-0"
                      }
                    >
                      {item.issue_key}
                    </a>
                  ) : (
                    <span
                      className={
                        isMinimalUi
                          ? "font-mono text-[11px] text-[var(--min-text-muted)] group-hover:text-[var(--min-text)] group-hover:underline w-20 shrink-0 truncate"
                          : "font-mono font-bold text-indigo-600 group-hover:underline shrink-0"
                      }
                    >
                      {item.issue_key}
                    </span>
                  )}
                  <span
                    className={
                      isMinimalUi
                        ? "text-[var(--min-text)] truncate font-normal"
                        : "text-slate-800 group-hover:text-slate-900 truncate font-medium"
                    }
                  >
                    {item.title}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {isMinimalUi ? (
                    <>
                      <span className="hidden sm:inline-block text-[11px] text-[var(--min-text-muted)] w-20 text-right truncate">
                        {item.assignee_name || "—"}
                      </span>
                      <span className="w-16 shrink-0">
                        <StatusBadge status={item.status} />
                      </span>
                      <span className="hidden md:inline-block text-[11px] text-[var(--min-text-subtle)] font-mono tabular-nums w-20 text-right">
                        {item.due_date ? formatDueDateDisplay(item.due_date) : "—"}
                      </span>
                    </>
                  ) : (
                    <>
                      {item.assignee_name && (
                        <span className="hidden sm:inline-block text-[11px] text-slate-600 bg-white border border-slate-200 px-1.5 py-0.5 rounded">
                          {item.assignee_name}
                        </span>
                      )}
                      <StatusBadge status={item.status} />
                      {periodLabel && (
                        <span className="hidden md:inline-block text-[11px] text-slate-500 font-mono">
                          {periodLabel}
                        </span>
                      )}
                    </>
                  )}
                  {!isProjectArchived && (
                    <button
                      type="button"
                      onClick={(e) => handleRemove(e, item)}
                      disabled={removingId === item.id}
                      className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer disabled:opacity-50"
                      title={`[${item.issue_key}] との関連付けを解除`}
                      aria-label={`${item.issue_key}との関連付けを解除`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </>
            );

            if (isModal) {
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSwitchIssue?.(item)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSwitchIssue?.(item);
                    }
                  }}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-indigo-50/70 transition-colors cursor-pointer group select-none"
                  title={`関連課題 [${item.issue_key}] を開く`}
                >
                  {rowContent}
                </div>
              );
            }

            return (
              <Link
                key={item.id}
                href={`/issues/${item.issue_key}`}
                className="px-3 py-2 bg-white hover:bg-indigo-50/60 flex items-center justify-between gap-3 transition-colors group cursor-pointer"
                title={`関連課題 [${item.issue_key}] を開く`}
              >
                {rowContent}
              </Link>
            );
          })}
        </div>
      )}

      {/* 関連課題が0件で追加フォームも閉じている場合の案内 */}
      {relatedIssues.length === 0 && !isAdding && (
        <div
          className={
            isModal
              ? "text-xs text-slate-400 italic bg-slate-50/60 border border-dashed border-slate-200 rounded-lg px-3 py-2"
              : "text-xs text-slate-400 italic bg-slate-50/60 border border-dashed border-slate-200 rounded-xl px-3 py-2"
          }
        >
          関連課題はまだありません（別プロジェクトの課題も紐づけできます）
        </div>
      )}

      {/* 関連課題追加インラインフォーム */}
      {isAdding && !isProjectArchived && (
        <form
          onSubmit={handleFormSubmit}
          className="bg-indigo-50/50 border border-indigo-200 rounded-lg p-3 space-y-2"
        >
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setErrorMsg("");
                }}
                placeholder="課題キー（例: EC_NEW-26）または件名で検索..."
                disabled={isSubmitting}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 text-slate-800"
              />
              {isSearching && (
                <Loader2 className="w-3.5 h-3.5 text-indigo-500 animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
              )}
            </div>
            <button
              type="submit"
              disabled={isSubmitting || !searchQuery.trim()}
              className="px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-md transition-colors cursor-pointer shrink-0"
            >
              {isSubmitting ? "追加中..." : "追加"}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsAdding(false);
                setSearchQuery("");
                setCandidates([]);
                setErrorMsg("");
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors cursor-pointer shrink-0"
            >
              キャンセル
            </button>
          </div>

          {errorMsg && (
            <p className="text-xs text-red-600 font-medium">{errorMsg}</p>
          )}

          {/* 横断検索候補リスト */}
          {candidates.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-md divide-y divide-slate-100 max-h-48 overflow-y-auto shadow-xs">
              {candidates.map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleSubmitAdd(cand.id)}
                  className="w-full px-2.5 py-2 text-left text-xs hover:bg-indigo-50 flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {cand.project_name && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600 shrink-0 max-w-[110px] truncate">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: cand.project_color || "#4f46e5" }}
                        />
                        <span className="truncate">{cand.project_name}</span>
                      </span>
                    )}
                    <span className="font-mono font-bold text-indigo-700 shrink-0">
                      {cand.issue_key}
                    </span>
                    <span className="text-slate-700 truncate">{cand.title}</span>
                  </div>
                  <StatusBadge status={cand.status} />
                </button>
              ))}
            </div>
          )}

          {searchQuery.trim() && !isSearching && candidates.length === 0 && (
            <p className="text-[11px] text-slate-500">
              候補が見つかりませんでした（アクセス権のある課題のみ検索されます）
            </p>
          )}
        </form>
      )}
    </div>
  );
}
