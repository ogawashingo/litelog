// グローバルヘッダーのモバイル専用エリア（検索バー・プロジェクト切替・展開ナビメニュー）
"use client";

import React from "react";
import Link from "next/link";
import {
  Folder,
  FolderGit2,
  Kanban,
  LayoutDashboard,
  Search,
  Settings,
  X,
} from "lucide-react";
import { Issue, Project, User, canManageIssues, isArchivedProject } from "@/types";

interface HeaderMobileOverlaysProps {
  isMobileSearchOpen: boolean;
  onCloseMobileSearch: () => void;
  mobileSearchInputRef: React.RefObject<HTMLInputElement | null>;
  searchKeyword: string;
  onChangeSearchKeyword: (keyword: string) => void;
  onExecuteSearch: (keyword: string) => void;
  matchingProjects: Project[];
  searchSuggestions: Issue[];
  isSearchingSuggestions: boolean;
  onSelectSuggestedProject: (project: Project) => void;
  onSelectSuggestedIssue: (issue: Issue) => void;
  selectedProjectId: number | null;
  onSelectProject: (id: number | null) => void;
  activeProjects: Project[];
  archivedProjects: Project[];
  isBoard: boolean;
  isGantt: boolean;
  isDashboard: boolean;
  isAdmin: boolean;
  dashboardHref: string;
  boardHref: string;
  currentUser: User | null;
  isMobileMenuOpen: boolean;
  onCloseMobileMenu: () => void;
}

export default function HeaderMobileOverlays({
  isMobileSearchOpen,
  onCloseMobileSearch,
  mobileSearchInputRef,
  searchKeyword,
  onChangeSearchKeyword,
  onExecuteSearch,
  matchingProjects,
  searchSuggestions,
  isSearchingSuggestions,
  onSelectSuggestedProject,
  onSelectSuggestedIssue,
  selectedProjectId,
  onSelectProject,
  activeProjects,
  archivedProjects,
  isBoard,
  isGantt,
  isDashboard,
  isAdmin,
  dashboardHref,
  boardHref,
  currentUser,
  isMobileMenuOpen,
  onCloseMobileMenu,
}: HeaderMobileOverlaysProps) {
  return (
    <>
      {/* モバイル用検索入力バー展開 (lg:hidden) */}
      {isMobileSearchOpen && (
        <div className="lg:hidden relative border-t border-white/15 bg-slate-900/95 px-3 py-2 animate-in slide-in-from-top-1 duration-150">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onExecuteSearch(searchKeyword);
            }}
            className="flex items-center gap-2 mb-1"
          >
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-white/60 absolute left-2.5 top-2.5 pointer-events-none" />
              <input
                ref={mobileSearchInputRef}
                autoFocus
                type="text"
                value={searchKeyword}
                onChange={(e) => onChangeSearchKeyword(e.target.value)}
                placeholder="プロジェクト名や課題を検索..."
                className="w-full bg-white/10 focus:bg-white focus:text-slate-900 text-white placeholder-white/60 text-xs rounded-lg pl-8 pr-3 py-1.5 border border-white/20 focus:outline-hidden"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 app-primary-btn rounded-lg text-xs font-bold shrink-0 cursor-pointer"
            >
              検索
            </button>
            <button
              type="button"
              onClick={onCloseMobileSearch}
              className="p-1.5 text-white/60 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </form>

          {/* モバイル用サジェストリスト */}
          {searchKeyword.trim() && (
            <div className="absolute left-0 right-0 top-full bg-slate-900/98 border-b border-x border-white/15 shadow-2xl max-h-72 overflow-y-auto divide-y divide-white/10 px-3 py-1 z-50 animate-in fade-in duration-100">
              {matchingProjects.length > 0 && (
                <div className="py-1">
                  <div className="text-[10px] font-bold text-amber-300 uppercase tracking-wider px-1 py-0.5 flex items-center gap-1">
                    <Folder className="w-3 h-3" />
                    <span>プロジェクト</span>
                  </div>
                  {matchingProjects.map((proj) => (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => onSelectSuggestedProject(proj)}
                      className="w-full px-2 py-1.5 text-left hover:bg-white/10 transition-colors flex items-center gap-2 group cursor-pointer"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 shadow-2xs"
                        style={{ backgroundColor: proj.color || "#4f46e5" }}
                      />
                      <span className="font-mono text-xs font-bold text-amber-300">
                        [{proj.key}]
                      </span>
                      <span className="text-xs text-white/95 truncate flex-1 font-medium">
                        {proj.name}
                      </span>
                      {isArchivedProject(proj) && (
                        <span className="text-[9px] px-1 py-0.5 rounded bg-slate-700 text-slate-300 border border-slate-600 shrink-0">
                          アーカイブ
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {/* 課題セクション */}
              <div className="py-1">
                {isSearchingSuggestions ? (
                  <div className="py-1 px-1 space-y-2">
                    {matchingProjects.length > 0 && (
                      <div className="text-[10px] font-bold text-white/50 uppercase tracking-wider px-1">
                        課題
                      </div>
                    )}
                    <div className="flex items-center gap-2 animate-pulse py-1">
                      <div className="w-12 h-3 rounded bg-white/20 shrink-0" />
                      <div className="flex-1 h-3 rounded bg-white/10" />
                    </div>
                    <div className="flex items-center gap-2 animate-pulse py-1">
                      <div className="w-14 h-3 rounded bg-white/20 shrink-0" />
                      <div className="w-3/4 h-3 rounded bg-white/10" />
                    </div>
                  </div>
                ) : searchSuggestions.length > 0 ? (
                  <>
                    <div className="text-[10px] font-bold text-white/50 uppercase tracking-wider px-1 py-0.5">
                      課題
                    </div>
                    {searchSuggestions.slice(0, 4).map((issue) => (
                      <button
                        key={issue.id}
                        type="button"
                        onClick={() => onSelectSuggestedIssue(issue)}
                        className="w-full px-2 py-1.5 text-left hover:bg-white/10 transition-colors flex items-center gap-2 group cursor-pointer"
                      >
                        <span className="font-mono text-[11px] font-bold text-amber-300 shrink-0">
                          {issue.issue_key}
                        </span>
                        <span className="text-xs text-white/90 truncate flex-1">
                          {issue.title}
                        </span>
                      </button>
                    ))}
                  </>
                ) : matchingProjects.length === 0 ? (
                  <div className="px-2 py-3 text-center text-xs text-white/50">
                    該当するプロジェクトや課題が見つかりません
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      )}

      {/* モバイル常時表示: プロジェクト切り替えバー (md:hidden) */}
      <div className="md:hidden border-t border-white/10 bg-black/15 px-3 py-1.5">
        <div className="relative flex items-center w-full">
          <FolderGit2 className="w-3.5 h-3.5 text-white/70 absolute left-2.5 pointer-events-none" />
          <select
            value={selectedProjectId || ""}
            onChange={(e) => onSelectProject(e.target.value ? Number(e.target.value) : null)}
            className="w-full app-header-select hover:bg-white/10 text-white text-[13px] rounded-lg pl-8 pr-3 py-1.5 truncate focus:outline-hidden focus:ring-2 focus:ring-amber-400/50 transition-colors cursor-pointer"
          >
            <option value="" className="text-slate-900 bg-white">
              {isBoard || isGantt ? "すべてのプロジェクト" : "すべての課題"}
            </option>
            {activeProjects.map((proj) => (
              <option key={proj.id} value={proj.id} className="text-slate-900 bg-white">
                [{proj.key}] {proj.name}
              </option>
            ))}
            {archivedProjects.length > 0 && (
              <optgroup
                label="── アーカイブ ──"
                className="text-slate-500 bg-slate-100 font-semibold"
              >
                {archivedProjects.map((proj) => (
                  <option key={proj.id} value={proj.id} className="text-slate-600 bg-white">
                    [{proj.key}] {proj.name} (アーカイブ)
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
      </div>

      {/* モバイル展開ナビゲーションメニュー (md:hidden) */}
      {isMobileMenuOpen && (
        <div className="md:hidden border-t border-white/15 bg-slate-950/90 backdrop-blur-md px-3 py-3 space-y-2 animate-in fade-in duration-150">
          <div className="text-[11px] font-semibold text-white/60 px-1 mb-1 tracking-wider uppercase">
            画面切り替え
          </div>
          <div className="grid grid-cols-2 gap-2">
            {/* ダッシュボード */}
            <Link
              href={dashboardHref}
              onClick={onCloseMobileMenu}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-all ${
                isDashboard
                  ? "app-nav-active text-white font-semibold shadow-xs"
                  : "text-white/80 hover:bg-white/10 hover:text-white"
              }`}
            >
              <LayoutDashboard className="w-4 h-4 app-nav-indicator" />
              <span>ダッシュボード</span>
            </Link>

            {/* ボード */}
            <Link
              href={boardHref}
              onClick={onCloseMobileMenu}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-all ${
                isBoard
                  ? "app-nav-active text-white font-semibold shadow-xs"
                  : "text-white/80 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Kanban className="w-4 h-4 app-nav-indicator" />
              <span>ボード</span>
            </Link>

            {/* 管理ページ（スマホ幅ではガントチャートは非表示） */}
            {canManageIssues(currentUser) && (
              <Link
                href="/admin"
                onClick={onCloseMobileMenu}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-all ${
                  isAdmin
                    ? "app-nav-active text-white font-semibold shadow-xs"
                    : "text-white/80 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Settings className="w-4 h-4 app-nav-indicator" />
                <span>管理ページ</span>
              </Link>
            )}
          </div>
        </div>
      )}
    </>
  );
}
