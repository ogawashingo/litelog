// 登録済みメンバー一覧・検索セクションコンポーネント
"use client";

import React from "react";
import {
  X,
  Edit2,
  Trash2,
  Shield,
  Crown,
  KeyRound,
  Calendar,
  ClipboardCheck,
  Search,
  Mail,
} from "lucide-react";
import { User, Project, getUserRoleType, isAdminUser } from "@/types";
import { getUserInitials } from "@/lib/userUtils";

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

      <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
        {filteredUsers.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            「{memberSearchQuery}」に一致するメンバーは見つかりませんでした。
            <button
              type="button"
              onClick={() => onChangeSearchQuery("")}
              className="ml-2 text-indigo-600 font-semibold hover:underline cursor-pointer"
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
                className={`p-3.5 transition-colors ${
                  isCurrent ? "bg-indigo-50/50" : "hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  {/* 左側: アバターと名前・ログインID・権限（本人の場合はクリックでマイアカウント設定を起動） */}
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      disabled={!isCurrent || !onOpenPasswordChange}
                      onClick={() => isCurrent && onOpenPasswordChange?.()}
                      style={{ backgroundColor: u.color || "#4f46e5" }}
                      title={
                        isCurrent
                          ? "クリックしてマイアカウント設定（アイコン色・パスワード変更）を開く"
                          : undefined
                      }
                      className={`w-9 h-9 rounded-full text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs transition-transform ${
                        isCurrent && onOpenPasswordChange
                          ? "cursor-pointer hover:scale-105 ring-2 ring-indigo-300"
                          : "cursor-default"
                      }`}
                    >
                      {getUserInitials(u.name)}
                    </button>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isCurrent && onOpenPasswordChange ? (
                          <button
                            type="button"
                            onClick={onOpenPasswordChange}
                            title="クリックしてマイアカウント設定（アイコン色・パスワード変更）を開く"
                            className="font-bold text-sm text-slate-900 hover:text-indigo-600 hover:underline truncate cursor-pointer text-left"
                          >
                            {u.name}
                          </button>
                        ) : (
                          <span className="font-bold text-sm text-slate-900 truncate">
                            {u.name}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-mono text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.2 rounded">
                          <KeyRound className="w-2.5 h-2.5 text-slate-400" />
                          ID: {u.login_id}
                        </span>
                        {getUserRoleType(u) === "admin" ? (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-0.5 rounded-full">
                            <Crown className="w-3 h-3 text-amber-600" />
                            Admin権限
                          </span>
                        ) : getUserRoleType(u) === "pmo" ? (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.5 rounded-full">
                            <ClipboardCheck className="w-3 h-3 text-emerald-600" />
                            PMO権限
                          </span>
                        ) : (
                          <span className="text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200 px-1.5 py-0.5 rounded-full">
                            一般メンバー
                          </span>
                        )}
                        {isCurrent && (
                          <span className="text-[10px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-300 px-1.5 py-0.5 rounded-full">
                            ログイン中
                          </span>
                        )}
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold bg-slate-50 text-slate-600 border border-slate-200 px-1.5 py-0.5 rounded">
                          <Calendar className="w-2.5 h-2.5 text-slate-400" />
                          {u.week_start === "sunday" ? "日曜始まり" : "月曜始まり"}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-slate-500 mt-0.5">
                        <span className="flex items-center gap-1">
                          <Shield className="w-3 h-3 text-slate-400" />
                          {u.role || "メンバー"}
                        </span>
                        <span>
                          担当課題: <strong className="text-slate-700">{u.open_issue_count ?? 0}</strong> 件（全 {u.issue_count ?? 0} 件）
                        </span>
                      </div>

                      {/* 所属プロジェクトタグ表示 */}
                      <div className="flex items-center gap-1.5 flex-wrap mt-1">
                        <span className="text-[10px] font-semibold text-slate-400 shrink-0">参加プロジェクト:</span>
                        {projectsList.length > 0 && (u.projects || []).length === projectsList.length ? (
                          <span className="text-[10px] font-medium text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.2 rounded">
                            全プロジェクト参加
                          </span>
                        ) : (u.projects || []).length > 0 ? (
                          <div className="flex items-center gap-1 flex-wrap">
                            {(u.projects || []).map((p) => (
                              <span
                                key={p.id}
                                className="inline-flex items-center gap-1 text-[10px] font-mono pl-1.5 pr-1 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200"
                                title={`${p.name} (${p.key})`}
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: p.color || "#4f46e5" }}
                                />
                                <span>{p.key}</span>
                                {canCurrentUserManageMembers && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onQuickLeaveProject(u, p.id, p.name);
                                    }}
                                    title={`【脱退】${u.name}さんをプロジェクト「${p.name}」から脱退させます`}
                                    className="text-slate-400 hover:text-rose-600 hover:bg-rose-100 p-0.5 rounded transition-colors cursor-pointer ml-0.5"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                )}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.2 rounded">
                            未配属
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 右側: 招待・編集・削除ボタン */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isCurrentUserAdmin && (
                      <button
                        type="button"
                        disabled={isGeneratingInvite}
                        onClick={() => onGenerateInvite(u.id, u.name)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border border-emerald-300 rounded-md transition-colors cursor-pointer font-medium disabled:opacity-50"
                        title={`【招待リンク発行】${u.name}さん専用のパスワード・2FA設定URLを発行してクリップボードにコピー`}
                      >
                        <Mail className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="hidden sm:inline">招待</span>
                      </button>
                    )}
                    {!canCurrentUserManageMembers && isCurrent && onOpenPasswordChange && (
                      <button
                        type="button"
                        onClick={onOpenPasswordChange}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-700 hover:text-indigo-600 hover:bg-indigo-50 border border-slate-300 rounded-md transition-colors cursor-pointer font-medium"
                        title="マイアカウント設定（アイコン色・パスワード変更）"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>編集</span>
                      </button>
                    )}
                    {(isCurrentUserAdmin || (canCurrentUserManageMembers && getUserRoleType(u) !== "admin")) && (
                      <button
                        type="button"
                        onClick={() => onStartEdit(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-700 hover:text-indigo-600 hover:bg-indigo-50 border border-slate-300 rounded-md transition-colors cursor-pointer font-medium"
                        title="メンバー情報を編集（権限・所属プロジェクト・表示設定等）"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>編集</span>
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
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs border rounded-md transition-colors font-medium ${
                          isLastAdmin
                            ? "text-slate-300 border-slate-200 cursor-not-allowed bg-slate-50"
                            : "text-rose-600 hover:text-rose-700 hover:bg-rose-50 border-rose-200 cursor-pointer"
                        }`}
                        title={
                          isLastAdmin
                            ? "最後の管理者（Admin）は削除できません"
                            : "メンバーを削除（Admin専用）"
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>削除</span>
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
