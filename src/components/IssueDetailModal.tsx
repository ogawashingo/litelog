// 課題詳細・編集・コメント追加モーダルコンポーネント
"use client";

import React, { useState, useEffect } from "react";
import { X, ArrowLeft, Archive } from "lucide-react";
import { Issue, isArchivedProject } from "@/types";
import { TypeBadge, ResolutionBadge } from "./IssueBadge";
import { useUser } from "./UserContext";
import { useIssueDetailController } from "./issue-detail/useIssueDetailController";
import IssueSummaryToolbar from "./issue-detail/IssueSummaryToolbar";
import IssueDetailHeaderActions from "./issue-detail/IssueDetailHeaderActions";
import IssueDetailBodySections from "./issue-detail/IssueDetailBodySections";
import IssueDetailModalsBundle from "./issue-detail/IssueDetailModalsBundle";
import CompleteIssueModal from "./CompleteIssueModal";
import DuplicateIssueModal from "./DuplicateIssueModal";

interface IssueDetailModalProps {
  issue: Issue | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdated: () => void;
  onDeleted: () => void;
  onSelectIssue?: (issue: Issue) => void; // 親コンポーネントの選択中課題も同期するコールバック
}

export default function IssueDetailModal({
  issue,
  isOpen,
  onClose,
  onUpdated,
  onDeleted,
  onSelectIssue,
}: IssueDetailModalProps) {
  const { users, currentUser, refreshUsers, settings, isMinimalUi } = useUser();

  // モーダル内部で最新の課題状態を保持（保存・即時変更時に即座に反映）
  const [currentIssue, setCurrentIssue] = useState<Issue | null>(issue);
  // 課題複製モーダルの開閉状態
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false);

  // モーダルコンテンツ領域のスクロールRef（課題切り替え時に先頭へスクロール）
  const contentScrollRef = React.useRef<HTMLDivElement>(null);

  // 最新の onClose コールバックを保持
  const onCloseRef = React.useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // モーダルを開いた元の画面のURLを保持
  const originalUrlRef = React.useRef<string | null>(null);
  const issueKey = issue?.issue_key ?? null;

  // モーダルオープン時および課題切り替え時のURL同期（ブラウザアドレスバーを /issues/MYPRJ-30 に更新）
  useEffect(() => {
    if (!isOpen || !issueKey) {
      // モーダルが閉じたときにURLを元に戻す
      if (originalUrlRef.current) {
        const returnUrl = originalUrlRef.current;
        originalUrlRef.current = null;
        if (typeof window !== "undefined" && window.location.pathname.startsWith("/issues/")) {
          window.history.replaceState(null, "", returnUrl);
        }
      }
      return;
    }

    // 初回オープン時は元のURLを保存
    if (!originalUrlRef.current) {
      originalUrlRef.current = window.location.pathname + window.location.search;
    }

    // 現在表示中の課題キーに合わせてURLを更新
    const targetUrl = `/issues/${issueKey}`;
    if (typeof window !== "undefined" && window.location.pathname !== targetUrl) {
      window.history.pushState(
        { modalIssueKey: issueKey, returnUrl: originalUrlRef.current },
        "",
        targetUrl
      );
    }
  }, [issueKey, isOpen]);

  // ブラウザの戻る操作でモーダルを閉じる
  useEffect(() => {
    if (!isOpen) return;

    const handlePopState = () => {
      onCloseRef.current();
    };

    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
      // アンマウント時にもURLを安全に復元
      if (originalUrlRef.current) {
        const returnUrl = originalUrlRef.current;
        originalUrlRef.current = null;
        if (typeof window !== "undefined" && window.location.pathname.startsWith("/issues/")) {
          window.history.replaceState(null, "", returnUrl);
        }
      }
    };
  }, [isOpen]);

  const activeIssueOrNull = currentIssue || issue;

  const ctrl = useIssueDetailController({
    activeIssue: activeIssueOrNull,
    setActiveIssue: setCurrentIssue,
    users,
    currentUser,
    refreshUsers,
    onUpdated,
    onDeleteSuccess: () => {
      onDeleted();
      onClose();
    },
    getCopyUrl: (targetIssue) => `${window.location.origin}/issues/${targetIssue.issue_key}`,
  });

  const {
    syncEditFieldsFromIssue,
    loadProjectContext,
    applyIssueDetailPayload,
    setEditNotifyUserIds,
    setIsEditing,
    setIsAddingChild,
    setChildTitle,
    setChildError,
  } = ctrl;

  // 課題が切り替わったときに詳細・コメント・子課題・親候補・メンバーを取得し、編集状態を同期
  useEffect(() => {
    if (!issue || !isOpen) return;

    setCurrentIssue(issue);
    syncEditFieldsFromIssue(issue);
    setEditNotifyUserIds([]);
    setIsEditing(false);
    setIsAddingChild(false);
    setChildTitle("");
    setChildError("");

    fetch(`/api/issues/${issue.id}`)
      .then((res) => res.json())
      .then((data) => {
        applyIssueDetailPayload(data);
      })
      .catch((err) => console.error("詳細取得失敗:", err));

    loadProjectContext(issue.project_id, issue.id);
  }, [
    issue,
    isOpen,
    syncEditFieldsFromIssue,
    loadProjectContext,
    applyIssueDetailPayload,
    setEditNotifyUserIds,
    setIsEditing,
    setIsAddingChild,
    setChildTitle,
    setChildError,
  ]);

  // 子課題または親課題をクリックして表示課題を切り替える
  const handleSwitchIssue = async (target: Issue | { id: number; issue_key?: string | null }) => {
    setIsEditing(false);
    contentScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });

    const fetchKey = target.issue_key || target.id;

    if (onSelectIssue) {
      if ("title" in target && target.title) {
        onSelectIssue(target as Issue);
      } else {
        // 親課題バッジなどID情報のみの場合はAPIから完全な課題情報を取得して親に渡す
        try {
          const res = await fetch(`/api/issues/${fetchKey}`);
          if (res.ok) {
            const data = await res.json();
            if (data.issue) {
              onSelectIssue(data.issue);
            }
          }
        } catch (err) {
          console.error("課題切り替えエラー:", err);
        }
      }
      return;
    }

    // 親のコールバックが渡されていない場合はローカル状態で課題詳細を取得・更新
    try {
      const res = await fetch(`/api/issues/${fetchKey}`);
      if (res.ok) {
        const data = await res.json();
        if (data.issue) {
          const nextIssue: Issue = data.issue;
          applyIssueDetailPayload(data, { syncAllEditFields: true, loadContext: true });

          if (typeof window !== "undefined" && originalUrlRef.current) {
            const targetUrl = `/issues/${nextIssue.issue_key}`;
            if (window.location.pathname !== targetUrl) {
              window.history.pushState(
                { modalIssueKey: nextIssue.issue_key, returnUrl: originalUrlRef.current },
                "",
                targetUrl
              );
            }
          }
        }
      }
    } catch (err) {
      console.error("課題切り替えエラー:", err);
    }
  };

  // 課題キー文字列からのモーダル内ダイレクト切り替え
  const handleSwitchByIssueKey = (targetKey: string) => {
    handleSwitchIssue({ id: 0, issue_key: targetKey });
  };

  if (!isOpen || !issue) return null;

  // 表示に使うアクティブな課題オブジェクト（ローカルで最新化されたものを優先）
  const activeIssue = currentIssue || issue;
  // 所属プロジェクトのアーカイブ状態判定
  const isProjectArchived = isArchivedProject(activeIssue);

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto overflow-x-hidden bg-black/50 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className={
          isMinimalUi
            ? "bg-[var(--min-surface)] sm:rounded-lg shadow-2xl border border-[var(--min-border)] w-full max-w-full sm:max-w-4xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 h-full sm:h-auto sm:max-h-[90vh] flex flex-col"
            : "bg-white sm:rounded-xl shadow-2xl border border-gray-200 w-full max-w-full sm:max-w-4xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 h-full sm:h-auto sm:max-h-[90vh] flex flex-col"
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー（新UI時はフラットな白／ダーク背景＆「…」メニューが切れないよう overflow-visible） */}
        <div
          className={
            isMinimalUi
              ? "bg-[var(--min-surface)] border-b border-[var(--min-border)] px-4 sm:px-6 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between shrink-0 gap-1.5 sm:gap-2 max-w-full overflow-visible relative z-30"
              : "bg-gray-100 border-b border-gray-200 px-3 sm:px-6 py-2 sm:py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between shrink-0 gap-1.5 sm:gap-2 max-w-full overflow-hidden"
          }
        >
          {/* 上段（PCでは左側）: モバイル用「戻る」ボタン ＆ 種別・キー・プロジェクト名 ＆ モバイル用閉じる✕ボタン */}
          <div className="flex items-center justify-between gap-2 min-w-0 sm:flex-1">
            <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1 flex-wrap sm:flex-nowrap">
              <button
                type="button"
                onClick={onClose}
                className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-slate-700 hover:bg-gray-200 active:bg-gray-300 font-bold text-xs sm:hidden shrink-0 cursor-pointer"
                title="一覧へ戻る"
                aria-label="一覧へ戻る"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>戻る</span>
              </button>

              <TypeBadge
                type={ctrl.isEditing ? ctrl.editType : activeIssue.issue_type}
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
                resolution={ctrl.isEditing ? ctrl.editResolution : activeIssue.resolution}
                className="hidden sm:inline-flex"
              />
              <span className="font-bold text-gray-800 text-sm font-mono tracking-wide shrink-0 whitespace-nowrap">
                {activeIssue.issue_key}
              </span>
              {activeIssue.project_name && (
                <span
                  className={
                    isMinimalUi
                      ? "hidden sm:inline-block text-xs text-[var(--min-text-muted)] truncate max-w-[160px] md:max-w-none"
                      : "hidden sm:inline-block text-xs bg-white border border-gray-200 px-2 py-0.5 rounded text-gray-600 truncate max-w-[160px] md:max-w-none"
                  }
                >
                  {activeIssue.project_name}
                </span>
              )}
            </div>

            {/* モバイル用 閉じる✕ボタン（上段右端に常時確保） */}
            <button
              type="button"
              onClick={onClose}
              className="sm:hidden p-1.5 rounded-lg text-gray-600 hover:bg-gray-200 hover:text-gray-900 transition-colors cursor-pointer shrink-0"
              title="閉じる"
              aria-label="閉じる"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 下段（PCでは右側）: 各種アクションボタン ＆ PC用閉じる✕ボタン */}
          <div className="flex items-center justify-end gap-1.5 sm:gap-2 flex-wrap sm:flex-nowrap shrink-0">
            <IssueDetailHeaderActions
              variant="modal"
              issue={activeIssue}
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

            <button
              type="button"
              onClick={onClose}
              className="hidden sm:inline-flex p-1.5 rounded-lg text-gray-600 hover:bg-gray-200 hover:text-gray-900 transition-colors cursor-pointer shrink-0"
              title="閉じる"
              aria-label="閉じる"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* アーカイブ済みプロジェクトのリードオンリー注意バナー */}
        {isProjectArchived && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 flex items-center gap-2 text-xs font-semibold shrink-0">
            <Archive className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              この課題が属するプロジェクトは<strong>アーカイブ</strong>されています。読み取り専用のため、課題情報の修正や状態の変更、コメント投稿は行えません。
            </span>
          </div>
        )}

        {/* 常時固定の課題件名 ＆ 全属性ツールバー */}
        {!ctrl.isEditing && (
          <IssueSummaryToolbar
            variant="modal"
            activeIssue={activeIssue}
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
            onSwitchParentIssue={(target) => handleSwitchIssue(target)}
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

        {/* コンテンツ本体 */}
        <div
          ref={contentScrollRef}
          className="p-4 sm:p-6 overflow-y-auto overflow-x-hidden space-y-6 flex-1 max-w-full"
        >
          <IssueDetailBodySections
            variant="modal"
            issue={activeIssue}
            ctrl={ctrl}
            users={users}
            currentUser={currentUser}
            settings={settings}
            isProjectArchived={isProjectArchived}
            onSwitchIssue={handleSwitchIssue}
            onSwitchByIssueKey={handleSwitchByIssueKey}
            onCloseModal={onClose}
          />
        </div>
      </div>

      {/* 各種履歴・レビュー依頼・親課題期限延長確認モーダル */}
      <IssueDetailModalsBundle
        issueId={activeIssue.id}
        activeIssue={activeIssue}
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
      {ctrl.isCompleteModalOpen && (
        <CompleteIssueModal
          isOpen={ctrl.isCompleteModalOpen}
          issueKey={activeIssue.issue_key}
          issueTitle={activeIssue.title}
          onClose={() => ctrl.setIsCompleteModalOpen(false)}
          onConfirm={async (resolution) => {
            ctrl.setIsCompleteModalOpen(false);
            onClose(); // 課題完了理由を選択したら、課題詳細ウィンドウも自動で閉じる
            await ctrl.executeCloseWithResolution(resolution);
          }}
        />
      )}

      {/* 課題複製モーダル */}
      <DuplicateIssueModal
        isOpen={isDuplicateModalOpen}
        sourceIssue={activeIssue}
        childrenCount={ctrl.childrenIssues.length}
        attachmentsCount={ctrl.attachments.filter((a) => !a.comment_id).length}
        onClose={() => setIsDuplicateModalOpen(false)}
        onDuplicated={async ({ issue: duplicatedIssue, openAfterDuplicate }) => {
          await refreshUsers();
          onUpdated();
          if (openAfterDuplicate && duplicatedIssue) {
            await handleSwitchIssue(duplicatedIssue);
          }
        }}
      />
    </div>
  );
}
