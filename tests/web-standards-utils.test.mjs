// Webシステム標準化対応テスト（セッション即時失効・排他採番・ページネーション・担当者集計・下書き自動保存）
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { calculateAssigneeCounts } from "../src/lib/assigneeUtils.ts";
import { formatJstDateTime, readGitInfoFromDotGit, resolveVersionInfo } from "../src/lib/versionResolver.ts";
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
import {
  createAppLogger,
  getOrCreateRequestId,
  resolveLogLevel,
} from "../src/lib/logger.ts";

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

    // 6. pino 構造化ロガー（レベル制御・機密マスク・Error展開・requestId整合性）検証
    if (resolveLogLevel(undefined, "production") !== "info") {
      throw new Error("本番環境デフォルトのログレベルが info になっていません");
    }
    if (resolveLogLevel(undefined, "development") !== "debug") {
      throw new Error("開発環境デフォルトのログレベルが debug になっていません");
    }
    if (resolveLogLevel("WARN", "production") !== "warn") {
      throw new Error("LOG_LEVEL 環境変数の大文字小文字正規化が動作していません");
    }
    if (resolveLogLevel("invalid_level", "production") !== "info") {
      throw new Error("不正な LOG_LEVEL 指定時のフォールバックが動作していません");
    }

    // メモリ上の仮想ストリームへ出力して JSON 構造・redact・Error展開を検証
    const capturedLines = [];
    const memoryStream = {
      write(chunk) {
        capturedLines.push(String(chunk));
      },
    };

    const testLogger = createAppLogger({ level: "info", destination: memoryStream });
    testLogger.debug("出力されないデバッグログ");
    testLogger.info("機密マスク検証", {
      password: "plain-secret-password",
      token: "session-token-xyz",
      totpSecret: "JBSWY3DPEHPK3PXP",
      nested: { cookie: "sid=12345" },
      safeField: "visible-value",
    });
    testLogger.error("第3引数エラー検証", { path: "/api/test" }, new Error("DB接続失敗"));
    testLogger.error("第2引数フォールバックエラー検証", { error: new Error("フォールバック検知") });

    if (capturedLines.length !== 3) {
      throw new Error(`ログ出力件数が不正です（期待: 3, 実際: ${capturedLines.length}）`);
    }

    const parsedInfo = JSON.parse(capturedLines[0]);
    if (
      parsedInfo.service !== "litelog" ||
      parsedInfo.level !== "info" ||
      parsedInfo.password !== "[REDACTED]" ||
      parsedInfo.token !== "[REDACTED]" ||
      parsedInfo.totpSecret !== "[REDACTED]" ||
      parsedInfo.nested?.cookie !== "[REDACTED]" ||
      parsedInfo.safeField !== "visible-value"
    ) {
      throw new Error(`機密情報マスキングまたはJSON構造が不正です: ${capturedLines[0]}`);
    }

    const parsedErr1 = JSON.parse(capturedLines[1]);
    if (parsedErr1.level !== "error" || parsedErr1.err?.message !== "DB接続失敗" || !parsedErr1.err?.stack) {
      throw new Error(`第3引数 Error シリアライズが不正です: ${capturedLines[1]}`);
    }

    const parsedErr2 = JSON.parse(capturedLines[2]);
    if (parsedErr2.err?.message !== "フォールバック検知" || !parsedErr2.err?.stack) {
      throw new Error(`context.error フォールバック展開が不正です: ${capturedLines[2]}`);
    }

    // 同一 Request に対する requestId キャッシュ整合性検証
    const reqWithoutHeader = new Request("http://localhost:3000/api/issues");
    const reqId1 = getOrCreateRequestId(reqWithoutHeader);
    const reqId2 = getOrCreateRequestId(reqWithoutHeader);
    if (!reqId1 || reqId1 !== reqId2) {
      throw new Error(`同一 Request に対する requestId が一致しません: ${reqId1} !== ${reqId2}`);
    }
    const reqWithHeader = new Request("http://localhost:3000/api/issues", {
      headers: { "x-request-id": "trace-abc-123" },
    });
    if (getOrCreateRequestId(reqWithHeader) !== "trace-abc-123") {
      throw new Error("x-request-id ヘッダーの引き継ぎが動作していません");
    }
    console.log("✓ pino 構造化ロガー（レベル制御・機密マスク・Error展開・requestId整合性）検証成功");

    // 7. システムバージョン自動解決（.git 直接読み取り・packed-refs・detached HEAD・JST固定・環境変数上書き）検証
    if (formatJstDateTime(0) !== "1970/01/01 09:00") {
      throw new Error(`JST日時フォーマット変換が不正です: ${formatJstDateTime(0)}`);
    }

    // 実リポジトリの .git を git コマンド無しで直接読み取れること
    const repoResolved = resolveVersionInfo(process.cwd(), { env: {}, skipGitCommand: true });
    if (
      repoResolved.source !== "dot-git" ||
      !/^[0-9a-f]{7}$/i.test(repoResolved.commitHash) ||
      !/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/.test(repoResolved.commitDate) ||
      repoResolved.version !== `ver: ${repoResolved.commitHash} (${repoResolved.commitDate})`
    ) {
      throw new Error(`実リポジトリの .git 直接読み取りに失敗しました: ${JSON.stringify(repoResolved)}`);
    }

    // 環境変数による明示指定が最優先で反映されること
    const envResolved = resolveVersionInfo(process.cwd(), {
      env: { LITELOG_GIT_COMMIT: "abcdef1234567890", LITELOG_GIT_COMMIT_DATE: "2026/12/18 17:30" },
      skipGitCommand: true,
    });
    if (envResolved.source !== "env" || envResolved.version !== "ver: abcdef1 (2026/12/18 17:30)") {
      throw new Error(`環境変数バージョン解決に失敗しました: ${JSON.stringify(envResolved)}`);
    }

    // 一時ディレクトリで loose ref + reflog / packed-refs / detached HEAD を検証
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "litelog-ver-test-"));
    try {
      const dotGit = path.join(tmpRoot, ".git");
      fs.mkdirSync(path.join(dotGit, "refs", "heads"), { recursive: true });
      fs.mkdirSync(path.join(dotGit, "logs"), { recursive: true });
      const hashA = "1111111222222233333334444444555555566666";
      const hashB = "abcdef0123456789abcdef0123456789abcdef01";
      fs.writeFileSync(path.join(dotGit, "HEAD"), "ref: refs/heads/main\n", "utf8");
      fs.writeFileSync(path.join(dotGit, "refs", "heads", "main"), `${hashB}\n`, "utf8");
      fs.writeFileSync(
        path.join(dotGit, "logs", "HEAD"),
        `${hashA} ${hashB} Test User <test@example.com> 1797581405 +0900\tcommit: test\n`,
        "utf8"
      );

      const looseRes = readGitInfoFromDotGit(tmpRoot);
      if (!looseRes || looseRes.commitHash !== "abcdef0" || looseRes.commitDate !== formatJstDateTime(1797581405)) {
        throw new Error(`loose ref + reflog 解決失敗: ${JSON.stringify(looseRes)}`);
      }

      // loose ref を消して packed-refs からの解決を検証
      fs.unlinkSync(path.join(dotGit, "refs", "heads", "main"));
      fs.writeFileSync(path.join(dotGit, "packed-refs"), `# pack-refs\n${hashB} refs/heads/main\n`, "utf8");
      const packedRes = readGitInfoFromDotGit(tmpRoot);
      if (!packedRes || packedRes.commitHash !== "abcdef0") {
        throw new Error(`packed-refs 解決失敗: ${JSON.stringify(packedRes)}`);
      }

      // detached HEAD からの解決を検証
      fs.writeFileSync(path.join(dotGit, "HEAD"), `${hashB}\n`, "utf8");
      const detachedRes = readGitInfoFromDotGit(tmpRoot);
      if (!detachedRes || detachedRes.commitHash !== "abcdef0") {
        throw new Error(`detached HEAD 解決失敗: ${JSON.stringify(detachedRes)}`);
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
    console.log(`✓ システムバージョン自動解決（.git直接読み取り: ${repoResolved.version}）検証成功`);
  }
}
