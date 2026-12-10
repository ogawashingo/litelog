// 課題個別詳細パーマリンクページ (/issues/[issueKey])
"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, AlertCircle, Archive } from "lucide-react";
import Header from "@/components/Header";
import MinimalSidebar from "@/components/MinimalSidebar";
import CreateIssueModal from "@/components/CreateIssueModal";
import BackupModal from "@/components/BackupModal";
import CompleteIssueModal from "@/components/CompleteIssueModal";
import DuplicateIssueModal from "@/components/DuplicateIssueModal";
import { TypeBadge, ResolutionBadge } from "@/components/IssueBadge";
import { useUser } from "@/components/UserContext";
import { Issue, Project, isArchivedProject } from "@/types";
import { setStoredProjectId } from "@/lib/projectStorage";
import { useIssueDetailController } from "@/components/issue-detail/useIssueDetailController";
import IssueSummaryToolbar from "@/components/issue-detail/IssueSummaryToolbar";
import IssueDetailHeaderActions from "@/components/issue-detail/IssueDetailHeaderActions";
import IssueDetailBodySections from "@/components/issue-detail/IssueDetailBodySections";
import IssueDetailModalsBundle from "@/components/issue-detail/IssueDetailModalsBundle";

export default function IssueDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { users, currentUser, refreshUsers, settings, isMinimalUi } = useUser();
  const issueKeyParam = (params?.issueKey as string) || "";

  // 課題・ページ固有State
  const [issue, setIssue] = useState<Issue | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  // ヘッダー用モーダルState
  const [isCreateIssueOpen, setIsCreateIssueOpen] = useState(false);
  const [createIssueDefaultParentId, setCreateIssueDefaultParentId] = useState<number | null>(null);
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false);

  // プロジェクト一覧取得
  useEffect(() => {
    fetch("/api/projects")
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setProjects(data))
      .catch((err) => console.error("プロジェクト取得失敗:", err));
  }, []);

  const ctrl = useIssueDetailController({
    activeIssue: issue,
    setActiveIssue: setIssue,
    users,
    currentUser,
    refreshUsers,
    onDeleteSuccess: () => router.push("/"),
    getCopyUrl: () => window.location.href,
  });

  const { applyIssueDetailPayload } = ctrl;

  // 課題詳細および関連データの取得
  const fetchIssueDetail = useCallback(async () => {
    if (!issueKeyParam) return;
    try {
      setIsLoading(true);
      const res = await fetch(`/api/issues/${encodeURIComponent(issueKeyParam)}`);
      if (res.status === 404) {
        setNotFound(true);
        setIssue(null);
        return;
      }
      if (!res.ok) {
        throw new Error("課題取得に失敗しました");
      }

      const data = await res.json();
      setNotFound(false);
      applyIssueDetailPayload(data, { syncAllEditFields: true, loadContext: true });
      if (data.issue?.project_id) {
        setStoredProjectId(data.issue.project_id);
      }
    } catch (err) {
      console.error("課題詳細ロードエラー:", err);
      setNotFound(true);
    } finally {
      setIsLoading(false);
    }
  }, [issueKeyParam, applyIssueDetailPayload]);

  useEffect(() => {
    fetchIssueDetail();
  }, [fetchIssueDetail]);

  // 該当プロジェクトのプロジェクト情報およびアーカイブ状態判定
  const currentProject = projects.find((p) => p.id === issue?.project_id);
  const isProjectArchived = isArchivedProject(issue) || isArchivedProject(currentProject);

  return (
    <div
      className={
        isMinimalUi
          ? "min-h-screen bg-[var(--min-bg)] text-[var(--min-text)] flex flex-col md:flex-row font-sans"
          : "min-h-screen bg-transparent flex flex-col font-sans"
      }
    >
      {/* ナビゲーション：新UIは左サイドバー、現行UIは共通ヘッダー */}
      {isMinimalUi ? (
        <MinimalSidebar
          activeNav="issue"
          projects={projects}
          selectedProjectId={issue?.project_id || null}
          onSelectProject={(id) => {
            setStoredProjectId(id);
            if (!id) {
              router.push("/");
            } else {
              router.push(`/?projectId=${id}`);
            }
          }}
          onOpenCreateIssue={() => {
            setCreateIssueDefaultParentId(null);
            setIsCreateIssueOpen(true);
          }}
          onOpenBackup={() => setIsBackupOpen(true)}
        />
      ) : (
        <Header
          projects={projects}
          selectedProjectId={issue?.project_id || null}
          onSelectProject={(id) => {
            setStoredProjectId(id);
            if (!id) {
              router.push("/");
            } else {
              const found = projects.find((p) => p.id === id);
              if (found) {
                router.push(`/board/${encodeURIComponent(found.key)}`);
              }
            }
          }}
          onOpenCreateIssue={() => {
            setCreateIssueDefaultParentId(null);
            setIsCreateIssueOpen(true);
          }}
          onOpenBackup={() => setIsBackupOpen(true)}
        />
      )}

      <main
        className={
          isMinimalUi
            ? "flex-1 min-w-0 max-w-4xl w-full mx-auto px-4 sm:px-8 py-5 space-y-4"
            : "flex-1 max-w-5xl w-full mx-auto px-4 py-3 sm:py-4 space-y-3"
        }
      >
        {/* アーカイブ済みプロジェクトのリードオンリー注意バナー */}
        {!isLoading && issue && isProjectArchived && (
          <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-3 rounded-xl shadow-xs flex items-center gap-2.5 text-xs font-semibold animate-in fade-in duration-150">
            <Archive className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              この課題が属するプロジェクトは<strong>アーカイブ</strong>されています。読み取り専用のため、課題情報の修正や状態の変更、コメント投稿は行えません。
            </span>
          </div>
        )}

        {/* ローディング表示 */}
        {isLoading && (
          <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-500 shadow-xs">
            <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-indigo-600 border-t-transparent mb-3"></div>
            <p className="text-sm font-medium">課題を読み込み中...</p>
          </div>
        )}

        {/* 404 Not Found 表示 */}
        {!isLoading && notFound && (
          <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-600 shadow-xs space-y-4">
            <div className="flex justify-center text-amber-500">
              <AlertCircle className="w-12 h-12" />
            </div>
            <h2 className="text-lg font-bold text-slate-800">
              課題 [{issueKeyParam}] が見つかりませんでした
            </h2>
            <p className="text-sm text-slate-500">
              指定されたURLの課題は存在しないか、既に削除された可能性があります。
            </p>
            <div className="pt-2">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white font-medium text-xs hover:bg-indigo-700 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>ダッシュボードに戻る</span>
              </Link>
            </div>
          </div>
        )}

        {/* 課題詳細本体 */}
        {!isLoading && issue && (
          <div
            className={
              isMinimalUi
                ? "bg-transparent"
                : "bg-white rounded-xl shadow-xs border border-slate-200 overflow-hidden"
            }
          >
            {/* 詳細ヘッダー（新UIではフラット＆ヘアライン） */}
            <div
              className={
                isMinimalUi
                  ? "sticky top-0 z-20 bg-[var(--min-bg)] border-b border-[var(--min-border)]"
                  : "sticky top-0 z-20 bg-slate-50 border-b border-slate-200 shadow-2xs"
              }
            >
              {/* 上段: メタバッジ・キー・操作アクション */}
              <div
                className={
                  isMinimalUi
                    ? "px-0 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--min-border-subtle)]"
                    : "px-4 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/60"
                }
              >
                <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                  <TypeBadge
                    type={ctrl.isEditing ? ctrl.editType : issue.issue_type}
                    disabled={isProjectArchived}
                    onChange={(nextType) => {
                      if (ctrl.isEditing) {
                        ctrl.setEditType(nextType);
                      } else {
                        ctrl.handleQuickTypeChange(nextType);
                      }
                    }}
                  />
                  <ResolutionBadge
                    resolution={ctrl.isEditing ? ctrl.editResolution : issue.resolution}
                  />
                  <span className="font-bold text-slate-800 text-sm sm:text-base font-mono tracking-wide whitespace-nowrap shrink-0">
                    {issue.issue_key}
                  </span>
                  {issue.project_name &&
                    (currentProject ? (
                      <Link
                        href={`/board/${encodeURIComponent(currentProject.key)}`}
                        className="text-xs bg-white border border-slate-200 px-2 py-0.5 rounded font-medium text-slate-700 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-700 transition-colors truncate max-w-[180px] sm:max-w-none"
                        title={`${issue.project_name} のボードを開く`}
                      >
                        {issue.project_name}
                      </Link>
                    ) : (
                      <span className="text-xs bg-white border border-slate-200 px-2 py-0.5 rounded font-medium text-slate-700 truncate max-w-[180px] sm:max-w-none">
                        {issue.project_name}
                      </span>
                    ))}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <IssueDetailHeaderActions
                    variant="page"
                    issue={issue}
                    currentUser={currentUser}
                    isProjectArchived={isProjectArchived}
                    isEditing={ctrl.isEditing}
                    isSaving={ctrl.isSaving}
                    canDelete={ctrl.canDelete}
                    isTogglingWatch={ctrl.isTogglingWatch}
                    isTogglingPin={ctrl.isTogglingPin}
                    isCopiedUrl={ctrl.isCopiedUrl}
                    onToggleWatch={ctrl.handleToggleWatch}
                    onTogglePin={ctrl.handleTogglePin}
                    onCopyLink={ctrl.handleCopyLink}
                    onOpenDuplicateModal={() => setIsDuplicateModalOpen(true)}
                    onStartEdit={() => ctrl.setIsEditing(true)}
                    onSaveEdit={ctrl.handleSaveEdit}
                    onDelete={ctrl.handleDelete}
                  />
                </div>
              </div>

              {/* 下段（非編集時）: 常時固定の課題件名 ＆ 全属性ツールバー */}
              {!ctrl.isEditing && (
                <IssueSummaryToolbar
                  variant="page"
                  activeIssue={issue}
                  isProjectArchived={isProjectArchived}
                  canClose={ctrl.canClose}
                  hasUnclosedChildren={ctrl.hasUnclosedChildren}
                  unclosedChildrenCount={ctrl.unclosedChildrenCount}
                  currentUser={currentUser}
                  users={users}
                  candidateUsers={ctrl.candidateUsers}
                  currentAssignee={ctrl.currentAssignee}
                  creatorName={ctrl.creatorName}
                  settings={settings}
                  onOpenHistory={(tab) => {
                    ctrl.setIssueHistoryTab(tab);
                    ctrl.setIsIssueHistoryOpen(true);
                  }}
                  onOpenReviewModal={() => ctrl.setIsReviewModalOpen(true)}
                  onQuickStatusChange={ctrl.handleQuickStatusChange}
                  onQuickResolutionChange={ctrl.handleQuickResolutionChange}
                  onQuickAssigneeChange={ctrl.handleQuickAssigneeChange}
                  onQuickPriorityChange={ctrl.handleQuickPriorityChange}
                  onQuickDueDateChange={ctrl.handleQuickDueDateChange}
                />
              )}
            </div>

            {/* 詳細コンテンツ */}
            <div className={isMinimalUi ? "px-0 py-5 space-y-5" : "p-4 sm:px-5 sm:py-4 space-y-4"}>
              <IssueDetailBodySections
                variant="page"
                issue={issue}
                ctrl={ctrl}
                users={users}
                currentUser={currentUser}
                settings={settings}
                isProjectArchived={isProjectArchived}
                onOpenDetailedChildCreate={() => {
                  setCreateIssueDefaultParentId(issue.id);
                  setIsCreateIssueOpen(true);
                }}
              />
            </div>
          </div>
        )}
      </main>

      {/* 新規課題作成モーダル */}
      <CreateIssueModal
        isOpen={isCreateIssueOpen}
        onClose={() => {
          setIsCreateIssueOpen(false);
          setCreateIssueDefaultParentId(null);
        }}
        projects={projects}
        selectedProjectId={issue?.project_id || null}
        defaultParentId={createIssueDefaultParentId}
        onCreated={() => {
          setIsCreateIssueOpen(false);
          setCreateIssueDefaultParentId(null);
          fetchIssueDetail();
        }}
      />

      {/* バックアップモーダル */}
      <BackupModal
        isOpen={isBackupOpen}
        onClose={() => setIsBackupOpen(false)}
        onRestored={() => fetchIssueDetail()}
      />

      {/* 各種履歴・レビュー依頼・親課題期限延長確認モーダル */}
      <IssueDetailModalsBundle
        issueId={issue ? issue.id : null}
        activeIssue={issue}
        historyModalCommentId={ctrl.historyModalCommentId}
        onCloseCommentHistory={() => ctrl.setHistoryModalCommentId(null)}
        isIssueHistoryOpen={ctrl.isIssueHistoryOpen}
        onCloseIssueHistory={() => ctrl.setIsIssueHistoryOpen(false)}
        issueHistoryTab={ctrl.issueHistoryTab}
        isReviewModalOpen={ctrl.isReviewModalOpen}
        onCloseReviewModal={() => ctrl.setIsReviewModalOpen(false)}
        onSubmitReviewRequest={ctrl.handleReviewRequestSubmit}
        reviewCandidateUsers={ctrl.candidateUsers}
        users={users}
        currentUserId={currentUser?.id}
        settings={settings}
        parentDueWarning={ctrl.parentDueWarning}
        isSaving={ctrl.isSaving}
        onConfirmParentDue={ctrl.handleConfirmParentDue}
        onCancelParentDue={ctrl.handleCancelParentDue}
      />

      {/* 課題完了時の完了理由選択モーダル */}
      {issue && ctrl.isCompleteModalOpen && (
        <CompleteIssueModal
          isOpen={ctrl.isCompleteModalOpen}
          issueKey={issue.issue_key}
          issueTitle={issue.title}
          onClose={() => ctrl.setIsCompleteModalOpen(false)}
          onConfirm={async (resolution) => {
            ctrl.setIsCompleteModalOpen(false);
            await ctrl.executeCloseWithResolution(resolution);
          }}
        />
      )}

      {/* 課題複製モーダル */}
      <DuplicateIssueModal
        isOpen={isDuplicateModalOpen}
        sourceIssue={issue}
        childrenCount={ctrl.childrenIssues.length}
        attachmentsCount={ctrl.attachments.filter((a) => !a.comment_id).length}
        projects={projects}
        onClose={() => setIsDuplicateModalOpen(false)}
        onDuplicated={async ({ issue: duplicatedIssue, openAfterDuplicate }) => {
          await refreshUsers();
          if (openAfterDuplicate && duplicatedIssue?.issue_key) {
            router.push(`/issues/${encodeURIComponent(duplicatedIssue.issue_key)}`);
          }
        }}
      />
    </div>
  );
}
