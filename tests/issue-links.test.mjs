// 関連課題リンク（プロジェクト横断・双方向・権限境界・コメント自動登録）の統合検証
import { DatabaseSync } from "node:sqlite";
import { registerTsAliasHooks } from "./registerTsAlias.mjs";
import {
  extractIssueKeysFromText,
  getRelatedIssuesForUser,
  createIssueLink,
  deleteIssueLink,
  autoLinkIssuesFromComment,
  attachRelatedIssueSummaries,
} from "../src/lib/issueLinks.ts";

export async function runIssueLinksTests() {
  registerTsAliasHooks();
    const linkDb = new DatabaseSync(":memory:");
    linkDb.exec("PRAGMA foreign_keys = ON;");
    linkDb.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        login_id TEXT UNIQUE,
        password TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'メンバー',
        is_admin INTEGER NOT NULL DEFAULT 0,
        role_type TEXT NOT NULL DEFAULT 'member',
        color TEXT NOT NULL DEFAULT '#4f46e5'
      );
      CREATE TABLE projects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        key TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#4f46e5',
        is_archived INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE project_members (
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (project_id, user_id)
      );
      CREATE TABLE issues (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        issue_key TEXT UNIQUE NOT NULL,
        issue_number INTEGER NOT NULL,
        title TEXT NOT NULL,
        issue_type TEXT NOT NULL DEFAULT 'task',
        status TEXT NOT NULL DEFAULT 'open',
        priority TEXT NOT NULL DEFAULT 'medium',
        start_date TEXT,
        due_date TEXT
      );
      CREATE TABLE issue_links (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        target_issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        link_type TEXT NOT NULL DEFAULT 'related',
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        CHECK(source_issue_id != target_issue_id),
        UNIQUE(source_issue_id, target_issue_id, link_type)
      );
    `);

    // 1. テキストからの課題キー抽出テスト（コードブロック・インラインコード・URLを除外）
    const extracted = extractIssueKeysFromText(
      "詳細は EC_NEW-26 と [APP_AND-4] を参照。重複 EC_NEW-26 は除外。`CODE-1` や ```\nBLOCK-2\n``` や https://example.com/issues/URL-3 は無視。"
    );
    if (extracted.length !== 2 || !extracted.includes("EC_NEW-26") || !extracted.includes("APP_AND-4")) {
      throw new Error(`課題キー抽出結果が不正です: ${JSON.stringify(extracted)}`);
    }

    // ユーザー・プロジェクト・課題シード
    linkDb.prepare("INSERT INTO users (id, login_id, name, is_admin, role_type) VALUES (1, 'admin', '管理者', 1, 'admin')").run();
    linkDb.prepare("INSERT INTO users (id, login_id, name, is_admin, role_type) VALUES (2, 'both', '両方参加', 0, 'member')").run();
    linkDb.prepare("INSERT INTO users (id, login_id, name, is_admin, role_type) VALUES (3, 'only_a', 'Aのみ参加', 0, 'member')").run();

    linkDb.prepare("INSERT INTO projects (id, key, name, is_archived) VALUES (10, 'PRJA', 'プロジェクトA', 0)").run();
    linkDb.prepare("INSERT INTO projects (id, key, name, is_archived) VALUES (20, 'PRJB', 'プロジェクトB', 0)").run();
    linkDb.prepare("INSERT INTO projects (id, key, name, is_archived) VALUES (30, 'ARCH', 'アーカイブ案件', 1)").run();

    linkDb.prepare("INSERT INTO project_members (project_id, user_id) VALUES (10, 2), (20, 2), (30, 2), (10, 3)").run();

    linkDb.prepare("INSERT INTO issues (id, project_id, assignee_id, issue_key, issue_number, title, status) VALUES (101, 10, 2, 'PRJA-1', 1, '課題A1', 'open')").run();
    linkDb.prepare("INSERT INTO issues (id, project_id, assignee_id, issue_key, issue_number, title, status) VALUES (102, 10, 3, 'PRJA-2', 2, '課題A2', 'in_progress')").run();
    linkDb.prepare("INSERT INTO issues (id, project_id, assignee_id, issue_key, issue_number, title, status) VALUES (201, 20, 2, 'PRJB-1', 1, '課題B1', 'resolved')").run();
    linkDb.prepare("INSERT INTO issues (id, project_id, assignee_id, issue_key, issue_number, title, status) VALUES (301, 30, 2, 'ARCH-1', 1, 'アーカイブ課題', 'closed')").run();

    const adminUser = { id: 1, role_type: "admin", is_admin: 1 };
    const bothUser = { id: 2, role_type: "member", is_admin: 0 };
    const onlyAUser = { id: 3, role_type: "member", is_admin: 0 };

    // 2. プロジェクトAのみ参加のユーザーは、非参加のPRJB-1を関連付けできない（404で存在秘匿）
    const deniedAdd = createIssueLink(linkDb, {
      issueIdOrKey: 101,
      targetIdOrKey: "PRJB-1",
      actor: onlyAUser,
    });
    if (deniedAdd.ok || deniedAdd.status !== 404) {
      throw new Error(`非参加プロジェクト課題の関連付けが拒否されませんでした: ${JSON.stringify(deniedAdd)}`);
    }

    // 3. 両方参加ユーザーはプロジェクト横断で関連付け可能＆双方向取得可能
    const crossAdd = createIssueLink(linkDb, {
      issueIdOrKey: "PRJA-1",
      targetIdOrKey: "PRJB-1",
      actor: bothUser,
    });
    if (!crossAdd.ok || crossAdd.status !== 201) {
      throw new Error(`プロジェクト横断関連付けに失敗: ${JSON.stringify(crossAdd)}`);
    }

    // 逆向きからの重複登録は409で拒否
    const dupAdd = createIssueLink(linkDb, {
      issueIdOrKey: "PRJB-1",
      targetIdOrKey: "PRJA-1",
      actor: bothUser,
    });
    if (dupAdd.ok || dupAdd.status !== 409) {
      throw new Error(`逆向き重複登録の防止に失敗: ${JSON.stringify(dupAdd)}`);
    }

    // 自己リンクは400で拒否
    const selfAdd = createIssueLink(linkDb, {
      issueIdOrKey: 101,
      targetIdOrKey: 101,
      actor: bothUser,
    });
    if (selfAdd.ok || selfAdd.status !== 400) {
      throw new Error(`自己リンク防止に失敗: ${JSON.stringify(selfAdd)}`);
    }

    // 4. 双方向表示＆権限境界フィルタの確認
    const fromAForBoth = getRelatedIssuesForUser(linkDb, 101, bothUser);
    const fromBForBoth = getRelatedIssuesForUser(linkDb, 201, bothUser);
    const fromAForOnlyA = getRelatedIssuesForUser(linkDb, 101, onlyAUser);
    const fromAForAdmin = getRelatedIssuesForUser(linkDb, 101, adminUser);
    if (
      fromAForBoth.length !== 1 ||
      fromAForBoth[0].issue_key !== "PRJB-1" ||
      fromBForBoth.length !== 1 ||
      fromBForBoth[0].issue_key !== "PRJA-1" ||
      fromAForOnlyA.length !== 0 ||
      fromAForAdmin.length !== 1
    ) {
      throw new Error("双方向取得または権限境界フィルタが期待通りに動作していません");
    }

    // 5. 非参加プロジェクト課題とのリンクはAのみ参加ユーザーでは解除不可（404）
    const deniedDel = deleteIssueLink(linkDb, {
      issueIdOrKey: 101,
      targetIdOrKey: 201,
      actor: onlyAUser,
    });
    if (deniedDel.ok || deniedDel.status !== 404) {
      throw new Error(`非参加プロジェクト課題のリンク解除が拒否されませんでした: ${JSON.stringify(deniedDel)}`);
    }

    // 6. アーカイブ済みプロジェクトの課題では関連付け追加が403で拒否
    const archAdd = createIssueLink(linkDb, {
      issueIdOrKey: 301,
      targetIdOrKey: 101,
      actor: bothUser,
    });
    if (archAdd.ok || archAdd.status !== 403) {
      throw new Error(`アーカイブ済みプロジェクトでの関連付け制限に失敗: ${JSON.stringify(archAdd)}`);
    }

    // 7. コメントからの自動関連登録（権限境界・自課題・重複スキップ）
    const autoForOnlyA = autoLinkIssuesFromComment(linkDb, {
      issueId: 101,
      content: "PRJA-1（自課題）と PRJA-2 と PRJB-1（権限なし）と NONE-99 に言及",
      actor: onlyAUser,
    });
    if (autoForOnlyA.length !== 1 || autoForOnlyA[0] !== "PRJA-2") {
      throw new Error(`コメント自動関連登録の権限境界チェックに失敗: ${JSON.stringify(autoForOnlyA)}`);
    }

    // 7.5 一覧用関連課題件数・キー一括集計（attachRelatedIssueSummaries）の双方向＆権限境界検証
    // この時点で 101(PRJA-1) は 201(PRJB-1) と 102(PRJA-2) の2件とリンク済み
    const listInput = [{ id: 101 }, { id: 102 }, { id: 201 }];
    const summariesBoth = attachRelatedIssueSummaries(linkDb, listInput, bothUser);
    const summariesOnlyA = attachRelatedIssueSummaries(linkDb, listInput, onlyAUser);
    const summariesAdmin = attachRelatedIssueSummaries(linkDb, listInput, adminUser);

    const s101Both = summariesBoth.find((s) => s.id === 101);
    const s101OnlyA = summariesOnlyA.find((s) => s.id === 101);
    const s101Admin = summariesAdmin.find((s) => s.id === 101);
    const s201Both = summariesBoth.find((s) => s.id === 201);

    if (
      !s101Both ||
      s101Both.related_count !== 2 ||
      !s101Both.related_issue_keys.includes("PRJA-2") ||
      !s101Both.related_issue_keys.includes("PRJB-1") ||
      !s101OnlyA ||
      // 非参加プロジェクトPRJB-1は件数にもキー一覧にも絶対に含まれないこと
      s101OnlyA.related_count !== 1 ||
      s101OnlyA.related_issue_keys.includes("PRJB-1") ||
      !s101OnlyA.related_issue_keys.includes("PRJA-2") ||
      !s101Admin ||
      s101Admin.related_count !== 2 ||
      !s201Both ||
      s201Both.related_count !== 1 ||
      !s201Both.related_issue_keys.includes("PRJA-1")
    ) {
      throw new Error(
        `一覧用関連課題サマリー集計の権限境界検証に失敗: both=${JSON.stringify(s101Both)}, onlyA=${JSON.stringify(s101OnlyA)}`
      );
    }

    // 8. 両方参加ユーザーによるリンク解除＋課題削除時のカスケード削除
    const okDel = deleteIssueLink(linkDb, {
      issueIdOrKey: 101,
      targetIdOrKey: 201,
      actor: bothUser,
    });
    if (!okDel.ok) {
      throw new Error(`リンク解除に失敗: ${JSON.stringify(okDel)}`);
    }
    linkDb.prepare("DELETE FROM issues WHERE id = 102").run();
    const remainCount = linkDb.prepare("SELECT COUNT(*) AS cnt FROM issue_links").get();
    if (Number(remainCount.cnt) !== 0) {
      throw new Error(`課題削除時のON DELETE CASCADEが効いていません: ${remainCount.cnt}`);
    }
    linkDb.close();
    console.log("✓ 関連課題リンク（プロジェクト横断・双方向・権限境界・アーカイブ制御・コメント自動登録）総合検証成功");
}
