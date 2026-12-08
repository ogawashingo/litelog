// 新規メンバー追加フォーム（一般ユーザー時は権限案内を表示）
"use client";

import React from "react";
import { UserPlus, Crown, ClipboardCheck, Lock } from "lucide-react";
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
      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 flex items-center justify-between gap-3 text-xs text-amber-900">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            現在 <strong>{currentUser?.name} (ID: {currentUser?.login_id})</strong> の<strong>一般ユーザー権限</strong>でログイン中です。ご自身のアイコンまたは名前をクリックすると、アイコンの色やパスワードを変更できます。
          </span>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      className="bg-indigo-50/40 border border-indigo-100 rounded-xl p-4 space-y-3"
    >
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
          <UserPlus className="w-4 h-4 text-indigo-600" />
          <span>新しいメンバーアカウントを発行</span>
        </h4>
        {isCurrentUserAdmin ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-full">
            <Crown className="w-3 h-3 text-amber-600" />
            Admin 権限でログイン中 ({currentUser?.name})
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-full">
            <ClipboardCheck className="w-3 h-3 text-emerald-600" />
            PMO 権限でログイン中 ({currentUser?.name})
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
            ログインID（半角英数字） <span className="text-rose-500">*</span>
          </label>
          <input
            type="text"
            placeholder="例: takahashi"
            value={newLoginId}
            onChange={(e) => onChangeLoginId(e.target.value)}
            className="w-full bg-white border border-slate-300 rounded-md px-3 py-1.5 text-xs text-slate-900 font-mono focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
            初期パスワード（省略時は招待リンクで本人が設定可）
          </label>
          <input
            type="text"
            placeholder="省略可（追加後に招待リンクを発行できます）"
            value={newPassword}
            onChange={(e) => onChangePassword(e.target.value)}
            className="w-full bg-white border border-slate-300 rounded-md px-3 py-1.5 text-xs text-slate-900 font-mono focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
        <div className="sm:col-span-5">
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
            氏名・表示名 <span className="text-rose-500">*</span>
          </label>
          <input
            type="text"
            placeholder="例: 高橋 健太"
            value={newName}
            onChange={(e) => onChangeName(e.target.value)}
            className="w-full bg-white border border-slate-300 rounded-md px-3 py-1.5 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="sm:col-span-4">
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
            役割・肩書き
          </label>
          <input
            type="text"
            placeholder="例: エンジニア、PM"
            value={newRole}
            onChange={(e) => onChangeRole(e.target.value)}
            className="w-full bg-white border border-slate-300 rounded-md px-3 py-1.5 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="sm:col-span-3">
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-1.5 px-3 app-primary-btn text-white font-bold text-xs rounded-md shadow-xs transition-all disabled:opacity-50 cursor-pointer"
          >
            {isSubmitting ? "追加中..." : "＋ メンバー追加"}
          </button>
        </div>
      </div>

      <p className="text-[11px] text-slate-500 pt-0.5">
        ※ 権限ロール、所属プロジェクト、テーマ色等の詳細設定は、追加後に一覧の「編集」ボタンから行えます。
      </p>
    </form>
  );
}
