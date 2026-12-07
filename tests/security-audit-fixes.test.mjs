// セキュリティ監査で検出・確認した権限境界およびプライバシー保護の回帰テスト
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { registerTsAliasHooks } from "./registerTsAlias.mjs";

export async function runSecurityAuditFixTests() {
  registerTsAliasHooks();

  const { ensureBaseSchema } = await import("../src/lib/db-helpers/schema.ts");
  const { canUserAccessProject, getUserAccessibleProjectIds } = await import(
    "../src/lib/db-helpers/projectAccess.ts"
  );
  const { getIssueDetailRecord } = await import("../src/lib/issueDetailQueries.ts");
  const {
    toggleIssueWatch,
    getIssueWatchers,
    getIssueWatchStateForUser,
    getWatchedIssuesForUser,
  } = await import("../src/lib/issueWatches.ts");

  const db = new DatabaseSync(":memory:");
  ensureBaseSchema(db);

  try {
    // テストユーザー: Admin(1), PMO(2), 一般A(3), 一般B(4)
    const adminId = Number(
      db
        .prepare(
          "INSERT INTO users (login_id, password, name, role, is_admin, role_type, totp_enabled) VALUES ('sec_admin', 'dummy', '管理者', '管理者', 1, 'admin', 1)"
        )
        .run().lastInsertRowid
    );
    const pmoId = Number(
      db
        .prepare(
          "INSERT INTO users (login_id, password, name, role, is_admin, role_type, totp_enabled) VALUES ('sec_pmo', 'dummy', 'PMO担当', 'PMO', 0, 'pmo', 0)"
        )
        .run().lastInsertRowid
    );
    const memberAId = Number(
      db
        .prepare(
          "INSERT INTO users (login_id, password, name, role, is_admin, role_type, totp_enabled) VALUES ('sec_a', 'dummy', '一般A', 'メンバー', 0, 'member', 1)"
        )
        .run().lastInsertRowid
    );
    const memberBId = Number(
      db
        .prepare(
          "INSERT INTO users (login_id, password, name, role, is_admin, role_type, totp_enabled) VALUES ('sec_b', 'dummy', '一般B', 'メンバー', 0, 'member', 0)"
        )
        .run().lastInsertRowid
    );

    // 共有プロジェクト(P1) と 非公開個人プロジェクト(P2)
    const projSharedId = Number(
      db
        .prepare("INSERT INTO projects (key, name, color) VALUES ('SECSH', '共有PJ', '#4f46e5')")
        .run().lastInsertRowid
    );
    const projPrivateId = Number(
      db
        .prepare("INSERT INTO projects (key, name, color) VALUES ('SECPR', '非公開PJ', '#ef4444')")
        .run().lastInsertRowid
    );

    // P1: 全員参加 / P2: Admin と 一般A のみ参加（PMO・一般Bは非参加）
    const insertMember = db.prepare("INSERT INTO project_members (project_id, user_id) VALUES (?, ?)");
    for (const uid of [adminId, pmoId, memberAId, memberBId]) {
      insertMember.run(projSharedId, uid);
    }
    for (const uid of [adminId, memberAId]) {
      insertMember.run(projPrivateId, uid);
    }

    // 課題作成（P1に1件、P2に2件・すべて一般A担当）
    const sharedIssueId = Number(
      db
        .prepare(
          "INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, status) VALUES (?, ?, ?, 'SECSH-1', 1, '共有課題', 'open')"
        )
        .run(projSharedId, memberAId, memberAId).lastInsertRowid
    );
    db.prepare(
      "INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, status) VALUES (?, ?, ?, 'SECPR-1', 1, '秘匿課題1', 'open')"
    ).run(projPrivateId, memberAId, memberAId);
    db.prepare(
      "INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, status) VALUES (?, ?, ?, 'SECPR-2', 2, '秘匿課題2', 'in_progress')"
    ).run(projPrivateId, memberAId, memberAId);

    // 1. ウォッチメモの他ユーザー非公開検証
    const secretMemo = "本人限定の極秘ウォッチメモ_DO_NOT_LEAK";
    toggleIssueWatch(db, sharedIssueId, memberAId, { isWatched: true, note: secretMemo });

    const watchers = getIssueWatchers(db, sharedIssueId);
    if (watchers.length !== 1 || "note" in watchers[0] || JSON.stringify(watchers).includes(secretMemo)) {
      throw new Error(`getIssueWatchers にウォッチメモが混入しています: ${JSON.stringify(watchers)}`);
    }

    const detailForA = getIssueDetailRecord(db, String(sharedIssueId), memberAId);
    const detailForB = getIssueDetailRecord(db, String(sharedIssueId), memberBId);
    if (detailForA?.watch_note !== secretMemo) {
      throw new Error("本人の課題詳細からウォッチメモが取得できません");
    }
    if (detailForB?.watch_note !== null || detailForB?.is_watched !== 0) {
      throw new Error(`他人の課題詳細にウォッチメモが漏洩しました: ${JSON.stringify(detailForB)}`);
    }

    const watchStateForB = getIssueWatchStateForUser(db, sharedIssueId, memberBId);
    if (watchStateForB.watch_note !== null || JSON.stringify(watchStateForB).includes(secretMemo)) {
      throw new Error("他人のウォッチ状態取得にメモが漏洩しました");
    }

    const watchedListForB = getWatchedIssuesForUser(db, memberBId, [projSharedId]);
    if (watchedListForB.watches.length !== 0 || JSON.stringify(watchedListForB).includes(secretMemo)) {
      throw new Error("他人のウォッチ一覧にメモが漏洩しました");
    }

    // 2. テンプレートAPIのプロジェクト参加権限ガード検証（非参加PMOは拒否・Adminは許可）
    if (canUserAccessProject(db, pmoId, projPrivateId, "pmo", 0)) {
      throw new Error("非参加PMOが非公開プロジェクトへアクセス可能と判定されました");
    }
    if (!canUserAccessProject(db, adminId, projPrivateId, "admin", 1)) {
      throw new Error("Adminがプロジェクトへアクセス不可と判定されました");
    }
    const templatesRouteSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/projects/[id]/templates/route.ts"),
      "utf8"
    );
    const templateItemRouteSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/projects/[id]/templates/[templateId]/route.ts"),
      "utf8"
    );
    const postIdx = templatesRouteSrc.indexOf("export async function POST");
    if (postIdx === -1 || !templatesRouteSrc.slice(postIdx).includes("canUserAccessProject(")) {
      throw new Error("POST /api/projects/[id]/templates に canUserAccessProject チェックがありません");
    }
    const putIdx = templateItemRouteSrc.indexOf("export async function PUT");
    const delIdx = templateItemRouteSrc.indexOf("export async function DELETE");
    if (
      putIdx === -1 ||
      delIdx === -1 ||
      !templateItemRouteSrc.slice(putIdx, delIdx).includes("canUserAccessProject(") ||
      !templateItemRouteSrc.slice(delIdx).includes("canUserAccessProject(")
    ) {
      throw new Error("PUT/DELETE /api/projects/[id]/templates/[templateId] に canUserAccessProject チェックがありません");
    }

    // 3. ユーザー一覧APIの課題数集計フィルタおよび totp_enabled マスク検証
    const accessibleForB = getUserAccessibleProjectIds(db, memberBId, "member", 0);
    if (!accessibleForB || accessibleForB.length !== 1 || accessibleForB[0] !== projSharedId) {
      throw new Error(`一般Bの閲覧可能プロジェクト集合が不正です: ${JSON.stringify(accessibleForB)}`);
    }
    const placeholders = accessibleForB.map(() => "?").join(",");
    const rowForB = db
      .prepare(
        `
        SELECT COUNT(i.id) AS issue_count,
               SUM(CASE WHEN i.id IS NOT NULL AND i.status != 'closed' THEN 1 ELSE 0 END) AS open_issue_count
        FROM users u
        LEFT JOIN issues i ON u.id = i.assignee_id AND i.project_id IN (${placeholders})
        WHERE u.id = ?
      `
      )
      .get(...accessibleForB, memberAId);
    if (Number(rowForB.issue_count) !== 1 || Number(rowForB.open_issue_count) !== 1) {
      throw new Error(
        `非参加プロジェクトの課題数が集計に漏れています: 期待値=1, 実際=${JSON.stringify(rowForB)}`
      );
    }

    const usersRouteSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/users/route.ts"),
      "utf8"
    );
    if (
      !usersRouteSrc.includes("issueJoinFilter") ||
      !usersRouteSrc.includes("delete result.totp_enabled")
    ) {
      throw new Error("GET /api/users に課題数フィルタまたは totp_enabled マスクが実装されていません");
    }

    // 4. 添付アップロードAPIの commentId 単体指定時の issueId 補完検証
    const attachmentsRouteSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/attachments/route.ts"),
      "utf8"
    );
    if (!attachmentsRouteSrc.includes("issueId = Number(commentRow.issue_id)")) {
      throw new Error("POST /api/attachments に commentId 単体指定時の issueId 補完がありません");
    }

    console.log(
      "✓ セキュリティ監査回帰テスト（ウォッチメモ非公開・テンプレートPMO権限境界・ユーザー一覧課題数/2FAマスク・添付commentId補完）成功"
    );
  } finally {
    db.close();
  }
}
