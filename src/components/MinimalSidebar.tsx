// 新UI（C案: ミニマル・ライト / ミニマル・ダーク）専用の左サイドバー＆モバイルトップバー
"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  Plus,
  ListTodo,
  Kanban,
  GanttChartSquare,
  Folder,
  Settings,
  Menu,
  X,
  EyeOff,
} from "lucide-react";
import { Project, isArchivedProject } from "@/types";
import { useUser } from "./UserContext";
import NotificationDropdown from "./NotificationDropdown";
import WatchDropdown from "./WatchDropdown";
import LitelogMark from "./LitelogMark";

const DEFAULT_SIDEBAR_WIDTH = 240;
const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 400;
const SIDEBAR_WIDTH_STORAGE_KEY = "litelog_minimal_sidebar_width";
const SIDEBAR_PROJECT_ORDER_PREFIX = "litelog_sidebar_project_order_";

interface MinimalSidebarProps {
  activeNav: "dashboard" | "board" | "gantt" | "admin" | "search" | "issue";
  projects: Project[];
  selectedProjectId: number | null;
  onSelectProject: (id: number | null) => void;
  onOpenCreateIssue: () => void;
  onOpenCreateProject?: () => void;
  onOpenBackup?: () => void;
  onSelectIssue?: (issueKey: string) => void;
  onProjectsUpdated?: () => void;
}

export default function MinimalSidebar({
  activeNav,
  projects,
  selectedProjectId,
  onSelectProject,
  onOpenCreateIssue,
  onOpenCreateProject,
  onSelectIssue,
  onProjectsUpdated,
}: MinimalSidebarProps) {
  const router = useRouter();
  const {
    currentUser,
    openPasswordChangeModal,
  } = useUser();

  const [searchKeyword, setSearchKeyword] = useState("");
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [mutingProjectId, setMutingProjectId] = useState<number | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState<number>(DEFAULT_SIDEBAR_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  // プロジェクト並び順（ユーザーごとのlocalStorage保存）とドラッグ状態
  const [projectOrderIds, setProjectOrderIds] = useState<number[]>([]);
  const [draggingProjectId, setDraggingProjectId] = useState<number | null>(null);
  const [dragOverProjectId, setDragOverProjectId] = useState<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const projectOrderStorageKey = `${SIDEBAR_PROJECT_ORDER_PREFIX}${currentUser?.id ?? "guest"}`;

  // 保存済みのプロジェクト並び順を復元
  useEffect(() => {
    try {
      const raw = localStorage.getItem(projectOrderStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setProjectOrderIds(parsed.filter((v): v is number => typeof v === "number"));
          return;
        }
      }
      setProjectOrderIds([]);
    } catch {
      setProjectOrderIds([]);
    }
  }, [projectOrderStorageKey]);

  // 保存済みのサイドバー幅をクライアントマウント後に復元（SSRハイドレーション不一致を防止）
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
      if (raw) {
        const parsed = Number(raw);
        if (!isNaN(parsed) && parsed >= MIN_SIDEBAR_WIDTH && parsed <= MAX_SIDEBAR_WIDTH) {
          setSidebarWidth(parsed);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // CSS変数 --min-sidebar-width を更新（通知・ウォッチのポップオーバー位置連動用）
  useEffect(() => {
    document.documentElement.style.setProperty("--min-sidebar-width", `${sidebarWidth}px`);
  }, [sidebarWidth]);

  // 新UI時はPC幅で上部ヘッダーが無いため、stickyツールバー連動用の --app-header-height を同期
  useEffect(() => {
    const syncHeaderHeight = () => {
      const isDesktop = window.innerWidth >= 768;
      document.documentElement.style.setProperty("--app-header-height", isDesktop ? "0px" : "48px");
    };
    syncHeaderHeight();
    window.addEventListener("resize", syncHeaderHeight);
    return () => window.removeEventListener("resize", syncHeaderHeight);
  }, []);

  // 境界線ドラッグによるサイドバー幅リサイズ処理
  const handleStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    setIsResizing(true);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const nextWidth = Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, startWidth + (moveEvent.clientX - startX))
      );
      setSidebarWidth(nextWidth);
    };

    const handleMouseUp = (upEvent: MouseEvent) => {
      const finalWidth = Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, startWidth + (upEvent.clientX - startX))
      );
      setSidebarWidth(finalWidth);
      setIsResizing(false);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      try {
        localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(finalWidth));
      } catch {
        // ignore
      }
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // 境界線ダブルクリックで標準幅（240px）へリセット
  const handleResetWidth = () => {
    setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    try {
      localStorage.removeItem(SIDEBAR_WIDTH_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  // プロジェクトの個人別視界ミュート（「すべての課題」からの除外）をサイドバーから直接切り替え
  const handleToggleMute = async (e: React.MouseEvent, proj: Project) => {
    e.stopPropagation();
    if (!currentUser || mutingProjectId !== null) return;
    const nextMuted = !Boolean(proj.is_muted);
    try {
      setMutingProjectId(proj.id);
      const res = await fetch(`/api/projects/${proj.id}/mute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_muted: nextMuted }),
      });
      if (res.ok) {
        onProjectsUpdated?.();
      }
    } catch (err) {
      console.error("プロジェクトのミュート切替に失敗しました:", err);
    } finally {
      setMutingProjectId(null);
    }
  };

  // Cmd+K / Ctrl+K で検索欄にフォーカス
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const selectedProject = projects.find((p) => p.id === selectedProjectId) || null;
  const projectKey = selectedProject ? encodeURIComponent(selectedProject.key) : "";

  const dashboardHref = selectedProjectId ? `/?projectId=${selectedProjectId}` : "/";
  const boardHref = projectKey ? `/board/${projectKey}` : "/board";
  const ganttHref = projectKey ? `/gantt/${projectKey}` : "/gantt";

  // 保存済み並び順に従ってアクティブプロジェクトを整列（新規追加分は末尾に配置）
  const activeProjects = useMemo(() => {
    const rawActive = projects.filter((p) => !isArchivedProject(p));
    if (projectOrderIds.length === 0) return rawActive;
    const orderMap = new Map<number, number>();
    projectOrderIds.forEach((id, idx) => orderMap.set(id, idx));
    return [...rawActive].sort((a, b) => {
      const aIdx = orderMap.has(a.id) ? orderMap.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const bIdx = orderMap.has(b.id) ? orderMap.get(b.id)! : Number.MAX_SAFE_INTEGER;
      return aIdx - bIdx;
    });
  }, [projects, projectOrderIds]);

  const archivedProjects = projects.filter((p) => isArchivedProject(p));

  // ドラッグ＆ドロップでプロジェクト順を入れ替えて保存
  const handleProjectDrop = (targetProjectId: number) => {
    if (draggingProjectId === null || draggingProjectId === targetProjectId) {
      setDraggingProjectId(null);
      setDragOverProjectId(null);
      return;
    }
    const currentIds = activeProjects.map((p) => p.id);
    const fromIndex = currentIds.indexOf(draggingProjectId);
    const toIndex = currentIds.indexOf(targetProjectId);
    if (fromIndex === -1 || toIndex === -1) {
      setDraggingProjectId(null);
      setDragOverProjectId(null);
      return;
    }
    const nextIds = [...currentIds];
    const [moved] = nextIds.splice(fromIndex, 1);
    nextIds.splice(toIndex, 0, moved);
    setProjectOrderIds(nextIds);
    try {
      localStorage.setItem(projectOrderStorageKey, JSON.stringify(nextIds));
    } catch {
      // ignore
    }
    setDraggingProjectId(null);
    setDragOverProjectId(null);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchKeyword.trim();
    if (!q) return;
    setIsMobileDrawerOpen(false);
    router.push(`/search?q=${encodeURIComponent(q)}`);
  };

  const handleSelectProjectItem = (id: number | null) => {
    onSelectProject(id);
    setIsMobileDrawerOpen(false);
  };

  const sidebarBody = (
    <div className="flex flex-col h-full justify-between p-4 select-none">
      {/* 上部：ブランド・検索・ナビ・プロジェクト */}
      <div className="space-y-5 min-h-0 flex-1 flex flex-col">
        {/* ブランド＋新規課題ボタン */}
        <div className="flex items-center justify-between gap-2">
          <Link
            href={dashboardHref}
            onClick={() => setIsMobileDrawerOpen(false)}
            className="inline-flex items-center gap-2 font-semibold tracking-tight text-[15px] text-[var(--min-text)] hover:opacity-80 transition-opacity"
          >
            <LitelogMark className="w-[18px] h-[18px] text-[var(--min-text)] shrink-0" />
            <span>litelog</span>
          </Link>
          <button
            type="button"
            onClick={() => {
              setIsMobileDrawerOpen(false);
              onOpenCreateIssue();
            }}
            title="新しい課題を追加"
            className="w-7 h-7 rounded-md bg-[var(--min-accent)] text-[var(--min-accent-fg)] hover:bg-[var(--min-accent-hover)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* 検索入力 */}
        <form onSubmit={handleSearchSubmit} className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--min-text-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchKeyword}
            onChange={(e) => setSearchKeyword(e.target.value)}
            placeholder="検索..."
            className="w-full pl-8 pr-9 py-1.5 text-[13px] rounded-md bg-[var(--min-surface)] border border-[var(--min-border)] text-[var(--min-text)] placeholder:text-[var(--min-text-subtle)] focus:outline-hidden focus:border-[var(--min-text-muted)] transition-colors"
          />
          <kbd className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-[var(--min-text-subtle)] pointer-events-none">
            ⌘K
          </kbd>
        </form>

        {/* メインビュー切替 */}
        <nav className="space-y-0.5 text-[13px]">
          <Link
            href={dashboardHref}
            onClick={() => setIsMobileDrawerOpen(false)}
            className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-md transition-colors ${
              activeNav === "dashboard"
                ? "bg-[var(--min-surface-hover)] text-[var(--min-text)] font-medium"
                : "text-[var(--min-text-secondary)] hover:bg-[var(--min-surface-hover)]/70"
            }`}
          >
            <ListTodo className="w-4 h-4 text-[var(--min-text-muted)]" />
            <span>課題</span>
          </Link>
          <Link
            href={boardHref}
            onClick={() => setIsMobileDrawerOpen(false)}
            className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-md transition-colors ${
              activeNav === "board"
                ? "bg-[var(--min-surface-hover)] text-[var(--min-text)] font-medium"
                : "text-[var(--min-text-secondary)] hover:bg-[var(--min-surface-hover)]/70"
            }`}
          >
            <Kanban className="w-4 h-4 text-[var(--min-text-muted)]" />
            <span>ボード</span>
          </Link>
          <Link
            href={ganttHref}
            onClick={() => setIsMobileDrawerOpen(false)}
            className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-md transition-colors ${
              activeNav === "gantt"
                ? "bg-[var(--min-surface-hover)] text-[var(--min-text)] font-medium"
                : "text-[var(--min-text-secondary)] hover:bg-[var(--min-surface-hover)]/70"
            }`}
          >
            <GanttChartSquare className="w-4 h-4 text-[var(--min-text-muted)]" />
            <span>ガントチャート</span>
          </Link>
        </nav>

        {/* プロジェクト一覧（スクロール可能） */}
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex items-center justify-between px-2.5 mb-1.5">
            <span className="text-[11px] font-medium text-[var(--min-text-subtle)]">
              プロジェクト
            </span>
            {onOpenCreateProject && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileDrawerOpen(false);
                  onOpenCreateProject();
                }}
                title="新しいプロジェクトを作成"
                className="p-0.5 rounded text-[var(--min-text-subtle)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface-hover)] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="overflow-y-auto space-y-0.5 pr-0.5 flex-1">
            <button
              type="button"
              onClick={() => handleSelectProjectItem(null)}
              className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] transition-colors cursor-pointer ${
                selectedProjectId === null
                  ? "bg-[var(--min-surface-hover)] text-[var(--min-text)] font-medium"
                  : "text-[var(--min-text-secondary)] hover:bg-[var(--min-surface-hover)]/70"
              }`}
            >
              <Folder className="w-3.5 h-3.5 text-[var(--min-text-muted)] shrink-0" />
              <span className="truncate">すべてのプロジェクト</span>
            </button>

            {activeProjects.map((proj) => {
              const isSelected = selectedProjectId === proj.id;
              const isMuted = Boolean(proj.is_muted);
              const isMuting = mutingProjectId === proj.id;
              const isDraggingThis = draggingProjectId === proj.id;
              const isDragOverThis = dragOverProjectId === proj.id && draggingProjectId !== proj.id;
              return (
                <div
                  key={proj.id}
                  draggable
                  onDragStart={(e) => {
                    setDraggingProjectId(proj.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", String(proj.id));
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverProjectId !== proj.id) {
                      setDragOverProjectId(proj.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverProjectId === proj.id) {
                      setDragOverProjectId(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleProjectDrop(proj.id);
                  }}
                  onDragEnd={() => {
                    setDraggingProjectId(null);
                    setDragOverProjectId(null);
                  }}
                  className={`group flex items-center gap-1 rounded-md transition-colors ${
                    isDraggingThis ? "opacity-40" : ""
                  } ${
                    isDragOverThis ? "border-t-2 border-[var(--min-text)] rounded-t-none" : ""
                  } ${
                    isSelected
                      ? "bg-[var(--min-surface-hover)] text-[var(--min-text)] font-medium"
                      : "text-[var(--min-text-secondary)] hover:bg-[var(--min-surface-hover)]/70"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectProjectItem(proj.id)}
                    className={`flex-1 min-w-0 flex items-center gap-2 pl-2.5 py-1.5 text-[13px] cursor-pointer ${
                      isMuted ? "opacity-55" : ""
                    }`}
                    title={
                      isMuted
                        ? `${proj.name}（すべての課題からミュート中）`
                        : proj.name
                    }
                  >
                    <span className="truncate flex-1 text-left">{proj.name}</span>
                  </button>
                  <div className="flex items-center gap-1 pr-1.5 shrink-0">
                    {typeof proj.active_issues === "number" && (
                      <span
                        className={`text-[11px] text-[var(--min-text-subtle)] tabular-nums ${
                          isMuted ? "opacity-55" : ""
                        }`}
                      >
                        {proj.active_issues}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleToggleMute(e, proj)}
                      disabled={isMuting}
                      aria-label={
                        isMuted
                          ? `${proj.name}のミュートを解除`
                          : `${proj.name}をすべての課題からミュート`
                      }
                      title={
                        isMuted
                          ? "ミュート中（クリックで解除）"
                          : "「すべての課題」からミュート"
                      }
                      className={`p-1 rounded transition-opacity cursor-pointer disabled:opacity-40 ${
                        isMuted
                          ? "opacity-100 text-[var(--min-text-muted)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface)]"
                          : "opacity-0 group-hover:opacity-100 focus:opacity-100 text-[var(--min-text-subtle)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface)]"
                      }`}
                    >
                      <EyeOff className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}

            {archivedProjects.length > 0 && (
              <details className="pt-2">
                <summary className="px-2.5 py-1 text-[11px] text-[var(--min-text-subtle)] cursor-pointer hover:text-[var(--min-text-secondary)]">
                  アーカイブ ({archivedProjects.length})
                </summary>
                <div className="mt-0.5 space-y-0.5">
                  {archivedProjects.map((proj) => (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => handleSelectProjectItem(proj.id)}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[12px] transition-colors cursor-pointer ${
                        selectedProjectId === proj.id
                          ? "bg-[var(--min-surface-hover)] text-[var(--min-text)] font-medium"
                          : "text-[var(--min-text-subtle)] hover:bg-[var(--min-surface-hover)]/70"
                      }`}
                    >
                      <span className="truncate flex-1 text-left">{proj.name}</span>
                    </button>
                  ))}
                </div>
              </details>
            )}
          </div>
        </div>
      </div>

      {/* 下部：設定・ウォッチ・通知・ユーザー */}
      <div className="pt-3 mt-3 border-t border-[var(--min-border)] space-y-2">
        <div className="flex items-center justify-between px-1 text-[12px] text-[var(--min-text-muted)]">
          <Link
            href="/admin"
            onClick={() => setIsMobileDrawerOpen(false)}
            className="flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-[var(--min-surface-hover)] hover:text-[var(--min-text)] transition-colors"
            title="管理設定"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>設定</span>
          </Link>
          <div className="flex items-center gap-0.5">
            <WatchDropdown onSelectIssue={onSelectIssue} placement="sidebar" />
            <NotificationDropdown onSelectIssue={onSelectIssue} placement="sidebar" />
          </div>
        </div>

        {/* ユーザープロフィール（丸アイコンなし・名前のみのシンプル表示） */}
        {currentUser && (
          <button
            type="button"
            onClick={openPasswordChangeModal}
            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-[var(--min-surface-hover)] transition-colors cursor-pointer text-left"
            title="マイアカウント設定を開く"
          >
            <span className="text-[13px] text-[var(--min-text-secondary)] truncate flex-1">
              {currentUser.name}
            </span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* PC幅：固定左サイドバー（右端境界線のドラッグで幅リサイズ・ダブルクリックで標準幅リセット） */}
      <aside
        style={{ width: `${sidebarWidth}px` }}
        className="hidden md:flex md:flex-col shrink-0 h-screen sticky top-0 bg-[var(--min-sidebar-bg)] border-r border-[var(--min-border)] relative"
      >
        {sidebarBody}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="サイドバー幅を調整（ダブルクリックで標準幅にリセット）"
          title="ドラッグで幅を調整 / ダブルクリックで標準幅に戻す"
          onMouseDown={handleStartResize}
          onDoubleClick={handleResetWidth}
          className={`absolute top-0 bottom-0 -right-1 w-2 cursor-col-resize z-20 transition-colors ${
            isResizing
              ? "bg-[var(--min-text-muted)]/35"
              : "hover:bg-[var(--min-text-muted)]/20"
          }`}
        />
      </aside>

      {/* モバイル幅：スリムトップバー */}
      <div className="md:hidden sticky top-0 z-30 h-12 px-3 bg-[var(--min-sidebar-bg)] border-b border-[var(--min-border)] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsMobileDrawerOpen(true)}
            aria-label="メニューを開く"
            className="p-1.5 rounded-md text-[var(--min-text-secondary)] hover:bg-[var(--min-surface-hover)] cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[15px] text-[var(--min-text)]">
            <LitelogMark className="w-[17px] h-[17px] text-[var(--min-text)] shrink-0" />
            <span>litelog</span>
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenCreateIssue}
          className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--min-accent)] text-[var(--min-accent-fg)] text-xs font-medium cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>課題追加</span>
        </button>
      </div>

      {/* モバイルドロワー */}
      {isMobileDrawerOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setIsMobileDrawerOpen(false)}
          />
          <div className="relative w-64 max-w-[80vw] h-full bg-[var(--min-sidebar-bg)] border-r border-[var(--min-border)] z-10 flex flex-col">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(false)}
              aria-label="メニューを閉じる"
              className="absolute top-3 right-3 p-1 rounded-md text-[var(--min-text-muted)] hover:bg-[var(--min-surface-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            {sidebarBody}
          </div>
        </div>
      )}
    </>
  );
}
