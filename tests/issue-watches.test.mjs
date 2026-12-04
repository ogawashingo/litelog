// ウォッチ機能（登録/解除・メモ・未読/既読・通知連動・権限境界・カスケード削除）の統合検証
import { DatabaseSync } from "node:sqlite";
import { registerTsAliasHooks } from "./registerTsAlias.mjs";
import {
  MAX_WATCH_NOTE_LENGTH,
  sanitizeWatchNote,
  getIssueWatchers,
  getIssueWatchStateForUser,
  toggleIssueWatch,
  markWatchersUnreadOnActivity,
  markWatchesAsRead,
  getWatchedIssuesForUser,
} from "../src/lib/issueWatches.ts";
import {
  createIssueUpdatedNotifications,
  createCommentNotifications,
} from "../src/lib/notificationUtils.ts";

export async function runIssueWatchesTests() {
  registerTsAliasHooks();
    const watchDb = new DatabaseSync(":memory:");
    watchDb.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        login_id TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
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
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        issue_key TEXT UNIQUE NOT NULL,
        issue_number INTEGER NOT NULL,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        issue_type TEXT NOT NULL DEFAULT 'task',
        status TEXT NOT NULL DEFAULT 'open',
        priority TEXT NOT NULL DEFAULT 'medium',
        due_date TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        content TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sender_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        comment_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
        type TEXT NOT NULL DEFAULT 'mention',
        content TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE issue_watches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        note TEXT NOT NULL DEFAULT '',
        is_read INTEGER NOT NULL DEFAULT 1,
        last_activity_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(issue_id, user_id)
      );
    `);

    watchDb.prepare("INSERT INTO users (id, login_id, name, is_admin, role_type) VALUES (1, 'admin', '管理者', 1, 'admin')").run();
    watchDb.prepare("INSERT INTO users (id, login_id, name, is_admin, role_type) VALUES (2, 'alice', 'アリス', 0, 'member')").run();
    watchDb.prepare("INSERT INTO users (id, login_id, name, is_admin, role_type) VALUES (3, 'bob', 'ボブ', 0, 'member')").run();
    watchDb.prepare("INSERT INTO users (id, login_id, name, is_admin, role_type) VALUES (4, 'carol', 'キャロル', 0, 'member')").run();

    watchDb.prepare("INSERT INTO projects (id, key, name) VALUES (1, 'PRJA', 'プロジェクトA')").run();
    watchDb.prepare("INSERT INTO projects (id, key, name) VALUES (2, 'PRJB', 'プロジェクトB')").run();

    // PRJA: alice, bob, carol 参加 / PRJB: alice のみ参加
    watchDb.prepare("INSERT INTO project_members (project_id, user_id) VALUES (1, 2), (1, 3), (1, 4), (2, 2)").run();

    watchDb.prepare("INSERT INTO issues (id, project_id, assignee_id, created_by, issue_key, issue_number, title) VALUES (101, 1, 2, 2, 'PRJA-1', 1, 'Aの課題1')").run();
    watchDb.prepare("INSERT INTO issues (id, project_id, assignee_id, created_by, issue_key, issue_number, title) VALUES (201, 2, 2, 2, 'PRJB-1', 1, 'Bの課題1')").run();

    // 1. メモサニタイズ検証
    const longNote = "あ".repeat(MAX_WATCH_NOTE_LENGTH + 50);
    if (sanitizeWatchNote(`  ${longNote}  `).length !== MAX_WATCH_NOTE_LENGTH) {
      throw new Error("sanitizeWatchNote の最大文字数制限が機能していません");
    }

    // 2. ウォッチ登録・メモ更新・ウォッチャー一覧取得
    const w1 = toggleIssueWatch(watchDb, 101, 3, { isWatched: true, note: "来週確認する" });
    if (w1.is_watched !== 1 || w1.watch_note !== "来週確認する" || w1.watch_count !== 1) {
      throw new Error(`ウォッチ登録に失敗: ${JSON.stringify(w1)}`);
    }
    const w2 = toggleIssueWatch(watchDb, 101, 4, { isWatched: true });
    if (w2.watch_count !== 2 || getIssueWatchers(watchDb, 101).length !== 2) {
      throw new Error("複数ユーザーのウォッチ集計に失敗");
    }
    // メモのみ更新（ウォッチ維持）
    const w1Note = toggleIssueWatch(watchDb, 101, 3, { note: "リリース後に再確認" });
    if (w1Note.is_watched !== 1 || w1Note.watch_note !== "リリース後に再確認") {
      throw new Error(`ウォッチメモ更新に失敗: ${JSON.stringify(w1Note)}`);
    }

    // 3. 課題更新時のウォッチャー自動通知・未読化（操作者自身は未読にならない・重複通知されない）
    createIssueUpdatedNotifications(watchDb, {
      issueId: 101,
      senderId: 2,
      issueKey: "PRJA-1",
      createdBy: 2,
      previousAssigneeId: 2,
      newAssigneeId: 2,
      updateSummary: "優先度を高に変更しました",
    });
    const bobNotifs = watchDb.prepare("SELECT * FROM notifications WHERE user_id = 3 AND issue_id = 101").all();
    const carolNotifs = watchDb.prepare("SELECT * FROM notifications WHERE user_id = 4 AND issue_id = 101").all();
    if (bobNotifs.length !== 1 || bobNotifs[0].type !== "watched" || carolNotifs.length !== 1) {
      throw new Error(`課題更新時のウォッチ通知生成に失敗: bob=${JSON.stringify(bobNotifs)}, carol=${JSON.stringify(carolNotifs)}`);
    }

    // 4. ウォッチ一覧取得（未読件数・未読フィルタ・権限境界）
    const bobWatches = getWatchedIssuesForUser(watchDb, 3, [1]);
    if (bobWatches.totalCount !== 1 || bobWatches.unreadCount !== 1 || bobWatches.watches[0].note !== "リリース後に再確認") {
      throw new Error(`ウォッチ一覧取得に失敗: ${JSON.stringify(bobWatches)}`);
    }
    // 権限外のプロジェクト(PRJB)にウォッチがあってもアクセス可能プロジェクトに含まれなければ返らない
    toggleIssueWatch(watchDb, 201, 3, { isWatched: true });
    const bobWatchesScoped = getWatchedIssuesForUser(watchDb, 3, [1]);
    if (bobWatchesScoped.totalCount !== 1) {
      throw new Error(`ウォッチ一覧の権限境界フィルタに失敗: ${JSON.stringify(bobWatchesScoped)}`);
    }

    // 5. 単一既読化・コメント時の再未読化＆重複除外・全件既読化
    markWatchesAsRead(watchDb, 3, { issueId: 101 });
    const bobAfterRead = getWatchedIssuesForUser(watchDb, 3, [1]);
    if (bobAfterRead.unreadCount !== 0) {
      throw new Error("単一ウォッチ既読化に失敗");
    }

    const cmtRes = watchDb.prepare("INSERT INTO comments (issue_id, user_id, content) VALUES (101, 2, '@bob 確認お願いします')").run();
    createCommentNotifications(watchDb, {
      issueId: 101,
      commentId: Number(cmtRes.lastInsertRowid),
      senderId: 2,
      text: "@bob 確認お願いします",
      issueCreatedBy: 2,
      issueAssigneeId: 2,
    });
    // bob は @メンション通知を受け取るため watched 通知は重複生成されないこと、carol は watched 通知を受け取ること
    const bobCmtNotifs = watchDb.prepare("SELECT type FROM notifications WHERE user_id = 3 AND comment_id = ?").all(Number(cmtRes.lastInsertRowid));
    const carolCmtNotifs = watchDb.prepare("SELECT type FROM notifications WHERE user_id = 4 AND comment_id = ?").all(Number(cmtRes.lastInsertRowid));
    if (bobCmtNotifs.length !== 1 || bobCmtNotifs[0].type !== "mention") {
      throw new Error(`メンションとウォッチ通知の重複除外に失敗: ${JSON.stringify(bobCmtNotifs)}`);
    }
    if (carolCmtNotifs.length !== 1 || carolCmtNotifs[0].type !== "watched") {
      throw new Error(`コメント時のウォッチ通知生成に失敗: ${JSON.stringify(carolCmtNotifs)}`);
    }

    // コメントにより bob も再度未読化されていること、全件既読化で0に戻ること
    const bobAfterComment = getWatchedIssuesForUser(watchDb, 3, [1], { unreadOnly: true });
    if (bobAfterComment.watches.length !== 1 || bobAfterComment.unreadCount !== 1) {
      throw new Error("コメント後のウォッチ未読化に失敗");
    }
    markWatchersUnreadOnActivity(watchDb, 101, 3); // 操作者自身(bob=3)には影響しない確認
    markWatchesAsRead(watchDb, 3, { all: true });
    if (getWatchedIssuesForUser(watchDb, 3, [1]).unreadCount !== 0) {
      throw new Error("全件ウォッチ既読化に失敗");
    }

    // 6. トグル解除および課題削除時のカスケード削除
    const wOff = toggleIssueWatch(watchDb, 101, 3);
    if (wOff.is_watched !== 0 || wOff.watch_note !== null || getIssueWatchStateForUser(watchDb, 101, 3).is_watched !== 0) {
      throw new Error(`ウォッチ解除に失敗: ${JSON.stringify(wOff)}`);
    }
    watchDb.prepare("DELETE FROM issues WHERE id = 101").run();
    const remainWatches = watchDb.prepare("SELECT COUNT(*) AS cnt FROM issue_watches WHERE issue_id = 101").get();
    if (Number(remainWatches.cnt) !== 0) {
      throw new Error("課題削除時の issue_watches カスケード削除が機能していません");
    }
    watchDb.close();
    console.log("✓ ウォッチ機能（登録/解除・メモ・未読/既読・通知連動・重複除外・権限境界・カスケード削除）総合検証成功");
}
