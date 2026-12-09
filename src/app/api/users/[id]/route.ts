// ユーザー（チームメンバー）更新・削除API
import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { cookies } from "next/headers";
import {
  getDb,
  getUserAccessibleProjectIds,
  setUserProjects,
  deleteAttachmentFilesOnDisk,
} from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  createSessionToken,
  getSessionCookieOptions,
  getSessionUser,
  hashPassword,
  verifyPassword,
} from "@/lib/auth";
import {
  checkRateLimit,
  formatRetryAfterJa,
  getClientIp,
  recordAuthFailure,
  resetAuthRateLimit,
} from "@/lib/rateLimit";
import {
  MAX_LENGTHS,
  MIN_LENGTHS,
  validateHexColor,
  validateLoginId,
  validateMaxLength,
  validatePassword,
} from "@/lib/validation";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// メンバー情報の更新（Admin管理者は全メンバー編集可、一般ユーザーは自身の表示名・色・本人照合付きパスワードのみ変更可）
export async function PATCH(request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }

    const { id } = await params;
    const targetId = Number(id);
    if (!targetId || isNaN(targetId)) {
      return apiError({ status: 400, detail: "無効なメンバーIDです" });
    }

    const isAdmin = sessionUser.is_admin === 1;
    const isPmo = sessionUser.role_type === "pmo";
    const canManageMember = isAdmin || isPmo;
    const isSelf = sessionUser.id === targetId;

    if (!canManageMember && !isSelf) {
      return apiError({ status: 403, detail: "他のメンバーのアカウント情報は変更できません" });
    }

    const db = getDb();
    const body = await request.json();

    const targetUser = db.prepare("SELECT * FROM users WHERE id = ?").get(targetId) as {
      id: number;
      login_id: string;
      name: string;
      password: string;
      is_admin: number;
      role_type?: string;
    } | undefined;
    if (!targetUser) {
      return apiError({ status: 404, detail: "対象のメンバーが見つかりません" });
    }

    // PMOの権限境界制御（Adminアカウントの編集・Admin付与・他メンバーのパスワード/ログインID強制変更によるアカウント乗っ取りを遮断）
    if (isPmo && !isAdmin) {
      if (targetUser.is_admin === 1 || targetUser.role_type === "admin") {
        return apiError({ status: 403, detail: "システム管理者（Admin）のアカウント情報は変更できません" });
      }
      if (body.isAdmin === true || body.isAdmin === 1 || body.roleType === "admin") {
        return apiError({ status: 403, detail: "システム管理者（Admin）権限の付与はAdminのみ実行できます" });
      }
      if (!isSelf && body.password !== undefined && String(body.password).trim() !== "") {
        return apiError({ status: 403, detail: "他のメンバーのパスワード強制変更はシステム管理者（Admin）のみ実行できます" });
      }
      if (
        !isSelf &&
        body.loginId !== undefined &&
        String(body.loginId).trim().toLowerCase() !== String(targetUser.login_id || "").toLowerCase()
      ) {
        return apiError({ status: 403, detail: "他のメンバーのログインID変更はシステム管理者（Admin）のみ実行できます" });
      }
      if (!isSelf && targetUser.role_type === "pmo" && body.roleType !== undefined && body.roleType !== "pmo") {
        return apiError({ status: 403, detail: "他のPMOメンバーの権限ロール降格はシステム管理者（Admin）のみ実行できます" });
      }
    }

    // 一般ユーザーが権限(isAdmin/roleType)・ログインID・ロールを変更しようとした場合は拒否
    if (!canManageMember) {
      if (
        body.isAdmin !== undefined ||
        body.roleType !== undefined ||
        body.loginId !== undefined ||
        body.role !== undefined
      ) {
        return apiError({ status: 403, detail: "ログインID・役割・権限ロールの変更には管理者（Admin）またはPMO権限が必要です" });
      }
      // 一般ユーザーが currentPassword なしで直接 password を指定した場合も拒否
      if (body.password !== undefined && body.currentPassword === undefined) {
        return apiError({ status: 400, detail: "パスワードを変更する場合は現在のパスワードを入力してください" });
      }
    }

    // 本人によるパスワード変更（currentPassword / newPassword 指定時）は現在のパスワードをハッシュ照合（レート制限付き）
    let hashedPasswordToUpdate: string | null = null;
    if (body.currentPassword !== undefined || body.newPassword !== undefined) {
      const clientIp = getClientIp(request);
      const limitStatus = checkRateLimit(db, {
        scope: "login",
        identifier: targetUser.login_id,
        ipAddress: clientIp,
      });
      if (!limitStatus.allowed) {
        return NextResponse.json(
          {
            error: `パスワード照合の失敗回数が上限に達したため一時ロック中です。${formatRetryAfterJa(limitStatus.retryAfterSec)}後に再試行するか、管理者へロック解除をご依頼ください`,
            retryAfterSec: limitStatus.retryAfterSec,
          },
          { status: 429, headers: { "Retry-After": String(limitStatus.retryAfterSec) } }
        );
      }

      if (!body.currentPassword || !verifyPassword(String(body.currentPassword), targetUser.password)) {
        const nextLimit = recordAuthFailure(db, {
          scope: "login",
          identifier: targetUser.login_id,
          ipAddress: clientIp,
        });
        if (!nextLimit.allowed) {
          return NextResponse.json(
            {
              error: `パスワード照合の失敗が規定回数に達したため一時ロックしました。${formatRetryAfterJa(nextLimit.retryAfterSec)}後に再試行してください`,
              retryAfterSec: nextLimit.retryAfterSec,
            },
            { status: 429, headers: { "Retry-After": String(nextLimit.retryAfterSec) } }
          );
        }
        return apiError({ status: 400, detail: "現在のパスワードが正しくありません" });
      }
      resetAuthRateLimit(db, {
        scope: "login",
        identifier: targetUser.login_id,
        ipAddress: clientIp,
      });
      const nextPw = String(body.newPassword ?? body.password ?? "").trim();
      const pwErr = validatePassword(nextPw, MIN_LENGTHS.PASSWORD_DEFAULT, "新しいパスワード");
      if (pwErr) {
        return apiError({ status: 400, detail: pwErr });
      }
      if (verifyPassword(nextPw, targetUser.password)) {
        return apiError({ status: 400, detail: "新しいパスワードには現在のパスワードと異なるものを指定してください" });
      }
      hashedPasswordToUpdate = hashPassword(nextPw);
    } else if (isAdmin && body.password !== undefined && String(body.password).trim() !== "") {
      // システム管理者（Admin）によるメンバー管理画面からのパスワード変更
      const nextAdminPw = String(body.password).trim();
      const pwErr = validatePassword(nextAdminPw, MIN_LENGTHS.PASSWORD_DEFAULT, "パスワード");
      if (pwErr) {
        return apiError({ status: 400, detail: pwErr });
      }
      hashedPasswordToUpdate = hashPassword(nextAdminPw);
    } else if (body.password !== undefined && String(body.password).trim() !== "") {
      return apiError({ status: 400, detail: "パスワードを変更する場合は現在のパスワードを入力してください" });
    }

    const updates: string[] = [];
    const values: (string | number)[] = [];

    if (canManageMember && body.loginId !== undefined) {
      const cleanLoginId = String(body.loginId).trim().toLowerCase();
      if (!cleanLoginId) {
        return apiError({ status: 400, detail: "ログインIDは空にできません" });
      }
      const loginIdErr = validateLoginId(cleanLoginId);
      if (loginIdErr) {
        return apiError({ status: 400, detail: loginIdErr });
      }
      const dup = db
        .prepare("SELECT id FROM users WHERE LOWER(login_id) = LOWER(?) AND id != ?")
        .get(cleanLoginId, targetId);
      if (dup) {
        return apiError({ status: 400, detail: `ログインID「${cleanLoginId}」は既に使用されています` });
      }
      updates.push("login_id = ?");
      values.push(cleanLoginId);
    }
    if (hashedPasswordToUpdate !== null) {
      updates.push("password = ?");
      values.push(hashedPasswordToUpdate);
    }
    if (body.name !== undefined) {
      const cleanName = String(body.name).trim();
      if (!cleanName) {
        return apiError({ status: 400, detail: "メンバー名は空にできません" });
      }
      const nameLengthErr = validateMaxLength(cleanName, MAX_LENGTHS.USER_NAME, "メンバー名");
      if (nameLengthErr) {
        return apiError({ status: 400, detail: nameLengthErr });
      }
      updates.push("name = ?");
      values.push(cleanName);
    }
    if (canManageMember && body.role !== undefined) {
      const cleanRole = String(body.role).trim() || "メンバー";
      const roleLengthErr = validateMaxLength(cleanRole, MAX_LENGTHS.USER_ROLE, "役割");
      if (roleLengthErr) {
        return apiError({ status: 400, detail: roleLengthErr });
      }
      updates.push("role = ?");
      values.push(cleanRole);
    }
    if (canManageMember && (body.roleType !== undefined || body.isAdmin !== undefined)) {
      let nextRoleType: string;
      let nextAdmin: number;
      if (body.roleType !== undefined) {
        nextRoleType =
          body.roleType === "admin"
            ? "admin"
            : body.roleType === "pmo"
            ? "pmo"
            : "member";
        nextAdmin = nextRoleType === "admin" ? 1 : 0;
      } else {
        nextAdmin = body.isAdmin ? 1 : 0;
        nextRoleType = nextAdmin === 1 ? "admin" : targetUser.role_type === "pmo" ? "pmo" : "member";
      }

      const isTargetAdmin = targetUser.is_admin === 1 || targetUser.role_type === "admin";
      if (isTargetAdmin && nextAdmin === 0) {
        const adminCountRow = db
          .prepare("SELECT COUNT(*) as count FROM users WHERE is_admin = 1 OR role_type = 'admin'")
          .get() as { count: number };
        if (adminCountRow.count <= 1) {
          return apiError({ status: 400, detail: "最低1名のシステム管理者（Admin）が必要なため、管理者権限を解除できません" });
        }
      }
      updates.push("is_admin = ?");
      values.push(nextAdmin);
      updates.push("role_type = ?");
      values.push(nextRoleType);
    }
    if (body.color !== undefined) {
      const cleanColor = String(body.color).trim();
      const colorErr = validateHexColor(cleanColor);
      if (colorErr) {
        return apiError({ status: 400, detail: colorErr });
      }
      updates.push("color = ?");
      values.push(cleanColor);
    }
    const incomingWeekStart = body.weekStart ?? body.week_start;
    if (incomingWeekStart !== undefined) {
      const cleanWeekStart = incomingWeekStart === "sunday" ? "sunday" : "monday";
      updates.push("week_start = ?");
      values.push(cleanWeekStart);
    }
    const incomingShowHolidays = body.showHolidays ?? body.show_holidays;
    if (incomingShowHolidays !== undefined) {
      updates.push("show_holidays = ?");
      values.push(incomingShowHolidays === false || incomingShowHolidays === 0 ? 0 : 1);
    }

    if (updates.length > 0) {
      values.push(targetId);
      db.prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).run(...values);

      // 自身のパスワードを変更した場合、旧トークン自動失効後も自身のブラウザはログイン維持できるよう新トークンを再発行
      if (isSelf && hashedPasswordToUpdate !== null) {
        const cookieStore = await cookies();
        cookieStore.set(
          SESSION_COOKIE_NAME,
          createSessionToken(sessionUser.id),
          getSessionCookieOptions()
        );
      }
    }

    // 所属プロジェクトの更新（Adminは全プロジェクト同期可能。PMOは自身が参加しているプロジェクトの範囲内のみ変更可能）
    if (canManageMember && Array.isArray(body.projectIds)) {
      const requestedProjectIds: number[] = Array.from(
        new Set<number>(body.projectIds.map((pid: unknown) => Number(pid)))
      ).filter(Boolean);
      if (isAdmin) {
        setUserProjects(db, targetId, requestedProjectIds);
      } else {
        // PMO自身がアクセス可能なプロジェクトID一覧と、対象ユーザーの現在の所属プロジェクトを取得
        const pmoAccessibleIds = getUserAccessibleProjectIds(
          db,
          sessionUser.id,
          sessionUser.role_type,
          sessionUser.is_admin
        );
        const pmoAccessibleSet = new Set(pmoAccessibleIds || []);
        const currentTargetProjectIds = (
          db.prepare("SELECT project_id FROM project_members WHERE user_id = ?").all(targetId) as {
            project_id: number;
          }[]
        ).map((r) => Number(r.project_id));
        const currentTargetSet = new Set(currentTargetProjectIds);

        // PMOが参加していないプロジェクトへ新たに追加しようとした場合は拒否（権限昇格防止）
        const unauthorizedAddition = requestedProjectIds.find(
          (pid) => !pmoAccessibleSet.has(pid) && !currentTargetSet.has(pid)
        );
        if (unauthorizedAddition !== undefined) {
          return apiError({ status: 403, detail: "参加していないプロジェクトへメンバーを追加する権限はありません" });
        }

        // PMOから見えない既存の所属プロジェクトはそのまま保持し、PMO参加プロジェクト分のみ同期
        const preservedHiddenIds = currentTargetProjectIds.filter((pid) => !pmoAccessibleSet.has(pid));
        const allowedRequestedIds = requestedProjectIds.filter((pid) => pmoAccessibleSet.has(pid));
        setUserProjects(db, targetId, [...preservedHiddenIds, ...allowedRequestedIds]);
      }
    }

    const updated = db.prepare(`
      SELECT 
        u.id,
        u.login_id,
        u.name,
        u.role,
        u.is_admin,
        u.role_type,
        u.color,
        u.week_start,
        u.show_holidays,
        COALESCE(u.totp_enabled, 0) AS totp_enabled,
        u.created_at,
        COUNT(i.id) AS issue_count,
        SUM(CASE WHEN i.id IS NOT NULL AND i.status != 'closed' THEN 1 ELSE 0 END) AS open_issue_count
      FROM users u
      LEFT JOIN issues i ON u.id = i.assignee_id
      WHERE u.id = ?
      GROUP BY u.id
    `).get(targetId) as ({ id: number } & Record<string, unknown>) | undefined;

    if (updated) {
      const accessibleIds = getUserAccessibleProjectIds(
        db,
        sessionUser.id,
        sessionUser.role_type,
        sessionUser.is_admin
      );
      const accessibleSet = accessibleIds === null ? null : new Set(accessibleIds);
      const allProjects = db.prepare(`
        SELECT p.id, p.key, p.name, p.color, COALESCE(p.is_archived, 0) AS is_archived
        FROM project_members pm
        JOIN projects p ON pm.project_id = p.id
        WHERE pm.user_id = ?
        ORDER BY p.is_archived ASC, p.id ASC
      `).all(targetId) as { id: number }[];
      const visibleProjects =
        accessibleSet === null
          ? allProjects
          : allProjects.filter((p) => accessibleSet.has(Number(p.id)));
      updated.projects = visibleProjects;
      updated.project_count = visibleProjects.length;
    }

    return NextResponse.json(updated);
  } catch (error) {
    logger.error("メンバー更新エラー", { path: "/api/users/[id]", method: "PATCH" }, error);
    return apiError({ status: 500, detail: "メンバー情報の更新に失敗しました" });
  }
}

// メンバーの削除（Admin管理者のみ実行可能）
export async function DELETE(request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }
    if (sessionUser.is_admin !== 1) {
      return apiError({ status: 403, detail: "メンバーの削除には管理者（Admin）権限が必要です" });
    }

    const { id } = await params;
    const targetId = Number(id);
    if (!targetId || isNaN(targetId)) {
      return apiError({ status: 400, detail: "無効なメンバーIDです" });
    }
    if (targetId === sessionUser.id) {
      return apiError({ status: 400, detail: "現在ログイン中のご自身のアカウントは削除できません" });
    }
    const db = getDb();

    const totalRow = db.prepare("SELECT COUNT(*) as count FROM users").get() as { count: number };
    if (totalRow.count <= 1) {
      return apiError({ status: 400, detail: "最低1名のメンバーが必要なため削除できません" });
    }

    const target = db.prepare("SELECT * FROM users WHERE id = ?").get(targetId) as {
      id: number;
      is_admin: number;
      role_type?: string;
    } | undefined;
    if (!target) {
      return apiError({ status: 404, detail: "対象のメンバーが見つかりません" });
    }

    const isTargetAdmin = target.is_admin === 1 || target.role_type === "admin";
    if (isTargetAdmin) {
      const adminCountRow = db
        .prepare("SELECT COUNT(*) as count FROM users WHERE is_admin = 1 OR role_type = 'admin'")
        .get() as { count: number };
      if (adminCountRow.count <= 1) {
        return apiError({ status: 400, detail: "最後の管理者（Admin）は削除できません" });
      }
    }

    // 削除対象ユーザーがアップロードした未紐付け添付ファイル（孤立ファイル）をDBおよびディスクから削除
    const orphanAttachments = db
      .prepare(
        "SELECT id, stored_name FROM attachments WHERE user_id = ? AND issue_id IS NULL AND comment_id IS NULL"
      )
      .all(targetId) as { id: number; stored_name: string }[];
    if (orphanAttachments.length > 0) {
      const orphanIds = orphanAttachments.map((a) => a.id);
      db.prepare(`DELETE FROM attachments WHERE id IN (${orphanIds.map(() => "?").join(",")})`).run(
        ...orphanIds
      );
      deleteAttachmentFilesOnDisk(orphanAttachments.map((a) => a.stored_name));
    }

    db.prepare("DELETE FROM users WHERE id = ?").run(targetId);
    logger.info("管理者がメンバーを削除しました", {
      event: "admin.user_deleted",
      path: "/api/users/[id]",
      method: "DELETE",
      userId: sessionUser.id,
      targetUserId: targetId,
    });
    return NextResponse.json({ success: true, message: "メンバーを削除しました" });
  } catch (error) {
    logger.error("メンバー削除エラー", { path: "/api/users/[id]", method: "DELETE" }, error);
    return apiError({ status: 500, detail: "メンバーの削除に失敗しました" });
  }
}
