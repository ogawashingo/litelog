// ガントチャート上部ツールバー（フィルター・期間操作・スケール切替・ペイン開閉コントロール）
"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Search,
  CheckCircle2,
  Maximize2,
  Minimize2,
  GitBranch,
  Archive,
  SlidersHorizontal,
} from "lucide-react";
import { Project, IssueStatus, IssueType, IssuePriority, User } from "@/types";
import { DatePicker } from "../DatePicker";
import { parseDateString, formatDateString } from "@/lib/dateUtils";
import {
  ViewScale,
  DEFAULT_LEFT_PANE_WIDTH,
  isScaleAllowedForSpan,
} from "./ganttUtils";
import { AssigneeCounts } from "@/lib/assigneeUtils";
import { useUser } from "../UserContext";

interface GanttToolbarProps {
  currentProject: Project | null;
  isArchived: boolean;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  filterAssignee: string;
  onChangeFilterAssignee: (v: string) => void;
  currentUser: User | null;
  users: User[];
  assigneeCounts?: AssigneeCounts;
  filterType: IssueType | "all";
  onChangeFilterType: (v: IssueType | "all") => void;
  filterStatus: IssueStatus | "all";
  onChangeFilterStatus: (v: IssueStatus | "all") => void;
  filterPriority: IssuePriority | "all";
  onChangeFilterPriority: (v: IssuePriority | "all") => void;
  showClosed?: boolean;
  onToggleShowClosed?: () => void;
  onShiftPeriod: (monthsDelta: number) => void;
  onGoToToday: () => void;
  startDate: Date;
  onChangeStartDate: (nextD: Date) => void;
  span: number;
  onChangeSpan: (nextSpan: number) => void;
  scale: ViewScale;
  onChangeScale: (nextScale: ViewScale) => void;
  withParentRelation: boolean;
  onChangeWithParentRelation: (val: boolean) => void;
  isLeftPaneOpen: boolean;
  onToggleLeftPane: () => void;
  leftPaneWidth: number;
  onResetSplitter: () => void;
}

export default function GanttToolbar({
  currentProject,
  isArchived,
  searchQuery,
  onChangeSearchQuery,
  filterAssignee,
  onChangeFilterAssignee,
  currentUser,
  users,
  assigneeCounts,
  filterType,
  onChangeFilterType,
  filterStatus,
  onChangeFilterStatus,
  filterPriority,
  onChangeFilterPriority,
  showClosed = true,
  onToggleShowClosed,
  onShiftPeriod,
  onGoToToday,
  startDate,
  onChangeStartDate,
  span,
  onChangeSpan,
  scale,
  onChangeScale,
  withParentRelation,
  onChangeWithParentRelation,
  isLeftPaneOpen,
  onToggleLeftPane,
  leftPaneWidth,
  onResetSplitter,
}: GanttToolbarProps) {
  const { isMinimalUi } = useUser();
  const [isMinimalFilterOpen, setIsMinimalFilterOpen] = useState(false);
  const minimalFilterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isMinimalFilterOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (minimalFilterRef.current && !minimalFilterRef.current.contains(e.target as Node)) {
        setIsMinimalFilterOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMinimalFilterOpen(false);
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMinimalFilterOpen]);

  return (
    <div
      className={
        isMinimalUi
          ? "sticky top-[var(--app-header-height,0px)] z-20 bg-[var(--min-bg)] border-b border-[var(--min-border)] px-0 pt-0 pb-3"
          : "sticky top-[var(--app-header-height,56px)] z-20 bg-white/95 backdrop-blur-md rounded-xl shadow-sm border border-indigo-100/80 p-3 sm:p-4 transition-shadow"
      }
    >
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {/* 左側: プロジェクト情報 */}
        <div className="flex items-center gap-2.5 min-w-0">
          {!isMinimalUi && (
            <div
              className="w-3.5 h-6 rounded-sm shrink-0"
              style={{ backgroundColor: currentProject?.color || "#4f46e5" }}
            />
          )}
          <h2
            className={
              isMinimalUi
                ? "text-[22px] font-semibold tracking-tight leading-tight text-[var(--min-text)] flex items-baseline gap-2.5 min-w-0"
                : "text-lg sm:text-xl font-bold text-slate-800 flex items-center gap-2 min-w-0"
            }
          >
            <span className="truncate">{currentProject ? currentProject.name : "すべてのプロジェクト"}</span>
            {currentProject && (
              <span
                className={
                  isMinimalUi
                    ? "font-mono text-[13px] font-normal text-[var(--min-text-subtle)] tabular-nums shrink-0"
                    : "text-xs sm:text-sm font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200 shrink-0"
                }
              >
                {currentProject.key}
              </span>
            )}
            {isArchived && (
              <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded bg-slate-200 text-slate-700 shrink-0">
                {!isMinimalUi && <Archive className="w-3 h-3" />}
                <span>アーカイブ</span>
              </span>
            )}
          </h2>
        </div>

        {/* 右側: 検索・フィルターツールバー（新UI時は4つのプルダウンを「絞り込み」1つに格納） */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* 検索入力 */}
          <div className="relative min-w-[130px] flex-1 sm:flex-none sm:w-36 lg:w-40 xl:w-44">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="課題を検索..."
              value={searchQuery}
              onChange={(e) => onChangeSearchQuery(e.target.value)}
              className={
                isMinimalUi
                  ? "w-full text-[13px] pl-8 pr-3 py-1 border border-[var(--min-border)] rounded bg-[var(--min-surface-subtle)] text-[var(--min-text)] placeholder:text-[var(--min-text-subtle)] focus:outline-hidden focus:border-[var(--min-text-muted)]"
                  : "w-full text-sm pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              }
            />
          </div>

          {isMinimalUi ? (
            <div className="relative" ref={minimalFilterRef}>
              {(() => {
                const activeCount =
                  (filterAssignee !== "all" ? 1 : 0) +
                  (filterType !== "all" ? 1 : 0) +
                  (filterStatus !== "all" ? 1 : 0) +
                  (filterPriority !== "all" ? 1 : 0);
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => setIsMinimalFilterOpen((v) => !v)}
                      aria-expanded={isMinimalFilterOpen}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[13px] transition-colors cursor-pointer ${
                        isMinimalFilterOpen || activeCount > 0
                          ? "bg-[var(--min-surface-hover)] text-[var(--min-text)] font-medium"
                          : "text-[var(--min-text-secondary)] hover:bg-[var(--min-surface-hover)]"
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>絞り込み</span>
                      {activeCount > 0 && (
                        <span className="text-[11px] px-1.5 rounded bg-[var(--min-accent)] text-[var(--min-accent-fg)] tabular-nums">
                          {activeCount}
                        </span>
                      )}
                    </button>

                    {isMinimalFilterOpen && (
                      <>
                        {/* スマホ幅用：背景タップで閉じるオーバーレイ */}
                        <div
                          className="fixed inset-0 z-40 bg-black/25 sm:hidden"
                          onClick={() => setIsMinimalFilterOpen(false)}
                          aria-hidden="true"
                        />
                        <div className="fixed inset-x-3 top-16 z-50 w-auto max-h-[calc(100dvh-5rem)] overflow-y-auto sm:absolute sm:inset-x-auto sm:right-0 sm:top-9 sm:z-30 sm:w-72 sm:max-h-[80vh] rounded-lg sm:rounded bg-[var(--min-surface)] border border-[var(--min-border)] shadow-xl sm:shadow-lg p-3.5 space-y-3 text-xs text-[var(--min-text)]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium">ガント絞り込み</span>
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onChangeFilterAssignee("all");
                                  onChangeFilterType("all");
                                  onChangeFilterStatus("all");
                                  onChangeFilterPriority("all");
                                }}
                                className="text-[11px] text-[var(--min-text-muted)] hover:text-[var(--min-text)] cursor-pointer"
                              >
                                リセット
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsMinimalFilterOpen(false)}
                                className="sm:hidden text-[11px] font-medium text-[var(--min-text-muted)] hover:text-[var(--min-text)] cursor-pointer"
                              >
                                閉じる
                              </button>
                            </div>
                          </div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="space-y-1">
                            <span className="text-[11px] text-[var(--min-text-muted)]">担当者</span>
                            <select
                              value={filterAssignee}
                              onChange={(e) => onChangeFilterAssignee(e.target.value)}
                              className="w-full px-2 py-1.5 rounded border border-[var(--min-border)] bg-[var(--min-surface-subtle)] text-xs text-[var(--min-text)]"
                            >
                              <option value="all">
                                すべて{assigneeCounts ? ` (${assigneeCounts.totalCount})` : ""}
                              </option>
                              {currentUser && (
                                <option value="me">
                                  自分{assigneeCounts ? ` (${assigneeCounts.myCount})` : ""}
                                </option>
                              )}
                              <option value="unassigned">
                                未割当{assigneeCounts ? ` (${assigneeCounts.unassignedCount})` : ""}
                              </option>
                              {users.map((u) => (
                                <option key={u.id} value={String(u.id)}>
                                  {u.name}
                                  {assigneeCounts ? ` (${assigneeCounts.userCountMap[u.id] || 0})` : ""}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] text-[var(--min-text-muted)]">状態</span>
                            <select
                              value={filterStatus}
                              onChange={(e) => onChangeFilterStatus(e.target.value as IssueStatus | "all")}
                              className="w-full px-2 py-1.5 rounded border border-[var(--min-border)] bg-[var(--min-surface-subtle)] text-xs text-[var(--min-text)]"
                            >
                              <option value="all">すべて</option>
                              <option value="open">未対応</option>
                              <option value="in_progress">処理中</option>
                              <option value="resolved">処理済み</option>
                              <option value="closed">完了</option>
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] text-[var(--min-text-muted)]">種別</span>
                            <select
                              value={filterType}
                              onChange={(e) => onChangeFilterType(e.target.value as IssueType | "all")}
                              className="w-full px-2 py-1.5 rounded border border-[var(--min-border)] bg-[var(--min-surface-subtle)] text-xs text-[var(--min-text)]"
                            >
                              <option value="all">すべて</option>
                              <option value="task">タスク</option>
                              <option value="bug">バグ</option>
                              <option value="request">要望</option>
                              <option value="other">その他</option>
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] text-[var(--min-text-muted)]">優先度</span>
                            <select
                              value={filterPriority}
                              onChange={(e) => onChangeFilterPriority(e.target.value as IssuePriority | "all")}
                              className="w-full px-2 py-1.5 rounded border border-[var(--min-border)] bg-[var(--min-surface-subtle)] text-xs text-[var(--min-text)]"
                            >
                              <option value="all">すべて</option>
                              <option value="high">高</option>
                              <option value="medium">中</option>
                              <option value="low">低</option>
                            </select>
                          </label>
                        </div>
                      </div>
                      </>
                    )}
                  </>
                );
              })()}
            </div>
          ) : (
            <>
              {/* 担当者フィルター */}
              <select
                value={filterAssignee}
                onChange={(e) => onChangeFilterAssignee(e.target.value)}
                className="text-sm bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              >
                <option value="all">
                  担当者: すべて{assigneeCounts ? ` (${assigneeCounts.totalCount}件)` : ""}
                </option>
                {currentUser && (
                  <option value="me">
                    担当者: 自分 ({currentUser.name}){assigneeCounts ? ` (${assigneeCounts.myCount}件)` : ""}
                  </option>
                )}
                <option value="unassigned">
                  担当者: 未割当{assigneeCounts ? ` (${assigneeCounts.unassignedCount}件)` : ""}
                </option>
                {users.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    担当者: {u.name}{assigneeCounts ? ` (${assigneeCounts.userCountMap[u.id] || 0}件)` : ""}
                  </option>
                ))}
              </select>

              {/* 種別フィルター */}
              <select
                value={filterType}
                onChange={(e) => onChangeFilterType(e.target.value as IssueType | "all")}
                className="text-sm bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              >
                <option value="all">種別: すべて</option>
                <option value="task">タスク</option>
                <option value="bug">バグ</option>
                <option value="request">要望</option>
                <option value="other">その他</option>
              </select>

              {/* 状態フィルター */}
              <select
                value={filterStatus}
                onChange={(e) => onChangeFilterStatus(e.target.value as IssueStatus | "all")}
                className="text-sm bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              >
                <option value="all">状態: すべて</option>
                <option value="open">未対応</option>
                <option value="in_progress">処理中</option>
                <option value="resolved">処理済み</option>
                <option value="closed">完了</option>
              </select>

              {/* 優先度フィルター */}
              <select
                value={filterPriority}
                onChange={(e) => onChangeFilterPriority(e.target.value as IssuePriority | "all")}
                className="text-sm bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              >
                <option value="all">優先度: すべて</option>
                <option value="high">高</option>
                <option value="medium">中</option>
                <option value="low">低</option>
              </select>
            </>
          )}
        </div>
      </div>

      {/* ガントチャート専用コントローラー行（開始日 / スパン / スケール / 親子関係） */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 pt-2.5 mt-2.5 border-t ${
          isMinimalUi ? "border-[var(--min-border-subtle)]" : "border-slate-100"
        }`}
      >
        {/* 左側グループ：期間移動と開始日・表示期間・スケール切替（日・週・月） */}
        <div className="flex flex-wrap items-center gap-3">
          {/* 前へ / 今日 / 次へ */}
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => onShiftPeriod(-1)}
              className={
                isMinimalUi
                  ? "h-[28px] w-[28px] flex items-center justify-center rounded hover:bg-[var(--min-surface-hover)] text-[var(--min-text-muted)] hover:text-[var(--min-text)] transition-colors cursor-pointer"
                  : "h-[30px] w-[30px] flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-600 border border-slate-300 transition-colors cursor-pointer"
              }
              title="1ヶ月前へ移動"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={onGoToToday}
              className={
                isMinimalUi
                  ? "h-[28px] flex items-center gap-1 px-2 text-xs font-medium text-[var(--min-text)] bg-transparent hover:bg-[var(--min-surface-hover)] rounded transition-colors cursor-pointer"
                  : "h-[30px] flex items-center gap-1 px-2.5 text-sm font-semibold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-300 rounded-lg transition-colors cursor-pointer"
              }
              title="今日の日付へ移動"
            >
              {!isMinimalUi && <CalendarIcon className="w-3.5 h-3.5 text-indigo-600" />}
              <span>今日</span>
            </button>
            <button
              onClick={() => onShiftPeriod(1)}
              className={
                isMinimalUi
                  ? "h-[28px] w-[28px] flex items-center justify-center rounded hover:bg-[var(--min-surface-hover)] text-[var(--min-text-muted)] hover:text-[var(--min-text)] transition-colors cursor-pointer"
                  : "h-[30px] w-[30px] flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-600 border border-slate-300 transition-colors cursor-pointer"
              }
              title="1ヶ月先へ移動"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* 開始日指定（startDate） */}
          <div className="flex items-center gap-1 text-xs">
            <span className={isMinimalUi ? "text-[var(--min-text-muted)]" : "text-slate-500 font-semibold text-sm"}>
              開始日:
            </span>
            <DatePicker
              value={formatDateString(startDate)}
              onChange={(nextStr) => {
                if (nextStr) {
                  const nextD = parseDateString(nextStr);
                  onChangeStartDate(nextD);
                }
              }}
              allowClear={false}
              variant={isMinimalUi ? "minimal" : "default"}
            />
          </div>

          {/* 表示スパン指定（span） */}
          <div className="flex items-center gap-1 text-xs">
            <span className={isMinimalUi ? "text-[var(--min-text-muted)]" : "text-slate-500 font-semibold text-sm"}>
              期間:
            </span>
            <select
              value={span}
              onChange={(e) => {
                const nextSpan = Number(e.target.value);
                onChangeSpan(nextSpan);
              }}
              className={
                isMinimalUi
                  ? "h-[28px] bg-transparent border border-transparent hover:bg-[var(--min-surface-hover)] rounded px-1.5 text-xs text-[var(--min-text)] font-medium cursor-pointer focus:outline-hidden"
                  : "h-[30px] bg-white border border-slate-300 rounded-lg px-2 text-sm text-slate-700 font-semibold cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              }
            >
              <option value={1}>1ヶ月</option>
              <option value={3}>3ヶ月</option>
              <option value={6}>6ヶ月</option>
            </select>
          </div>

          {/* スケール切替ボタングループ (scale=days/weeks/months) */}
          <div
            className={
              isMinimalUi
                ? "h-[28px] flex items-center gap-0.5 text-xs"
                : "h-[30px] flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-sm"
            }
          >
            {[
              { value: "days" as ViewScale, label: "日" },
              { value: "weeks" as ViewScale, label: "週" },
              { value: "months" as ViewScale, label: "月" },
            ].map((item) => {
              const isDisabled = !isScaleAllowedForSpan(span, item.value);
              return (
                <button
                  key={item.value}
                  onClick={() => onChangeScale(item.value)}
                  disabled={isDisabled}
                  title={
                    isDisabled
                      ? `表示期間が${span}ヶ月のときは${item.label}表示を使用できません`
                      : undefined
                  }
                  className={
                    isMinimalUi
                      ? `h-[24px] px-2 flex items-center justify-center rounded transition-colors ${
                          isDisabled
                            ? "text-[var(--min-text-subtle)] opacity-40 cursor-not-allowed"
                            : scale === item.value
                            ? "bg-[var(--min-surface-hover)] text-[var(--min-text)] font-medium cursor-pointer"
                            : "text-[var(--min-text-muted)] hover:text-[var(--min-text)] cursor-pointer"
                        }`
                      : `h-[24px] px-2.5 flex items-center justify-center rounded-md font-semibold transition-all ${
                          isDisabled
                            ? "text-slate-400 opacity-50 cursor-not-allowed"
                            : scale === item.value
                            ? "bg-white text-indigo-800 shadow-xs cursor-pointer"
                            : "text-slate-600 hover:text-slate-900 cursor-pointer"
                        }`
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 右側グループ：完了課題トグル ・ 親子課題トグル(withParentRelation) ・ 一覧開閉 */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* 完了課題の表示切り替え */}
          {onToggleShowClosed && (
            <label
              className={
                isMinimalUi
                  ? "h-[30px] flex items-center gap-1.5 text-xs font-medium text-[var(--min-text-secondary)] cursor-pointer select-none px-1.5 rounded-md hover:bg-[var(--min-surface-hover)] transition-colors"
                  : "h-[30px] flex items-center gap-1.5 text-sm font-semibold text-slate-700 cursor-pointer select-none bg-slate-50 hover:bg-slate-100 border border-slate-300 px-2.5 rounded-lg transition-colors"
              }
            >
              <input
                type="checkbox"
                checked={Boolean(showClosed)}
                onChange={onToggleShowClosed}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
              />
              {!isMinimalUi && (
                <CheckCircle2
                  className={`w-3.5 h-3.5 ${showClosed ? "text-indigo-600" : "text-slate-400"}`}
                />
              )}
              <span>完了を含む</span>
            </label>
          )}

          {/* 親子課題関連の表示切り替え (withParentRelation) */}
          <label
            className={
              isMinimalUi
                ? "h-[30px] flex items-center gap-1.5 text-xs font-medium text-[var(--min-text-secondary)] cursor-pointer select-none px-1.5 rounded-md hover:bg-[var(--min-surface-hover)] transition-colors"
                : "h-[30px] flex items-center gap-1.5 text-sm font-semibold text-slate-700 cursor-pointer select-none bg-slate-50 hover:bg-slate-100 border border-slate-300 px-2.5 rounded-lg transition-colors"
            }
          >
            <input
              type="checkbox"
              checked={withParentRelation}
              onChange={(e) => onChangeWithParentRelation(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
            />
            {!isMinimalUi && <GitBranch className="w-3.5 h-3.5 text-indigo-600" />}
            <span>親子課題を表示</span>
          </label>

          {/* 左側課題リストの開閉ボタン */}
          <button
            onClick={onToggleLeftPane}
            className={
              isMinimalUi
                ? "h-[30px] flex items-center gap-1 text-xs text-[var(--min-text-muted)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface-hover)] px-2 rounded-md transition-colors cursor-pointer"
                : "h-[30px] flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-300 px-2.5 rounded-lg transition-colors cursor-pointer"
            }
            title={isLeftPaneOpen ? "課題一覧テーブルを折りたたむ" : "課題一覧テーブルを展開する"}
          >
            {isLeftPaneOpen ? (
              <>
                {!isMinimalUi && <Minimize2 className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">一覧を縮小</span>
              </>
            ) : (
              <>
                {!isMinimalUi && <Maximize2 className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">一覧を展開</span>
              </>
            )}
          </button>

          {/* 一覧幅が変更されている場合の幅リセットボタン */}
          {isLeftPaneOpen && leftPaneWidth !== DEFAULT_LEFT_PANE_WIDTH && (
            <button
              onClick={onResetSplitter}
              className="text-[11px] text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-1 rounded transition-colors cursor-pointer"
              title="一覧テーブルの幅を標準サイズに戻す"
            >
              幅リセット
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
