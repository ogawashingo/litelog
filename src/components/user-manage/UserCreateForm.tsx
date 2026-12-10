// 新規メンバー追加フォーム（一般ユーザー時は権限案内を表示）
"use client";

import React from "react";
import { User } from "@/types";

interface UserCreateFormProps {
  currentUser: User | null;
  isCurrentUserAdmin: boolean;
  canCurrentUserManageMembers: boolean;
  isSubmitting: boolean;
  newLoginId: string;
  newPassword: string;
  newName: string;
  newRole: string;
  onChangeLoginId: (value: string) => void;
  onChangePassword: (value: string) => void;
  onChangeName: (value: string) => void;
  onChangeRole: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export default function UserCreateForm({
  currentUser,
  isCurrentUserAdmin,
  canCurrentUserManageMembers,
  isSubmitting,
  newLoginId,
  newPassword,
  newName,
  newRole,
  onChangeLoginId,
  onChangePassword,
  onChangeName,
  onChangeRole,
  onSubmit,
}: UserCreateFormProps) {
  if (!canCurrentUserManageMembers) {
    return (
      <div className="border border-[var(--min-border)] bg-[var(--min-surface-subtle)] rounded-md p-3.5 text-xs text-[var(--min-text-secondary)]">
        現在 <strong className="text-[var(--min-text)]">{currentUser?.name}（{currentUser?.login_id}）</strong> でログイン中です。ご自身の名前をクリックするとパスワードを変更できます。
      </div>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      className="pb-5 border-b border-[var(--min-border)] space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-[var(--min-text)]">
          新しいメンバーアカウントを発行
        </h4>
        <span className="text-[11px] text-[var(--min-text-subtle)]">
          {isCurrentUserAdmin ? "Admin" : "PMO"}: {currentUser?.name}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-medium text-[var(--min-text-secondary)] mb-1">
            ログインID（半角英数字） <span className="text-[var(--min-danger)]">*</span>
          </label>
          <input
            type="text"
            placeholder="例: takahashi"
            value={newLoginId}
            onChange={(e) => onChangeLoginId(e.target.value)}
            className="w-full bg-[var(--min-surface)] border border-[var(--min-border)] rounded-md px-3 py-1.5 text-xs text-[var(--min-text)] font-mono focus:outline-hidden focus:border-[var(--min-text)]"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-[var(--min-text-secondary)] mb-1">
            初期パスワード（省略可）
          </label>
          <input
            type="text"
            placeholder="省略時は追加後に招待リンクで設定"
            value={newPassword}
            onChange={(e) => onChangePassword(e.target.value)}
            className="w-full bg-[var(--min-surface)] border border-[var(--min-border)] rounded-md px-3 py-1.5 text-xs text-[var(--min-text)] font-mono focus:outline-hidden focus:border-[var(--min-text)]"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
        <div className="sm:col-span-5">
          <label className="block text-[11px] font-medium text-[var(--min-text-secondary)] mb-1">
            氏名・表示名 <span className="text-[var(--min-danger)]">*</span>
          </label>
          <input
            type="text"
            placeholder="例: 高橋 健太"
            value={newName}
            onChange={(e) => onChangeName(e.target.value)}
            className="w-full bg-[var(--min-surface)] border border-[var(--min-border)] rounded-md px-3 py-1.5 text-xs text-[var(--min-text)] focus:outline-hidden focus:border-[var(--min-text)]"
          />
        </div>

        <div className="sm:col-span-4">
          <label className="block text-[11px] font-medium text-[var(--min-text-secondary)] mb-1">
            役割・肩書き
          </label>
          <input
            type="text"
            placeholder="例: エンジニア、PM"
            value={newRole}
            onChange={(e) => onChangeRole(e.target.value)}
            className="w-full bg-[var(--min-surface)] border border-[var(--min-border)] rounded-md px-3 py-1.5 text-xs text-[var(--min-text)] focus:outline-hidden focus:border-[var(--min-text)]"
          />
        </div>

        <div className="sm:col-span-3">
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-1.5 px-3 app-primary-btn font-medium text-xs rounded-md transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isSubmitting ? "追加中..." : "メンバー追加"}
          </button>
        </div>
      </div>

      <p className="text-[11px] text-[var(--min-text-subtle)]">
        権限ロールや所属プロジェクトは、追加後に一覧の「編集」から設定できます。
      </p>
    </form>
  );
}
