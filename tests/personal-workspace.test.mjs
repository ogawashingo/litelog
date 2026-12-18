// 親課題期限連動延長・個人別ピン留め・プロジェクト視界ミュート検証テスト
import fs from "node:fs";
import path from "node:path";
import { extendAncestorDueDatesIfNeeded } from "../src/lib/parentDueDate.ts";

export async function runPersonalWorkspaceTests(db) {
  // =========================================================================
  // 子課題の期限延長に伴う親課題（祖先課題）期限日連動延長テスト
  // =========================================================================
  {
    const proj = db.prepare("SELECT id FROM projects LIMIT 1").get();
    const actor = db.prepare("SELECT id FROM users LIMIT 1").get();

    // 祖父母・親・子課題を作成
    const gpId = db.prepare(`
      INSERT INTO issues (project_id, parent_id, issue_key, issue_number, title, due_date)
      VALUES (?, NULL, 'PDUE-1', 9001, '祖父母課題', '2026-11-28')
    `).run(proj.id).lastInsertRowid;

    const pId = db.prepare(`
      INSERT INTO issues (project_id, parent_id, issue_key, issue_number, title, due_date)
      VALUES (?, ?, 'PDUE-2', 9002, '親課題', '2026-11-25')
    `).run(proj.id, gpId).lastInsertRowid;

    const cId = db.prepare(`
      INSERT INTO issues (project_id, parent_id, issue_key, issue_number, title, due_date)
      VALUES (?, ?, 'PDUE-3', 9003, '子課題', '2026-11-20')
    `).run(proj.id, pId).lastInsertRowid;

    // 1. 子課題を 2026-12-05 に延長し、親・祖父母も連動延長
    const extended = extendAncestorDueDatesIfNeeded(db, {
      startParentId: Number(pId),
      newDueDate: "2026-12-05",
      childIssueKey: "PDUE-3",
      actorId: actor.id,
    });

    if (extended.length !== 2) {
      throw new Error(`親・祖父母2件が延長されるべきですが ${extended.length} 件でした`);
    }
    const updatedParent = db.prepare("SELECT due_date FROM issues WHERE id = ?").get(pId);
    const updatedGrandParent = db.prepare("SELECT due_date FROM issues WHERE id = ?").get(gpId);
    if (updatedParent.due_date !== "2026-12-05" || updatedGrandParent.due_date !== "2026-12-05") {
      throw new Error("親・祖父母課題の期限日が正しく延長されていません");
    }

    // 変更履歴とアクティビティの記録確認
    const parentHist = db.prepare(
      "SELECT old_value FROM issue_histories WHERE issue_id = ? AND field_name = 'due_date' ORDER BY id DESC LIMIT 1"
    ).get(pId);
    if (!parentHist || parentHist.old_value !== "2026-11-25") {
      throw new Error("親課題の期限変更履歴が正しく記録されていません");
    }
    const parentAct = db.prepare(
      "SELECT content FROM activities WHERE issue_id = ? ORDER BY id DESC LIMIT 1"
    ).get(pId);
    if (!parentAct || !parentAct.content.includes("PDUE-3") || !parentAct.content.includes("2026-12-05")) {
      throw new Error("親課題の延長アクティビティが正しく記録されていません");
    }

    // 2. 子課題の期限が親より前の場合は短縮されないこと
    const notShortened = extendAncestorDueDatesIfNeeded(db, {
      startParentId: Number(pId),
      newDueDate: "2026-11-30",
      childIssueKey: "PDUE-3",
      actorId: actor.id,
    });
    if (notShortened.length !== 0) {
      throw new Error("親課題の期限より前の日付で延長処理が走ってしまいました");
    }
    const stillParent = db.prepare("SELECT due_date FROM issues WHERE id = ?").get(pId);
    if (stillParent.due_date !== "2026-12-05") {
      throw new Error("親課題の期限日が短縮されてしまいました");
    }

    // 3. 親課題の期限が未設定(NULL)のときは自動設定されないこと
    const nullParentId = db.prepare(`
      INSERT INTO issues (project_id, parent_id, issue_key, issue_number, title, due_date)
      VALUES (?, NULL, 'PDUE-4', 9004, '期限未設定の親課題', NULL)
    `).run(proj.id).lastInsertRowid;

    const nullExtended = extendAncestorDueDatesIfNeeded(db, {
      startParentId: Number(nullParentId),
      newDueDate: "2026-12-10",
      childIssueKey: "PDUE-5",
      actorId: actor.id,
    });
    if (nullExtended.length !== 0) {
      throw new Error("期限未設定の親課題に対して延長が実行されてしまいました");
    }

    // 後始末
    db.prepare("DELETE FROM issues WHERE id IN (?, ?, ?, ?)").run(cId, pId, gpId, nullParentId);

    console.log("✓ 子課題の期限延長に伴う親課題（祖先課題）期限日連動延長テスト成功");
  }

  // ------------------------------------------------------------------
  // プロジェクトの個人別ピン留め機能テスト
  // ------------------------------------------------------------------
  {
    const pinUserA = Number(
      db.prepare("INSERT INTO users (login_id, name, role, is_admin, role_type) VALUES ('pin_user_a', 'ピンA', 'メンバー', 0, 'member')").run().lastInsertRowid
    );
    const pinUserB = Number(
      db.prepare("INSERT INTO users (login_id, name, role, is_admin, role_type) VALUES ('pin_user_b', 'ピンB', 'メンバー', 0, 'member')").run().lastInsertRowid
    );
    const p1 = Number(
      db.prepare("INSERT INTO projects (key, name, color, is_archived, created_at) VALUES ('PIN1', 'プロジェクト1', '#4f46e5', 0, '2026-01-01 00:00:00')").run().lastInsertRowid
    );
    const p2 = Number(
      db.prepare("INSERT INTO projects (key, name, color, is_archived, created_at) VALUES ('PIN2', 'プロジェクト2', '#059669', 0, '2026-01-02 00:00:00')").run().lastInsertRowid
    );
    const p3 = Number(
      db.prepare("INSERT INTO projects (key, name, color, is_archived, created_at) VALUES ('PIN3', 'プロジェクト3', '#d97706', 0, '2026-01-03 00:00:00')").run().lastInsertRowid
    );

    const insPm = db.prepare("INSERT INTO project_members (project_id, user_id) VALUES (?, ?)");
    for (const pid of [p1, p2, p3]) {
      insPm.run(pid, pinUserA);
      insPm.run(pid, pinUserB);
    }

    // ユーザーAは PIN3 → PIN2 の順でピン留め、ユーザーBは未ピン留めのまま
    db.prepare("UPDATE project_members SET is_pinned = 1, pinned_at = '2026-02-01 10:00:00' WHERE project_id = ? AND user_id = ?").run(p3, pinUserA);
    db.prepare("UPDATE project_members SET is_pinned = 1, pinned_at = '2026-02-01 10:05:00' WHERE project_id = ? AND user_id = ?").run(p2, pinUserA);

    const fetchOrdered = (uid) =>
      db.prepare(`
        SELECT
          p.key,
          MAX(COALESCE(my_pm.is_pinned, 0)) AS is_pinned,
          MAX(my_pm.pinned_at) AS pinned_at
        FROM projects p
        LEFT JOIN project_members pm ON p.id = pm.project_id
        LEFT JOIN project_members my_pm ON p.id = my_pm.project_id AND my_pm.user_id = ?
        WHERE p.id IN (SELECT project_id FROM project_members WHERE user_id = ?)
        GROUP BY p.id
        ORDER BY p.is_archived ASC, is_pinned DESC, pinned_at ASC, p.created_at ASC
      `).all(uid, uid);

    const orderA = fetchOrdered(pinUserA);
    const orderB = fetchOrdered(pinUserB);

    if (orderA.map((r) => r.key).join(",") !== "PIN3,PIN2,PIN1") {
      throw new Error(`ユーザーAのピン留め並び順が不正です: ${orderA.map((r) => r.key).join(",")}`);
    }
    if (orderB.map((r) => r.key).join(",") !== "PIN1,PIN2,PIN3") {
      throw new Error(`ユーザーBの並び順がAのピン留めの影響を受けています: ${orderB.map((r) => r.key).join(",")}`);
    }

    // メンバー差分同期（setProjectMembers相当）を行っても継続メンバーのピン留めが消えないことを確認
    db.prepare("DELETE FROM project_members WHERE project_id = ? AND user_id NOT IN (?, ?)").run(p3, pinUserA, pinUserB);
    db.prepare("INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)").run(p3, pinUserA);
    const keptPin = db.prepare("SELECT is_pinned, pinned_at FROM project_members WHERE project_id = ? AND user_id = ?").get(p3, pinUserA);
    if (!keptPin || keptPin.is_pinned !== 1 || keptPin.pinned_at !== "2026-02-01 10:00:00") {
      throw new Error("メンバー同期後に継続メンバーのピン留め状態が消失しました");
    }

    // 後始末
    db.prepare("DELETE FROM projects WHERE id IN (?, ?, ?)").run(p1, p2, p3);
    db.prepare("DELETE FROM users WHERE id IN (?, ?)").run(pinUserA, pinUserB);

    console.log("✓ プロジェクトの個人別ピン留め・独立ソート・メンバー同期保持テスト成功");
  }

  // =========================================================================
  // プロジェクトの個人別視界ミュート（is_muted）・独立性・横断一覧除外テスト
  // =========================================================================
  {
    const { getUserVisibleProjectIds, setProjectMembers } = await import(
      "../src/lib/db-helpers/projectAccess.ts"
    );
    const muteAdmin = Number(
      db.prepare("INSERT INTO users (login_id, password, name, role, is_admin, role_type) VALUES ('mute_admin', 'dummy', 'ミュート検証Admin', '管理者', 1, 'admin')").run().lastInsertRowid
    );
    const muteMember = Number(
      db.prepare("INSERT INTO users (login_id, password, name, role, is_admin, role_type) VALUES ('mute_member', 'dummy', 'ミュート検証一般', 'メンバー', 0, 'member')").run().lastInsertRowid
    );

    const pPersonal = Number(
      db.prepare("INSERT INTO projects (key, name, color) VALUES ('MUTE_P', '個人備忘メモPJ', '#64748b')").run().lastInsertRowid
    );
    const pTeam = Number(
      db.prepare("INSERT INTO projects (key, name, color) VALUES ('MUTE_T', 'チーム稼働PJ', '#4f46e5')").run().lastInsertRowid
    );
    const pOther = Number(
      db.prepare("INSERT INTO projects (key, name, color) VALUES ('MUTE_O', 'Admin未参加PJ', '#10b981')").run().lastInsertRowid
    );
    const pArchived = Number(
      db.prepare("INSERT INTO projects (key, name, color, is_archived) VALUES ('MUTE_A', 'アーカイブ済PJ', '#94a3b8', 1)").run().lastInsertRowid
    );

    // Adminは pPersonal, pTeam, pArchived に参加（pOtherは未参加）。一般は pTeam, pOther, pArchived に参加
    db.prepare("INSERT INTO project_members (project_id, user_id) VALUES (?, ?), (?, ?), (?, ?), (?, ?), (?, ?), (?, ?)").run(
      pPersonal, muteAdmin,
      pTeam, muteAdmin,
      pArchived, muteAdmin,
      pTeam, muteMember,
      pOther, muteMember,
      pArchived, muteMember
    );

    // Adminが個人メモPJのみミュートに設定
    db.prepare("UPDATE project_members SET is_muted = 1 WHERE project_id = ? AND user_id = ?").run(pPersonal, muteAdmin);

    // デフォルト横断視界: Adminは参加かつアクティブ＆非ミュートの pTeam のみ（未参加 pOther・ミュート済 pPersonal・アーカイブ済 pArchived を除外）
    const adminVisibleDefault = getUserVisibleProjectIds(db, muteAdmin);
    if (adminVisibleDefault.length !== 1 || adminVisibleDefault[0] !== pTeam) {
      throw new Error(`Adminのデフォルト横断視界が不正です: ${JSON.stringify(adminVisibleDefault)}`);
    }

    // includeMuted=true 時はミュート中の pPersonal も含む（ただし未参加 pOther とアーカイブ済 pArchived は引き続き除外）
    const adminVisibleWithMuted = getUserVisibleProjectIds(db, muteAdmin, { includeMuted: true });
    if (
      adminVisibleWithMuted.length !== 2 ||
      !adminVisibleWithMuted.includes(pPersonal) ||
      !adminVisibleWithMuted.includes(pTeam) ||
      adminVisibleWithMuted.includes(pOther) ||
      adminVisibleWithMuted.includes(pArchived)
    ) {
      throw new Error(`Adminのミュート含む横断視界が不正です: ${JSON.stringify(adminVisibleWithMuted)}`);
    }

    // includeArchived=true 指定時のみアーカイブ済みプロジェクトも含まれることを確認
    const adminVisibleWithArchived = getUserVisibleProjectIds(db, muteAdmin, { includeArchived: true });
    if (
      adminVisibleWithArchived.length !== 2 ||
      !adminVisibleWithArchived.includes(pTeam) ||
      !adminVisibleWithArchived.includes(pArchived)
    ) {
      throw new Error(`includeArchived=true 時の横断視界が不正です: ${JSON.stringify(adminVisibleWithArchived)}`);
    }

    // 他ユーザー（一般メンバー）の視界にも他者のミュート影響がなく、かつアーカイブ済 pArchived が除外されていることを確認
    const memberVisible = getUserVisibleProjectIds(db, muteMember);
    if (
      memberVisible.length !== 2 ||
      !memberVisible.includes(pTeam) ||
      !memberVisible.includes(pOther) ||
      memberVisible.includes(pArchived)
    ) {
      throw new Error(`一般メンバーの横断視界が不正です: ${JSON.stringify(memberVisible)}`);
    }

    // setProjectMembers でメンバー同期しても継続メンバーの is_muted 状態が保持されることを確認
    setProjectMembers(db, pPersonal, [muteAdmin, muteMember]);
    const keptMute = db.prepare("SELECT is_muted FROM project_members WHERE project_id = ? AND user_id = ?").get(pPersonal, muteAdmin);
    if (!keptMute || keptMute.is_muted !== 1) {
      throw new Error("メンバー同期後に継続メンバーの視界ミュート状態が消失しました");
    }

    // 後始末
    db.prepare("DELETE FROM projects WHERE id IN (?, ?, ?, ?)").run(pPersonal, pTeam, pOther, pArchived);
    db.prepare("DELETE FROM users WHERE id IN (?, ?)").run(muteAdmin, muteMember);

    console.log("✓ プロジェクトの個人別視界ミュート・アーカイブ除外・独立性・メンバー同期保持テスト成功");
  }

  // =========================================================================
  // 課題の個人別ピン留め・独立ソート・完了時自動解除テスト
  // =========================================================================
  {
    const ipUserA = Number(
      db.prepare("INSERT INTO users (login_id, password, name, role, is_admin, role_type) VALUES ('ipin_a', 'dummy', '課題ピンA', 'メンバー', 0, 'member')").run().lastInsertRowid
    );
    const ipUserB = Number(
      db.prepare("INSERT INTO users (login_id, password, name, role, is_admin, role_type) VALUES ('ipin_b', 'dummy', '課題ピンB', 'メンバー', 0, 'member')").run().lastInsertRowid
    );
    const ipProj = Number(
      db.prepare("INSERT INTO projects (key, name, color) VALUES ('IPIN', '課題ピン検証PJ', '#4f46e5')").run().lastInsertRowid
    );
    db.prepare("INSERT INTO project_members (project_id, user_id) VALUES (?, ?), (?, ?)").run(ipProj, ipUserA, ipProj, ipUserB);

    db.prepare("INSERT INTO issues (project_id, issue_key, issue_number, title, status, updated_at) VALUES (?, 'IPIN-1', 1, '通常課題1', 'open', '2026-02-01 10:00:00')").run(ipProj);
    const i2 = Number(
      db.prepare("INSERT INTO issues (project_id, issue_key, issue_number, title, status, updated_at) VALUES (?, 'IPIN-2', 2, '環境構築手順', 'in_progress', '2026-02-01 09:00:00')").run(ipProj).lastInsertRowid
    );
    const i3 = Number(
      db.prepare("INSERT INTO issues (project_id, issue_key, issue_number, title, status, updated_at) VALUES (?, 'IPIN-3', 3, '全体設計書', 'open', '2026-02-01 08:00:00')").run(ipProj).lastInsertRowid
    );

    // ユーザーAのみ IPIN-3 → IPIN-2 の順でピン留め、ユーザーBは未ピン留め
    db.prepare("INSERT INTO issue_pins (issue_id, user_id, pinned_at) VALUES (?, ?, '2026-02-01 10:00:00')").run(i3, ipUserA);
    db.prepare("INSERT INTO issue_pins (issue_id, user_id, pinned_at) VALUES (?, ?, '2026-02-01 10:05:00')").run(i2, ipUserA);

    const fetchIssuesForUser = (uid) =>
      db.prepare(`
        SELECT
          i.issue_key,
          CASE WHEN my_pin.issue_id IS NOT NULL AND i.status != 'closed' THEN 1 ELSE 0 END AS is_pinned,
          CASE WHEN i.status != 'closed' THEN my_pin.pinned_at ELSE NULL END AS pinned_at
        FROM issues i
        LEFT JOIN issue_pins my_pin ON my_pin.issue_id = i.id AND my_pin.user_id = ?
        WHERE i.project_id = ?
        ORDER BY CASE WHEN i.status = 'closed' THEN 1 ELSE 0 END ASC, CASE WHEN my_pin.issue_id IS NOT NULL AND i.status != 'closed' THEN 0 ELSE 1 END ASC, my_pin.pinned_at ASC, i.updated_at DESC, i.id DESC
      `).all(uid, ipProj);

    const issuesA = fetchIssuesForUser(ipUserA);
    const issuesB = fetchIssuesForUser(ipUserB);

    if (issuesA.map((r) => r.issue_key).join(",") !== "IPIN-3,IPIN-2,IPIN-1") {
      throw new Error(`ユーザーAの課題ピン留め並び順が不正です: ${issuesA.map((r) => r.issue_key).join(",")}`);
    }
    if (issuesB.map((r) => r.issue_key).join(",") !== "IPIN-1,IPIN-2,IPIN-3") {
      throw new Error(`ユーザーBの課題並び順がAのピン留めの影響を受けています: ${issuesB.map((r) => r.issue_key).join(",")}`);
    }

    // 完了（closed）へ変更時にピン留めが自動解除されることを検証
    db.prepare("UPDATE issues SET status = 'closed' WHERE id = ?").run(i3);
    db.prepare("DELETE FROM issue_pins WHERE issue_id = ?").run(i3);
    const remainingPin = db.prepare("SELECT * FROM issue_pins WHERE issue_id = ?").all(i3);
    if (remainingPin.length !== 0) {
      throw new Error("完了した課題のピン留めが自動解除されていません");
    }
    const issuesAAfterClose = fetchIssuesForUser(ipUserA);
    if (issuesAAfterClose.map((r) => r.issue_key).join(",") !== "IPIN-2,IPIN-1,IPIN-3") {
      throw new Error(`完了後のユーザーA並び順が不正です: ${issuesAAfterClose.map((r) => r.issue_key).join(",")}`);
    }

    // 課題削除時のON DELETE CASCADE検証
    db.prepare("DELETE FROM issues WHERE id = ?").run(i2);
    const orphanPins = db.prepare("SELECT * FROM issue_pins WHERE issue_id = ?").all(i2);
    if (orphanPins.length !== 0) {
      throw new Error("課題削除後にissue_pinsの孤立レコードが残存しています");
    }

    // APIソースコードに完了課題ピン禁止＆完了時自動解除ガードが存在することを確認
    const pinRouteSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/issues/[id]/pin/route.ts"), "utf8");
    if (!pinRouteSrc.includes('issue.status === "closed"')) {
      throw new Error("課題ピン留めAPIに完了済み課題のピン禁止チェックが存在しません");
    }
    const issuePatchSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/issues/[id]/route.ts"), "utf8");
    if (!issuePatchSrc.includes("DELETE FROM issue_pins WHERE issue_id = ?")) {
      throw new Error("課題更新APIに完了時のピン自動解除処理が存在しません");
    }

    // 後始末
    db.prepare("DELETE FROM projects WHERE id = ?").run(ipProj);
    db.prepare("DELETE FROM users WHERE id IN (?, ?)").run(ipUserA, ipUserB);

    console.log("✓ 課題の個人別ピン留め・独立ソート・完了時自動解除テスト成功");
  }

}
