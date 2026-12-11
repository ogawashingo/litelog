// 課題複製ダイアログモーダルコンポーネント（件名・複製先プロジェクト・引き継ぎオプション選択）
"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  Copy,
  X,
  FolderKanban,
  UserCheck,
  Calendar,
  GitBranch,
  ListTree,
  Paperclip,
  Link2,
  Check,
  AlertCircle,
  ExternalLink,
} from "lucide-react";
import { Issue, Project, isArchivedProject } from "@/types";
import { createApiError, getSafeErrorMessage } from "@/lib/clientError";
import { formatDueDateDisplay } from "@/lib/dateUtils";
import { notifyNotificationsUpdated, showToast } from "@/lib/clientEvents";

export interface DuplicateIssueSuccessPayload {
  issue: Issue;
  duplicatedChildrenCount: number;
  duplicatedAttachmentsCount: number;
  openAfterDuplicate: boolean;
}

interface DuplicateIssueModalProps {
  isOpen: boolean;
  sourceIssue: Issue | null;
  childrenCount: number;
  attachmentsCount: number;
  /** プロジェクト一覧（省略時はモーダル内で /api/projects を自動取得） */
  projects?: Project[];
  onClose: () => void;
  onDuplicated: (payload: DuplicateIssueSuccessPayload) => void;
}

/**
 * 複製時のデフォルト件名を生成する
 */
function buildInitialDuplicateTitle(originalTitle: string): string {
  const prefix = "[コピー] ";
  const clean = (originalTitle || "").trim();
  const maxBody = Math.max(1, 200 - prefix.length);
  return `${prefix}${clean.length > maxBody ? clean.slice(0, maxBody) : clean}`;
}

export default function DuplicateIssueModal({
  isOpen,
  sourceIssue,
  childrenCount,
  attachmentsCount,
  projects: propProjects,
  onClose,
  onDuplicated,
}: DuplicateIssueModalProps) {
  const [fetchedProjects, setFetchedProjects] = useState<Project[]>([]);
  const [isLoadingProjects, setIsLoadingProjects] = useState(false);

  const [title, setTitle] = useState("");
  const [targetProjectId, setTargetProjectId] = useState<number>(0);
  const [includeAssignee, setIncludeAssignee] = useState(true);
  const [includeDates, setIncludeDates] = useState(false);
  const [includeParent, setIncludeParent] = useState(true);
  const [includeChildren, setIncludeChildren] = useState(false);
  const [includeAttachments, setIncludeAttachments] = useState(true);
  const [linkToSource, setLinkToSource] = useState(false);
  const [hasCustomLinkChoice, setHasCustomLinkChoice] = useState(false);
  const [openAfterDuplicate, setOpenAfterDuplicate] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  // プロジェクト一覧（props優先、未指定時はAPI取得結果を使用）
  const allProjects = useMemo(
    () => (propProjects && propProjects.length > 0 ? propProjects : fetchedProjects),
    [propProjects, fetchedProjects]
  );

  // 複製先として選択可能なアクティブプロジェクト一覧
  const activeProjects = useMemo(
    () => allProjects.filter((p) => !isArchivedProject(p)),
    [allProjects]
  );

  // モーダルオープン時にプロジェクト一覧を取得（未提供時のみ）
  useEffect(() => {
    if (!isOpen) return;
    if (propProjects && propProjects.length > 0) return;

    let cancelled = false;
    setIsLoadingProjects(true);
    fetch("/api/projects")
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!cancelled && Array.isArray(data)) {
          setFetchedProjects(data);
        }
      })
      .catch((err) => console.error("プロジェクト一覧取得失敗:", err))
      .finally(() => {
        if (!cancelled) setIsLoadingProjects(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, propProjects]);

  // モーダルオープン時にフォーム初期値をセット
  useEffect(() => {
    if (!isOpen || !sourceIssue) return;

    setTitle(buildInitialDuplicateTitle(sourceIssue.title));
    setIncludeAssignee(Boolean(sourceIssue.assignee_id));
    setIncludeDates(false);
    setIncludeParent(Boolean(sourceIssue.parent_id));
    setIncludeChildren(false);
    setIncludeAttachments(attachmentsCount > 0);
    setLinkToSource(false);
    setHasCustomLinkChoice(false);
    setOpenAfterDuplicate(true);
    setErrorMessage("");
    setIsSuccess(false);
  }, [isOpen, sourceIssue, attachmentsCount]);

  // 複製先プロジェクトの初期選択を同期
  useEffect(() => {
    if (!isOpen || !sourceIssue) return;
    if (activeProjects.length === 0) {
      setTargetProjectId(0);
      return;
    }
    const sourceIsActive = activeProjects.some((p) => p.id === sourceIssue.project_id);
    if (sourceIsActive) {
      setTargetProjectId(sourceIssue.project_id);
    } else {
      setTargetProjectId(activeProjects[0].id);
    }
  }, [isOpen, sourceIssue, activeProjects]);

  // Escapeキーで閉じる
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting && !isSuccess) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, isSuccess, onClose]);

  const isSourceProjectArchived = sourceIssue
    ? isArchivedProject({
        is_archived: sourceIssue.project_is_archived,
        name: sourceIssue.project_name || "",
      })
    : false;

  // 複製先プロジェクトの切り替え時に、未操作であれば別プロジェクト複製時は関連リンク作成を自動でONにする
  useEffect(() => {
    if (!isOpen || !sourceIssue || hasCustomLinkChoice) return;
    if (isSourceProjectArchived) {
      setLinkToSource(false);
      return;
    }
    setLinkToSource(targetProjectId !== 0 && targetProjectId !== sourceIssue.project_id);
  }, [isOpen, sourceIssue, targetProjectId, hasCustomLinkChoice, isSourceProjectArchived]);

  if (!isOpen || !sourceIssue) return null;

  const isSameProject = targetProjectId === sourceIssue.project_id;
  const hasDates = Boolean(sourceIssue.start_date || sourceIssue.due_date);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isSuccess) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMessage("複製後の件名を入力してください");
      return;
    }
    if (!targetProjectId) {
      setErrorMessage("複製先プロジェクトを選択してください");
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMessage("");

      const res = await fetch(`/api/issues/${sourceIssue.id}/duplicate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: trimmedTitle,
          targetProjectId,
          includeAssignee,
          includeDates,
          includeParent: isSameProject ? includeParent : false,
          includeChildren: childrenCount > 0 ? includeChildren : false,
          includeAttachments: attachmentsCount > 0 ? includeAttachments : false,
          linkToSource: !isSourceProjectArchived && linkToSource,
        }),
      });

      if (!res.ok) {
        throw await createApiError(res, "課題の複製に失敗しました");
      }

      const data = (await res.json()) as {
        issue: Issue;
        duplicatedChildrenCount?: number;
        duplicatedAttachmentsCount?: number;
        linkedToSource?: boolean;
      };

      const dupChildrenCount = data.duplicatedChildrenCount ?? 0;
      const dupAttachmentsCount = data.duplicatedAttachmentsCount ?? 0;

      notifyNotificationsUpdated();
      setIsSuccess(true);

      const extras: string[] = [];
      if (dupChildrenCount > 0) extras.push(`子課題 ${dupChildrenCount}件`);
      if (dupAttachmentsCount > 0) extras.push(`添付 ${dupAttachmentsCount}件`);
      if (data.linkedToSource) extras.push("関連リンク作成済");
      const extraText = extras.length > 0 ? `（${extras.join("・")}）` : "";

      showToast({
        message: `課題 [${data.issue.issue_key}] を複製しました${extraText}`,
        type: "success",
      });

      await new Promise((resolve) => setTimeout(resolve, 350));

      onDuplicated({
        issue: data.issue,
        duplicatedChildrenCount: dupChildrenCount,
        duplicatedAttachmentsCount: dupAttachmentsCount,
        openAfterDuplicate,
      });
      onClose();
    } catch (err: unknown) {
      setErrorMessage(getSafeErrorMessage(err, "課題の複製中にエラーが発生しました"));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-fadeIn"
      onClick={() => {
        if (!isSubmitting && !isSuccess) onClose();
      }}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden transform transition-all animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="duplicate-issue-modal-title"
      >
        {/* ヘッダー */}
        <div className="p-5 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Copy className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="duplicate-issue-modal-title"
                className="text-base font-bold text-slate-900"
              >
                課題を複製
              </h3>
              <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5 truncate max-w-[340px]">
                <span className="font-mono font-bold text-indigo-600 shrink-0">
                  {sourceIssue.issue_key}
                </span>
                <span className="font-medium text-slate-700 truncate">
                  {sourceIssue.title}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting || isSuccess}
            className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
            title="閉じる"
            aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* フォーム本体 */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* 複製後の件名 */}
          <div>
            <label
              htmlFor="duplicate-issue-title"
              className="block text-xs font-bold text-slate-700 mb-1"
            >
              複製後の件名 <span className="text-rose-500">*</span>
            </label>
            <input
              id="duplicate-issue-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              required
              disabled={isSubmitting || isSuccess}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 disabled:bg-slate-50"
              placeholder="複製する課題の件名を入力"
            />
          </div>

          {/* 複製先プロジェクト */}
          <div>
            <label
              htmlFor="duplicate-issue-project"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mb-1"
            >
              <FolderKanban className="w-3.5 h-3.5 text-indigo-600" />
              <span>複製先プロジェクト</span>
            </label>
            {isLoadingProjects ? (
              <div className="text-xs text-slate-500 py-2">プロジェクト一覧を読み込み中...</div>
            ) : activeProjects.length === 0 ? (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                複製先として選択可能なアクティブプロジェクトがありません。
              </div>
            ) : (
              <select
                id="duplicate-issue-project"
                value={targetProjectId}
                onChange={(e) => setTargetProjectId(Number(e.target.value))}
                disabled={isSubmitting || isSuccess}
                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-medium text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              >
                {activeProjects.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    [{proj.key}] {proj.name}
                    {proj.id === sourceIssue.project_id ? "（現在のプロジェクト）" : ""}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* 引き継ぐ項目の選択 */}
          <div className="space-y-2">
            <span className="block text-xs font-bold text-slate-700">引き継ぐ項目</span>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5 text-xs">
              {/* 担当者 */}
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeAssignee}
                  onChange={(e) => setIncludeAssignee(e.target.checked)}
                  disabled={isSubmitting || isSuccess || !sourceIssue.assignee_id}
                  className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <UserCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span>担当者を引き継ぐ</span>
                    {sourceIssue.assignee_name ? (
                      <span className="text-[11px] font-normal text-slate-500">
                        （{sourceIssue.assignee_name}）
                      </span>
                    ) : (
                      <span className="text-[11px] font-normal text-slate-400">（未割当）</span>
                    )}
                  </div>
                  {!isSameProject && includeAssignee && sourceIssue.assignee_id && (
                    <p className="text-[11px] text-amber-700 mt-0.5">
                      ※ 複製先プロジェクトのメンバーでない場合は「未割当」になります
                    </p>
                  )}
                </div>
              </label>

              {/* 開始日・期限日 */}
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeDates}
                  onChange={(e) => setIncludeDates(e.target.checked)}
                  disabled={isSubmitting || isSuccess || !hasDates}
                  className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <Calendar className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span>開始日・期限日を引き継ぐ</span>
                    {hasDates ? (
                      <span className="text-[11px] font-normal text-slate-500">
                        （{sourceIssue.start_date ? formatDueDateDisplay(sourceIssue.start_date) : "未設定"} 〜{" "}
                        {sourceIssue.due_date ? formatDueDateDisplay(sourceIssue.due_date) : "未設定"}）
                      </span>
                    ) : (
                      <span className="text-[11px] font-normal text-slate-400">（設定なし）</span>
                    )}
                  </div>
                </div>
              </label>

              {/* 親課題の紐付け（元に親課題がある場合のみ表示） */}
              {sourceIssue.parent_id && (
                <label
                  className={`flex items-start gap-2.5 select-none ${
                    isSameProject ? "cursor-pointer" : "opacity-50 cursor-not-allowed"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isSameProject && includeParent}
                    onChange={(e) => setIncludeParent(e.target.checked)}
                    disabled={isSubmitting || isSuccess || !isSameProject}
                    className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                      <GitBranch className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span>親課題の紐付けを引き継ぐ</span>
                      {sourceIssue.parent_issue_key && (
                        <span className="text-[11px] font-mono font-normal text-slate-500">
                          （[{sourceIssue.parent_issue_key}]）
                        </span>
                      )}
                    </div>
                    {!isSameProject && (
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        別プロジェクトへ複製する場合は親課題の紐付けは解除されます
                      </p>
                    )}
                  </div>
                </label>
              )}

              {/* 子課題の複製（子課題が1件以上ある場合のみ表示） */}
              {childrenCount > 0 && (
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeChildren}
                    onChange={(e) => setIncludeChildren(e.target.checked)}
                    disabled={isSubmitting || isSuccess}
                    className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                      <ListTree className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span>子課題も一緒に複製する</span>
                      <span className="text-[11px] font-bold text-indigo-700 bg-indigo-100 px-1.5 py-0.2 rounded-full">
                        {childrenCount}件
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      複製された新しい課題の子課題として一括作成されます
                    </p>
                  </div>
                </label>
              )}

              {/* 添付ファイルの複製（添付ファイルが1件以上ある場合のみ表示） */}
              {attachmentsCount > 0 && (
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeAttachments}
                    onChange={(e) => setIncludeAttachments(e.target.checked)}
                    disabled={isSubmitting || isSuccess}
                    className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                      <Paperclip className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span>添付ファイルも複製する</span>
                      <span className="text-[11px] font-bold text-indigo-700 bg-indigo-100 px-1.5 py-0.2 rounded-full">
                        {attachmentsCount}件
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      本文内の画像・ファイルリンクも複製先の新しいファイルへ自動更新されます
                    </p>
                  </div>
                </label>
              )}
              {/* 複製元の課題と関連課題リンクを自動作成 */}
              <label
                className={`flex items-start gap-2.5 select-none ${
                  isSourceProjectArchived ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                }`}
              >
                <input
                  type="checkbox"
                  checked={!isSourceProjectArchived && linkToSource}
                  onChange={(e) => {
                    setLinkToSource(e.target.checked);
                    setHasCustomLinkChoice(true);
                  }}
                  disabled={isSubmitting || isSuccess || isSourceProjectArchived}
                  className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <Link2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span>複製元の課題と関連リンクを自動作成する</span>
                    <span className="text-[11px] font-mono font-normal text-slate-500">
                      （[{sourceIssue.issue_key}]）
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {isSourceProjectArchived
                      ? "複製元プロジェクトがアーカイブ済みのためリンクは作成できません"
                      : "別プロジェクトへの展開時は自動でONになり、司令塔チケットとの紐づけ漏れを防ぎます"}
                  </p>
                </div>
              </label>
            </div>
          </div>

          {/* 補足説明 */}
          <p className="text-[11px] text-slate-500 leading-relaxed">
            ※ 複製された課題は状態「未対応」として作成されます。コメント・変更履歴・ピン留めは引き継がれません。
          </p>

          {/* 複製後に開くオプション */}
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={openAfterDuplicate}
              onChange={(e) => setOpenAfterDuplicate(e.target.checked)}
              disabled={isSubmitting || isSuccess}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
            <span>複製後に新しい課題を開く</span>
          </label>

          {/* フッター */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting || isSuccess}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isSuccess || activeProjects.length === 0 || !title.trim()}
              className={`px-5 py-2 rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 min-w-[116px] disabled:opacity-60 ${
                isSuccess
                  ? "bg-emerald-600 text-white"
                  : "bg-indigo-600 hover:bg-indigo-700 text-white"
              }`}
            >
              {isSuccess ? (
                <>
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>複製完了！</span>
                </>
              ) : isSubmitting ? (
                <span>複製中...</span>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>複製する</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
