// チームメンバー管理モーダルコンポーネント（メンバーの追加・編集・削除・ログインID管理）
"use client";

import React, { useState, useEffect } from "react";
import { X } from "lucide-react";
import { User, Project, WeekStartDay, UserRoleType, getUserRoleType, isAdminUser, canManageIssues } from "@/types";
import { AVATAR_COLOR_VALUES } from "@/lib/avatarColors";
import { createApiError, getSafeErrorMessage } from "@/lib/clientError";
import { getUserInitials } from "@/lib/userUtils";
import InviteResultBanner, { InviteResultInfo } from "./user-manage/InviteResultBanner";
import UserCreateForm from "./user-manage/UserCreateForm";
import UserEditForm from "./user-manage/UserEditForm";
import UserListSection from "./user-manage/UserListSection";

export { getUserInitials };

interface UserManageModalProps {
  isOpen: boolean;
  initialUserId?: number | null;
  users: User[];
  currentUser: User | null;
  onSelectCurrentUser: (userId: number) => void;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onOpenPasswordChange?: () => void;
}

export default function UserManageModal({
  isOpen,
  initialUserId,
  users,
  currentUser,
  onClose,
  onUpdated,
  onOpenPasswordChange,
}: UserManageModalProps) {
  // 新規メンバー追加フォーム用State
  const [newLoginId, setNewLoginId] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState("メンバー");
  const [projectsList, setProjectsList] = useState<Project[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // 編集中のメンバーState
  const [editingId, setEditingId] = useState<number | null>(null);
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [editLoginId, setEditLoginId] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState("");
  const [editRoleType, setEditRoleType] = useState<UserRoleType>("member");
  const [editColor, setEditColor] = useState("");
  const [editWeekStart, setEditWeekStart] = useState<WeekStartDay>("monday");
  const [editShowHolidays, setEditShowHolidays] = useState(true);
  const [editProjectIds, setEditProjectIds] = useState<number[]>([]);

  // 招待リンク発行State
  const [inviteResult, setInviteResult] = useState<InviteResultInfo | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [isGeneratingInvite, setIsGeneratingInvite] = useState(false);

  // 招待リンク発行処理
  const handleGenerateInvite = async (userId: number, userName: string) => {
    try {
      setIsGeneratingInvite(true);
      setErrorMsg("");
      const res = await fetch("/api/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, hoursValid: 24 }),
      });
      if (!res.ok) {
        throw await createApiError(res, "招待リンクの発行に失敗しました");
      }
      const data = await res.json();
      setInviteResult({
        url: data.inviteUrl,
        userName,
        expiresAt: data.expiresAt,
      });
      // 自動でクリップボードにコピー
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(data.inviteUrl);
        setCopiedInvite(true);
        setTimeout(() => setCopiedInvite(false), 3000);
      }
    } catch (err: unknown) {
      setErrorMsg(getSafeErrorMessage(err, "エラーが発生しました"));
    } finally {
      setIsGeneratingInvite(false);
    }
  };

  // 招待リンクコピー処理
  const handleCopyInvite = () => {
    if (!inviteResult) return;
    navigator.clipboard.writeText(inviteResult.url);
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 3000);
  };

  const editingUser = editingId !== null ? users.find((u) => u.id === editingId) : null;

  // メンバー一覧の検索・インクリメンタル絞り込み
  const filteredUsers = React.useMemo(() => {
    if (!memberSearchQuery.trim()) return users;
    const q = memberSearchQuery.toLowerCase().trim();
    return users.filter((u) => {
      const matchName = u.name.toLowerCase().includes(q);
      const matchLogin = u.login_id ? u.login_id.toLowerCase().includes(q) : false;
      const matchRole = u.role ? u.role.toLowerCase().includes(q) : false;
      const roleType = getUserRoleType(u);
      const matchRoleType =
        (roleType === "admin" && (q.includes("admin") || q.includes("管理者"))) ||
        (roleType === "pmo" && q.includes("pmo")) ||
        (roleType === "member" && (q.includes("一般") || q.includes("メンバー")));
      return matchName || matchLogin || matchRole || matchRoleType;
    });
  }, [users, memberSearchQuery]);

  // 編集開始（Hookなので早期リターン if (!isOpen) より前に配置）
  const startEdit = React.useCallback((user: User) => {
    setEditingId(user.id);
    setEditLoginId(user.login_id || "");
    setEditPassword("");
    setEditName(user.name);
    setEditRole(user.role || "メンバー");
    setEditRoleType(getUserRoleType(user));
    setEditColor(user.color || "#4f46e5");
    setEditWeekStart(user.week_start || "monday");
    setEditShowHolidays(
      user.show_holidays !== undefined ? Boolean(user.show_holidays) : true
    );
    setEditProjectIds((user.projects || []).map((p) => p.id));
    setErrorMsg("");
  }, []);

  // initialUserId が指定されてモーダルが開いた場合は、直接そのユーザーの編集画面を開く
  useEffect(() => {
    if (isOpen) {
      if (initialUserId) {
        const target = users.find((u) => u.id === initialUserId);
        if (target) {
          startEdit(target);
        }
      } else {
        setEditingId(null);
      }
    }
  }, [isOpen, initialUserId, users, startEdit]);

  // プロジェクト一覧ロード
  useEffect(() => {
    if (isOpen) {
      fetch("/api/projects?all=1")
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data)) {
            setProjectsList(data);
          }
        })
        .catch((err) => console.error("プロジェクト一覧取得失敗:", err));
    }
  }, [isOpen]);

  const isCurrentUserAdmin = Boolean(currentUser?.is_admin);
  const canCurrentUserManageMembers = canManageIssues(currentUser);

  // システム管理者（Admin）の人数を算出（最後の1名の保護判定に使用）
  const adminCount = users.filter((u) => isAdminUser(u)).length;
  // 編集中ユーザーが最後の管理者かどうか
  const isEditingLastAdmin = Boolean(
    editingUser && isAdminUser(editingUser) && adminCount <= 1
  );

  if (!isOpen) return null;

  // 新規メンバー追加（基本情報のみで発行し、詳細設定は一覧の「編集」ボタンから行う）
  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCurrentUserManageMembers) {
      setErrorMsg("メンバーの追加には管理者（Admin）またはPMO権限が必要です");
      return;
    }
    if (!newLoginId.trim() || !newName.trim()) {
      setErrorMsg("ログインIDとメンバー名を入力してください");
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMsg("");
      const defaultRoleLabel = "メンバー";
      // テーマ色は既存メンバー数に応じてローテーション
      const autoColor = AVATAR_COLOR_VALUES[users.length % AVATAR_COLOR_VALUES.length];
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loginId: newLoginId.trim().toLowerCase(),
          password: newPassword.trim() || undefined,
          name: newName.trim(),
          role: newRole.trim() || defaultRoleLabel,
          isAdmin: false,
          roleType: "member",
          color: autoColor,
          weekStart: "monday",
          showHolidays: true,
          projectIds: projectsList.map((p) => p.id),
        }),
      });

      if (!res.ok) {
        throw await createApiError(res, "メンバーの追加に失敗しました");
      }

      setNewLoginId("");
      setNewPassword("");
      setNewName("");
      setNewRole("メンバー");
      await onUpdated();
    } catch (err: unknown) {
      setErrorMsg(getSafeErrorMessage(err, "エラーが発生しました"));
    } finally {
      setIsSubmitting(false);
    }
  };

  // 編集保存
  const handleSaveEdit = async (userId: number) => {
    if (!editName.trim() || !editLoginId.trim()) {
      setErrorMsg("ログインIDとメンバー名は必須です");
      return;
    }

    // 最後のシステム管理者（Admin）の権限解除を防止
    if (isEditingLastAdmin && editRoleType !== "admin") {
      setErrorMsg("最低1名のシステム管理者（Admin）が必要なため、管理者権限を解除できません");
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMsg("");
      const defaultRoleLabel =
        editRoleType === "admin" ? "管理者" : editRoleType === "pmo" ? "PMO" : "メンバー";
      const payload: Record<string, unknown> = {
        loginId: editLoginId.trim().toLowerCase(),
        name: editName.trim(),
        role: editRole.trim() || defaultRoleLabel,
        isAdmin: editRoleType === "admin",
        roleType: editRoleType,
        color: editColor,
        weekStart: editWeekStart,
        showHolidays: editShowHolidays,
        projectIds: editProjectIds,
      };
      if (editPassword.trim()) {
        payload.password = editPassword.trim();
      }

      const res = await fetch(`/api/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw await createApiError(res, "更新に失敗しました");
      }

      setEditingId(null);
      await onUpdated();
    } catch (err: unknown) {
      setErrorMsg(getSafeErrorMessage(err, "更新エラーが発生しました"));
    } finally {
      setIsSubmitting(false);
    }
  };

  // 一覧からプロジェクトを即座にワンクリック脱退
  const handleQuickLeaveProject = async (user: User, projectId: number, projectName: string) => {
    if (!canCurrentUserManageMembers) return;
    if (!confirm(`${user.name}さんをプロジェクト「${projectName}」から脱退させますか？`)) {
      return;
    }

    try {
      const currentIds = (user.projects || []).map((p) => p.id);
      const nextIds = currentIds.filter((id: number) => id !== projectId);

      const res = await fetch(`/api/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectIds: nextIds,
        }),
      });

      if (!res.ok) {
        throw await createApiError(res, "脱退処理に失敗しました");
      }

      await onUpdated();
    } catch (err: unknown) {
      alert(getSafeErrorMessage(err, "脱退エラーが発生しました"));
    }
  };

  // メンバー削除
  const handleDeleteUser = async (user: User) => {
    if (users.length <= 1) {
      setErrorMsg("最低1名のメンバーが必要なため削除できません");
      return;
    }
    // 最後のシステム管理者（Admin）の削除を防止
    if (isAdminUser(user) && adminCount <= 1) {
      setErrorMsg("最後のシステム管理者（Admin）は削除できません");
      return;
    }
    if (
      !confirm(
        `メンバー「${user.name} (ID: ${user.login_id})」を削除しますか？\n（担当している課題は「未割当」になります）`
      )
    ) {
      return;
    }

    try {
      setErrorMsg("");
      const res = await fetch(`/api/users/${user.id}`, { method: "DELETE" });
      if (!res.ok) {
        throw await createApiError(res, "削除に失敗しました");
      }
      setEditingId(null);
      await onUpdated();
    } catch (err: unknown) {
      setErrorMsg(getSafeErrorMessage(err, "削除エラーが発生しました"));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/50 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-[var(--min-surface)] text-[var(--min-text)] sm:rounded-lg shadow-xl border border-[var(--min-border)] w-full max-w-2xl overflow-hidden flex flex-col h-full sm:h-auto sm:max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* モーダルヘッダー（フラット見出し） */}
        <div className="px-6 py-4 border-b border-[var(--min-border)] flex items-center justify-between shrink-0">
          <h3 className="font-semibold text-base text-[var(--min-text)]">
            チームメンバー・アカウント管理
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="p-1 rounded text-[var(--min-text-muted)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface-hover)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* コンテンツ領域 */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg font-medium">
              {errorMsg}
            </div>
          )}

          {/* 招待リンク発行成功バナー */}
          {inviteResult && (
            <InviteResultBanner
              inviteResult={inviteResult}
              copiedInvite={copiedInvite}
              onCopy={handleCopyInvite}
              onClose={() => setInviteResult(null)}
            />
          )}

          {/* 編集モード時は編集専用ビューを表示（他メンバーやログイン中カードを隠し、誰を編集しているかを明確化） */}
          {editingId !== null && editingUser ? (
            <UserEditForm
              editingUser={editingUser}
              currentUser={currentUser}
              usersCount={users.length}
              adminCount={adminCount}
              projectsList={projectsList}
              isCurrentUserAdmin={isCurrentUserAdmin}
              isEditingLastAdmin={isEditingLastAdmin}
              isSubmitting={isSubmitting}
              isGeneratingInvite={isGeneratingInvite}
              editLoginId={editLoginId}
              editPassword={editPassword}
              editName={editName}
              editRole={editRole}
              editRoleType={editRoleType}
              editColor={editColor}
              editWeekStart={editWeekStart}
              editShowHolidays={editShowHolidays}
              editProjectIds={editProjectIds}
              onChangeLoginId={setEditLoginId}
              onChangePassword={setEditPassword}
              onChangeName={setEditName}
              onChangeRole={setEditRole}
              onChangeRoleType={setEditRoleType}
              onChangeColor={setEditColor}
              onChangeWeekStart={setEditWeekStart}
              onChangeShowHolidays={setEditShowHolidays}
              onChangeProjectIds={setEditProjectIds}
              onBack={() => setEditingId(null)}
              onSave={handleSaveEdit}
              onDelete={handleDeleteUser}
              onGenerateInvite={handleGenerateInvite}
              onError={setErrorMsg}
            />
          ) : (
            <>
              <UserCreateForm
                currentUser={currentUser}
                isCurrentUserAdmin={isCurrentUserAdmin}
                canCurrentUserManageMembers={canCurrentUserManageMembers}
                isSubmitting={isSubmitting}
                newLoginId={newLoginId}
                newPassword={newPassword}
                newName={newName}
                newRole={newRole}
                onChangeLoginId={setNewLoginId}
                onChangePassword={setNewPassword}
                onChangeName={setNewName}
                onChangeRole={setNewRole}
                onSubmit={handleAddUser}
              />

              <UserListSection
                users={users}
                filteredUsers={filteredUsers}
                currentUser={currentUser}
                projectsList={projectsList}
                adminCount={adminCount}
                memberSearchQuery={memberSearchQuery}
                isCurrentUserAdmin={isCurrentUserAdmin}
                canCurrentUserManageMembers={canCurrentUserManageMembers}
                isGeneratingInvite={isGeneratingInvite}
                onChangeSearchQuery={setMemberSearchQuery}
                onStartEdit={startEdit}
                onDeleteUser={handleDeleteUser}
                onGenerateInvite={handleGenerateInvite}
                onQuickLeaveProject={handleQuickLeaveProject}
                onOpenPasswordChange={onOpenPasswordChange}
                onError={setErrorMsg}
              />
            </>
          )}
        </div>

        {/* フッター */}
        <div className="px-6 py-3 bg-gray-50 border-t border-gray-200 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-white border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-100 transition-colors"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
