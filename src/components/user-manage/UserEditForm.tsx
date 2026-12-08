// メンバー編集専用フォームコンポーネント
"use client";

import React from "react";
import { Trash2, Check, Shield, Crown, ClipboardCheck, Mail } from "lucide-react";
import { User, Project, WeekStartDay, UserRoleType, isAdminUser } from "@/types";
import { getUserInitials } from "@/lib/userUtils";
import AvatarColorPicker from "../AvatarColorPicker";
import ProjectSelector from "./ProjectSelector";

interface UserEditFormProps {
  editingUser: User;
  currentUser: User | null;
  usersCount: number;
  adminCount: number;
  projectsList: Project[];
  isCurrentUserAdmin: boolean;
  isEditingLastAdmin: boolean;
  isSubmitting: boolean;
  isGeneratingInvite: boolean;
  editLoginId: string;
  editPassword: string;
  editName: string;
  editRole: string;
  editRoleType: UserRoleType;
  editColor: string;
  editWeekStart: WeekStartDay;
  editShowHolidays: boolean;
  editProjectIds: number[];
  onChangeLoginId: (value: string) => void;
  onChangePassword: (value: string) => void;
  onChangeName: (value: string) => void;
  onChangeRole: (value: string) => void;
  onChangeRoleType: (value: UserRoleType) => void;
  onChangeColor: (value: string) => void;
  onChangeWeekStart: (value: WeekStartDay) => void;
  onChangeShowHolidays: (value: boolean) => void;
  onChangeProjectIds: (ids: number[]) => void;
  onBack: () => void;
  onSave: (userId: number) => void;
  onDelete: (user: User) => void;
  onGenerateInvite: (userId: number, userName: string) => void;
  onError: (msg: string) => void;
}

export default function UserEditForm({
  editingUser,
  currentUser,
  usersCount,
  adminCount,
  projectsList,
  isCurrentUserAdmin,
  isEditingLastAdmin,
  isSubmitting,
  isGeneratingInvite,
  editLoginId,
  editPassword,
  editName,
  editRole,
  editRoleType,
  editColor,
  editWeekStart,
  editShowHolidays,
  editProjectIds,
  onChangeLoginId,
  onChangePassword,
  onChangeName,
  onChangeRole,
  onChangeRoleType,
  onChangeColor,
  onChangeWeekStart,
  onChangeShowHolidays,
  onChangeProjectIds,
  onBack,
  onSave,
  onDelete,
  onGenerateInvite,
  onError,
}: UserEditFormProps) {
  const isLastAdmin = isAdminUser(editingUser) && adminCount <= 1;

  return (
    <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
      {/* 編集ヘッダー: 編集対象のアカウント情報を目立つ形で明示 */}
      <div className="flex items-center justify-between pb-3.5 border-b border-slate-200">
        <div className="flex items-center gap-3 min-w-0">
          <div
            style={{ backgroundColor: editColor || "#4f46e5" }}
            className="w-10 h-10 rounded-full text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-xs"
          >
            {getUserInitials(editName)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-sm font-bold text-slate-800 truncate">
                {editName || "メンバー"} を編集中
              </h4>
              <span className="font-mono text-xs bg-slate-200/80 text-slate-700 px-2 py-0.5 rounded">
                ID: {editLoginId}
              </span>
              {editingUser.id === currentUser?.id ? (
                <span className="text-[10px] bg-indigo-100 text-indigo-700 font-bold px-2 py-0.5 rounded-full border border-indigo-200">
                  ログイン中（自分）
                </span>
              ) : (
                <span className="text-[10px] bg-slate-100 text-slate-600 font-medium px-2 py-0.5 rounded-full border border-slate-200">
                  メンバー
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              所属プロジェクト（参加・脱退）、権限ロール、表示設定を変更して「保存」を押してください
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 border border-slate-300 rounded-lg hover:bg-white transition-colors cursor-pointer shrink-0 font-medium"
        >
          ← 一覧に戻る
        </button>
      </div>

      {/* 編集フォーム本体 */}
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              氏名 <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={editName}
              onChange={(e) => onChangeName(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded-md px-3 py-1.5 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              placeholder="メンバー名"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              役割・肩書き
            </label>
            <input
              type="text"
              value={editRole}
              onChange={(e) => onChangeRole(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded-md px-3 py-1.5 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              placeholder="役割・肩書き"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              ログインID <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={editLoginId}
              disabled={!isCurrentUserAdmin}
              onChange={(e) => onChangeLoginId(e.target.value)}
              className="w-full bg-white disabled:bg-slate-100 disabled:text-slate-500 border border-slate-300 rounded-md px-3 py-1.5 text-xs text-slate-900 font-mono focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              placeholder="ログインID"
              title={!isCurrentUserAdmin ? "ログインIDの変更はAdminのみ可能です" : undefined}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              新しいパスワード（Admin専用・変更時のみ入力）
            </label>
            <input
              type="password"
              value={editPassword}
              disabled={!isCurrentUserAdmin}
              onChange={(e) => onChangePassword(e.target.value)}
              className="w-full bg-white disabled:bg-slate-100 disabled:text-slate-400 border border-slate-300 rounded-md px-3 py-1.5 text-xs text-slate-900 font-mono focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              placeholder={isCurrentUserAdmin ? "変更しない場合は空欄" : "パスワードリセットはAdminのみ可能"}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-500 font-medium shrink-0">色:</span>
              <AvatarColorPicker
                selectedColor={editColor}
                onChange={onChangeColor}
                mode="popover"
                size="sm"
              />
            </div>
            {/* 編集時: 3段階ロール（一般 / PMO / Admin）切替 */}
            <div className="flex items-center gap-1 text-[11px] text-slate-600">
              <Shield className="w-3.5 h-3.5 text-slate-400" />
              <div className="inline-flex rounded border border-slate-300 bg-white p-0.5 text-[10px]">
                <button
                  type="button"
                  disabled={isEditingLastAdmin}
                  onClick={() => {
                    if (isEditingLastAdmin) return;
                    onChangeRoleType("member");
                    if (editRole === "管理者" || editRole === "PMO") onChangeRole("メンバー");
                  }}
                  className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                    isEditingLastAdmin
                      ? "text-slate-300 cursor-not-allowed"
                      : editRoleType === "member"
                      ? "bg-slate-700 text-white cursor-pointer"
                      : "text-slate-600 hover:text-slate-900 cursor-pointer"
                  }`}
                  title={isEditingLastAdmin ? "最低1名の管理者が残る必要があるため変更できません" : undefined}
                >
                  一般
                </button>
                <button
                  type="button"
                  disabled={isEditingLastAdmin}
                  onClick={() => {
                    if (isEditingLastAdmin) return;
                    onChangeRoleType("pmo");
                    if (editRole === "メンバー" || editRole === "管理者") onChangeRole("PMO");
                  }}
                  className={`px-2 py-0.5 rounded font-semibold transition-colors flex items-center gap-0.5 ${
                    isEditingLastAdmin
                      ? "text-slate-300 cursor-not-allowed"
                      : editRoleType === "pmo"
                      ? "bg-emerald-600 text-white cursor-pointer"
                      : "text-slate-600 hover:text-slate-900 cursor-pointer"
                  }`}
                  title={isEditingLastAdmin ? "最低1名の管理者が残る必要があるため変更できません" : "PMO: 全課題の検収・完了が可能"}
                >
                  <ClipboardCheck className="w-2.5 h-2.5" />
                  PMO
                </button>
                {isCurrentUserAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeRoleType("admin");
                      if (editRole === "メンバー" || editRole === "PMO") onChangeRole("管理者");
                    }}
                    className={`px-2 py-0.5 rounded font-semibold transition-colors flex items-center gap-0.5 cursor-pointer ${
                      editRoleType === "admin"
                        ? "bg-amber-500 text-amber-950 font-bold"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                    title="Admin: システム管理者"
                  >
                    <Crown className="w-2.5 h-2.5" />
                    Admin
                  </button>
                )}
              </div>
            </div>
            {isEditingLastAdmin && (
              <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-medium">
                ※ 最後の管理者のため権限解除不可
              </span>
            )}
          </div>

          {/* 週開始曜日 & 祝日表示 */}
          <div className="flex items-center gap-3">
            <div className="inline-flex rounded border border-slate-300 bg-white p-0.5 text-[10px]">
              <button
                type="button"
                onClick={() => onChangeWeekStart("monday")}
                className={`px-2 py-0.5 rounded font-semibold transition-colors cursor-pointer ${
                  editWeekStart === "monday"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                月曜始まり
              </button>
              <button
                type="button"
                onClick={() => onChangeWeekStart("sunday")}
                className={`px-2 py-0.5 rounded font-semibold transition-colors cursor-pointer ${
                  editWeekStart === "sunday"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                日曜始まり
              </button>
            </div>

            <label className="inline-flex items-center gap-1 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={editShowHolidays}
                onChange={(e) => onChangeShowHolidays(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5"
              />
              <span>日本の祝日表示</span>
            </label>
          </div>
        </div>

        {/* 編集時の所属プロジェクト選択（全ロールで自由に参加・脱退を選択可能） */}
        {projectsList.length > 0 && (
          <div className="w-full pt-2 border-t border-slate-200">
            <ProjectSelector
              projects={projectsList}
              selectedIds={editProjectIds}
              onChange={onChangeProjectIds}
              label="所属プロジェクト"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200">
          <div>
            {isCurrentUserAdmin && usersCount > 1 && editingUser.id !== currentUser?.id && (
              <button
                type="button"
                disabled={isSubmitting || isLastAdmin}
                onClick={() => {
                  if (isLastAdmin) {
                    onError("最後のシステム管理者（Admin）は削除できません");
                    return;
                  }
                  onDelete(editingUser);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border rounded-md transition-colors font-medium ${
                  isLastAdmin
                    ? "text-slate-300 border-slate-200 cursor-not-allowed bg-slate-50"
                    : "text-rose-600 hover:text-rose-700 hover:bg-rose-50 border-rose-200 cursor-pointer"
                }`}
                title={
                  isLastAdmin
                    ? "最後の管理者（Admin）は削除できません"
                    : "このメンバーを削除（Admin専用）"
                }
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>このメンバーを削除</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {isCurrentUserAdmin && (
              <button
                type="button"
                disabled={isGeneratingInvite || isSubmitting}
                onClick={() => onGenerateInvite(editingUser.id, editName)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border border-emerald-300 rounded-md transition-colors cursor-pointer font-medium disabled:opacity-50"
                title="本人にパスワードと2要素認証を設定してもらう招待URLを発行してクリップボードにコピーします"
              >
                <Mail className="w-3.5 h-3.5 text-emerald-600" />
                <span>{isGeneratingInvite ? "発行中..." : "招待リンクを発行"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              disabled={isSubmitting}
              className="px-4 py-1.5 text-xs border border-slate-300 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer font-medium disabled:opacity-50"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => onSave(editingUser.id)}
              className="flex items-center gap-1.5 px-4 py-1.5 text-xs app-primary-btn text-white font-bold rounded-md cursor-pointer disabled:opacity-50 shadow-xs"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isSubmitting ? "保存中..." : "保存"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
