// 課題詳細（モーダル・パーマリンクページ）共通のコンテンツ本体セクション群
"use client";

import React, { useRef } from "react";
import { Lightbulb, Plus } from "lucide-react";
import { Issue, SystemSettings, User } from "@/types";
import MentionText from "@/components/MentionText";
import MentionTextarea from "@/components/MentionTextarea";
import IssueTemplateSelector from "@/components/IssueTemplateSelector";
import NotifyUserSelector from "@/components/NotifyUserSelector";
import DraftIndicator from "@/components/DraftIndicator";
import { getLongDurationSplitHint } from "@/lib/issueDecomposition";
import { useIssueDetailController } from "./useIssueDetailController";
import IssueEditFormSection from "./IssueEditFormSection";
import IssueWatchNoteBar from "./IssueWatchNoteBar";
import IssueAttachmentsSection from "./IssueAttachmentsSection";
import IssueChildSection from "./IssueChildSection";
import IssueRelatedSection from "./IssueRelatedSection";
import IssueCommentsSection from "./IssueCommentsSection";

export type IssueDetailController = ReturnType<typeof useIssueDetailController>;

interface IssueDetailBodySectionsProps {
  variant: "modal" | "page";
  issue: Issue;
  ctrl: IssueDetailController;
  users: User[];
  currentUser: User | null;
  settings: SystemSettings;
  isProjectArchived: boolean;
  onSwitchIssue?: (target: { id: number; issue_key?: string | null }) => void;
  onSwitchByIssueKey?: (issueKey: string) => void;
  onCloseModal?: () => void;
  onOpenDetailedChildCreate?: () => void;
}

export default function IssueDetailBodySections({
  variant,
  issue,
  ctrl,
  users,
  currentUser,
  settings,
  isProjectArchived,
  onSwitchIssue,
  onSwitchByIssueKey,
  onCloseModal,
  onOpenDetailedChildCreate,
}: IssueDetailBodySectionsProps) {
  const isModal = variant === "modal";
  const childSectionRef = useRef<HTMLDivElement | null>(null);

  // 長期課題（14日以上・未完了・子課題0件）のやさしい分割ヒント判定
  const longDurationSplitHint =
    !isProjectArchived && !ctrl.isEditing && !ctrl.isAddingChild
      ? getLongDurationSplitHint(issue, ctrl.childrenIssues.length, { settings })
      : null;

  // 分割ヒントの「子課題を追加」ボタン押下時：子課題クイック追加フォームを開いてスクロール
  const handleStartSplitChild = () => {
    ctrl.setIsAddingChild(true);
    ctrl.setChildError("");
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        childSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  };

  // 長期課題（14日以上）のやさしい分割ヒント（1行ナッジ）
  const longDurationHintElement = longDurationSplitHint ? (
    <div
      data-testid="long-duration-split-hint"
      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-indigo-50/70 border border-indigo-200 text-indigo-800 text-xs"
    >
      <div className="flex items-center gap-2 min-w-0">
        <Lightbulb className="w-4 h-4 text-indigo-500 shrink-0" />
        <span className="leading-snug">
          {longDurationSplitHint.basis === "due_only" ? (
            <>
              期限まで長めです（
              <strong className="font-semibold">あと{longDurationSplitHint.durationDays}日</strong>
              ）。作業を進めやすくするため子課題に分割しますか？
            </>
          ) : (
            <>
              期間が長めです（
              <strong className="font-semibold">{longDurationSplitHint.durationDays}日間</strong>
              ）。作業を進めやすくするため子課題に分割しますか？
            </>
          )}
        </span>
      </div>
      <button
        type="button"
        onClick={handleStartSplitChild}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white hover:bg-indigo-100/80 text-indigo-700 font-medium border border-indigo-200 shadow-2xs transition-colors cursor-pointer shrink-0"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>子課題を追加</span>
      </button>
    </div>
  ) : null;

  // 編集フォームの共通レンダリング
  const editFormElement = (
    <IssueEditFormSection
      variant={variant}
      issueId={issue.id}
      activeIssue={issue}
      editTitle={ctrl.editTitle}
      onChangeEditTitle={ctrl.setEditTitle}
      editType={ctrl.editType}
      onChangeEditType={ctrl.setEditType}
      editStatus={ctrl.editStatus}
      onChangeEditStatus={ctrl.setEditStatus}
      editResolution={ctrl.editResolution}
      onChangeEditResolution={ctrl.setEditResolution}
      editAssigneeId={ctrl.editAssigneeId}
      onChangeEditAssigneeId={ctrl.setEditAssigneeId}
      editPriority={ctrl.editPriority}
      onChangeEditPriority={ctrl.setEditPriority}
      editStartDate={ctrl.editStartDate}
      onChangeEditStartDate={ctrl.setEditStartDate}
      editDueDate={ctrl.editDueDate}
      onChangeEditDueDate={ctrl.setEditDueDate}
      editParentId={ctrl.editParentId}
      onChangeEditParentId={ctrl.setEditParentId}
      editDescription={ctrl.editDescription}
      onChangeEditDescription={ctrl.setEditDescription}
      editNotifyUserIds={ctrl.editNotifyUserIds}
      onChangeEditNotifyUserIds={ctrl.setEditNotifyUserIds}
      canClose={ctrl.canClose}
      hasUnclosedChildren={ctrl.hasUnclosedChildren}
      unclosedChildrenCount={ctrl.unclosedChildrenCount}
      isEditExceedingParentDue={ctrl.isEditExceedingParentDue}
      selectedEditParentInfo={ctrl.selectedEditParentInfo}
      availableParents={ctrl.availableParents}
      users={users}
      candidateUsers={ctrl.candidateUsers}
      currentUser={currentUser}
      comments={ctrl.comments}
      isSaving={ctrl.isSaving}
      hasDraft={ctrl.hasEditDraft}
      isDraftRestored={ctrl.isEditDraftRestored}
      onDiscardDraft={ctrl.handleDiscardEditDraft}
      onCancelEdit={() => ctrl.setIsEditing(false)}
      onSaveEdit={ctrl.handleSaveEdit}
      onAttachmentUploaded={(att) => ctrl.setAttachments((prev) => [...prev, att])}
    />
  );

  // ウォッチ中バー・個人用ウォッチメモ
  const watchNoteBarElement = (
    <IssueWatchNoteBar
      isWatched={Boolean(issue.is_watched)}
      watchNote={issue.watch_note}
      watchers={ctrl.watchers}
      isSaving={ctrl.isSavingWatchNote}
      onSaveNote={ctrl.handleSaveWatchNote}
    />
  );

  // 添付ファイルセクション
  const attachmentsElement = (
    <IssueAttachmentsSection
      attachments={ctrl.attachments}
      isProjectArchived={isProjectArchived}
      currentUser={currentUser}
      onDirectFileUpload={ctrl.handleDirectFileUpload}
      onDeleteAttachment={ctrl.handleDeleteAttachment}
    />
  );

  // 子課題セクション
  const childSectionElement = (
    <div ref={childSectionRef}>
      <IssueChildSection
        variant={variant}
        childrenIssues={ctrl.childrenIssues}
        isProjectArchived={isProjectArchived}
        isAddingChild={ctrl.isAddingChild}
        onStartAddChild={() => {
          ctrl.setIsAddingChild(true);
          ctrl.setChildError("");
        }}
        onCancelAddChild={() => {
          ctrl.setIsAddingChild(false);
          ctrl.setChildTitle("");
          ctrl.setChildError("");
        }}
        childTitle={ctrl.childTitle}
        onChangeChildTitle={ctrl.setChildTitle}
        childType={ctrl.childType}
        onChangeChildType={ctrl.setChildType}
        childAssigneeId={ctrl.childAssigneeId}
        onChangeChildAssigneeId={ctrl.setChildAssigneeId}
        isSubmittingChild={ctrl.isSubmittingChild}
        childError={ctrl.childError}
        onSubmitAddChild={ctrl.handleAddChildIssue}
        assigneeCandidateUsers={ctrl.candidateUsers}
        onSwitchIssue={onSwitchIssue}
        onOpenDetailedChildCreate={onOpenDetailedChildCreate}
      />
    </div>
  );

  // 関連課題セクション（プロジェクト横断対応）
  const relatedSectionElement = (
    <IssueRelatedSection
      variant={variant}
      currentIssueId={issue.id}
      currentProjectId={issue.project_id}
      relatedIssues={ctrl.relatedIssues}
      isProjectArchived={isProjectArchived}
      onAddRelatedIssue={ctrl.handleAddRelatedIssue}
      onRemoveRelatedIssue={ctrl.handleRemoveRelatedIssue}
      onSwitchIssue={onSwitchIssue}
    />
  );

  // コメントセクション
  const commentsSectionElement = (
    <IssueCommentsSection
      variant={variant}
      issueId={issue.id}
      comments={ctrl.comments}
      users={users}
      currentUser={currentUser}
      settings={settings}
      isProjectArchived={isProjectArchived}
      editingCommentId={ctrl.editingCommentId}
      editCommentContent={ctrl.editCommentContent}
      onChangeEditCommentContent={ctrl.setEditCommentContent}
      isSavingComment={ctrl.isSavingComment}
      onStartEditComment={ctrl.handleStartEditComment}
      onCancelEditComment={ctrl.handleCancelEditComment}
      onSaveEditComment={ctrl.handleSaveEditComment}
      onDeleteComment={ctrl.handleDeleteComment}
      onOpenCommentHistory={(cid) => ctrl.setHistoryModalCommentId(cid)}
      onReactionsUpdated={(cid, nextReactions) => {
        ctrl.setComments((prev) =>
          prev.map((c) => (c.id === cid ? { ...c, reactions: nextReactions } : c))
        );
      }}
      newComment={ctrl.newComment}
      onChangeNewComment={ctrl.setNewComment}
      isPostingComment={ctrl.isPostingComment}
      isPostingSuccess={ctrl.isPostingSuccess}
      hasDraft={ctrl.hasCommentDraft}
      isDraftRestored={ctrl.isCommentDraftRestored}
      onDiscardDraft={ctrl.handleDiscardCommentDraft}
      onPostComment={ctrl.handlePostComment}
      onAttachmentUploaded={(att) => ctrl.setAttachments((prev) => [...prev, att])}
      onIssueClick={onSwitchByIssueKey}
      onCloseModal={onCloseModal}
    />
  );

  if (isModal) {
    return (
      <>
        {ctrl.isEditing ? (
          editFormElement
        ) : (
          <>
            {watchNoteBarElement}
            {longDurationHintElement}

            {/* 詳細・メモ内容 */}
            <div className={!issue.description ? "hidden sm:block" : ""}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                    詳細説明
                  </h4>
                  {Boolean(issue.description_history_count && issue.description_history_count > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        ctrl.setIssueHistoryTab("description");
                        ctrl.setIsIssueHistoryOpen(true);
                      }}
                      className="text-[10px] text-indigo-600 hover:text-indigo-800 hover:underline bg-indigo-50 px-1.5 py-0.5 rounded cursor-pointer font-medium"
                      title="クリックして詳細の変更履歴を確認"
                    >
                      (編集済み · {issue.description_history_count}件)
                    </button>
                  )}
                </div>
              </div>
              <div className="bg-white border border-gray-200 rounded-lg p-4 text-sm text-gray-800 leading-relaxed min-h-[90px]">
                {issue.description ? (
                  <MentionText
                    text={issue.description}
                    users={users}
                    onIssueClick={onSwitchByIssueKey}
                    onPromoteTaskItem={
                      !isProjectArchived && issue.status !== "closed"
                        ? ctrl.handlePromoteChecklistItem
                        : undefined
                    }
                    promotingLineIndex={ctrl.promotingChecklistLineIndex}
                  />
                ) : (
                  <span className="text-gray-400 italic">詳細はありません</span>
                )}
              </div>
            </div>

            {attachmentsElement}
            {childSectionElement}
            {relatedSectionElement}
          </>
        )}

        {commentsSectionElement}
      </>
    );
  }

  // パーマリンクページ向けレイアウト
  return (
    <>
      {ctrl.isEditing && editFormElement}
      {!ctrl.isEditing && watchNoteBarElement}
      {!ctrl.isEditing && longDurationHintElement}

      {/* 詳細説明 */}
      <div className={!ctrl.isEditing && !issue.description ? "hidden sm:block" : ""}>
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-bold text-slate-700">詳細・メモ</h3>
            {ctrl.isEditing && (
              <DraftIndicator
                hasDraft={ctrl.hasEditDraft}
                isRestored={ctrl.isEditDraftRestored}
                onDiscard={ctrl.handleDiscardEditDraft}
              />
            )}
            {Boolean(issue.description_history_count && issue.description_history_count > 0) && (
              <button
                type="button"
                onClick={() => {
                  ctrl.setIssueHistoryTab("description");
                  ctrl.setIsIssueHistoryOpen(true);
                }}
                className="text-[10px] text-indigo-600 hover:text-indigo-800 hover:underline bg-indigo-50 px-1.5 py-0.5 rounded cursor-pointer font-medium"
                title="クリックして詳細の変更履歴を確認"
              >
                (編集済み · {issue.description_history_count}件)
              </button>
            )}
          </div>
          {ctrl.isEditing && (
            <IssueTemplateSelector
              projectId={issue.project_id}
              currentValue={ctrl.editDescription}
              onApplyTemplate={(newContent) => ctrl.setEditDescription(newContent)}
            />
          )}
        </div>
        {ctrl.isEditing ? (
          <div className="space-y-3">
            <MentionTextarea
              rows={6}
              value={ctrl.editDescription}
              onChange={(val) => ctrl.setEditDescription(val)}
              users={users}
              issueId={issue.id}
              onAttachmentUploaded={(att) => ctrl.setAttachments((prev) => [...prev, att])}
              className="w-full px-3 py-2 text-base sm:text-sm text-slate-900"
              placeholder={`※完了条件が記載されると良いです。\n※1週間以上かかりそうな大きな課題は、複数の課題に分割しましょう。`}
            />
            <NotifyUserSelector
              users={ctrl.candidateUsers}
              currentUserId={currentUser?.id || null}
              selectedUserIds={ctrl.editNotifyUserIds}
              onChange={ctrl.setEditNotifyUserIds}
              autoNotifyUserIds={[
                issue.created_by ? Number(issue.created_by) : 0,
                ctrl.editAssigneeId ? Number(ctrl.editAssigneeId) : 0,
              ].filter(Boolean)}
              participantUserIds={[
                issue.created_by ? Number(issue.created_by) : 0,
                issue.assignee_id ? Number(issue.assignee_id) : 0,
                ...ctrl.comments.map((c) => Number(c.user_id || 0)),
              ].filter(Boolean)}
              label="この課題の更新を通知するメンバー"
              compact
            />
          </div>
        ) : (
          <div className="bg-slate-50/70 px-3.5 py-2.5 rounded-xl border border-slate-200/70 text-sm text-slate-800 leading-relaxed min-h-[56px]">
            {issue.description ? (
              <MentionText
                text={issue.description}
                users={users}
                onPromoteTaskItem={
                  !isProjectArchived && issue.status !== "closed"
                    ? ctrl.handlePromoteChecklistItem
                    : undefined
                }
                promotingLineIndex={ctrl.promotingChecklistLineIndex}
              />
            ) : (
              <span className="text-slate-400 italic">詳細はありません。</span>
            )}
          </div>
        )}
      </div>

      {!ctrl.isEditing && attachmentsElement}
      {childSectionElement}
      {relatedSectionElement}
      {commentsSectionElement}
    </>
  );
}
