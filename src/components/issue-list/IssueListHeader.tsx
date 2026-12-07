// 課題一覧ヘッダー＆フィルターツールバーコンポーネント
"use client";

import React from "react";
import {
  Search,
  UserCheck,
  Users,
  CheckCircle2,
  AlertTriangle,
  Flame,
  ClipboardCheck,
  CalendarX,
  CalendarCheck,
  Eye,
  EyeOff,
} from "lucide-react";
import { Issue, IssuePriority, IssueStatus, IssueType, User } from "@/types";
import { AssigneeCounts } from "@/lib/assigneeUtils";
import IssueExportMenu from "../IssueExportMenu";
import { IssueSortBy, QuickViewMode } from "./issueListUtils";

interface IssueListHeaderProps {
  currentUser: User | null;
  users: User[];
  isPmoOrAdmin: boolean;
  quickView: QuickViewMode;
  onChangeQuickView: (mode: QuickViewMode) => void;
  assigneeFilter: string;
  onChangeAssigneeFilter: (val: string) => void;
  selectedStatus: IssueStatus | "all";
  onSelectStatus?: (status: IssueStatus | "all") => void;
  typeFilter: IssueType | "all";
  onChangeTypeFilter: (val: IssueType | "all") => void;
  priorityFilter: IssuePriority | "all";
  onChangePriorityFilter: (val: IssuePriority | "all") => void;
  sortBy: IssueSortBy;
  onChangeSortBy: (val: IssueSortBy) => void;
  searchQuery: string;
  onChangeSearchQuery: (val: string) => void;
  isShowingClosed: boolean;
  onToggleShowClosed: () => void;
  pageSize: number;
  onChangePageSize: (val: number) => void;
  myIssuesCount: number;
  todayMyIssuesCount: number;
  reviewIssuesCount: number;
  stalledIssuesCount: number;
  undatedIssuesCount: number;
  watchedIssuesCount: number;
  assigneeCounts: AssigneeCounts;
  /** 現在の絞り込み・並び替え適用後の課題一覧（CSV/Markdown出力用） */
  exportIssues: Issue[];
  /** 「すべてのプロジェクト」表示時に視界ミュート中となっているプロジェクトキー一覧 */
  mutedProjectKeys?: string[];
  /** ミュート中プロジェクトの課題を一時的に含めて表示中か */
  includeMutedProjects?: boolean;
  /** ミュート中プロジェクトの一時表示トグル */
  onToggleIncludeMutedProjects?: () => void;
}

export default function IssueListHeader({
  currentUser,
  users,
  isPmoOrAdmin,
  quickView,
  onChangeQuickView,
  assigneeFilter,
  onChangeAssigneeFilter,
  selectedStatus,
  onSelectStatus,
  typeFilter,
  onChangeTypeFilter,
  priorityFilter,
  onChangePriorityFilter,
  sortBy,
  onChangeSortBy,
  searchQuery,
  onChangeSearchQuery,
  isShowingClosed,
  onToggleShowClosed,
  pageSize,
  onChangePageSize,
  myIssuesCount,
  todayMyIssuesCount,
  reviewIssuesCount,
  stalledIssuesCount,
  undatedIssuesCount,
  watchedIssuesCount,
  assigneeCounts,
  exportIssues,
  mutedProjectKeys = [],
  includeMutedProjects = false,
  onToggleIncludeMutedProjects,
}: IssueListHeaderProps) {
  const mutedCount = mutedProjectKeys.length;
  const mutedKeysLabel = mutedProjectKeys.join(", ");
  return (
    <div className="issue-list-header p-4 border-b border-slate-200/80 bg-gradient-to-r from-indigo-50/40 via-white to-violet-50/40 flex flex-wrap items-center justify-between gap-3">
      {/* タイトル・クイック切替タブ */}
      <div className="flex flex-wrap items-center gap-3">
        {/* 完全固定の見出し（4文字固定のためピルの開始位置が1ピクセルも左右に動かない） */}
        <h3 className="font-bold text-slate-800 text-base shrink-0">
          課題一覧
        </h3>

        {/* ワンクリック切替ピル（見出しの直後に配置され、件数変化によるレイアウトシフトがゼロ） */}
        <div className="flex items-center bg-slate-200/70 p-0.5 rounded-lg text-[11px] md:text-xs flex-wrap gap-0.5 max-w-full md:shrink-0">
          <button
            type="button"
            onClick={() => {
              onChangeAssigneeFilter("all");
              onChangeQuickView("none");
            }}
            className={`flex items-center gap-1 px-2 md:px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
              assigneeFilter === "all" && quickView === "none"
                ? "bg-white text-indigo-800 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Users className="w-3 h-3 md:w-3.5 md:h-3.5" />
            <span>全員 ({assigneeCounts.totalCount})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeAssigneeFilter("me");
              onChangeQuickView("none");
            }}
            className={`flex items-center gap-1 px-2 md:px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
              assigneeFilter === "me" && quickView === "none"
                ? "bg-white text-indigo-800 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <UserCheck className="w-3 h-3 md:w-3.5 md:h-3.5" />
            {/* スマホ幅では横幅確保のため「自分」のみ表示 */}
            <span>
              自分<span className="hidden md:inline">の担当</span> ({myIssuesCount})
            </span>
          </button>
          {/* 今日のマイタスク（スマホ幅では横幅を圧迫するため非表示とし、PC・タブレットのみ表示） */}
          <button
            type="button"
            onClick={() => {
              onChangeAssigneeFilter("me");
              onChangeQuickView("today");
            }}
            className={`hidden md:flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
              quickView === "today"
                ? "bg-amber-500 text-white shadow-2xs"
                : "text-amber-700 hover:text-amber-900 hover:bg-amber-100/50"
            }`}
          >
            <Flame
              className={`w-3.5 h-3.5 ${
                quickView === "today" ? "fill-white text-white" : "fill-amber-500 text-amber-500"
              }`}
            />
            <span>今日のマイタスク ({todayMyIssuesCount})</span>
          </button>

          {/* ウォッチ中ピル */}
          <button
            type="button"
            onClick={() => {
              onChangeAssigneeFilter("all");
              onChangeQuickView("watched");
            }}
            className={`flex items-center gap-1 px-2 md:px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
              quickView === "watched"
                ? "bg-teal-600 text-white shadow-2xs"
                : "text-teal-700 hover:text-teal-900 hover:bg-teal-100/50"
            }`}
            title="更新・コメント通知を受け取る設定（ウォッチ中）の課題を表示"
          >
            <Eye className="w-3 h-3 md:w-3.5 md:h-3.5" />
            <span>ウォッチ ({watchedIssuesCount})</span>
          </button>

          {/* PMO / Admin 限定ピル */}
          {isPmoOrAdmin && (
            <>
              <div className="w-px h-3.5 bg-slate-300 mx-0.5" />
              <button
                type="button"
                onClick={() => onChangeQuickView("review")}
                className={`flex items-center gap-1 px-2 md:px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                  quickView === "review"
                    ? "bg-violet-600 text-white shadow-2xs"
                    : "text-violet-700 hover:text-violet-900 hover:bg-violet-100/50"
                }`}
                title="一般メンバーからレビュー依頼が出ている処理済み課題"
              >
                <ClipboardCheck className="w-3 h-3 md:w-3.5 md:h-3.5" />
                <span>レビュー待ち ({reviewIssuesCount})</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeQuickView("stalled")}
                className={`flex items-center gap-1 px-2 md:px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                  quickView === "stalled"
                    ? "bg-rose-600 text-white shadow-2xs"
                    : "text-rose-700 hover:text-rose-900 hover:bg-rose-100/50"
                }`}
                title="停滞中・期限超過・未対応などのフォローが必要な課題"
              >
                <AlertTriangle className="w-3 h-3 md:w-3.5 md:h-3.5" />
                <span>要フォロー ({stalledIssuesCount})</span>
              </button>
              {/* 期限未設定ピル（動的アラートデザイン: 0件時は安心グリーン、1件以上時は警戒オレンジ＆パルスドット） */}
              <button
                type="button"
                onClick={() => onChangeQuickView("undated")}
                className={`flex items-center gap-1 md:gap-1.5 px-2 md:px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                  quickView === "undated"
                    ? undatedIssuesCount > 0
                      ? "bg-orange-600 text-white shadow-2xs ring-1 ring-orange-500"
                      : "bg-emerald-600 text-white shadow-2xs ring-1 ring-emerald-500"
                    : undatedIssuesCount > 0
                    ? "text-orange-950 bg-orange-100 border border-orange-300 hover:bg-orange-200/90 font-bold"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                }`}
                title={
                  undatedIssuesCount > 0
                    ? `期限日が未設定の課題が ${undatedIssuesCount} 件あります。クリックして期日を設定してください。`
                    : "期限未設定の課題はありません。すべての課題に期日が設定されています！"
                }
              >
                {undatedIssuesCount > 0 ? (
                  <>
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span
                        className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                          quickView === "undated" ? "bg-white" : "bg-orange-500"
                        }`}
                      ></span>
                      <span
                        className={`relative inline-flex rounded-full h-2 w-2 ${
                          quickView === "undated" ? "bg-white" : "bg-orange-600"
                        }`}
                      ></span>
                    </span>
                    <CalendarX
                      className={`w-3 h-3 md:w-3.5 md:h-3.5 shrink-0 ${
                        quickView === "undated" ? "text-white" : "text-orange-700"
                      }`}
                    />
                    <span>期限未設定 ({undatedIssuesCount})</span>
                  </>
                ) : (
                  <>
                    <CalendarCheck
                      className={`w-3 h-3 md:w-3.5 md:h-3.5 shrink-0 ${
                        quickView === "undated" ? "text-white" : "text-emerald-600"
                      }`}
                    />
                    <span>期限未設定 (0)</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
        {/* 視界ミュート中プロジェクトの案内・一時表示トグル（スマホ幅でも表示） */}
        {mutedCount > 0 && onToggleIncludeMutedProjects && (
          <button
            type="button"
            onClick={onToggleIncludeMutedProjects}
            className={`md:hidden inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border font-semibold transition-all cursor-pointer ${
              includeMutedProjects
                ? "bg-indigo-50 text-indigo-800 border-indigo-300"
                : "bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200/80"
            }`}
            title={
              includeMutedProjects
                ? `ミュート中のプロジェクト（${mutedKeysLabel}）も含めて表示中です。クリックで再度除外します`
                : `ミュート中のプロジェクト（${mutedKeysLabel}）を「すべての課題」と「最近の更新」から除外中です。クリックで一時的に含めます`
            }
          >
            {includeMutedProjects ? (
              <Eye className="w-3 h-3 text-indigo-600" />
            ) : (
              <EyeOff className="w-3 h-3 text-slate-500" />
            )}
            <span>
              {includeMutedProjects ? `ミュート含む (${mutedCount})` : `ミュート除外中 (${mutedCount})`}
            </span>
          </button>
        )}
      </div>

      {/* 検索・絞り込みフォーム（スマートフォン幅では非表示） */}
      <div className="hidden md:flex flex-wrap items-center gap-2 text-sm w-full sm:w-auto">
        {/* キーワード検索 */}
        <div className="relative flex-1 sm:w-44">
          <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="課題を検索..."
            value={searchQuery}
            onChange={(e) => onChangeSearchQuery(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm focus:outline-hidden focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          />
        </div>

        {/* 担当者フィルター */}
        <select
          value={assigneeFilter}
          onChange={(e) => {
            onChangeAssigneeFilter(e.target.value);
            onChangeQuickView("none");
          }}
          className="bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
        >
          <option value="all">担当者: すべて ({assigneeCounts.totalCount}件)</option>
          {currentUser && (
            <option value="me">
              担当者: 自分 ({currentUser.name}) ({assigneeCounts.myCount}件)
            </option>
          )}
          <option value="unassigned">
            担当者: 未割当 ({assigneeCounts.unassignedCount}件)
          </option>
          {users.map((u) => (
            <option key={u.id} value={String(u.id)}>
              担当者: {u.name} ({assigneeCounts.userCountMap[u.id] || 0}件)
            </option>
          ))}
        </select>

        {/* 状態フィルター */}
        <select
          value={selectedStatus}
          onChange={(e) => onSelectStatus?.(e.target.value as IssueStatus | "all")}
          className="bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
        >
          <option value="all">状態: すべて</option>
          <option value="open">状態: 未対応</option>
          <option value="in_progress">状態: 処理中</option>
          <option value="resolved">状態: 処理済み</option>
          <option value="closed">状態: 完了</option>
        </select>

        {/* 種別フィルター */}
        <select
          value={typeFilter}
          onChange={(e) => onChangeTypeFilter(e.target.value as IssueType | "all")}
          className="bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
        >
          <option value="all">種別: すべて</option>
          <option value="task">タスク</option>
          <option value="bug">バグ</option>
          <option value="request">要望</option>
          <option value="other">その他</option>
        </select>

        {/* 優先度フィルター */}
        <select
          value={priorityFilter}
          onChange={(e) => onChangePriorityFilter(e.target.value as IssuePriority | "all")}
          className="bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
        >
          <option value="all">優先度: すべて</option>
          <option value="high">優先度: 高</option>
          <option value="medium">優先度: 中</option>
          <option value="low">優先度: 低</option>
        </select>

        {/* ソート順 */}
        <select
          value={sortBy}
          onChange={(e) => onChangeSortBy(e.target.value as IssueSortBy)}
          className="bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
        >
          <option value="due">ソート: 期限日順</option>
          <option value="updated">ソート: 更新順</option>
          <option value="priority">ソート: 優先度順</option>
        </select>

        {/* 視界ミュート中プロジェクトの一時表示切り替えトグル（「すべてのプロジェクト」表示かつミュートあり時のみ） */}
        {mutedCount > 0 && onToggleIncludeMutedProjects && (
          <button
            type="button"
            onClick={onToggleIncludeMutedProjects}
            className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer ${
              includeMutedProjects
                ? "bg-indigo-50 text-indigo-800 border-indigo-300 font-bold shadow-2xs"
                : "bg-slate-100/90 text-slate-600 border-slate-300 hover:bg-slate-200/70 font-semibold"
            }`}
            title={
              includeMutedProjects
                ? `ミュート中のプロジェクト（${mutedKeysLabel}）も含めて表示中です。クリックで再度除外します`
                : `ミュート中のプロジェクト（${mutedKeysLabel}）を「すべての課題」と「最近の更新」から除外中です。クリックで一時的に含めます`
            }
          >
            {includeMutedProjects ? (
              <Eye className="w-3.5 h-3.5 text-indigo-600" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span>
              {includeMutedProjects ? `ミュート含む (${mutedCount})` : `ミュート除外中 (${mutedCount})`}
            </span>
          </button>
        )}

        {/* 完了済み課題の表示切り替えトグル */}
        <button
          type="button"
          onClick={onToggleShowClosed}
          className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer spring-bounce ${
            isShowingClosed
              ? "bg-indigo-50 text-indigo-800 border-indigo-300 font-bold shadow-2xs scale-[1.02]"
              : "bg-white text-slate-500 border-slate-300 hover:bg-slate-50 hover:border-slate-400"
          }`}
          title="完了した課題の表示/非表示を切り替えます"
        >
          <CheckCircle2
            className={`w-3.5 h-3.5 transition-transform ${
              isShowingClosed ? "text-indigo-600 animate-check-pop" : "text-slate-400"
            }`}
          />
          <span>完了を含む</span>
        </button>

        {/* 1ページ表示件数セレクタ */}
        <select
          value={pageSize}
          onChange={(e) => onChangePageSize(Number(e.target.value))}
          className="bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer"
          title="1ページあたりの表示件数を切り替えます"
        >
          <option value={25}>25件 / 頁</option>
          <option value={50}>50件 / 頁</option>
          <option value={100}>100件 / 頁</option>
          <option value={0}>全件表示</option>
        </select>

        {/* CSVダウンロード・Markdownコピー出力メニュー */}
        <IssueExportMenu issues={exportIssues} />
      </div>
    </div>
  );
}
