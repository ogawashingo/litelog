// ガントチャート右ペイン（タイムラインヘッダー・グリッド背景・課題バー描画）
"use client";

import React from "react";
import { Plus } from "lucide-react";
import { Issue } from "@/types";
import { useUser } from "@/components/UserContext";
import { getJapaneseHoliday } from "@/lib/holidayUtils";
import { formatDateString, getWeekendInfo, getWeekdayJa } from "@/lib/dateUtils";
import {
  ViewScale,
  MonthGroup,
  WeekGroup,
  DisplayRow,
  DragState,
  ROW_HEIGHT,
  STATUS_BAR_STYLES,
  MINIMAL_STATUS_BAR_STYLES,
  calculateRowBarLayout,
  estimateLabelWidth,
} from "./ganttUtils";

interface GanttTimelineProps {
  timelineScrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  dateRange: Date[];
  cellWidth: number;
  monthGroups: MonthGroup[];
  weekGroups: WeekGroup[];
  scale: ViewScale;
  todayStr: string;
  showHolidays: boolean;
  weekStart: string;
  displayRows: DisplayRow[];
  hoveredIssueId: number | null;
  onHoverIssue: (id: number | null) => void;
  dragState: DragState | null;
  withParentRelation: boolean;
  timelineStartDate: Date;
  onOpenDetail: (issue: Issue) => void;
  onBarMouseDown: (
    e: React.MouseEvent,
    issue: Issue,
    mode: "move" | "resize-start" | "resize-end"
  ) => void;
  onSetDefaultDates: (issue: Issue) => void;
}

export default function GanttTimeline({
  timelineScrollRef,
  onScroll,
  dateRange,
  cellWidth,
  monthGroups,
  weekGroups,
  scale,
  todayStr,
  showHolidays,
  weekStart,
  displayRows,
  hoveredIssueId,
  onHoverIssue,
  dragState,
  withParentRelation,
  timelineStartDate,
  onOpenDetail,
  onBarMouseDown,
  onSetDefaultDates,
}: GanttTimelineProps) {
  const { isMinimalUi } = useUser();
  const totalTimelineWidth = dateRange.length * cellWidth;

  return (
    <div className="flex-1 min-w-0 overflow-hidden flex flex-col bg-white">
      <div
        ref={timelineScrollRef}
        onScroll={onScroll}
        className="overflow-x-auto overflow-y-auto overscroll-contain max-h-[calc(100vh-var(--app-header-height,56px)-230px)] min-h-[300px] relative select-none"
      >
        {/* タイムライン全体の幅を持つラッパー */}
        <div
          style={{ width: `${totalTimelineWidth}px` }}
          className="relative min-w-full"
        >
          {/* ---------- タイムラインヘッダー（2段：年月 ＆ 日/週/月ラベル） ---------- */}
          <div
            className={`sticky top-0 z-20 border-b ${
              isMinimalUi
                ? "bg-[var(--min-bg)] border-[var(--min-border)]"
                : "bg-gray-50 border-gray-200"
            }`}
          >
            {/* 1段目：年月グループ */}
            <div
              className={`flex border-b text-xs h-[26px] ${
                isMinimalUi
                  ? "border-[var(--min-border-subtle)] text-[var(--min-text-secondary)] font-medium"
                  : "border-gray-200 font-bold text-slate-800"
              }`}
            >
              {monthGroups.map((g, idx) => (
                <div
                  key={idx}
                  style={{ width: `${g.daysCount * cellWidth}px` }}
                  className={
                    isMinimalUi
                      ? "px-2 flex items-center border-r border-[var(--min-border-subtle)] truncate bg-[var(--min-bg)] text-[var(--min-text)] font-medium"
                      : "px-2 flex items-center border-r border-gray-300 truncate bg-gray-100/90 text-slate-900 font-extrabold"
                  }
                >
                  <span className={isMinimalUi ? "tabular-nums" : "font-extrabold tracking-wide"}>
                    {g.year}年 {g.month}月
                  </span>
                </div>
              ))}
            </div>

            {/* 2段目：スケールに応じた目盛り */}
            {scale === "days" && (
              <div className="flex text-xs h-[26px]">
                {dateRange.map((d, idx) => {
                  const dateStr = formatDateString(d);
                  const isToday = dateStr === todayStr;
                  const weekend = getWeekendInfo(d);
                  const dayNum = d.getDate();
                  const weekday = getWeekdayJa(d);
                  const holidayName = showHolidays ? getJapaneseHoliday(d) : null;
                  const isHoliday = Boolean(holidayName);

                  let colBg = "bg-white";
                  let textColor = "text-gray-600";
                  if (weekend.isSaturday) {
                    colBg = "bg-blue-50/70";
                    textColor = "text-blue-600";
                  } else if (weekend.isSunday || isHoliday) {
                    colBg = "bg-rose-50/70";
                    textColor = "text-rose-600 font-bold";
                  }

                  const cellTooltip = holidayName
                    ? `${dateStr} (${weekday}・祝日: ${holidayName})`
                    : `${dateStr} (${weekday})`;

                  return (
                    <div
                      key={idx}
                      style={{ width: `${cellWidth}px` }}
                      className={`shrink-0 flex flex-col items-center justify-center border-r border-slate-200 ${colBg} ${
                        isToday ? "bg-indigo-100/80 font-bold" : ""
                      }`}
                      title={cellTooltip}
                    >
                      <span
                        className={`leading-none font-semibold ${
                          isToday ? "text-indigo-900 font-extrabold" : textColor
                        }`}
                      >
                        {dayNum}
                      </span>
                      <span
                        className={`text-[10px] leading-none mt-0.5 ${
                          isToday ? "text-indigo-700 font-bold" : textColor
                        }`}
                      >
                        {weekday}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {scale === "weeks" && (
              <div className="flex text-xs h-[26px]">
                {weekGroups.map((wg, idx) => (
                  <div
                    key={idx}
                    style={{ width: `${wg.daysCount * cellWidth}px` }}
                    className="shrink-0 flex items-center px-1.5 border-r border-gray-300 bg-white text-gray-600 font-medium truncate"
                  >
                    {wg.label}〜
                  </div>
                ))}
              </div>
            )}

            {scale === "months" && (
              <div className="flex text-xs h-[26px]">
                {monthGroups.map((mg, idx) => (
                  <div
                    key={idx}
                    style={{ width: `${mg.daysCount * cellWidth}px` }}
                    className="shrink-0 flex items-center justify-around border-r border-gray-300 bg-white text-gray-500"
                  >
                    <span>上旬</span>
                    <span>中旬</span>
                    <span>下旬</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ---------- タイムライングリッド背景レイヤー（軽量化のため1回だけ描画） ---------- */}
          <div className="relative">
            {/* 背面グリッド縦線と週末色付け */}
            <div className="absolute inset-0 flex pointer-events-none z-0">
              {dateRange.map((d, colIdx) => {
                const weekend = getWeekendInfo(d);
                const isHoliday = Boolean(showHolidays && getJapaneseHoliday(d));
                const isWeekStartDay =
                  weekStart === "sunday" ? d.getDay() === 0 : d.getDay() === 1;
                const isWeekEndDay =
                  weekStart === "sunday" ? d.getDay() === 6 : d.getDay() === 0;
                const isFirstOfMonth = d.getDate() === 1;

                let bg = "";
                if (scale === "days") {
                  if (weekend.isSaturday) bg = "bg-blue-50/30";
                  else if (weekend.isSunday || isHoliday) bg = "bg-rose-50/30";
                }

                let borderClass = "border-r border-gray-100";
                if (scale === "weeks" && isWeekEndDay) {
                  borderClass = "border-r border-gray-300";
                } else if (scale === "months") {
                  borderClass = isFirstOfMonth ? "border-l border-gray-300" : "";
                } else if (isWeekStartDay && scale === "days") {
                  borderClass = "border-r border-gray-100 border-l border-l-gray-200/70";
                }

                return (
                  <div
                    key={colIdx}
                    style={{ width: `${cellWidth}px` }}
                    className={`shrink-0 h-full ${borderClass} ${bg}`}
                  />
                );
              })}
            </div>

            {/* 今日の赤い縦線（タイムライン全体を縦断） */}
            {(() => {
              const todayIndex = dateRange.findIndex(
                (d) => formatDateString(d) === todayStr
              );
              if (todayIndex >= 0) {
                const lineLeft = todayIndex * cellWidth + cellWidth / 2;
                return (
                  <div
                    style={{ left: `${lineLeft}px` }}
                    className="absolute top-0 bottom-0 w-0.5 bg-rose-500 z-10 pointer-events-none shadow-xs"
                  >
                    <div className="sticky top-[52px] -translate-x-1/2 bg-rose-500 text-white text-[9px] px-1 py-0.2 rounded font-bold uppercase tracking-wider">
                      Today
                    </div>
                  </div>
                );
              }
              return null;
            })()}

            {/* ---------- 各課題の行 ＆ 課題バー描画 ---------- */}
            <div className="relative divide-y divide-gray-100 z-10">
              {displayRows.map((row) => {
                const { issue, childrenIssues } = row;
                const isHovered = hoveredIssueId === issue.id;
                const isDraggingThis = dragState?.issueId === issue.id;

                const {
                  effectiveStartDate,
                  effectiveDueDate,
                  visibleBarLeft,
                  visibleBarWidth,
                  isClippedLeft,
                  isClippedRight,
                  hasDates,
                  isBarVisible,
                  isSummaryBar,
                  completedChildrenCount,
                  progressPercent,
                } = calculateRowBarLayout(
                  row,
                  withParentRelation,
                  dragState,
                  timelineStartDate,
                  cellWidth,
                  totalTimelineWidth
                );

                const isClosed = issue.status === "closed";
                const isOverdue = !isClosed && issue.due_date && issue.due_date < todayStr;
                const barStylesMap = isMinimalUi ? MINIMAL_STATUS_BAR_STYLES : STATUS_BAR_STYLES;
                const styleCfg = barStylesMap[issue.status] || barStylesMap.open;

                // バーの実際の描画座標と幅（左端クリップ時は0起点で境界に密着）
                const renderLeft = isClippedLeft ? 0 : visibleBarLeft + 1;
                const minBarWidth = isSummaryBar ? 16 : 14;
                const renderWidth = Math.max(minBarWidth, visibleBarWidth);
                const renderRight = renderLeft + renderWidth;

                // バー内テキストと外側テキストの排他的切り替え判定
                const summaryLabel = `${issue.title} (${progressPercent}%)`;
                const barLabel = isSummaryBar ? summaryLabel : issue.title;
                const estimatedLabelWidth = estimateLabelWidth(barLabel);
                const showLabelInside =
                  visibleBarWidth >= 180 || visibleBarWidth >= estimatedLabelWidth + 24;

                // 外側ラベルの配置位置（右スペースが不足する場合は左外側に配置）
                const spaceOnRight = totalTimelineWidth - renderRight - 8;
                const placeLabelOnLeft =
                  !showLabelInside &&
                  spaceOnRight < Math.min(estimatedLabelWidth + 16, 220) &&
                  renderLeft > spaceOnRight;

                return (
                  <div
                    key={issue.id}
                    onMouseEnter={() => onHoverIssue(issue.id)}
                    onMouseLeave={() => onHoverIssue(null)}
                    style={{ height: `${ROW_HEIGHT}px` }}
                    className={`relative flex items-center transition-colors ${
                      isHovered
                        ? isMinimalUi
                          ? "bg-[var(--min-surface-hover)]/60"
                          : "bg-indigo-50/40"
                        : ""
                    }`}
                  >
                    {isBarVisible ? (
                      isSummaryBar ? (
                        // 親課題用のサマリーバー（ブラケット風）
                        <>
                          <div
                            style={{
                              left: `${renderLeft}px`,
                              width: `${renderWidth}px`,
                              height: "28px",
                            }}
                            onClick={() => onOpenDetail(issue)}
                            className="absolute flex flex-col justify-start cursor-pointer group/bar z-10"
                            title={`[親課題: ${issue.issue_key}] ${issue.title}\n全体期間: ${effectiveStartDate} 〜 ${effectiveDueDate}\n子課題進捗: ${completedChildrenCount}/${childrenIssues.length} (${progressPercent}%)`}
                          >
                            {/* 親バー本体（新UIでは緑を使わず、同系色のウォームチャコール濃淡で進捗を表現） */}
                            <div
                              className={`w-full h-[22px] relative overflow-clip flex items-center px-2 ${
                                isMinimalUi
                                  ? "bg-[#78756E]"
                                  : "bg-indigo-950 shadow-xs"
                              } ${
                                isClippedLeft ? "rounded-tl-none" : "rounded-tl-sm"
                              } ${isClippedRight ? "rounded-tr-none" : "rounded-tr-sm"}`}
                            >
                              {/* 進捗ゲージ */}
                              <div
                                style={{ width: `${progressPercent}%` }}
                                className={
                                  isMinimalUi
                                    ? "absolute left-0 top-0 bottom-0 bg-[#2F2E2B] transition-all"
                                    : "absolute left-0 top-0 bottom-0 bg-gradient-to-r from-indigo-500 to-violet-500 transition-all"
                                }
                              />
                              {showLabelInside ? (
                                <span className="sticky left-3 inline-block max-w-full z-10 text-xs font-bold text-white truncate">
                                  {summaryLabel}
                                </span>
                              ) : (
                                visibleBarWidth >= 42 && (
                                  <span className="sticky left-2 inline-block max-w-full z-10 text-[11px] font-bold text-white/95 truncate">
                                    {progressPercent}%
                                  </span>
                                )
                              )}
                            </div>
                            {/* 両端の下向き三角形ブラケット装飾（クリップされている端は非表示） */}
                            <div className="flex justify-between w-full">
                              {!isClippedLeft ? (
                                <div
                                  className={`w-0 h-0 border-t-[6px] border-r-[6px] border-r-transparent ${
                                    isMinimalUi ? "border-t-[#2F2E2B]" : "border-t-indigo-950"
                                  }`}
                                />
                              ) : (
                                <div />
                              )}
                              {!isClippedRight ? (
                                <div
                                  className={`w-0 h-0 border-t-[6px] border-l-[6px] border-l-transparent ${
                                    isMinimalUi ? "border-t-[#2F2E2B]" : "border-t-indigo-950"
                                  }`}
                                />
                              ) : (
                                <div />
                              )}
                            </div>
                          </div>
                          {/* 親バー幅が狭い場合のみ外側に件名を表示（二重表示しない） */}
                          {!showLabelInside && (
                            <div
                              style={
                                placeLabelOnLeft
                                  ? {
                                      right: `${totalTimelineWidth - renderLeft + 8}px`,
                                      maxWidth: `${Math.max(160, renderLeft - 16)}px`,
                                    }
                                  : {
                                      left: `${renderRight + 8}px`,
                                      maxWidth: `${Math.max(160, spaceOnRight - 8)}px`,
                                    }
                              }
                              className="absolute pointer-events-none flex items-center text-xs text-slate-800 font-bold select-none whitespace-nowrap z-0"
                            >
                              <span className="truncate">{summaryLabel}</span>
                            </div>
                          )}
                        </>
                      ) : (
                        // 通常課題／子課題用のドラッグ＆リサイズ可能バー
                        <>
                          <div
                            style={{
                              left: `${renderLeft}px`,
                              width: `${renderWidth}px`,
                              height: "26px",
                            }}
                            onMouseDown={(e) => onBarMouseDown(e, issue, "move")}
                            onDoubleClick={() => onOpenDetail(issue)}
                            className={`absolute flex items-center px-1.5 shadow-xs cursor-move select-none border overflow-clip transition-all z-10 ${
                              isClippedLeft && isClippedRight
                                ? "rounded-none border-x-0"
                                : isClippedLeft
                                ? "rounded-r-md rounded-l-none border-l-0"
                                : isClippedRight
                                ? "rounded-l-md rounded-r-none border-r-0"
                                : "rounded-md"
                            } ${styleCfg.bg} ${styleCfg.border} ${styleCfg.text} ${
                              isOverdue
                                ? "ring-2 ring-rose-500 ring-offset-1 border-rose-600"
                                : ""
                            } ${
                              isDraggingThis
                                ? "opacity-80 scale-[1.02] shadow-md ring-2 ring-indigo-400 z-20"
                                : "hover:brightness-105"
                            }`}
                            title={`[${issue.issue_key}] ${issue.title}\n期間: ${effectiveStartDate} 〜 ${effectiveDueDate}\nドラッグして日付移動、左右端でリサイズ`}
                          >
                            {/* 左端リサイズハンドル（左端がクリップされていない場合のみ） */}
                            {!isClippedLeft && (
                              <div
                                onMouseDown={(e) => onBarMouseDown(e, issue, "resize-start")}
                                className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 rounded-l-md transition-colors z-10"
                                title="開始日を変更"
                              />
                            )}

                            {/* バー内テキスト（十分収まる場合のみ表示・横スクロール時は左端追従） */}
                            {showLabelInside && (
                              <div className="sticky left-3 max-w-full min-w-0 flex items-center px-1 pointer-events-none">
                                <span className="text-xs font-medium truncate">
                                  {barLabel}
                                </span>
                              </div>
                            )}

                            {/* 右端リサイズハンドル（右端がクリップされていない場合のみ） */}
                            {!isClippedRight && (
                              <div
                                onMouseDown={(e) => onBarMouseDown(e, issue, "resize-end")}
                                className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 rounded-r-md transition-colors z-10"
                                title="期限日を変更"
                              />
                            )}
                          </div>
                          {/* バー幅が狭い場合のみ外側に件名を表示（二重表示しない） */}
                          {!showLabelInside && (
                            <div
                              style={
                                placeLabelOnLeft
                                  ? {
                                      right: `${totalTimelineWidth - renderLeft + 8}px`,
                                      maxWidth: `${Math.max(160, renderLeft - 16)}px`,
                                    }
                                  : {
                                      left: `${renderRight + 8}px`,
                                      maxWidth: `${Math.max(160, spaceOnRight - 8)}px`,
                                    }
                              }
                              className="absolute pointer-events-none flex items-center text-xs text-slate-700 font-medium select-none whitespace-nowrap z-0"
                            >
                              <span className="truncate">{barLabel}</span>
                            </div>
                          )}
                        </>
                      )
                    ) : !hasDates ? (
                      // 日付未設定の場合のみ期間設定ボタンを表示（期間外の課題は空行）
                      <div className="px-3">
                        <button
                          onClick={() => onSetDefaultDates(issue)}
                          className="text-xs text-slate-400 hover:text-indigo-700 hover:bg-indigo-50 px-2 py-0.5 rounded border border-dashed border-slate-300 hover:border-indigo-400 flex items-center gap-1 transition-colors cursor-pointer"
                          title="クリックすると基準日で期間を設定します"
                        >
                          <Plus className="w-3 h-3" />
                          <span>期間未設定</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
