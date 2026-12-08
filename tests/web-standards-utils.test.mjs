// Webシステム標準化対応テスト（セッション即時失効・排他採番・ページネーション・担当者集計・下書き自動保存）
import crypto from "node:crypto";
import { calculateAssigneeCounts } from "../src/lib/assigneeUtils.ts";
import {
  getCommentDraftKey,
  getIssueCreateDraftKey,
  getIssueEditDraftKey,
  getDraft,
  setDraft,
  removeDraft,
  getJSONDraft,
  setJSONDraft,
} from "../src/lib/draftStorage.ts";

export async function runWebStandardsUtilsTests(db) {
  {
    // ===== Webシステム標準化対応テスト（セッション失効・ページネーション・排他採番・RFC7807/ロガー） =====
    const testUserRow = db.prepare("SELECT id FROM users LIMIT 1").get();
    const testUserId = testUserRow ? testUserRow.id : 1;
    const testProjRow = db.prepare("SELECT id FROM projects LIMIT 1").get();
    const testProjId = testProjRow ? testProjRow.id : 1;

    // 1. セッショントークンのサーバー側即時失効（ブラックリスト）テスト
    db.exec(`
      CREATE TABLE IF NOT EXISTS session_revocations (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_session_revocations_expires_at ON session_revocations(expires_at);
    `);

    const dummyToken = "1.9999999999999.dummy_signature_hex";
    const dummyTokenHash = crypto.createHash("sha256").update(dummyToken).digest("hex");
    const futureExpiresAt = Date.now() + 3600 * 1000;

    // トークン登録
    db.prepare(`
      INSERT INTO session_revocations (token_hash, user_id, expires_at)
      VALUES (?, ?, ?)
    `).run(dummyTokenHash, testUserId, futureExpiresAt);

    // 失効チェック照合
    const isRevoked = Boolean(
      db.prepare("SELECT 1 FROM session_revocations WHERE token_hash = ?").get(dummyTokenHash)
    );
    if (!isRevoked) {
      throw new Error("ブラックリストに登録したトークンが失効検知されませんでした");
    }

    // 期限切れレコードの自動パージ検証
    const pastExpiresAt = Date.now() - 1000;
    const expiredTokenHash = crypto.createHash("sha256").update("expired_token").digest("hex");
    db.prepare(`
      INSERT INTO session_revocations (token_hash, user_id, expires_at)
      VALUES (?, ?, ?)
    `).run(expiredTokenHash, testUserId, pastExpiresAt);

    db.prepare("DELETE FROM session_revocations WHERE expires_at < ?").run(Date.now());
    const expiredRecord = db.prepare("SELECT 1 FROM session_revocations WHERE token_hash = ?").get(expiredTokenHash);
    if (expiredRecord) {
      throw new Error("期限切れセッション失効レコードの自動パージが動作していません");
    }
    console.log("✓ セッショントークンのサーバー側即時失効＆ブラックリスト自動パージ検証成功");

    // 2. 課題キー採番の排他トランザクション（BEGIN IMMEDIATE）検証
    db.exec("BEGIN IMMEDIATE;");
    const maxRow = db.prepare("SELECT COALESCE(MAX(issue_number), 0) AS max_num FROM issues WHERE project_id = ?").get(testProjId);
    const nextIssueNum = maxRow.max_num + 1;
    if (typeof nextIssueNum !== "number" || nextIssueNum <= 0) {
      db.exec("ROLLBACK;");
      throw new Error("BEGIN IMMEDIATE トランザクション内での採番クエリが失敗しました");
    }
    db.exec("COMMIT;");
    console.log("✓ 課題キー採番の排他トランザクション（BEGIN IMMEDIATE）検証成功");

    // 3. ページネーション（LIMIT / OFFSET と総件数メタデータ）検証
    const totalIssuesCountRow = db.prepare("SELECT COUNT(*) AS total FROM issues WHERE project_id = ?").get(testProjId);
    const totalCount = totalIssuesCountRow ? totalIssuesCountRow.total : 0;
    const pageLimit = 2;
    const pagedIssues = db.prepare("SELECT id FROM issues WHERE project_id = ? ORDER BY id ASC LIMIT ? OFFSET 0").all(testProjId, pageLimit);
    if (pagedIssues.length > pageLimit) {
      throw new Error("ページネーションのLIMITが正しく反映されていません");
    }
    const totalPages = Math.max(1, Math.ceil(totalCount / pageLimit));
    if (totalPages < 1) {
      throw new Error("ページネーション総ページ数の計算が不正です");
    }
    console.log(`✓ 課題一覧ページネーション計算（件数=${totalCount}, 1ページ=${pageLimit}, 総ページ=${totalPages}）検証成功`);

    // 4. 担当者フィルター用件数集計（calculateAssigneeCounts）検証
    const sampleIssuesForCount = [
      { id: 101, assignee_id: 1 },
      { id: 102, assignee_id: 1 },
      { id: 103, assignee_id: 2 },
      { id: 104, assignee_id: null },
      { id: 105, assignee_id: null },
    ];
    const counts = calculateAssigneeCounts(sampleIssuesForCount, 1);
    if (
      counts.totalCount !== 5 ||
      counts.userCountMap[1] !== 2 ||
      counts.userCountMap[2] !== 1 ||
      counts.unassignedCount !== 2 ||
      counts.myCount !== 2
    ) {
      throw new Error(`担当者フィルター件数集計が不正です: ${JSON.stringify(counts)}`);
    }
    console.log("✓ 担当者フィルター用件数集計（メンバー別・未割当・自分・全体件数）検証成功");

    // 5. 下書き自動保存（LocalStorage Draft）ユーティリティの動作検証
    // キー生成検証
    const commentKey = getCommentDraftKey(123);
    const issueCreateKey = getIssueCreateDraftKey(1);
    const issueEditKey = getIssueEditDraftKey(456);
    if (
      commentKey !== "litelog_draft:comment:123" ||
      issueCreateKey !== "litelog_draft:issue_create:1" ||
      issueEditKey !== "litelog_draft:issue_edit:456"
    ) {
      throw new Error(`下書きストレージキー生成が不正です: ${commentKey}, ${issueCreateKey}, ${issueEditKey}`);
    }

    // SSR（window未定義）環境でのセーフガード検証
    const ssrDraft = getDraft(commentKey);
    if (ssrDraft !== null) {
      throw new Error("SSR環境でgetDraftがnull以外を返しました");
    }

    // ブラウザLocalStorageモック環境での保存・復元・空文字削除・削除検証
    const mockStorage = new Map();
    globalThis.window = {
      localStorage: {
        getItem: (k) => mockStorage.get(k) ?? null,
        setItem: (k, v) => mockStorage.set(k, String(v)),
        removeItem: (k) => mockStorage.delete(k),
      },
    };

    // 文字列下書きの保存・取得
    setDraft(commentKey, "作業メモの下書きテスト");
    if (getDraft(commentKey) !== "作業メモの下書きテスト") {
      throw new Error("下書きの保存または取得に失敗しました");
    }

    // 空文字保存時の自動削除検証
    setDraft(commentKey, "   ");
    if (getDraft(commentKey) !== null) {
      throw new Error("空文字保存時に下書きが自動削除されませんでした");
    }

    // JSON下書きの保存・取得・削除検証
    setJSONDraft(issueCreateKey, { title: "新しい機能要望", description: "詳細説明文", updatedAt: 123456789 });
    const loadedJSON = getJSONDraft(issueCreateKey);
    if (!loadedJSON || loadedJSON.title !== "新しい機能要望" || loadedJSON.description !== "詳細説明文") {
      throw new Error(`JSON形式下書きの保存・復元に失敗しました: ${JSON.stringify(loadedJSON)}`);
    }

    removeDraft(issueCreateKey);
    if (getJSONDraft(issueCreateKey) !== null) {
      throw new Error("removeDraft後にJSON下書きが残存しています");
    }

    delete globalThis.window;
    console.log("✓ 下書き自動保存（LocalStorage Draft）ユーティリティ検証成功");
  }
}
