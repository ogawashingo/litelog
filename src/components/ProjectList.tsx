// プロジェクト一覧ウィジェットコンポーネント
"use client";

import React, { useState } from "react";
import Link from "next/link";
import { FolderPlus, Folder, Kanban, ChartGantt, Edit2, Trash2, Check, X, AlertTriangle, Archive, Pin, Eye, EyeOff } from "lucide-react";
import { Project, isArchivedProject, canManageIssues } from "@/types";
import { createApiError, getSafeErrorMessage } from "@/lib/clientError";
import { useUser } from "./UserContext";
import { getUserInitials } from "@/lib/userUtils";

interface ExtendedProject extends Project {
  total_issues?: number;
  active_issues?: number;
  overdue_issues?: number;
}

interface ProjectListProps {
  projects: ExtendedProject[];
  selectedProjectId: number | null;
  onSelectProject: (id: number | null) => void;
  onOpenCreateProject: () => void;
  onUpdated?: () => void;
  /** アコーディオン等の外枠内に埋め込む際のフラット表示フラグ */
  embedded?: boolean;
}

export default function ProjectList({
  projects,
  selectedProjectId,
  onSelectProject,
  onOpenCreateProject,
  onUpdated,
  embedded = false,
}: ProjectListProps) {
  const { currentUser, isMinimalUi } = useUser();
  const isAdmin = Boolean(currentUser?.is_admin);

  // プロジェクト名編集用State（Admin専用）
  const [editingProjectId, setEditingProjectId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [editError, setEditError] = useState("");

  // プロジェクト削除確認用State（Admin専用）
  const [deletingProjectId, setDeletingProjectId] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  // ピン留め・視界ミュート切り替え中のプロジェクトID（連打防止）
  const [pinningProjectId, setPinningProjectId] = useState<number | null>(null);
  const [mutingProjectId, setMutingProjectId] = useState<number | null>(null);

  // アーカイブ済みプロジェクトの表示トグル
  const [showArchived, setShowArchived] = useState(false);
  const archivedCount = projects.filter((p) => isArchivedProject(p)).length;
  const visibleProjects = showArchived ? projects : projects.filter((p) => !isArchivedProject(p));

  // プロジェクト名の編集開始
  const startEditProject = (e: React.MouseEvent, proj: ExtendedProject) => {
    e.stopPropagation();
    if (!isAdmin) return;
    setDeletingProjectId(null);
    setDeleteError("");
    setEditingProjectId(proj.id);
    setEditName(proj.name);
    setEditError("");
  };

  // プロジェクト名の編集キャンセル
  const cancelEditProject = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingProjectId(null);
    setEditName("");
    setEditError("");
  };

  // プロジェクト名の保存実行
  const saveProjectName = async (e: React.FormEvent, projectId: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isAdmin || !currentUser) return;
    if (!editName.trim()) {
      setEditError("プロジェクト名を入力してください");
      return;
    }

    try {
      setIsSaving(true);
      setEditError("");
      const res = await fetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          actorId: currentUser.id,
        }),
      });

      if (!res.ok) {
        throw await createApiError(res, "プロジェクト名の変更に失敗しました");
      }

      setEditingProjectId(null);
      setEditName("");
      onUpdated?.();
    } catch (err: unknown) {
      setEditError(getSafeErrorMessage(err, "エラーが発生しました"));
    } finally {
      setIsSaving(false);
    }
  };

  // プロジェクト削除確認の開始
  const startDeleteProject = (e: React.MouseEvent, proj: ExtendedProject) => {
    e.stopPropagation();
    if (!isAdmin) return;
    if (projects.length <= 1) {
      alert("最低1件のプロジェクトが必要なため削除できません。");
      return;
    }
    setEditingProjectId(null);
    setEditError("");
    setDeletingProjectId(proj.id);
    setDeleteError("");
  };

  // プロジェクト削除確認のキャンセル
  const cancelDeleteProject = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletingProjectId(null);
    setDeleteError("");
  };

  // プロジェクト削除の実行
  const executeDeleteProject = async (e: React.MouseEvent, proj: ExtendedProject) => {
    e.stopPropagation();
    if (!isAdmin || !currentUser) return;

    try {
      setIsDeleting(true);
      setDeleteError("");
      const res = await fetch(
        `/api/projects/${proj.id}?actorId=${encodeURIComponent(String(currentUser.id))}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actorId: currentUser.id }),
        }
      );

      if (!res.ok) {
        throw await createApiError(res, "プロジェクトの削除に失敗しました");
      }

      setDeletingProjectId(null);
      if (selectedProjectId === proj.id) {
        onSelectProject(null);
      }
      onUpdated?.();
    } catch (err: unknown) {
      setDeleteError(getSafeErrorMessage(err, "削除エラーが発生しました"));
    } finally {
      setIsDeleting(false);
    }
  };

  // プロジェクトの個人別視界ミュート（「すべての課題」からの除外）トグル
  const toggleMuteProject = async (e: React.MouseEvent, proj: ExtendedProject) => {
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

      if (!res.ok) {
        throw await createApiError(res, "視界ミュートの更新に失敗しました");
      }

      onUpdated?.();
    } catch (err: unknown) {
      alert(getSafeErrorMessage(err, "視界ミュートの更新に失敗しました"));
    } finally {
      setMutingProjectId(null);
    }
  };

  // プロジェクトの個人別ピン留めトグル
  const togglePinProject = async (e: React.MouseEvent, proj: ExtendedProject) => {
    e.stopPropagation();
    if (!currentUser || pinningProjectId !== null) return;

    const nextPinned = !Boolean(proj.is_pinned);
    try {
      setPinningProjectId(proj.id);
      const res = await fetch(`/api/projects/${proj.id}/pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_pinned: nextPinned }),
      });

      if (!res.ok) {
        throw await createApiError(res, "ピン留めの更新に失敗しました");
      }

      onUpdated?.();
    } catch (err: unknown) {
      alert(getSafeErrorMessage(err, "ピン留めの更新に失敗しました"));
    } finally {
      setPinningProjectId(null);
    }
  };

  return (
    <div
      className={
        isMinimalUi && embedded
          ? "px-0 pb-2 pt-1"
          : embedded
          ? "px-3.5 pb-3.5 pt-2.5 border-t border-slate-100"
          : "bg-white/95 backdrop-blur-xs rounded-xl shadow-xs border border-indigo-100/80 p-4"
      }
    >
      <div
        className={`flex items-center justify-between ${
          embedded ? "pb-2.5 mb-2.5" : "pb-3 mb-3 border-b border-slate-100"
        }`}
      >
        <div className="flex items-center gap-2">
          {!embedded && (
            <h3 className="font-bold text-slate-800 text-base flex items-center gap-2">
              <Folder className="w-4.5 h-4.5 text-indigo-600" />
              <span>プロジェクト一覧</span>
            </h3>
          )}
          {archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived(!showArchived)}
              className={`text-xs px-2 py-0.5 rounded font-medium transition-colors cursor-pointer ${
                showArchived
                  ? "bg-indigo-100 text-indigo-800 font-bold"
                  : "bg-slate-100 hover:bg-slate-200 text-slate-600"
              }`}
              title={showArchived ? "アーカイブ済みプロジェクトを隠す" : "アーカイブ済みプロジェクトも含めて表示"}
            >
              {showArchived ? "アーカイブ表示中" : `+アーカイブ済(${archivedCount})`}
            </button>
          )}
        </div>
        <button
          onClick={() => {
            if (!canManageIssues(currentUser)) {
              alert("新規プロジェクトの作成は管理者（Admin）またはPMOのみ実行できます。");
              return;
            }
            onOpenCreateProject();
          }}
          title={
            canManageIssues(currentUser)
              ? "新規プロジェクト作成 (Admin / PMO)"
              : "新規プロジェクト作成 (Admin / PMO権限が必要)"
          }
          className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg transition-colors ${
            canManageIssues(currentUser)
              ? "text-indigo-700 hover:text-indigo-900 hover:bg-indigo-50 cursor-pointer"
              : "text-slate-400 cursor-not-allowed"
          }`}
        >
          <FolderPlus className="w-4 h-4" />
          <span>追加</span>
        </button>
      </div>

      <div className={isMinimalUi ? "divide-y divide-[var(--min-border-subtle)]" : "space-y-2.5"}>
        {/* 各プロジェクトカード（新UIでは枠なし・フラット行） */}
        {visibleProjects.map((proj) => {
          const total = proj.total_issues || 0;
          const active = proj.active_issues || 0;
          const overdue = proj.overdue_issues || 0;
          // 負数にならないよう安全ガード
          const completed = Math.max(0, total - active);
          const isSelected = selectedProjectId === proj.id;
          const isEditingThis = editingProjectId === proj.id;
          const isDeletingThis = deletingProjectId === proj.id;
          const isArchived = isArchivedProject(proj);
          const isPinned = Boolean(proj.is_pinned);
          const isPinningThis = pinningProjectId === proj.id;
          const isMuted = Boolean(proj.is_muted);
          const isMutingThis = mutingProjectId === proj.id;

          return (
            <div
              key={proj.id}
              onClick={() => {
                if (!isEditingThis && !isDeletingThis) {
                  // 選択中のカードを再度クリックした場合は選択解除（全表示）
                  onSelectProject(isSelected ? null : proj.id);
                }
              }}
              className={
                isMinimalUi
                  ? `px-1 py-3 cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-[var(--min-surface-subtle)]"
                        : isArchived || isMuted
                        ? "opacity-65 hover:bg-[var(--min-surface-subtle)]"
                        : "hover:bg-[var(--min-surface-subtle)]"
                    }`
                  : `p-3.5 rounded-xl border cursor-pointer transition-all ${
                      isSelected
                        ? "bg-indigo-50/70 border-indigo-400 ring-1 ring-indigo-300 shadow-2xs"
                        : isArchived
                        ? "bg-slate-50/60 border-slate-200 hover:border-slate-300 opacity-80"
                        : isMuted
                        ? "bg-slate-50/70 border-slate-200/90 hover:border-slate-300"
                        : isPinned
                        ? "bg-amber-50/35 border-amber-200/90 hover:border-amber-300 hover:bg-amber-50/60"
                        : "border-slate-200 hover:border-indigo-200 hover:bg-slate-50/70"
                    }`
              }
            >
              {isEditingThis ? (
                <form
                  onSubmit={(e) => saveProjectName(e, proj.id)}
                  onClick={(e) => e.stopPropagation()}
                  className="mb-2 space-y-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-3 h-3 rounded-full shadow-2xs shrink-0"
                      style={{ backgroundColor: proj.color || "#4f46e5" }}
                    />
                    <span className="font-mono font-bold text-xs text-slate-600 shrink-0">
                      [{proj.key}]
                    </span>
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="プロジェクト名を入力"
                      autoFocus
                      className="flex-1 min-w-0 bg-white border border-indigo-300 rounded-md px-2.5 py-1 text-sm font-bold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="submit"
                      disabled={isSaving}
                      title="プロジェクト名を保存"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>保存</span>
                    </button>
                    <button
                      type="button"
                      onClick={cancelEditProject}
                      title="キャンセル"
                      className="p-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-600 transition-colors cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  {editError && (
                    <p className="text-xs text-rose-600 font-medium pl-4">{editError}</p>
                  )}
                </form>
              ) : (
                <div className="flex items-center justify-between mb-2 gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {!isMinimalUi && (
                      <span
                        className="w-3 h-3 rounded-full shadow-2xs shrink-0"
                        style={{ backgroundColor: proj.color || "#4f46e5" }}
                      />
                    )}
                    <span
                      className={`text-sm truncate ${
                        isMinimalUi
                          ? isArchived
                            ? "text-[var(--min-text-muted)] font-normal"
                            : "text-[var(--min-text)] font-medium"
                          : isArchived
                          ? "font-bold text-slate-500"
                          : "font-bold text-slate-800"
                      }`}
                    >
                      [{proj.key}] {proj.name}
                    </span>
                    {isArchived && (
                      <span
                        className={
                          isMinimalUi
                            ? "px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--min-surface-hover)] text-[var(--min-text-muted)] shrink-0"
                            : "inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-700 shrink-0"
                        }
                      >
                        {!isMinimalUi && <Archive className="w-3 h-3" />}
                        <span>アーカイブ</span>
                      </span>
                    )}
                    {isMuted && (
                      <span
                        className={
                          isMinimalUi
                            ? "px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--min-surface-hover)] text-[var(--min-text-muted)] shrink-0"
                            : "inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-200/80 text-slate-600 shrink-0"
                        }
                        title="「すべての課題」や「最近の更新」から除外中です（クリックして直接開くことはできます）"
                      >
                        {!isMinimalUi && <EyeOff className="w-2.5 h-2.5" />}
                        <span>全一覧から除外</span>
                      </span>
                    )}
                    {/* 管理者（Admin権限）のみプロジェクト名変更・削除ボタンを表示 */}
                    {isAdmin && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => startEditProject(e, proj)}
                          title="プロジェクト名を変更 (Admin専用)"
                          className="p-1 rounded-md text-slate-400 hover:text-indigo-700 hover:bg-indigo-100/70 transition-colors cursor-pointer shrink-0"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => startDeleteProject(e, proj)}
                          title={
                            projects.length > 1
                              ? "プロジェクトを削除 (Admin専用)"
                              : "最低1件のプロジェクトが必要なため削除できません"
                          }
                          className={`p-1 rounded-md transition-colors shrink-0 ${
                            projects.length > 1
                              ? "text-slate-400 hover:text-rose-600 hover:bg-rose-100/70 cursor-pointer"
                              : "text-slate-300 cursor-not-allowed"
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {currentUser && (
                      <button
                        type="button"
                        onClick={(e) => toggleMuteProject(e, proj)}
                        disabled={mutingProjectId !== null}
                        title={
                          isMuted
                            ? "ミュートを解除（「すべての課題」に再表示）"
                            : "「すべての課題」と「最近の更新」から隠す（視界ミュート）"
                        }
                        aria-label={
                          isMuted
                            ? `${proj.name}の視界ミュートを解除`
                            : `${proj.name}を「すべての課題」から隠す`
                        }
                        aria-pressed={isMuted}
                        className={`p-1 rounded-md transition-all cursor-pointer disabled:opacity-50 ${
                          isMuted
                            ? "text-slate-700 bg-slate-200/80 hover:bg-slate-300/80"
                            : "text-slate-300 hover:text-slate-600 hover:bg-slate-100"
                        } ${isMutingThis ? "animate-pulse" : ""}`}
                      >
                        {isMuted ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    )}
                    {(!isArchived || isPinned) && currentUser && (
                      <button
                        type="button"
                        onClick={(e) => togglePinProject(e, proj)}
                        disabled={pinningProjectId !== null}
                        title={isPinned ? "ピン留めを解除" : "上部にピン留め"}
                        aria-label={isPinned ? `${proj.name}のピン留めを解除` : `${proj.name}を上部にピン留め`}
                        aria-pressed={isPinned}
                        className={`p-1 rounded-md transition-all cursor-pointer disabled:opacity-50 spring-bounce hover:scale-115 active:scale-90 ${
                          isPinned
                            ? "text-amber-500 hover:text-amber-600 hover:bg-amber-100/70"
                            : "text-slate-300 hover:text-amber-500 hover:bg-amber-50"
                        } ${isPinningThis ? "animate-pulse" : ""}`}
                      >
                        <Pin className={`w-4 h-4 transition-transform ${isPinned ? "fill-amber-400 rotate-[-15deg] scale-110" : ""}`} />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* プロジェクト削除確認ボックス（Admin専用） */}
              {isDeletingThis && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="mb-2.5 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs space-y-2"
                >
                  <div className="flex items-start gap-1.5 text-rose-800 font-semibold leading-snug">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>
                      プロジェクト <strong>[{proj.key}] {proj.name}</strong>
                      {total > 0 ? `（紐づく課題 ${total}件を含む）` : ""} を完全に削除しますか？
                    </span>
                  </div>
                  {deleteError && (
                    <p className="text-xs text-rose-700 font-medium pl-5">{deleteError}</p>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={cancelDeleteProject}
                      disabled={isDeleting}
                      className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      キャンセル
                    </button>
                    <button
                      type="button"
                      onClick={(e) => executeDeleteProject(e, proj)}
                      disabled={isDeleting}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isDeleting ? "削除中..." : "削除する"}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap justify-between items-center gap-y-2 text-xs text-slate-600 pt-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span>未完了: <strong className={active > 0 ? "text-rose-600 font-bold" : "text-slate-700 font-semibold"}>{active}</strong> 件</span>
                  {overdue > 0 && (
                    <span className="text-rose-600 font-bold text-xs bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">
                      超過 {overdue}件
                    </span>
                  )}
                  <span className="text-slate-300">/</span>
                  <span className="text-slate-500">全 {total} 件 (完了 {completed})</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Link
                    href={`/board/${encodeURIComponent(proj.key)}`}
                    onClick={(e) => e.stopPropagation()}
                    title="このプロジェクトのボードを開く"
                    className={
                      isMinimalUi
                        ? "text-xs text-[var(--min-text-muted)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface-hover)] px-2 py-1 rounded transition-colors"
                        : "inline-flex items-center gap-1 text-xs text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-1 rounded-md font-semibold transition-colors"
                    }
                  >
                    {!isMinimalUi && <Kanban className="w-3.5 h-3.5" />}
                    <span>ボード</span>
                  </Link>
                  <Link
                    href={`/gantt/${encodeURIComponent(proj.key)}`}
                    onClick={(e) => e.stopPropagation()}
                    title="このプロジェクトのガントチャートを開く"
                    className={
                      isMinimalUi
                        ? "hidden md:inline-block text-xs text-[var(--min-text-muted)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface-hover)] px-2 py-1 rounded transition-colors"
                        : "hidden md:inline-flex items-center gap-1 text-xs text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200 px-2 py-1 rounded-md font-semibold transition-colors"
                    }
                  >
                    {!isMinimalUi && <ChartGantt className="w-3.5 h-3.5" />}
                    <span>ガント</span>
                  </Link>
                </div>
              </div>
              {/* 参加メンバー一覧（新UIでは丸アバターを非表示にし、人数とホバー名一覧のみ） */}
              <div
                className={
                  isMinimalUi
                    ? "flex items-center justify-between pt-1.5"
                    : "flex items-center justify-between pt-2.5 border-t border-slate-100 mt-2.5"
                }
              >
                <div
                  className="flex items-center gap-1.5"
                  title={(proj.members || []).map((m) => m.name).join("、")}
                >
                  {!isMinimalUi && (
                    <div className="flex -space-x-1.5 overflow-hidden">
                      {(proj.members || []).slice(0, 5).map((m) => (
                        <div
                          key={m.id}
                          className="w-5.5 h-5.5 rounded-full flex items-center justify-center text-[10px] font-bold text-white ring-1 ring-white"
                          style={{ backgroundColor: m.color || "#4f46e5" }}
                          title={`${m.name} (@${m.login_id}) [${m.role || "メンバー"}]`}
                        >
                          {getUserInitials(m.name)}
                        </div>
                      ))}
                    </div>
                  )}
                  <span
                    className={
                      isMinimalUi
                        ? "text-xs text-[var(--min-text-subtle)] tabular-nums"
                        : "text-xs text-slate-500 font-medium"
                    }
                  >
                    {proj.member_count !== undefined ? `メンバー ${proj.member_count}名` : ""}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
