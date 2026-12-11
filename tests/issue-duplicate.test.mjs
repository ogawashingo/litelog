// 課題複製機能（src/lib/issueDuplicate.ts）の統合検証
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
import { registerTsAliasHooks } from "./registerTsAlias.mjs";

export async function runIssueDuplicateTests(setupSchemaAndSeed) {
  registerTsAliasHooks();

    const { duplicateIssue, buildDefaultDuplicateTitle } = await import("../src/lib/issueDuplicate.ts");

    // 1. デフォルト件名生成（通常・200文字上限トリミング）検証
    const shortTitle = buildDefaultDuplicateTitle("ログイン画面の修正");
    if (shortTitle !== "[コピー] ログイン画面の修正") {
      throw new Error(`デフォルト複製件名が不正です: ${shortTitle}`);
    }
    const longTitle = buildDefaultDuplicateTitle("あ".repeat(250));
    if (longTitle.length !== 200 || !longTitle.startsWith("[コピー] ")) {
      throw new Error(`長文デフォルト複製件名の切り詰めが不正です: len=${longTitle.length}`);
    }

    // テスト用分離インメモリDB＆一時添付ディレクトリを構築
    const dupDb = new DatabaseSync(":memory:");
    setupSchemaAndSeed(dupDb, false);
    const tmpAttDir = fs.mkdtempSync(path.join(os.tmpdir(), "litelog-dup-test-"));

    try {
      const adminUser = dupDb.prepare("SELECT id, role_type, is_admin FROM users WHERE login_id = 'yamada'").get();
      const satoUser = dupDb.prepare("SELECT id, role_type, is_admin FROM users WHERE login_id = 'sato'").get();
      const suzukiUser = dupDb.prepare("SELECT id, role_type, is_admin FROM users WHERE login_id = 'suzuki'").get();

      const p1 = dupDb.prepare("SELECT id, key FROM projects WHERE key = 'MYPRJ'").get();
      // テスト用アクティブ別プロジェクト（sato のみ参加、suzuki は非参加）
      const p2Res = dupDb.prepare("INSERT INTO projects (key, name, color, is_archived) VALUES ('SUBPRJ', '別プロジェクト', '#0ea5e9', 0)").run();
      const p2Id = Number(p2Res.lastInsertRowid);
      dupDb.prepare("INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)").run(p1.id, satoUser.id);
      dupDb.prepare("INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)").run(p1.id, suzukiUser.id);
      dupDb.prepare("INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)").run(p2Id, satoUser.id);

      // アーカイブ済みプロジェクト
      const pArchRes = dupDb.prepare("INSERT INTO projects (key, name, color, is_archived) VALUES ('OLDPRJ', '旧アーカイブ案件', '#64748b', 1)").run();
      const pArchId = Number(pArchRes.lastInsertRowid);

      // 親課題・複製元課題（完了済み・添付ファイル＆子課題付き）を作成
      const grandParentRes = dupDb.prepare(`
        INSERT INTO issues (project_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority)
        VALUES (?, ?, 'MYPRJ-100', 100, '親エピック課題', '', 'task', 'open', 'medium')
      `).run(p1.id, adminUser.id);
      const grandParentId = Number(grandParentRes.lastInsertRowid);

      const srcRes = dupDb.prepare(`
        INSERT INTO issues (
          project_id, parent_id, assignee_id, created_by,
          issue_key, issue_number, title, description,
          issue_type, status, priority, resolution, start_date, due_date
        )
        VALUES (?, ?, ?, ?, 'MYPRJ-101', 101, 'リリース手順確認', '確認対象ファイル: /api/attachments/__ATT_ID__', 'bug', 'closed', 'high', 'fixed', '2026-12-01', '2026-12-10')
      `).run(p1.id, grandParentId, suzukiUser.id, adminUser.id);
      const srcIssueId = Number(srcRes.lastInsertRowid);

      // 添付ファイル実体とDBレコード作成
      const srcStoredName = "source-spec-1.txt";
      fs.writeFileSync(path.join(tmpAttDir, srcStoredName), "LitLog attachment test body", "utf8");
      const attInsert = dupDb.prepare(`
        INSERT INTO attachments (issue_id, comment_id, user_id, file_name, stored_name, file_size, mime_type)
        VALUES (?, NULL, ?, 'spec.txt', ?, 27, 'text/plain')
      `).run(srcIssueId, adminUser.id, srcStoredName);
      const srcAttId = Number(attInsert.lastInsertRowid);
      dupDb.prepare("UPDATE issues SET description = ? WHERE id = ?").run(
        `確認対象ファイル: /api/attachments/${srcAttId}`,
        srcIssueId
      );

      // 子課題2件（1件は完了済み）を作成
      dupDb.prepare(`
        INSERT INTO issues (project_id, parent_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority, resolution, start_date, due_date)
        VALUES (?, ?, ?, ?, 'MYPRJ-102', 102, '子タスクA', '子A説明', 'task', 'closed', 'low', 'fixed', '2026-12-02', '2026-12-05')
      `).run(p1.id, srcIssueId, suzukiUser.id, adminUser.id);
      dupDb.prepare(`
        INSERT INTO issues (project_id, parent_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority)
        VALUES (?, ?, ?, ?, 'MYPRJ-103', 103, '子タスクB', '子B説明', 'request', 'in_progress', 'medium')
      `).run(p1.id, srcIssueId, satoUser.id, adminUser.id);

      // 2. 同一プロジェクト複製（子課題・添付ファイル含む）
      const dupRes1 = duplicateIssue(dupDb, {
        sourceIdOrKey: "MYPRJ-101",
        actor: satoUser,
        includeAssignee: true,
        includeDates: true,
        includeParent: true,
        includeChildren: true,
        includeAttachments: true,
        attachmentsDir: tmpAttDir,
      });
      if (!dupRes1.ok) {
        throw new Error(`同一プロジェクト複製に失敗しました: ${dupRes1.error}`);
      }
      if (
        dupRes1.issue.title !== "[コピー] リリース手順確認" ||
        dupRes1.issue.status !== "open" ||
        dupRes1.issue.resolution !== null ||
        dupRes1.issue.issue_type !== "bug" ||
        dupRes1.issue.priority !== "high" ||
        dupRes1.issue.assignee_id !== suzukiUser.id ||
        dupRes1.issue.parent_id !== grandParentId ||
        dupRes1.issue.start_date !== "2026-12-01" ||
        dupRes1.issue.due_date !== "2026-12-10" ||
        dupRes1.issue.created_by !== satoUser.id
      ) {
        throw new Error(`複製された課題の属性が不正です: ${JSON.stringify(dupRes1.issue)}`);
      }
      if (dupRes1.duplicatedChildrenCount !== 2 || dupRes1.duplicatedAttachmentsCount !== 1) {
        throw new Error(`子課題または添付ファイルの複製件数が不正です: children=${dupRes1.duplicatedChildrenCount}, att=${dupRes1.duplicatedAttachmentsCount}`);
      }

      // 添付ファイル実体コピーおよび本文URL書き換えの検証
      const copiedAtt = dupDb.prepare("SELECT * FROM attachments WHERE issue_id = ?").get(dupRes1.issue.id);
      if (!copiedAtt || copiedAtt.id === srcAttId || copiedAtt.stored_name === srcStoredName) {
        throw new Error("添付ファイルが独立レコード・別ファイルとして複製されていません");
      }
      const copiedFilePath = path.join(tmpAttDir, copiedAtt.stored_name);
      if (!fs.existsSync(copiedFilePath) || fs.readFileSync(copiedFilePath, "utf8") !== "LitLog attachment test body") {
        throw new Error("コピー先添付ファイルの実体内容が一致しません");
      }
      if (!String(dupRes1.issue.description).includes(`/api/attachments/${copiedAtt.id}`)) {
        throw new Error(`本文中の添付URLが新IDに書き換わっていません: ${dupRes1.issue.description}`);
      }

      // 複製された子課題が新親IDに紐づき open にリセットされているか検証
      const dupChildren = dupDb.prepare("SELECT * FROM issues WHERE parent_id = ? ORDER BY issue_number ASC").all(dupRes1.issue.id);
      if (dupChildren.length !== 2 || dupChildren.some((c) => c.status !== "open" || c.resolution !== null)) {
        throw new Error(`複製された子課題の状態が不正です: ${JSON.stringify(dupChildren)}`);
      }

      // アクティビティ・アサイン通知の検証
      const dupActivity = dupDb.prepare("SELECT content FROM activities WHERE issue_id = ?").get(dupRes1.issue.id);
      if (!dupActivity || !dupActivity.content.includes("MYPRJ-101") || !dupActivity.content.includes("複製しました")) {
        throw new Error(`複製アクティビティが正しく記録されていません: ${JSON.stringify(dupActivity)}`);
      }
      const dupNotif = dupDb.prepare("SELECT * FROM notifications WHERE issue_id = ? AND user_id = ? AND type = 'assigned'").get(dupRes1.issue.id, suzukiUser.id);
      if (!dupNotif) {
        throw new Error("複製課題の担当者アサイン通知が作成されていません");
      }

      // 3. デフォルトオプション（includeDates 省略時は開始日・期限日がクリアされること）＆カスタム件名検証
      const dupResDefaultDates = duplicateIssue(dupDb, {
        sourceIdOrKey: srcIssueId,
        actor: satoUser,
        title: "デフォルト日程クリア確認",
        attachmentsDir: tmpAttDir,
      });
      if (
        !dupResDefaultDates.ok ||
        dupResDefaultDates.issue.start_date !== null ||
        dupResDefaultDates.issue.due_date !== null ||
        dupResDefaultDates.issue.assignee_id !== suzukiUser.id ||
        dupResDefaultDates.issue.parent_id !== grandParentId
      ) {
        throw new Error(`デフォルト複製時の日程クリア検証に失敗しました: ${JSON.stringify(dupResDefaultDates)}`);
      }

      // 3b. オプションOFF（担当者OFF・日程OFF・親課題OFF・カスタム件名）検証
      const dupRes2 = duplicateIssue(dupDb, {
        sourceIdOrKey: srcIssueId,
        actor: satoUser,
        title: "カスタム複製タイトル",
        includeAssignee: false,
        includeDates: false,
        includeParent: false,
        includeChildren: false,
        includeAttachments: false,
        attachmentsDir: tmpAttDir,
      });
      if (
        !dupRes2.ok ||
        dupRes2.issue.title !== "カスタム複製タイトル" ||
        dupRes2.issue.assignee_id !== null ||
        dupRes2.issue.parent_id !== null ||
        dupRes2.issue.start_date !== null ||
        dupRes2.issue.due_date !== null ||
        dupRes2.duplicatedChildrenCount !== 0 ||
        dupRes2.duplicatedAttachmentsCount !== 0
      ) {
        throw new Error(`オプションOFF複製の検証に失敗しました: ${JSON.stringify(dupRes2)}`);
      }

      // 4. 別プロジェクト複製（親解除・非メンバー担当者の未割当フォールバック・関連課題リンク自動作成）検証
      const dupResCross = duplicateIssue(dupDb, {
        sourceIdOrKey: srcIssueId,
        actor: satoUser,
        targetProjectId: p2Id,
        includeAssignee: true,
        includeDates: true,
        includeParent: true,
        linkToSource: true,
        attachmentsDir: tmpAttDir,
      });
      if (
        !dupResCross.ok ||
        dupResCross.issue.project_id !== p2Id ||
        !String(dupResCross.issue.issue_key).startsWith("SUBPRJ-") ||
        dupResCross.issue.parent_id !== null ||
        dupResCross.issue.assignee_id !== null ||
        !dupResCross.linkedToSource
      ) {
        throw new Error(`別プロジェクト複製の検証に失敗しました: ${JSON.stringify(dupResCross)}`);
      }
      const createdCrossId = Number(dupResCross.issue.id);
      const [normSrc, normTgt] =
        srcIssueId < createdCrossId ? [srcIssueId, createdCrossId] : [createdCrossId, srcIssueId];
      const autoLinkRow = dupDb
        .prepare("SELECT id, link_type FROM issue_links WHERE source_issue_id = ? AND target_issue_id = ?")
        .get(normSrc, normTgt);
      if (!autoLinkRow || autoLinkRow.link_type !== "related") {
        throw new Error("linkToSource=true で複製元との関連課題リンクが自動作成されませんでした");
      }

      // linkToSource 未指定（デフォルト false）時はリンクが作成されないことも検証
      const dupNoLink = duplicateIssue(dupDb, {
        sourceIdOrKey: srcIssueId,
        actor: satoUser,
        targetProjectId: p2Id,
        attachmentsDir: tmpAttDir,
      });
      if (!dupNoLink.ok || dupNoLink.linkedToSource) {
        throw new Error("linkToSource未指定時に意図せず linkedToSource=true になりました");
      }

      // 5. アーカイブ済みプロジェクトへの複製拒否 (403) ＆ 非メンバープロジェクトへの複製拒否 (403)
      const dupToArchived = duplicateIssue(dupDb, {
        sourceIdOrKey: srcIssueId,
        actor: adminUser,
        targetProjectId: pArchId,
        attachmentsDir: tmpAttDir,
      });
      if (dupToArchived.ok || dupToArchived.status !== 403) {
        throw new Error(`アーカイブ済みプロジェクトへの複製が拒否されませんでした: ${JSON.stringify(dupToArchived)}`);
      }

      const dupUnauthorizedTarget = duplicateIssue(dupDb, {
        sourceIdOrKey: srcIssueId,
        actor: suzukiUser,
        targetProjectId: p2Id,
        attachmentsDir: tmpAttDir,
      });
      if (dupUnauthorizedTarget.ok || dupUnauthorizedTarget.status !== 403) {
        throw new Error(`権限のないプロジェクトへの複製が拒否されませんでした: ${JSON.stringify(dupUnauthorizedTarget)}`);
      }

      // 6. アーカイブ済みプロジェクトの課題からアクティブプロジェクトへの複製は成功すること
      const archIssueRes = dupDb.prepare(`
        INSERT INTO issues (project_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority)
        VALUES (?, ?, 'OLDPRJ-1', 1, 'アーカイブ内テンプレート課題', '再利用したい手順', 'task', 'closed', 'medium')
      `).run(pArchId, adminUser.id);
      const dupFromArchived = duplicateIssue(dupDb, {
        sourceIdOrKey: Number(archIssueRes.lastInsertRowid),
        actor: adminUser,
        targetProjectId: p1.id,
        linkToSource: true,
        attachmentsDir: tmpAttDir,
      });
      if (
        !dupFromArchived.ok ||
        dupFromArchived.issue.project_id !== p1.id ||
        dupFromArchived.issue.status !== "open" ||
        dupFromArchived.linkedToSource
      ) {
        throw new Error(`アーカイブ課題からアクティブプロジェクトへの複製（リンク抑止含む）に失敗しました: ${JSON.stringify(dupFromArchived)}`);
      }

      console.log("✓ 課題複製機能（同一/別PJ・子課題・添付ファイル実体＆URL書き換え・権限/アーカイブ制御）総合検証成功");
    } finally {
      dupDb.close();
      fs.rmSync(tmpAttDir, { recursive: true, force: true });
    }
}
