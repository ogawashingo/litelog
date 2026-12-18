// litelog ダッシュボードメインページ
"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { ChevronDown, Folder, EyeOff } from "lucide-react";
import Header from "@/components/Header";
import MinimalSidebar from "@/components/MinimalSidebar";
import IssueList from "@/components/IssueList";
import ProjectList from "@/components/ProjectList";
import ActivityList from "@/components/ActivityList";
import CreateIssueModal from "@/components/CreateIssueModal";
import IssueDetailModal from "@/components/IssueDetailModal";
import CreateProjectModal from "@/components/CreateProjectModal";
import BackupModal from "@/components/BackupModal";
import ReviewRequestModal from "@/components/ReviewRequestModal";
import ParentDueDateConfirmModal, {
  ParentDueDateWarningInfo,
  isExceedingParentDueDate,
} from "@/components/ParentDueDateConfirmModal";
import { useUser } from "@/components/UserContext";
import { Project, Issue, Activity, IssueStatus, IssuePriority, IssueType, IssueResolution, canManageIssues, isArchivedProject } from "@/types";
import { getStoredProjectId, setStoredProjectId } from "@/lib/projectStorage";
import { notifyNotificationsUpdated } from "@/lib/clientEvents";

function DashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { users, currentUser, isAuthReady, refreshUsers, isMinimalUi } = useUser();

  const [projects, setProjects] = useState<Project[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(() => {
    const queryParam = searchParams.get("projectId");
    if (queryParam !== null) {
      const num = Number(queryParam);
      return !isNaN(num) && num > 0 ? num : null;
    }
    return null;
  });
  const activityReqIdRef = useRef(0);
  const [selectedStatus, setSelectedStatus] = useState<IssueStatus | "all">("all");
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  // 「すべてのプロジェクト」表示時に視界ミュート中のプロジェクトを一時的に含めるか
  const [includeMutedProjects, setIncludeMutedProjects] = useState(false);

  // モーダル開閉ステート
  const [isCreateIssueOpen, setIsCreateIssueOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [reviewTargetIssue, setReviewTargetIssue] = useState<Issue | null>(null);
  const [isCreateProjectOpen, setIsCreateProjectOpen] = useState(false);
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [, setIsLoading] = useState(true);
  const [isLoadingIssues, setIsLoadingIssues] = useState(true);
  // 子課題の期限延長時に親課題の期限延長を確認するための保留ステート
  const [pendingDueUpdate, setPendingDueUpdate] = useState<{
    issueId: number;
    newDueDate: string;
    warning: ParentDueDateWarningInfo;
  } | null>(null);
  const [isUpdatingDueDate, setIsUpdatingDueDate] = useState(false);

  // プロジェクト一覧要素の高さ監視（「最近の更新」の高さをプロジェクト一覧と同期）
  const projectListRef = useRef<HTMLDivElement>(null);
  const [projectListHeight, setProjectListHeight] = useState<number | null>(null);

  useEffect(() => {
    const el = projectListRef.current;
    if (!el) return;

    const updateHeight = () => {
      if (el) {
        setProjectListHeight(el.offsetHeight);
      }
    };

    const observer = new ResizeObserver(() => {
      updateHeight();
    });

    observer.observe(el);
    updateHeight();

    return () => observer.disconnect();
  }, [projects]);

  // プロジェクト一覧取得
  const fetchProjects = useCallback(async () => {
    try {
      const res = await fetch("/api/projects");
      if (res.ok) {
        const data = await res.json();
        setProjects(data);
      }
    } catch (err) {
      console.error("プロジェクト取得失敗:", err);
    }
  }, []);

  // 課題一覧取得（projectId引数が指定されていればそれを優先、なければselectedProjectIdを使用）
  const fetchIssues = useCallback(async (targetProjectId?: number | null, overrideIncludeMuted?: boolean) => {
    try {
      const pid = targetProjectId !== undefined ? targetProjectId : selectedProjectId;
      const shouldIncludeMuted =
        overrideIncludeMuted !== undefined ? overrideIncludeMuted : includeMutedProjects;
      const url = pid
        ? `/api/issues?projectId=${pid}`
        : shouldIncludeMuted
        ? "/api/issues?includeMuted=1"
        : "/api/issues";
      const res = await fetch(url);
      if (res.ok) {
        const data: Issue[] = await res.json();
        setIssues(data);
        // モーダル表示中の課題があれば最新データで同期
        setSelectedIssue((prev) => {
          if (!prev) return null;
          const updated = data.find((i) => i.id === prev.id);
          return updated || prev;
        });
      }
    } catch (err) {
      console.error("課題取得失敗:", err);
    } finally {
      setIsLoadingIssues(false);
    }
  }, [selectedProjectId, includeMutedProjects]);

  // アクティビティ履歴取得（projectId引数が指定されていればそれを優先、なければselectedProjectIdを使用）
  const fetchActivities = useCallback(async (targetProjectId?: number | null, overrideIncludeMuted?: boolean) => {
    const reqId = ++activityReqIdRef.current;
    try {
      const pid = targetProjectId !== undefined ? targetProjectId : selectedProjectId;
      const shouldIncludeMuted =
        overrideIncludeMuted !== undefined ? overrideIncludeMuted : includeMutedProjects;
      const url = pid
        ? `/api/activities?projectId=${pid}`
        : shouldIncludeMuted
        ? "/api/activities?includeMuted=1"
        : "/api/activities";
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        // 古いリクエストのレスポンスで最新状態を上書きしないようにガード
        if (reqId === activityReqIdRef.current) {
          setActivities(data);
        }
      }
    } catch (err) {
      console.error("アクティビティ取得失敗:", err);
    }
  }, [selectedProjectId, includeMutedProjects]);

  // 全体データのリロード
  const refreshAll = useCallback(async () => {
    await Promise.all([fetchProjects(), fetchIssues(), fetchActivities(), refreshUsers()]);
  }, [fetchProjects, fetchIssues, fetchActivities, refreshUsers]);

  // URLパラメータ（?projectId=...）およびストレージから選択中プロジェクトを同期
  useEffect(() => {
    const queryParam = searchParams.get("projectId");
    if (queryParam !== null) {
      const num = Number(queryParam);
      const targetId = !isNaN(num) && num > 0 ? num : null;
      setSelectedProjectId(targetId);
      setStoredProjectId(targetId);
    } else {
      const stored = getStoredProjectId();
      setSelectedProjectId(stored);
    }
  }, [searchParams]);

  const currentUserId = currentUser?.id ?? null;

  // selectedProjectIdが更新されたら対象プロジェクトの課題・アクティビティを取得
  useEffect(() => {
    if (!isAuthReady || !currentUserId) return;
    setIsLoadingIssues(true);
    fetchIssues(selectedProjectId);
    fetchActivities(selectedProjectId);
  }, [isAuthReady, currentUserId, selectedProjectId, fetchIssues, fetchActivities]);

  // 初回データ取得（認証完了後にプロジェクト一覧を取得。refreshUsersはUserContext初期化で実行済みのためここでは呼ばない）
  useEffect(() => {
    if (!isAuthReady || !currentUserId) return;
    const init = async () => {
      setIsLoading(true);
      await fetchProjects();
      setIsLoading(false);
    };
    init();
  }, [isAuthReady, currentUserId, fetchProjects]);

  // プロジェクト選択切り替え（ローカルストレージおよびURL同期）
  const handleSelectProject = useCallback(
    (id: number | null) => {
      setSelectedProjectId(id);
      setStoredProjectId(id);
      const url = id ? `/?projectId=${id}` : "/";
      router.push(url);
    },
    [router]
  );

  // 課題のステータス即時変更（完了理由の同時指定にも対応）
  const handleUpdateStatus = async (
    issueId: number,
    newStatus: IssueStatus,
    resolution?: IssueResolution | null
  ) => {
    const targetIssue = issues.find((i) => i.id === issueId);
    // 一般メンバーが「処理済み」に変更する場合はレビュー依頼モーダルを起動（Admin/PMOはスキップ許可）
    if (
      newStatus === "resolved" &&
      targetIssue &&
      targetIssue.status !== "resolved" &&
      !canManageIssues(currentUser)
    ) {
      setReviewTargetIssue(targetIssue);
      return;
    }

    try {
      // 楽観的UI更新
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
      if (res.ok) {
        await refreshAll();
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "状態の変更に失敗しました");
        fetchIssues();
      }
    } catch (err) {
      console.error("ステータス変更エラー:", err);
      fetchIssues();
    }
  };

  // 課題の種別即時変更
  const handleUpdateType = async (issueId: number, newType: IssueType) => {
    try {
      // 楽観的UI更新
      setIssues((prev) =>
        prev.map((i) => (i.id === issueId ? { ...i, issue_type: newType } : i))
      );
      const res = await fetch(`/api/issues/${issueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ issueType: newType, actorId: currentUser?.id || null }),
      });
      if (res.ok) {
        await refreshAll();
      }
    } catch (err) {
      console.error("種別変更エラー:", err);
      fetchIssues();
    }
  };

  // 課題の個人別ピン留めトグル
  const handleTogglePin = async (issueId: number, nextPinned: boolean) => {
    const optimisticPinnedAt = nextPinned ? new Date().toISOString() : null;
    try {
      // 楽観的UI更新
      setIssues((prev) =>
        prev.map((i) =>
          i.id === issueId
            ? { ...i, is_pinned: nextPinned ? 1 : 0, pinned_at: optimisticPinnedAt }
            : i
        )
      );
      setSelectedIssue((prev) =>
        prev && prev.id === issueId
          ? { ...prev, is_pinned: nextPinned ? 1 : 0, pinned_at: optimisticPinnedAt }
          : prev
      );

      const res = await fetch(`/api/issues/${issueId}/pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_pinned: nextPinned }),
      });
      if (res.ok) {
        const data = await res.json();
        setIssues((prev) =>
          prev.map((i) =>
            i.id === issueId
              ? { ...i, is_pinned: data.is_pinned, pinned_at: data.pinned_at }
              : i
          )
        );
        setSelectedIssue((prev) =>
          prev && prev.id === issueId
            ? { ...prev, is_pinned: data.is_pinned, pinned_at: data.pinned_at }
            : prev
        );
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "ピン留めの更新に失敗しました");
        fetchIssues();
      }
    } catch (err) {
      console.error("ピン留め更新エラー:", err);
      fetchIssues();
    }
  };

  // 課題の担当者即時変更
  const handleUpdateAssignee = async (issueId: number, newAssigneeId: number | null) => {
    try {
      const res = await fetch(`/api/issues/${issueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assigneeId: newAssigneeId, actorId: currentUser?.id || null }),
      });
      if (res.ok) {
        await refreshAll();
      }
    } catch (err) {
      console.error("担当者変更エラー:", err);
      fetchIssues();
    }
  };

  // 課題の優先度即時変更
  const handleUpdatePriority = async (issueId: number, newPriority: IssuePriority) => {
    try {
      // 楽観的UI更新
      setIssues((prev) =>
        prev.map((i) => (i.id === issueId ? { ...i, priority: newPriority } : i))
      );
      const res = await fetch(`/api/issues/${issueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priority: newPriority, actorId: currentUser?.id || null }),
      });
      if (res.ok) {
        await refreshAll();
      }
    } catch (err) {
      console.error("優先度変更エラー:", err);
      fetchIssues();
    }
  };

  // 課題の期限日更新API実行
  const executeUpdateDueDate = async (
    issueId: number,
    newDueDate: string | null,
    extendParentDueDate = false
  ) => {
    try {
      setIsUpdatingDueDate(true);
      // 楽観的UI更新
      setIssues((prev) =>
        prev.map((i) => (i.id === issueId ? { ...i, due_date: newDueDate } : i))
      );
      const res = await fetch(`/api/issues/${issueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dueDate: newDueDate,
          extendParentDueDate,
          actorId: currentUser?.id || null,
        }),
      });
      if (res.ok) {
        await refreshAll();
      }
    } catch (err) {
      console.error("期限日変更エラー:", err);
      fetchIssues();
    } finally {
      setIsUpdatingDueDate(false);
    }
  };

  // 課題の期限日即時変更（子課題が親課題の期限を超える場合は確認ダイアログを表示）
  const handleUpdateDueDate = async (issueId: number, newDueDate: string | null) => {
    const targetIssue = issues.find((i) => i.id === issueId);
    if (targetIssue && targetIssue.parent_id && newDueDate) {
      const parentIssue = issues.find((i) => i.id === targetIssue.parent_id);
      const parentDueDate = parentIssue?.due_date ?? targetIssue.parent_due_date ?? null;
      if (isExceedingParentDueDate(parentDueDate, newDueDate)) {
        setPendingDueUpdate({
          issueId,
          newDueDate,
          warning: {
            parentIssueKey: parentIssue?.issue_key ?? targetIssue.parent_issue_key,
            parentTitle: parentIssue?.title ?? targetIssue.parent_title,
            parentDueDate: parentDueDate!,
            newChildDueDate: newDueDate,
            childIssueKey: targetIssue.issue_key,
          },
        });
        return;
      }
    }
    await executeUpdateDueDate(issueId, newDueDate, false);
  };

  // 課題クリック時の詳細モーダル表示
  const handleSelectIssue = (issue: Issue) => {
    setSelectedIssue(issue);
    setIsDetailOpen(true);
  };

  // 通知等から課題キー指定で詳細モーダルを表示
  const handleSelectIssueByKey = async (issueKey: string) => {
    const existing = issues.find((i) => i.issue_key === issueKey);
    if (existing) {
      setSelectedIssue(existing);
      setIsDetailOpen(true);
      return;
    }
    try {
      const res = await fetch(`/api/issues/${encodeURIComponent(issueKey)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.issue) {
          setSelectedIssue(data.issue);
          setIsDetailOpen(true);
        }
      }
    } catch (err) {
      console.error("課題キーからの詳細取得失敗:", err);
    }
  };

  // 視界ミュート中のアクティブプロジェクト一覧（「すべてのプロジェクト」選択時のヘッダー表示・モバイル折りたたみバッジ用）
  // アーカイブ済みプロジェクトは横断一覧から自動除外されるためミュート件数には含めない
  const mutedProjectKeys = useMemo(
    () => projects.filter((p) => !p.is_archived && Boolean(p.is_muted)).map((p) => p.key),
    [projects]
  );

  // アクティブ（未アーカイブ）プロジェクト件数（モバイル折りたたみヘッダー用）
  const activeProjectCount = useMemo(
    () => projects.filter((p) => !isArchivedProject(p)).length,
    [projects]
  );

  // 選択中プロジェクトによる厳密なフィルタリング（万が一のデータ不整合や混ざりを防止）
  const filteredIssues = useMemo(() => {
    if (!selectedProjectId) return issues;
    return issues.filter((i) => i.project_id === selectedProjectId);
  }, [issues, selectedProjectId]);

  // 選択中プロジェクトおよび新UIヘッダー用の簡易ステータス集計
  const currentProjectObj = useMemo(
    () => (selectedProjectId ? projects.find((p) => p.id === selectedProjectId) || null : null),
    [projects, selectedProjectId]
  );

  const minimalSummaryCounts = useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let resolved = 0;
    for (const issue of filteredIssues) {
      if (issue.status === "open") open++;
      else if (issue.status === "in_progress") inProgress++;
      else if (issue.status === "resolved") resolved++;
    }
    return { open, inProgress, resolved };
  }, [filteredIssues]);

  // 詳細モーダルを閉じる
  const handleCloseDetail = useCallback(() => {
    setIsDetailOpen(false);
    setSelectedIssue(null);
  }, []);

  // 認証状態の確定待ち、または未ログイン時は不要な描画・APIコールを行わず待機
  if (!isAuthReady || !currentUser) {
    return (
      <div className="min-h-screen bg-slate-50/50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  return (
    <div
      className={
        isMinimalUi
          ? "min-h-screen bg-[var(--min-bg)] text-[var(--min-text)] flex flex-col md:flex-row font-sans"
          : "min-h-screen bg-transparent flex flex-col font-sans"
      }
    >
      {/* ナビゲーション：新UI（C案）は左サイドバー、現行UIはグローバルヘッダー */}
      {isMinimalUi ? (
        <MinimalSidebar
          activeNav="dashboard"
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={handleSelectProject}
          onOpenCreateIssue={() => setIsCreateIssueOpen(true)}
          onOpenCreateProject={() => setIsCreateProjectOpen(true)}
          onOpenBackup={() => setIsBackupOpen(true)}
          onSelectIssue={handleSelectIssueByKey}
          onProjectsUpdated={refreshAll}
        />
      ) : (
        <Header
          activeNav="dashboard"
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={handleSelectProject}
          onOpenCreateIssue={() => setIsCreateIssueOpen(true)}
          onOpenBackup={() => setIsBackupOpen(true)}
          onSelectIssue={handleSelectIssueByKey}
        />
      )}

      {/* メインダッシュボードコンテンツ */}
      <main
        className={
          isMinimalUi
            ? "flex-1 min-w-0 max-w-[1600px] w-full mx-auto px-4 sm:px-8 py-6 space-y-6"
            : "flex-1 max-w-[1800px] w-full mx-auto px-3 sm:px-5 lg:px-6 py-4 sm:py-5 space-y-5"
        }
      >
        {/* 新UI（C案）専用：見出し＋静かな件数サマリー */}
        {isMinimalUi && (
          <header className="pb-1">
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <h1 className="text-[22px] font-semibold tracking-tight text-[var(--min-text)] leading-tight">
                {currentProjectObj ? currentProjectObj.name : "すべての課題"}
              </h1>
              {currentProjectObj && (
                <span className="font-mono text-[13px] text-[var(--min-text-subtle)]">
                  {currentProjectObj.key}
                </span>
              )}
            </div>
            <p className="text-[13px] text-[var(--min-text-muted)] mt-1 tabular-nums">
              未対応 {minimalSummaryCounts.open} · 処理中 {minimalSummaryCounts.inProgress} · 処理済み{" "}
              {minimalSummaryCounts.resolved}
            </p>
          </header>
        )}

        {/* メインエリア: 課題一覧を全幅で表示し、件名や担当者の視認性を確保 */}
        <div>
          <IssueList
            issues={filteredIssues}
            selectedStatus={selectedStatus}
            onSelectStatus={(st) => setSelectedStatus(st)}
            onSelectIssue={handleSelectIssue}
            onUpdateType={handleUpdateType}
            onUpdateStatus={handleUpdateStatus}
            onUpdateAssignee={handleUpdateAssignee}
            onUpdatePriority={handleUpdatePriority}
            onUpdateDueDate={handleUpdateDueDate}
            onTogglePin={handleTogglePin}
            isLoading={isLoadingIssues}
            mutedProjectKeys={selectedProjectId === null ? mutedProjectKeys : []}
            includeMutedProjects={includeMutedProjects}
            onToggleIncludeMutedProjects={() => setIncludeMutedProjects((prev) => !prev)}
          />
        </div>

        {/* サブエリア: 新UIでは左サイドバーにプロジェクト一覧があるため、メイン下部は「最近の更新」＋折りたたみ「プロジェクト管理」に圧縮 */}
        {isMinimalUi ? (
          <div className="space-y-4">
            <ActivityList
              activities={activities}
              issues={filteredIssues}
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectIssue={handleSelectIssue}
              targetHeight={null}
            />

            <details className="app-disclosure pt-2">
              <summary className="flex items-center justify-between gap-2 px-0 py-2 border-b border-[var(--min-border)] cursor-pointer select-none hover:opacity-80 transition-opacity text-sm">
                <span className="flex items-center gap-2 min-w-0 text-[var(--min-text)] font-semibold tracking-tight">
                  <ChevronDown className="w-4 h-4 text-[var(--min-text-muted)] shrink-0 app-disclosure-chevron" />
                  <span>プロジェクト管理・ミュート設定</span>
                  <span className="text-xs font-normal text-[var(--min-text-subtle)] tabular-nums">
                    ({activeProjectCount})
                  </span>
                </span>
                {mutedProjectKeys.length > 0 && (
                  <span className="text-[11px] text-[var(--min-text-muted)] shrink-0 tabular-nums">
                    ミュート {mutedProjectKeys.length}
                  </span>
                )}
              </summary>
              <div className="pt-2">
                <ProjectList
                  projects={projects}
                  selectedProjectId={selectedProjectId}
                  onSelectProject={handleSelectProject}
                  onOpenCreateProject={() => setIsCreateProjectOpen(true)}
                  onUpdated={refreshAll}
                  embedded
                />
              </div>
            </details>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* スマホ・iPhone幅（md未満）: デフォルト閉じ状態の折りたたみアコーディオン */}
            <details className="md:hidden app-disclosure bg-white/95 backdrop-blur-xs rounded-xl shadow-xs border border-indigo-100/80 overflow-hidden">
              <summary className="flex items-center justify-between gap-2 px-3.5 py-3 cursor-pointer select-none hover:bg-slate-50/70 transition-colors">
                <span className="flex items-center gap-2 min-w-0">
                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 app-disclosure-chevron" />
                  <Folder className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span className="font-bold text-slate-800 text-sm truncate">プロジェクト一覧</span>
                  <span className="text-xs font-medium text-slate-500 shrink-0">
                    ({activeProjectCount})
                  </span>
                </span>
                {mutedProjectKeys.length > 0 && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 shrink-0"
                    title={`視界ミュート中: ${mutedProjectKeys.join(", ")}`}
                  >
                    <EyeOff className="w-3 h-3" />
                    <span>ミュート {mutedProjectKeys.length}</span>
                  </span>
                )}
              </summary>
              <ProjectList
                projects={projects}
                selectedProjectId={selectedProjectId}
                onSelectProject={handleSelectProject}
                onOpenCreateProject={() => setIsCreateProjectOpen(true)}
                onUpdated={refreshAll}
                embedded
              />
            </details>

            {/* PC・タブレット幅（md以上）: 常時展開表示（高さ監視して最近の更新と同期） */}
            <div ref={projectListRef} className="hidden md:block">
              <ProjectList
                projects={projects}
                selectedProjectId={selectedProjectId}
                onSelectProject={handleSelectProject}
                onOpenCreateProject={() => setIsCreateProjectOpen(true)}
                onUpdated={refreshAll}
              />
            </div>

            <ActivityList
              activities={activities}
              issues={filteredIssues}
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectIssue={handleSelectIssue}
              targetHeight={projectListHeight}
            />
          </div>
        )}
      </main>

      {/* 課題追加モーダル */}
      <CreateIssueModal
        isOpen={isCreateIssueOpen}
        projects={projects}
        selectedProjectId={selectedProjectId}
        onClose={() => setIsCreateIssueOpen(false)}
        onCreated={refreshAll}
      />

      {/* 課題詳細・編集モーダル */}
      <IssueDetailModal
        issue={selectedIssue}
        isOpen={isDetailOpen}
        onClose={handleCloseDetail}
        onUpdated={refreshAll}
        onDeleted={refreshAll}
        onSelectIssue={(issue) => setSelectedIssue(issue)}
      />

      {/* プロジェクト作成モーダル */}
      <CreateProjectModal
        isOpen={isCreateProjectOpen}
        onClose={() => setIsCreateProjectOpen(false)}
        onCreated={refreshAll}
      />

      {/* バックアップ・復元モーダル */}
      <BackupModal
        isOpen={isBackupOpen}
        onClose={() => setIsBackupOpen(false)}
        onRestored={refreshAll}
      />

      {/* レビュー・確認依頼モーダル（一覧から「処理済み」変更時） */}
      {reviewTargetIssue && (
        <ReviewRequestModal
          isOpen={true}
          issueKey={reviewTargetIssue.issue_key}
          issueTitle={reviewTargetIssue.title}
          reporterId={reviewTargetIssue.created_by}
          currentAssigneeId={reviewTargetIssue.assignee_id}
          users={users}
          currentUserId={currentUser?.id}
          onClose={() => setReviewTargetIssue(null)}
          onSubmit={async (data) => {
            const res = await fetch(`/api/issues/${reviewTargetIssue.id}/comments`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                content: data.comment,
                status: "resolved",
                resolution: null,
                ...(data.changeAssignee ? { assigneeId: data.reviewerId } : {}),
              }),
            });
            if (!res.ok) {
              const errData = await res.json().catch(() => ({}));
              throw new Error(errData.error || "レビュー依頼の送信に失敗しました");
            }
            setReviewTargetIssue(null);
            await refreshAll();
            notifyNotificationsUpdated();
          }}
        />
      )}

      {/* 子課題の期限延長に伴う親課題期限延長の確認モーダル */}
      <ParentDueDateConfirmModal
        info={pendingDueUpdate?.warning || null}
        isSubmitting={isUpdatingDueDate}
        onExtendBoth={async () => {
          if (!pendingDueUpdate) return;
          const { issueId, newDueDate } = pendingDueUpdate;
          setPendingDueUpdate(null);
          await executeUpdateDueDate(issueId, newDueDate, true);
        }}
        onChildOnly={async () => {
          if (!pendingDueUpdate) return;
          const { issueId, newDueDate } = pendingDueUpdate;
          setPendingDueUpdate(null);
          await executeUpdateDueDate(issueId, newDueDate, false);
        }}
        onCancel={() => setPendingDueUpdate(null)}
      />
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-transparent flex items-center justify-center">
          <div className="text-slate-500 text-sm animate-pulse">ダッシュボードを準備中...</div>
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
