// かんばんボード・ガントチャート共通のプロジェクトワークスペースシェルコンポーネント
"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import Header from "@/components/Header";
import MinimalSidebar from "@/components/MinimalSidebar";
import BoardView from "@/components/BoardView";
import GanttChart from "@/components/GanttChart";
import CreateIssueModal from "@/components/CreateIssueModal";
import BackupModal from "@/components/BackupModal";
import { useUser } from "@/components/UserContext";
import { Project, Issue, IssueStatus, IssueResolution } from "@/types";
import { getStoredProjectId, setStoredProjectId } from "@/lib/projectStorage";

interface ProjectWorkspaceShellProps {
  mode: "board" | "gantt";
  projectKey?: string;
}

export default function ProjectWorkspaceShell({ mode, projectKey }: ProjectWorkspaceShellProps) {
  const router = useRouter();
  const { currentUser, isAuthReady, isMinimalUi } = useUser();

  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreateIssueOpen, setIsCreateIssueOpen] = useState(false);
  const [isBackupOpen, setIsBackupOpen] = useState(false);

  const basePath = mode === "board" ? "/board" : "/gantt";
  const preserveQuery = mode === "gantt";

  const getSearchSuffix = () =>
    preserveQuery && typeof window !== "undefined" ? window.location.search : "";

  useEffect(() => {
    if (!projectKey) {
      setSelectedProjectId(getStoredProjectId());
    }
  }, [projectKey]);

  // プロジェクト一覧取得
  const fetchProjects = useCallback(async () => {
    try {
      const res = await fetch("/api/projects");
      if (res.ok) {
        const data: Project[] = await res.json();
        setProjects(data);
        return data;
      }
    } catch (err) {
      console.error("プロジェクト一覧の取得に失敗しました:", err);
    }
    return [];
  }, []);

  // 課題一覧取得
  const fetchIssues = useCallback(async (projectId?: number) => {
    try {
      const url = projectId ? `/api/issues?projectId=${projectId}` : "/api/issues";
      const res = await fetch(url);
      if (res.ok) {
        const data: Issue[] = await res.json();
        setIssues(data);
      }
    } catch (err) {
      console.error("課題一覧の取得に失敗しました:", err);
    }
  }, []);

  // 現在のプロジェクト情報を解決（projectKey指定時）
  const currentProject = projectKey
    ? projects.find((p) => p.key.toLowerCase() === projectKey.toLowerCase()) || null
    : null;

  // 全体データの再取得
  const refreshAll = useCallback(async () => {
    const projs = await fetchProjects();
    if (projectKey) {
      const curr = projs.find((p) => p.key.toLowerCase() === projectKey.toLowerCase());
      if (curr) {
        await fetchIssues(curr.id);
      } else {
        await fetchIssues();
      }
    } else {
      await fetchIssues();
    }
  }, [fetchProjects, fetchIssues, projectKey]);

  const currentUserId = currentUser?.id ?? null;

  // 初回データ取得および保存済みプロジェクトへのリダイレクト処理
  useEffect(() => {
    if (!isAuthReady || !currentUserId) return;
    let active = true;

    const init = async () => {
      setIsLoading(true);
      try {
        if (projectKey) {
          const projs = await fetchProjects();
          if (!active) return;
          const curr = projs.find((p) => p.key.toLowerCase() === projectKey.toLowerCase());
          if (curr) {
            setStoredProjectId(curr.id);
            await fetchIssues(curr.id);
          } else if (projs.length > 0) {
            await fetchIssues();
          }
        } else {
          const [projRes, issueRes] = await Promise.all([
            fetch("/api/projects"),
            fetch("/api/issues"),
          ]);
          if (!active) return;

          if (projRes.ok) {
            const projData: Project[] = await projRes.json();
            setProjects(projData);

            // 保存されている選択中プロジェクトがある場合はそのプロジェクトのURLへ遷移
            if (projData.length > 0) {
              const storedId = getStoredProjectId();
              if (storedId) {
                const target = projData.find((p) => p.id === storedId);
                if (target) {
                  const search =
                    preserveQuery && typeof window !== "undefined" ? window.location.search : "";
                  router.replace(`${basePath}/${encodeURIComponent(target.key)}${search}`);
                  return;
                }
              }
            }
          }

          if (issueRes.ok) {
            const issueData: Issue[] = await issueRes.json();
            setIssues(issueData);
          }
        }
      } catch (err) {
        console.error(`${mode === "board" ? "ボード" : "ガントチャート"}初期データの取得に失敗しました:`, err);
      } finally {
        if (active) setIsLoading(false);
      }
    };

    init();
    return () => {
      active = false;
    };
  }, [isAuthReady, currentUserId, projectKey, fetchProjects, fetchIssues, router, basePath, preserveQuery, mode]);

  // かんばんボード用: 課題ステータス更新（楽観的UI更新対応）
  const handleUpdateStatus = async (
    issueId: number,
    newStatus: IssueStatus,
    resolution?: IssueResolution | null
  ) => {
    try {
      setIssues((prev) =>
        prev.map((i) =>
          i.id === issueId
            ? {
                ...i,
                status: newStatus,
                ...(resolution !== undefined ? { resolution } : {}),
                ...(newStatus === "closed" ? { is_pinned: 0, pinned_at: null } : {}),
              }
            : i
        )
      );

      const payload: Record<string, unknown> = {
        status: newStatus,
        actorId: currentUser?.id || null,
      };
      if (resolution !== undefined) {
        payload.resolution = resolution;
      }

      const res = await fetch(`/api/issues/${issueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "状態の更新に失敗しました");
        await refreshAll();
      } else if (!projectKey) {
        await fetchIssues();
      }
    } catch (err) {
      console.error("ステータス更新失敗:", err);
      await refreshAll();
    }
  };

  // ヘッダーからのプロジェクト選択ハンドラ
  const handleSelectProject = (id: number | null) => {
    setSelectedProjectId(id);
    setStoredProjectId(id);
    const search = getSearchSuffix();
    if (!id) {
      router.push(`${basePath}${search}`);
    } else {
      const found = projects.find((p) => p.id === id);
      if (found) {
        router.push(`${basePath}/${encodeURIComponent(found.key)}${search}`);
      }
    }
  };

  // ビュー内部からのプロジェクトキー選択ハンドラ
  const handleSelectProjectKey = (newKey: string) => {
    const search = getSearchSuffix();
    if (!newKey) {
      setStoredProjectId(null);
      router.push(`${basePath}${search}`);
    } else {
      const found = projects.find((p) => p.key.toLowerCase() === newKey.toLowerCase());
      if (found) {
        setStoredProjectId(found.id);
      }
      router.push(`${basePath}/${encodeURIComponent(newKey)}${search}`);
    }
  };

  // 認証確定待ち・未ログイン時は描画をスキップ
  if (!isAuthReady || !currentUser) {
    return (
      <div className="min-h-screen bg-slate-50/50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  const activeSelectedProjectId = projectKey ? currentProject?.id || null : selectedProjectId;
  const mainPaddingClass =
    mode === "board"
      ? "px-3 sm:px-5 lg:px-6 py-3 sm:py-4"
      : "px-2 sm:px-5 lg:px-6 py-2 sm:py-4";
  const loadingMessage =
    mode === "board"
      ? projectKey
        ? "かんばんボードを読み込み中..."
        : "かんばんボードを準備中..."
      : projectKey
      ? "ガントチャートを読み込み中..."
      : "ガントチャートを準備中...";

  return (
    <div
      className={
        isMinimalUi
          ? "min-h-screen bg-[var(--min-bg)] text-[var(--min-text)] flex flex-col md:flex-row font-sans"
          : "min-h-screen bg-transparent flex flex-col font-sans"
      }
    >
      {isMinimalUi ? (
        <MinimalSidebar
          activeNav={mode}
          projects={projects}
          selectedProjectId={activeSelectedProjectId}
          onSelectProject={handleSelectProject}
          onOpenCreateIssue={() => setIsCreateIssueOpen(true)}
          onOpenBackup={() => setIsBackupOpen(true)}
          onProjectsUpdated={refreshAll}
        />
      ) : (
        <Header
          activeNav={mode}
          projects={projects}
          selectedProjectId={activeSelectedProjectId}
          onSelectProject={handleSelectProject}
          onOpenCreateIssue={() => setIsCreateIssueOpen(true)}
          onOpenBackup={() => setIsBackupOpen(true)}
        />
      )}

      <main
        className={
          isMinimalUi
            ? "flex-1 min-w-0 max-w-[1600px] w-full mx-auto px-4 sm:px-8 py-6"
            : `flex-1 max-w-[1800px] w-full mx-auto ${mainPaddingClass}`
        }
      >
        {isLoading ? (
          <div className="flex items-center justify-center h-64">
            <div className="text-gray-500 text-sm animate-pulse">{loadingMessage}</div>
          </div>
        ) : projectKey && !currentProject ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center max-w-md mx-auto my-12 space-y-4 shadow-sm">
            <div className="w-12 h-12 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-bold text-slate-800 text-base">アクセス権限がありません</h3>
              <p className="text-xs text-slate-500 mt-1">
                プロジェクト [{projectKey}] のメンバーではないか、プロジェクトが存在しません。
              </p>
            </div>
            <Link
              href="/"
              className="inline-block px-4 py-2 app-primary-btn text-white font-bold text-xs rounded-lg transition-colors cursor-pointer"
            >
              ダッシュボードへ戻る
            </Link>
          </div>
        ) : mode === "board" ? (
          <BoardView
            currentProject={currentProject}
            issues={issues}
            onUpdateStatus={handleUpdateStatus}
            onRefresh={refreshAll}
            onSelectProjectKey={handleSelectProjectKey}
          />
        ) : (
          <GanttChart
            projects={projects}
            currentProject={currentProject}
            issues={issues}
            onRefresh={refreshAll}
            onSelectProjectKey={handleSelectProjectKey}
          />
        )}
      </main>

      <CreateIssueModal
        isOpen={isCreateIssueOpen}
        projects={projects}
        selectedProjectId={currentProject?.id || null}
        onClose={() => setIsCreateIssueOpen(false)}
        onCreated={async () => {
          setIsCreateIssueOpen(false);
          await refreshAll();
        }}
      />

      <BackupModal
        isOpen={isBackupOpen}
        onClose={() => setIsBackupOpen(false)}
        onRestored={async () => {
          setIsBackupOpen(false);
          await refreshAll();
        }}
      />
    </div>
  );
}
