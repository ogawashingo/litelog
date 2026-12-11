// データバックアップ・インポートAPI（管理者専用・パスワード保護対応）
import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  createSessionToken,
  getSessionCookieOptions,
  getSessionUser,
  hashPassword,
} from "@/lib/auth";
import { isSafeStoredAttachmentName } from "@/lib/attachmentPolicy";
import { isValidTotpSecret } from "@/lib/totp";
import {
  VALID_ISSUE_TYPES,
  VALID_PRIORITIES,
  VALID_RESOLUTIONS,
  VALID_STATUSES,
  validateHexColor,
} from "@/lib/validation";
import { createRequestLogger, logger } from "@/lib/logger";
import { isArchivedProject } from "@/types";

const PUBLIC_SETTING_KEYS = new Set([
  "timezone",
  "datetimeFormat",
  "hour12",
  "activityTimeStyle",
  "timeOffsetMinutes",
  "theme",
  "weekStart",
  "showHolidays",
  "announcementEnabled",
  "announcementMessage",
  "announcementType",
  "announcementUpdatedAt",
]);

// 全データのエクスポート（Admin管理者のみ・パスワードや内部シークレットは除外）
export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }
    if (sessionUser.is_admin !== 1) {
      return apiError({ status: 403, detail: "データのバックアップ（エクスポート）は管理者（Admin権限）のみ実行できます" });
    }

    const db = getDb();
    // セキュリティ保護のため password カラムはエクスポートに含めない
    const users = db
      .prepare("SELECT id, login_id, name, role, is_admin, role_type, color, week_start, show_holidays, created_at FROM users")
      .all();
    const projects = db.prepare("SELECT * FROM projects").all();
    const issues = db.prepare("SELECT * FROM issues").all();
    const issueHistories = db.prepare("SELECT * FROM issue_histories").all();
    const comments = db.prepare("SELECT * FROM comments").all();
    const commentHistories = db.prepare("SELECT * FROM comment_histories").all();
    const commentReactions = db.prepare("SELECT * FROM comment_reactions").all();
    const activities = db.prepare("SELECT * FROM activities").all();
    const attachments = db.prepare("SELECT * FROM attachments").all();
    const projectMembers = db.prepare("SELECT * FROM project_members").all();
    const issueLinks = db.prepare("SELECT * FROM issue_links").all();
    const issueWatches = db.prepare("SELECT * FROM issue_watches").all();
    const issuePins = db.prepare("SELECT * FROM issue_pins").all();
    const issueTemplates = db.prepare("SELECT * FROM issue_templates").all();
    const notifications = db.prepare("SELECT * FROM notifications").all();
    const settings = db
      .prepare("SELECT key, value, updated_at FROM settings WHERE key NOT IN ('session_secret', 'schema_migration_version')")
      .all();

    const backupData = {
      version: 8,
      exportedAt: new Date().toISOString(),
      users,
      projects,
      issues,
      issueHistories,
      comments,
      commentHistories,
      commentReactions,
      activities,
      attachments,
      projectMembers,
      issueLinks,
      issueWatches,
      issuePins,
      issueTemplates,
      notifications,
      settings,
    };

    logger.info("管理者がバックアップをエクスポートしました", {
      event: "admin.backup_exported",
      path: "/api/backup",
      method: "GET",
      userId: sessionUser.id,
      projectCount: projects.length,
      issueCount: issues.length,
    });
    return NextResponse.json(backupData);
  } catch (error) {
    logger.error("エクスポートエラー", { path: "/api/backup", method: "GET" }, error);
    return apiError({ status: 500, detail: "データのエクスポートに失敗しました" });
  }
}

// バックアップデータのインポート（Admin管理者のみ実行可能）
export async function POST(request: Request) {
  const reqLog = createRequestLogger(request);
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }
    if (sessionUser.is_admin !== 1) {
      return apiError({ status: 403, detail: "データの復元（インポート）は管理者（Admin権限）のみ実行できます" });
    }

    const db = getDb();
    const body = await request.json();
    const {
      users,
      projects,
      issues,
      issueHistories,
      comments,
      commentHistories,
      commentReactions,
      activities,
      attachments,
      projectMembers,
      issueLinks,
      issueWatches,
      issuePins,
      issueTemplates,
      notifications,
      settings,
    } = body;

    if (!Array.isArray(projects) || !Array.isArray(issues)) {
      return apiError({ status: 400, detail: "有効なバックアップデータ形式ではありません" });
    }

    // 既存ユーザーのパスワードハッシュおよび2FA設定を退避（バックアップJSONには秘密情報が含まれないため復元時に引き継ぐ）
    interface ExistingAuthData {
      password: string;
      totp_secret: string | null;
      totp_enabled: number;
      totp_last_used_step: number | null;
    }
    const existingAuthById = new Map<number, ExistingAuthData>();
    const existingAuthByLoginId = new Map<string, ExistingAuthData>();
    const existingUsers = db
      .prepare(
        "SELECT id, login_id, password, totp_secret, COALESCE(totp_enabled, 0) AS totp_enabled, totp_last_used_step FROM users"
      )
      .all() as {
      id: number;
      login_id: string;
      password: string;
      totp_secret: string | null;
      totp_enabled: number;
      totp_last_used_step: number | null;
    }[];
    for (const eu of existingUsers) {
      if (eu.password) {
        const authInfo: ExistingAuthData = {
          password: eu.password,
          totp_secret: eu.totp_secret || null,
          totp_enabled: eu.totp_enabled ? 1 : 0,
          totp_last_used_step: eu.totp_last_used_step ?? null,
        };
        existingAuthById.set(eu.id, authInfo);
        if (eu.login_id) {
          existingAuthByLoginId.set(eu.login_id.toLowerCase(), authInfo);
        }
      }
    }

    // トランザクション内で実行
    db.exec("BEGIN TRANSACTION;");
    try {
      // 既存データをクリア
      db.exec("DELETE FROM notifications;");
      db.exec("DELETE FROM issue_watches;");
      db.exec("DELETE FROM issue_links;");
      db.exec("DELETE FROM issue_pins;");
      db.exec("DELETE FROM issue_templates;");
      db.exec("DELETE FROM attachments;");
      db.exec("DELETE FROM activities;");
      db.exec("DELETE FROM comment_reactions;");
      db.exec("DELETE FROM comment_histories;");
      db.exec("DELETE FROM comments;");
      db.exec("DELETE FROM issue_histories;");
      db.exec("DELETE FROM issues;");
      db.exec("DELETE FROM projects;");

      if (Array.isArray(users) && users.length > 0) {
        db.exec("DELETE FROM users;");
        const insertUser = db.prepare(`
          INSERT INTO users (id, login_id, password, name, role, is_admin, role_type, color, week_start, show_holidays, totp_secret, totp_enabled, totp_last_used_step, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        let restoredAdminCount = 0;

        for (const u of users) {
          const isAdminVal =
            u.is_admin !== undefined
              ? u.is_admin
                ? 1
                : 0
              : String(u.name || "").startsWith("山田")
              ? 1
              : 0;
          if (isAdminVal === 1) {
            restoredAdminCount++;
          }
          const roleTypeVal =
            isAdminVal === 1
              ? "admin"
              : u.role_type === "pmo"
              ? "pmo"
              : "member";
          const fallbackLoginId = String(u.name || "").startsWith("山田")
            ? "yamada"
            : String(u.name || "").startsWith("佐藤")
            ? "sato"
            : String(u.name || "").startsWith("鈴木")
            ? "suzuki"
            : `user${u.id}`;
          const loginIdStr = String(u.login_id || fallbackLoginId).trim().toLowerCase();

          const matchedAuth =
            existingAuthById.get(Number(u.id)) ||
            existingAuthByLoginId.get(loginIdStr);

          // 既存ユーザーが存在する場合は退避した既存パスワードハッシュを最優先で保持（細工されたバックアップJSONによる管理者パスワード無断上書きを防止）
          const rawOrExistingPw =
            matchedAuth?.password ||
            (u.password && String(u.password).trim()) ||
            crypto.randomBytes(16).toString("base64url");
          const hashedPw = hashPassword(rawOrExistingPw);

          // 2FA設定の引き継ぎ（既存DBで有効な2FA設定があれば最優先で維持し、インポートJSONによる2FA無効化・秘密鍵差し替えを防止）
          let totpSecret: string | null = null;
          let totpEnabled = 0;
          let totpLastStep: number | null = null;
          if (matchedAuth && matchedAuth.totp_enabled === 1 && matchedAuth.totp_secret) {
            totpSecret = matchedAuth.totp_secret;
            totpEnabled = 1;
            totpLastStep = matchedAuth.totp_last_used_step;
          } else if (!matchedAuth && u.totp_secret && isValidTotpSecret(u.totp_secret)) {
            totpSecret = String(u.totp_secret).trim();
            totpEnabled = u.totp_enabled ? 1 : 0;
          }

          const rawUserColor = u.color ? String(u.color).trim() : "#4f46e5";
          const safeUserColor = validateHexColor(rawUserColor) === null ? rawUserColor : "#4f46e5";

          insertUser.run(
            u.id,
            loginIdStr,
            hashedPw,
            String(u.name || loginIdStr).slice(0, 100),
            String(u.role || (isAdminVal ? "管理者" : roleTypeVal === "pmo" ? "PMO" : "メンバー")).slice(0, 50),
            isAdminVal,
            roleTypeVal,
            safeUserColor,
            u.week_start === "sunday" ? "sunday" : "monday",
            u.show_holidays === 0 || u.show_holidays === false ? 0 : 1,
            totpSecret,
            totpEnabled,
            totpLastStep,
            u.created_at || new Date().toISOString()
          );
        }

        // バックアップデータ内に管理者が0名だった場合、管理者不在ロックアウトを防ぐため実行者または先頭ユーザーをAdminに昇格
        if (restoredAdminCount === 0) {
          const fallbackAdmin = db
            .prepare("SELECT id FROM users WHERE id = ? OR LOWER(login_id) = LOWER(?) LIMIT 1")
            .get(sessionUser.id, sessionUser.login_id) as { id: number } | undefined;
          const targetAdminId =
            fallbackAdmin?.id ||
            (db.prepare("SELECT id FROM users ORDER BY id ASC LIMIT 1").get() as { id: number } | undefined)?.id;
          if (targetAdminId) {
            db.prepare("UPDATE users SET is_admin = 1, role_type = 'admin' WHERE id = ?").run(targetAdminId);
          }
        }
      }

      // 現在の有効なユーザーID集合を取得（旧バックアップ等の整合性保証）
      const validUserIds = new Set(
        (db.prepare("SELECT id FROM users").all() as { id: number }[]).map((u) => u.id)
      );

      // プロジェクトデータの復元（アーカイブ状態 is_archived も保持・カラーコード検証付き）
      const insertProj = db.prepare(`
        INSERT INTO projects (id, key, name, color, is_archived, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const validProjectIds = new Set<number>();
      for (const p of projects) {
        const isArchivedVal =
          p.is_archived !== undefined
            ? p.is_archived
              ? 1
              : 0
            : isArchivedProject(p)
            ? 1
            : 0;
        const rawProjColor = p.color ? String(p.color).trim() : "#4f46e5";
        const safeProjColor = validateHexColor(rawProjColor) === null ? rawProjColor : "#4f46e5";
        insertProj.run(
          p.id,
          String(p.key || `PRJ${p.id}`).trim().toUpperCase().slice(0, 15),
          String(p.name || "プロジェクト").slice(0, 100),
          safeProjColor,
          isArchivedVal,
          p.created_at || new Date().toISOString()
        );
        validProjectIds.add(Number(p.id));
      }

      // 課題データの復元（完了理由 resolution も保持・列挙値および所属プロジェクト整合性検証付き）
      const insertIssue = db.prepare(`
        INSERT INTO issues (id, project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority, resolution, start_date, due_date, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const issueProjectMap = new Map<number, number>();
      const issueStatusMap = new Map<number, string>();
      for (const i of issues) {
        const projIdNum = Number(i.project_id);
        if (!validProjectIds.has(projIdNum)) {
          continue;
        }
        const assigneeId = i.assignee_id && validUserIds.has(i.assignee_id) ? i.assignee_id : null;
        const createdBy = i.created_by && validUserIds.has(i.created_by) ? i.created_by : null;
        const statusVal = VALID_STATUSES.has(String(i.status)) ? String(i.status) : "open";
        const typeVal = VALID_ISSUE_TYPES.has(String(i.issue_type)) ? String(i.issue_type) : "task";
        const priorityVal = VALID_PRIORITIES.has(String(i.priority)) ? String(i.priority) : "medium";
        const resolutionVal =
          statusVal === "closed" && i.resolution && VALID_RESOLUTIONS.has(String(i.resolution))
            ? String(i.resolution)
            : null;
        insertIssue.run(
          i.id,
          projIdNum,
          assigneeId,
          createdBy,
          i.issue_key,
          i.issue_number,
          i.title,
          i.description || "",
          typeVal,
          statusVal,
          priorityVal,
          resolutionVal,
          i.start_date || null,
          i.due_date || null,
          i.created_at || new Date().toISOString(),
          i.updated_at || new Date().toISOString()
        );
        issueProjectMap.set(Number(i.id), projIdNum);
        issueStatusMap.set(Number(i.id), statusVal);
      }

      // 親子課題（parent_id）の関連性を復元（同一プロジェクト・実在確認・自己参照および循環参照チェック付き）
      const updateParent = db.prepare("UPDATE issues SET parent_id = ? WHERE id = ?");
      const restoredParentMap = new Map<number, number>();
      for (const i of issues) {
        if (!i.parent_id) continue;
        const childId = Number(i.id);
        const parentId = Number(i.parent_id);
        if (
          !childId ||
          !parentId ||
          childId === parentId ||
          !issueProjectMap.has(childId) ||
          !issueProjectMap.has(parentId) ||
          issueProjectMap.get(childId) !== issueProjectMap.get(parentId)
        ) {
          continue;
        }
        // 循環参照（A -> B -> A）にならないか検証
        let cursor: number | undefined = parentId;
        let hasCycle = false;
        const visited = new Set<number>([childId]);
        while (cursor !== undefined) {
          if (visited.has(cursor)) {
            hasCycle = true;
            break;
          }
          visited.add(cursor);
          cursor = restoredParentMap.get(cursor);
        }
        if (!hasCycle) {
          updateParent.run(parentId, childId);
          restoredParentMap.set(childId, parentId);
        }
      }

      if (Array.isArray(issueHistories)) {
        const insertIssueHist = db.prepare(`
          INSERT INTO issue_histories (id, issue_id, user_id, field_name, old_value, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `);
        for (const ih of issueHistories) {
          const userId = ih.user_id && validUserIds.has(ih.user_id) ? ih.user_id : null;
          insertIssueHist.run(
            ih.id,
            ih.issue_id,
            userId,
            ih.field_name,
            ih.old_value !== undefined ? ih.old_value : null,
            ih.created_at || new Date().toISOString()
          );
        }
      }

      if (Array.isArray(comments)) {
        const insertComment = db.prepare(`
          INSERT INTO comments (id, issue_id, user_id, content, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `);
        for (const c of comments) {
          const userId = c.user_id && validUserIds.has(c.user_id) ? c.user_id : null;
          insertComment.run(
            c.id,
            c.issue_id,
            userId,
            c.content,
            c.created_at || new Date().toISOString(),
            c.updated_at || null
          );
        }
      }

      if (Array.isArray(commentHistories)) {
        const insertHistory = db.prepare(`
          INSERT INTO comment_histories (id, comment_id, user_id, content, created_at)
          VALUES (?, ?, ?, ?, ?)
        `);
        for (const h of commentHistories) {
          const userId = h.user_id && validUserIds.has(h.user_id) ? h.user_id : null;
          insertHistory.run(
            h.id,
            h.comment_id,
            userId,
            h.content,
            h.created_at || new Date().toISOString()
          );
        }
      }

      const validCommentIds = new Set(
        (db.prepare("SELECT id FROM comments").all() as { id: number }[]).map((c) => c.id)
      );

      if (Array.isArray(commentReactions)) {
        const insertReaction = db.prepare(`
          INSERT OR IGNORE INTO comment_reactions (id, comment_id, user_id, stamp, created_at)
          VALUES (?, ?, ?, ?, ?)
        `);
        for (const r of commentReactions) {
          const userId = r.user_id && validUserIds.has(r.user_id) ? r.user_id : null;
          const commentId = r.comment_id && validCommentIds.has(r.comment_id) ? r.comment_id : null;
          if (userId && commentId && r.stamp) {
            insertReaction.run(
              r.id,
              commentId,
              userId,
              String(r.stamp),
              r.created_at || new Date().toISOString()
            );
          }
        }
      }

      if (Array.isArray(activities)) {
        const insertAct = db.prepare(`
          INSERT INTO activities (id, issue_id, comment_id, user_id, action_type, content, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        for (const a of activities) {
          const userId = a.user_id && validUserIds.has(a.user_id) ? a.user_id : null;
          const commentId = a.comment_id && validCommentIds.has(a.comment_id) ? a.comment_id : null;
          insertAct.run(
            a.id,
            a.issue_id || null,
            commentId,
            userId,
            a.action_type,
            a.content,
            a.created_at || new Date().toISOString()
          );
        }
      }

      if (Array.isArray(attachments)) {
        const insertAtt = db.prepare(`
          INSERT INTO attachments (id, issue_id, comment_id, user_id, file_name, stored_name, file_size, mime_type, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const att of attachments) {
          // パストラバーサルを含む不正な stored_name はインポートを拒否（任意ファイル読み取り・削除攻撃を防止）
          if (!att || !isSafeStoredAttachmentName(att.stored_name)) {
            continue;
          }
          const userId = att.user_id && validUserIds.has(att.user_id) ? att.user_id : null;
          insertAtt.run(
            att.id,
            att.issue_id || null,
            att.comment_id || null,
            userId,
            String(att.file_name || att.stored_name).slice(0, 255),
            String(att.stored_name).trim(),
            Math.max(0, Number(att.file_size) || 0),
            att.mime_type || "application/octet-stream",
            att.created_at || new Date().toISOString()
          );
        }
      }

      // プロジェクト参加メンバーの復元（ピン留め・視界ミュート設定も含めて復元）
      if (Array.isArray(projectMembers) && projectMembers.length > 0) {
        const insertPm = db.prepare(`
          INSERT OR IGNORE INTO project_members (project_id, user_id, is_pinned, pinned_at, is_muted, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `);
        for (const pm of projectMembers) {
          if (validUserIds.has(pm.user_id)) {
            insertPm.run(
              pm.project_id,
              pm.user_id,
              pm.is_pinned ? 1 : 0,
              pm.pinned_at || null,
              pm.is_muted ? 1 : 0,
              pm.created_at || new Date().toISOString()
            );
          }
        }
      } else {
        // 旧バックアップ復元時の自動初期メンバーシップ生成（Adminのみ全プロジェクト所属）
        db.exec(`
          INSERT OR IGNORE INTO project_members (project_id, user_id)
          SELECT p.id, u.id FROM projects p CROSS JOIN users u WHERE u.is_admin = 1 OR u.role_type = 'admin';
          INSERT OR IGNORE INTO project_members (project_id, user_id)
          SELECT DISTINCT i.project_id, i.assignee_id FROM issues i WHERE i.assignee_id IS NOT NULL;
        `);
      }

      // 関連課題リンクの復元（実在する異なる課題同士のみ・無向リンクは小さいID→大きいIDへ正規化）
      if (Array.isArray(issueLinks)) {
        const insertLink = db.prepare(`
          INSERT OR IGNORE INTO issue_links (source_issue_id, target_issue_id, link_type, created_by, created_at)
          VALUES (?, ?, ?, ?, ?)
        `);
        for (const il of issueLinks) {
          if (!il) continue;
          const srcRaw = Number(il.source_issue_id);
          const tgtRaw = Number(il.target_issue_id);
          if (!srcRaw || !tgtRaw || srcRaw === tgtRaw) continue;
          if (!issueProjectMap.has(srcRaw) || !issueProjectMap.has(tgtRaw)) continue;
          const linkType = il.link_type === "related" ? "related" : "related";
          const [normSrc, normTgt] = srcRaw < tgtRaw ? [srcRaw, tgtRaw] : [tgtRaw, srcRaw];
          const createdBy = il.created_by && validUserIds.has(Number(il.created_by)) ? Number(il.created_by) : null;
          insertLink.run(
            normSrc,
            normTgt,
            linkType,
            createdBy,
            il.created_at || new Date().toISOString()
          );
        }
      }

      // 課題ウォッチ（購読・個人メモ・未読状態）の復元
      if (Array.isArray(issueWatches)) {
        const insertWatch = db.prepare(`
          INSERT OR IGNORE INTO issue_watches (issue_id, user_id, note, is_read, last_activity_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        for (const iw of issueWatches) {
          if (!iw) continue;
          const iid = Number(iw.issue_id);
          const uid = Number(iw.user_id);
          if (!issueProjectMap.has(iid) || !validUserIds.has(uid)) continue;
          const nowIso = new Date().toISOString();
          insertWatch.run(
            iid,
            uid,
            typeof iw.note === "string" ? iw.note.slice(0, 500) : "",
            iw.is_read === 0 || iw.is_read === false ? 0 : 1,
            iw.last_activity_at || iw.created_at || nowIso,
            iw.created_at || nowIso,
            iw.updated_at || iw.created_at || nowIso
          );
        }
      }

      // 課題の個人別ピン留めの復元（未完了課題のみ対象）
      if (Array.isArray(issuePins)) {
        const insertPin = db.prepare(`
          INSERT OR IGNORE INTO issue_pins (issue_id, user_id, pinned_at)
          VALUES (?, ?, ?)
        `);
        for (const ip of issuePins) {
          if (!ip) continue;
          const iid = Number(ip.issue_id);
          const uid = Number(ip.user_id);
          if (!issueProjectMap.has(iid) || !validUserIds.has(uid)) continue;
          if (issueStatusMap.get(iid) === "closed") continue;
          insertPin.run(iid, uid, ip.pinned_at || new Date().toISOString());
        }
      }

      // プロジェクト別課題テンプレートの復元
      if (Array.isArray(issueTemplates)) {
        const insertTpl = db.prepare(`
          INSERT INTO issue_templates (id, project_id, name, description, content, sort_order, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const tpl of issueTemplates) {
          if (!tpl) continue;
          const pid = Number(tpl.project_id);
          if (!validProjectIds.has(pid)) continue;
          const name = typeof tpl.name === "string" ? tpl.name.trim().slice(0, 100) : "";
          const content = typeof tpl.content === "string" ? tpl.content : "";
          if (!name || !content) continue;
          const nowIso = new Date().toISOString();
          insertTpl.run(
            tpl.id ?? null,
            pid,
            name,
            typeof tpl.description === "string" ? tpl.description.slice(0, 300) : null,
            content,
            Number.isFinite(Number(tpl.sort_order)) ? Number(tpl.sort_order) : 0,
            tpl.created_at || nowIso,
            tpl.updated_at || tpl.created_at || nowIso
          );
        }
      }

      // ベル通知（メンション・アサイン・コメント通知の既読/未読履歴）の復元
      if (Array.isArray(notifications)) {
        const insertNotif = db.prepare(`
          INSERT INTO notifications (id, user_id, sender_id, issue_id, comment_id, type, content, is_read, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const n of notifications) {
          if (!n) continue;
          const uid = Number(n.user_id);
          const iid = Number(n.issue_id);
          if (!validUserIds.has(uid) || !issueProjectMap.has(iid)) continue;
          const senderId = n.sender_id && validUserIds.has(Number(n.sender_id)) ? Number(n.sender_id) : null;
          const commentId = n.comment_id && validCommentIds.has(Number(n.comment_id)) ? Number(n.comment_id) : null;
          const notifType = typeof n.type === "string" && n.type.trim() ? n.type.trim().slice(0, 50) : "mention";
          const content = typeof n.content === "string" ? n.content.slice(0, 1000) : "";
          insertNotif.run(
            n.id ?? null,
            uid,
            senderId,
            iid,
            commentId,
            notifType,
            content,
            n.is_read ? 1 : 0,
            n.created_at || new Date().toISOString()
          );
        }
      }

      if (Array.isArray(settings)) {
        const upsertSetting = db.prepare(`
          INSERT INTO settings (key, value, updated_at)
          VALUES (?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            updated_at = CURRENT_TIMESTAMP
        `);
        for (const s of settings) {
          if (
            s &&
            typeof s.key === "string" &&
            PUBLIC_SETTING_KEYS.has(s.key) &&
            s.value !== undefined
          ) {
            upsertSetting.run(s.key, String(s.value));
          }
        }
      }

      db.exec("COMMIT;");

      // 復元後のユーザー情報に合わせて実行中の管理者のセッションCookieを再発行
      const currentAdminAfterRestore = db
        .prepare("SELECT id FROM users WHERE id = ? OR LOWER(login_id) = LOWER(?) LIMIT 1")
        .get(sessionUser.id, sessionUser.login_id) as { id: number } | undefined;
      if (currentAdminAfterRestore) {
        const cookieStore = await cookies();
        cookieStore.set(
          SESSION_COOKIE_NAME,
          createSessionToken(currentAdminAfterRestore.id),
          getSessionCookieOptions()
        );
      }

      reqLog.info("管理者がバックアップデータをインポートしました", {
        event: "admin.backup_imported",
        userId: sessionUser.id,
      });
      return NextResponse.json({ success: true, message: "データのインポートが完了しました" });
    } catch (txError) {
      db.exec("ROLLBACK;");
      throw txError;
    }
  } catch (error) {
    reqLog.error("インポートエラー", { event: "admin.backup_import_error" }, error);
    return apiError({ status: 500, detail: "データのインポートに失敗しました", request });
  }
}
