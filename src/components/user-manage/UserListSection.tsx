// 登録済みメンバー一覧・検索セクションコンポーネント
"use client";

import React from "react";
import { X, Search } from "lucide-react";
import { User, Project, getUserRoleType, isAdminUser } from "@/types";

interface UserListSectionProps {
  users: User[];
  filteredUsers: User[];
  currentUser: User | null;
  projectsList: Project[];
  adminCount: number;
  memberSearchQuery: string;
  isCurrentUserAdmin: boolean;
  canCurrentUserManageMembers: boolean;
  isGeneratingInvite: boolean;
  onChangeSearchQuery: (value: string) => void;
  onStartEdit: (user: User) => void;
  onDeleteUser: (user: User) => void;
  onGenerateInvite: (userId: number, userName: string) => void;
  onQuickLeaveProject: (user: User, projectId: number, projectName: string) => void;
  onOpenPasswordChange?: () => void;
  onError: (msg: string) => void;
}

export default function UserListSection({
  users,
  filteredUsers,
  currentUser,
  projectsList,
  adminCount,
  memberSearchQuery,
  isCurrentUserAdmin,
  canCurrentUserManageMembers,
  isGeneratingInvite,
  onChangeSearchQuery,
  onStartEdit,
  onDeleteUser,
  onGenerateInvite,
  onQuickLeaveProject,
  onOpenPasswordChange,
  onError,
}: UserListSectionProps) {
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold text-slate-700">
          登録メンバー一覧 ({users.length}名)
          {memberSearchQuery.trim() && (
            <span className="ml-1.5 text-indigo-600 font-semibold">
              (絞り込み: {filteredUsers.length}件)
            </span>
          )}
        </h4>

        {/* メンバー検索入力バー */}
        <div className="relative flex items-center min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={memberSearchQuery}
            onChange={(e) => onChangeSearchQuery(e.target.value)}
            placeholder="メンバー名・ID・役割で検索..."
            className="w-full pl-8 pr-6 py-1 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
          />
          {memberSearchQuery && (
            <button
              type="button"
              onClick={() => onChangeSearchQuery("")}
              className="absolute right-2 p-0.5 text-slate-400 hover:text-slate-600 rounded-sm cursor-pointer"
              title="絞り込みをクリア"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <div className="divide-y divide-[var(--min-border-subtle)] border-y border-[var(--min-border)] bg-transparent">
        {filteredUsers.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--min-text-muted)]">
            「{memberSearchQuery}」に一致するメンバーは見つかりませんでした。
            <button
              type="button"
              onClick={() => onChangeSearchQuery("")}
              className="ml-2 text-[var(--min-text)] font-medium hover:underline cursor-pointer"
            >
              検索条件をクリア
            </button>
          </div>
        ) : (
          filteredUsers.map((u) => {
            const isCurrent = currentUser?.id === u.id;
            const isLastAdmin = isAdminUser(u) && adminCount <= 1;
            return (
              <div
                key={u.id}
                className={`py-3.5 px-1 transition-colors ${
                  isCurrent ? "bg-[var(--min-surface-subtle)]" : "hover:bg-[var(--min-surface-subtle)]/60"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  {/* 左側: 名前・ログインID・権限・参加プロジェクト */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isCurrent && onOpenPasswordChange ? (
                        <button
                          type="button"
                          onClick={onOpenPasswordChange}
                          title="クリックしてマイアカウント設定を開く"
                          className="font-semibold text-sm text-[var(--min-text)] hover:underline truncate cursor-pointer text-left"
                        >
                          {u.name}
                        </button>
                      ) : (
                        <span className="font-semibold text-sm text-[var(--min-text)] truncate">
                          {u.name}
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-[var(--min-text-subtle)]">
                        @{u.login_id}
                      </span>
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--min-surface-hover)] text-[var(--min-text-secondary)]">
                        {getUserRoleType(u) === "admin"
                          ? "Admin"
                          : getUserRoleType(u) === "pmo"
                          ? "PMO"
                          : "一般"}
                      </span>
                      {isCurrent && (
                        <span className="text-[10px] font-medium text-[var(--min-text-muted)]">
                          ログイン中
                        </span>
                      )}
                      <span className="text-[11px] text-[var(--min-text-subtle)]">
                        {u.week_start === "sunday" ? "日曜始まり" : "月曜始まり"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--min-text-muted)]">
                      <span>{u.role || "メンバー"}</span>
                      <span className="tabular-nums">
                        担当 {u.open_issue_count ?? 0} 件（全 {u.issue_count ?? 0} 件）
                      </span>
                    </div>

                    {/* 所属プロジェクトタグ表示（フラット＆モノクロ） */}
                    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                      {projectsList.length > 0 && (u.projects || []).length === projectsList.length ? (
                        <span className="text-[11px] text-[var(--min-text-subtle)]">
                          全プロジェクト参加
                        </span>
                      ) : (u.projects || []).length > 0 ? (
                        (u.projects || []).map((p) => (
                          <span
                            key={p.id}
                            className="inline-flex items-center gap-1 text-[10px] font-mono pl-1.5 pr-1 py-0.5 rounded bg-[var(--min-surface-subtle)] text-[var(--min-text-secondary)] border border-[var(--min-border-subtle)]"
                            title={`${p.name} (${p.key})`}
                          >
                            <span>{p.key}</span>
                            {canCurrentUserManageMembers && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onQuickLeaveProject(u, p.id, p.name);
                                }}
                                title={`【脱退】${u.name}さんをプロジェクト「${p.name}」から脱退させます`}
                                className="text-[var(--min-text-subtle)] hover:text-[var(--min-danger)] p-0.5 rounded transition-colors cursor-pointer"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11px] text-[var(--min-text-subtle)]">
                          未配属
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 右側: 招待・編集・削除ボタン（フラット・テキスト中心） */}
                  <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                    {isCurrentUserAdmin && (
                      <button
                        type="button"
                        disabled={isGeneratingInvite}
                        onClick={() => onGenerateInvite(u.id, u.name)}
                        className="px-2 py-1 text-xs text-[var(--min-text-secondary)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface-hover)] border border-[var(--min-border)] rounded transition-colors cursor-pointer disabled:opacity-50"
                        title={`【招待リンク発行】${u.name}さん専用のパスワード・2FA設定URLを発行してクリップボードにコピー`}
                      >
                        招待
                      </button>
                    )}
                    {!canCurrentUserManageMembers && isCurrent && onOpenPasswordChange && (
                      <button
                        type="button"
                        onClick={onOpenPasswordChange}
                        className="px-2 py-1 text-xs text-[var(--min-text-secondary)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface-hover)] border border-[var(--min-border)] rounded transition-colors cursor-pointer"
                        title="マイアカウント設定を開く"
                      >
                        編集
                      </button>
                    )}
                    {(isCurrentUserAdmin || (canCurrentUserManageMembers && getUserRoleType(u) !== "admin")) && (
                      <button
                        type="button"
                        onClick={() => onStartEdit(u)}
                        className="px-2 py-1 text-xs text-[var(--min-text-secondary)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface-hover)] border border-[var(--min-border)] rounded transition-colors cursor-pointer"
                        title="メンバー情報を編集（権限・所属プロジェクト・表示設定等）"
                      >
                        編集
                      </button>
                    )}
                    {isCurrentUserAdmin && users.length > 1 && !isCurrent && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isLastAdmin) {
                            onError("最後のシステム管理者（Admin）は削除できません");
                            return;
                          }
                          onDeleteUser(u);
                        }}
                        disabled={isLastAdmin}
                        className={`px-2 py-1 text-xs border rounded transition-colors ${
                          isLastAdmin
                            ? "text-[var(--min-text-subtle)] border-[var(--min-border-subtle)] cursor-not-allowed opacity-50"
                            : "text-[var(--min-text-muted)] hover:text-[var(--min-danger)] hover:border-[var(--min-danger)] border-[var(--min-border)] cursor-pointer"
                        }`}
                        title={
                          isLastAdmin
                            ? "最後の管理者（Admin）は削除できません"
                            : "メンバーを削除（Admin専用）"
                        }
                      >
                        削除
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
