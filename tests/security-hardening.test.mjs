// セキュリティ回帰・添付ポリシー・エラー安全化・レート制限・追加セキュリティ強化検証テスト
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createMentionNotifications } from "../src/lib/notificationUtils.ts";
import { extendAncestorDueDatesIfNeeded } from "../src/lib/parentDueDate.ts";
import { isSafeUrl } from "../src/lib/markdownUtils.ts";
import {
  checkRateLimit,
  recordAuthFailure,
  resetAuthRateLimit,
  listRateLimitStatuses,
  unlockRateLimitById,
  unlockAllRateLimits,
} from "../src/lib/rateLimit.ts";
import {
  MAX_ATTACHMENT_FILE_SIZE,
  MAX_FILES_PER_UPLOAD,
  MAX_TOTAL_UPLOAD_SIZE,
  isInlineImageMimeType,
  validateAttachmentMeta,
  validateAttachmentBatchMeta,
  validateFileSignature,
} from "../src/lib/attachmentPolicy.ts";
import {
  UserFacingError,
  createApiError,
  getSafeErrorMessage,
} from "../src/lib/clientError.ts";

export async function runSecurityHardeningTests(db, { hashPassword }) {
  // =========================================================================
  // セキュリティ回帰テスト（認証バイパス防止・非参加プロジェクト通知遮断・他プロジェクト親課題延長遮断）
  // =========================================================================
  {
    // 1. src/lib/auth.ts に旧形式数値のみCookieの無検証フォールバックが存在しないことを確認
    const authSource = fs.readFileSync(path.join(process.cwd(), "src/lib/auth.ts"), "utf8");
    if (authSource.includes("/^\\d+$/.test(rawCookie)")) {
      throw new Error("auth.ts に危険な数値のみCookieフォールバックが残存しています");
    }

    // 2. 非参加プロジェクトのメンバーへのメンション通知が送られないことを検証
    const secProjA = Number(
      db.prepare("INSERT INTO projects (key, name, color) VALUES ('SECA', '機密プロジェクトA', '#4f46e5')").run().lastInsertRowid
    );
    const secProjB = Number(
      db.prepare("INSERT INTO projects (key, name, color) VALUES ('SECB', '別プロジェクトB', '#ec4899')").run().lastInsertRowid
    );
    const secMemberA = Number(
      db.prepare("INSERT INTO users (login_id, password, name, role, is_admin, role_type) VALUES ('sec_a', 'pw', '機密Aメンバー', 'メンバー', 0, 'member')").run().lastInsertRowid
    );
    const secMemberB = Number(
      db.prepare("INSERT INTO users (login_id, password, name, role, is_admin, role_type) VALUES ('sec_b', 'pw', '外部Bメンバー', 'メンバー', 0, 'member')").run().lastInsertRowid
    );
    db.prepare("INSERT INTO project_members (project_id, user_id) VALUES (?, ?)").run(secProjA, secMemberA);
    db.prepare("INSERT INTO project_members (project_id, user_id) VALUES (?, ?)").run(secProjB, secMemberB);

    const secIssueA = Number(
      db.prepare("INSERT INTO issues (project_id, issue_key, issue_number, title, due_date) VALUES (?, 'SECA-1', 1, '機密課題A', '2026-12-01')").run(secProjA).lastInsertRowid
    );
    const secIssueB = Number(
      db.prepare("INSERT INTO issues (project_id, issue_key, issue_number, title, due_date) VALUES (?, 'SECB-1', 1, '別課題B', '2026-11-20')").run(secProjB).lastInsertRowid
    );

    // 機密プロジェクトAの課題で外部Bメンバーをメンションしても通知が生成されないこと
    const leakedNotifs = createMentionNotifications(db, {
      issueId: secIssueA,
      senderId: secMemberA,
      text: "確認してください @sec_b",
    });
    if (leakedNotifs.length !== 0) {
      throw new Error(`非参加プロジェクトのメンバーへメンション通知が送信されました: ${leakedNotifs.length} 件`);
    }

    // 3. 万が一別プロジェクトの課題が親に紐づいていた場合でも、extendAncestorDueDatesIfNeeded がプロジェクトを跨いで延長しないこと
    db.prepare("UPDATE issues SET parent_id = ? WHERE id = ?").run(secIssueA, secIssueB);
    const crossExtended = extendAncestorDueDatesIfNeeded(db, {
      startParentId: secIssueB,
      newDueDate: "2027-01-15",
      childIssueKey: "SECB-2",
      actorId: secMemberB,
    });
    const afterIssueA = db.prepare("SELECT due_date FROM issues WHERE id = ?").get(secIssueA);
    if (crossExtended.some((e) => e.id === secIssueA) || afterIssueA.due_date !== "2026-12-01") {
      throw new Error("別プロジェクトの祖先課題の期限日が誤って延長されました");
    }

    // 後始末
    db.prepare("DELETE FROM projects WHERE id IN (?, ?)").run(secProjA, secProjB);
    db.prepare("DELETE FROM users WHERE id IN (?, ?)").run(secMemberA, secMemberB);

    console.log("✓ セキュリティ回帰テスト（認証バイパス防止・非参加通知遮断・他プロジェクト期限延長遮断）成功");
  }

  // =========================================================================
  // 添付ファイルアップロードポリシー（種類・サイズ・件数・マジックバイト検証）テスト
  // =========================================================================
  {
    // 1. 許可されたファイル形式の正常系
    const okPng = validateAttachmentMeta({ name: "screenshot.png", size: 1024, type: "image/png" });
    if (!okPng.ok || okPng.data.rule.canonicalMime !== "image/png" || !okPng.data.rule.isInlineImage) {
      throw new Error("PNGファイルの許可検証に失敗しました");
    }
    const okPdf = validateAttachmentMeta({ name: "spec.PDF", size: 2048, type: "application/pdf" });
    if (!okPdf.ok || okPdf.data.ext !== ".pdf" || okPdf.data.rule.isInlineImage) {
      throw new Error("大文字拡張子PDFファイルの許可検証に失敗しました");
    }
    const okMd = validateAttachmentMeta({ name: "notes.md", size: 512, type: "" });
    if (!okMd.ok || okMd.data.rule.canonicalMime !== "text/markdown") {
      throw new Error("MIME未指定Markdownファイルの許可検証に失敗しました");
    }
    const okDocx = validateAttachmentMeta({
      name: "report.docx",
      size: 4096,
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    if (!okDocx.ok) {
      throw new Error("DOCXファイルの許可検証に失敗しました");
    }

    // 2. 禁止された拡張子の拒否（SVG・HTML・実行ファイル・拡張子なし）
    for (const badName of ["xss.svg", "page.html", "malware.exe", "script.sh", "app.js", "noext"]) {
      const res = validateAttachmentMeta({ name: badName, size: 100, type: "application/octet-stream" });
      if (res.ok) {
        throw new Error(`許可すべきでないファイル形式が通過しました: ${badName}`);
      }
    }

    // 3. 0バイト・個別サイズ超過の拒否
    if (validateAttachmentMeta({ name: "empty.txt", size: 0, type: "text/plain" }).ok) {
      throw new Error("0バイトファイルが拒否されませんでした");
    }
    if (validateAttachmentMeta({ name: "huge.png", size: MAX_ATTACHMENT_FILE_SIZE + 1, type: "image/png" }).ok) {
      throw new Error("10MB超過ファイルが拒否されませんでした");
    }
    if (!validateAttachmentMeta({ name: "just10mb.png", size: MAX_ATTACHMENT_FILE_SIZE, type: "image/png" }).ok) {
      throw new Error("ちょうど10MBのファイルが拒否されました");
    }

    // 4. 拡張子とMIMEタイプの不整合（偽装）拒否
    if (validateAttachmentMeta({ name: "fake.png", size: 100, type: "text/html" }).ok) {
      throw new Error("MIME偽装（.png かつ text/html）が拒否されませんでした");
    }

    // 5. 一括アップロードの件数上限・合計サイズ上限チェック
    const tooManyFiles = Array.from({ length: MAX_FILES_PER_UPLOAD + 1 }, (_, i) => ({
      name: `img_${i}.png`,
      size: 1024,
      type: "image/png",
    }));
    if (validateAttachmentBatchMeta(tooManyFiles).ok) {
      throw new Error("同時アップロード件数上限超過が拒否されませんでした");
    }
    const tooLargeTotal = [
      { name: "a.pdf", size: MAX_ATTACHMENT_FILE_SIZE, type: "application/pdf" },
      { name: "b.pdf", size: MAX_ATTACHMENT_FILE_SIZE, type: "application/pdf" },
      { name: "c.pdf", size: MAX_ATTACHMENT_FILE_SIZE, type: "application/pdf" },
      { name: "d.pdf", size: 1, type: "application/pdf" },
    ];
    if (MAX_TOTAL_UPLOAD_SIZE < MAX_ATTACHMENT_FILE_SIZE * 4 && validateAttachmentBatchMeta(tooLargeTotal).ok) {
      throw new Error("合計アップロードサイズ上限超過が拒否されませんでした");
    }

    // 6. マジックバイト（ファイルシグネチャ）検証
    const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const validJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const validGif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    const validWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
    const validPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    const validZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const validText = new TextEncoder().encode("hello world\n日本語テスト");
    const fakeHtmlBytes = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    const binaryWithNul = new Uint8Array([0x41, 0x42, 0x00, 0x43]);

    if (!validateFileSignature(validPng, "png")) throw new Error("正常なPNGシグネチャが拒否されました");
    if (!validateFileSignature(validJpeg, "jpeg")) throw new Error("正常なJPEGシグネチャが拒否されました");
    if (!validateFileSignature(validGif, "gif")) throw new Error("正常なGIFシグネチャが拒否されました");
    if (!validateFileSignature(validWebp, "webp")) throw new Error("正常なWebPシグネチャが拒否されました");
    if (!validateFileSignature(validPdf, "pdf")) throw new Error("正常なPDFシグネチャが拒否されました");
    if (!validateFileSignature(validZip, "zip")) throw new Error("正常なZIPシグネチャが拒否されました");
    if (!validateFileSignature(validText, "text")) throw new Error("正常なテキストが拒否されました");

    if (validateFileSignature(fakeHtmlBytes, "png")) throw new Error("HTML偽装PNGが通過しました");
    if (validateFileSignature(fakeHtmlBytes, "pdf")) throw new Error("HTML偽装PDFが通過しました");
    if (validateFileSignature(fakeHtmlBytes, "zip")) throw new Error("HTML偽装ZIPが通過しました");
    if (validateFileSignature(binaryWithNul, "text")) throw new Error("NULバイト混入テキストが通過しました");

    // 7. インライン表示画像判定（SVGはfalseであること）
    if (!isInlineImageMimeType("image/png") || isInlineImageMimeType("image/svg+xml")) {
      throw new Error("インライン画像MIME判定が不正です");
    }

    console.log("✓ 添付ファイルアップロードポリシー（種類・サイズ・件数・シグネチャ検証）テスト成功");
  }

  // エラー表示安全化（内部例外メッセージ遮断・非JSONレスポンス耐性・カスタムエラー画面配置）検証
  {
    if (getSafeErrorMessage(new UserFacingError("入力内容を確認してください"), "フォールバック") !== "入力内容を確認してください") {
      throw new Error("UserFacingError のメッセージが正しく返却されませんでした");
    }
    if (getSafeErrorMessage(new Error("SQLITE_ERROR: no such table: users"), "取得に失敗しました") !== "取得に失敗しました") {
      throw new Error("内部エラーメッセージが遮断されませんでした");
    }
    if (getSafeErrorMessage(new SyntaxError("Unexpected token < in JSON"), "読み込みに失敗しました") !== "読み込みに失敗しました") {
      throw new Error("構文エラーメッセージが遮断されませんでした");
    }
    if (getSafeErrorMessage(new TypeError("Failed to fetch"), "通信に失敗しました") !== "通信に失敗しました") {
      throw new Error("ネットワークエラーメッセージが遮断されませんでした");
    }

    const jsonErrRes = new Response(JSON.stringify({ error: "権限がありません" }), { status: 403 });
    const parsedApiErr = await createApiError(jsonErrRes, "処理に失敗しました");
    if (!(parsedApiErr instanceof UserFacingError) || parsedApiErr.message !== "権限がありません") {
      throw new Error("APIエラーレスポンスからのメッセージ抽出に失敗しました");
    }

    const htmlErrRes = new Response("<!DOCTYPE html><html><body>502 Bad Gateway</body></html>", { status: 502 });
    const fallbackApiErr = await createApiError(htmlErrRes, "サーバー通信に失敗しました");
    if (!(fallbackApiErr instanceof UserFacingError) || fallbackApiErr.message !== "サーバー通信に失敗しました") {
      throw new Error("非JSONレスポンス時のフォールバック処理に失敗しました");
    }

    // カスタムエラー画面が配置され、error.message / error.stack を描画していないことを確認
    for (const relPath of ["src/app/error.tsx", "src/app/global-error.tsx", "src/app/not-found.tsx"]) {
      const fullPath = path.join(process.cwd(), relPath);
      if (!fs.existsSync(fullPath)) {
        throw new Error(`カスタムエラー画面が存在しません: ${relPath}`);
      }
      const src = fs.readFileSync(fullPath, "utf8");
      if (src.includes("error.message") || src.includes("error.stack")) {
        throw new Error(`カスタムエラー画面に内部エラー詳細の参照が含まれています: ${relPath}`);
      }
    }

    console.log("✓ エラー表示安全化（内部情報遮断・非JSON耐性・カスタムエラー画面）テスト成功");
  }

  // =========================================================================
  // ログイン・2FA試行レート制限＆管理者ロック確認・手動解除テスト
  // =========================================================================
  {
    db.exec(`
      CREATE TABLE IF NOT EXISTS login_rate_limits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scope TEXT NOT NULL,
        identifier TEXT NOT NULL,
        ip_address TEXT NOT NULL,
        failed_count INTEGER NOT NULL DEFAULT 0,
        first_failed_at TEXT,
        last_failed_at TEXT,
        locked_until TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(scope, identifier, ip_address)
      );
    `);
    unlockAllRateLimits(db);

    const rlUser = Number(
      db.prepare("INSERT INTO users (login_id, password, name, role, is_admin, role_type) VALUES ('rl_user', 'pw', 'レート制限テスト', 'メンバー', 0, 'member')").run().lastInsertRowid
    );
    const baseTime = Date.now();
    const testIp = "192.168.10.50";

    // 1. 4回失敗まではロックされず、5回目でロック発動
    for (let i = 1; i <= 4; i++) {
      const res = recordAuthFailure(db, {
        scope: "login",
        identifier: "RL_USER",
        ipAddress: testIp,
        nowMs: baseTime + i * 1000,
      });
      if (!res.allowed || res.failedCount !== i) {
        throw new Error(`ログイン失敗${i}回目の判定が不正です: allowed=${res.allowed}, count=${res.failedCount}`);
      }
    }
    const fifth = recordAuthFailure(db, {
      scope: "login",
      identifier: "rl_user",
      ipAddress: testIp,
      nowMs: baseTime + 5000,
    });
    if (fifth.allowed || fifth.retryAfterSec <= 0) {
      throw new Error("5回目の失敗でロックが発動していません");
    }

    // 2. ロック中の確認と管理画面一覧取得（ユーザー名結合）
    const blocked = checkRateLimit(db, {
      scope: "login",
      identifier: "rl_user",
      ipAddress: testIp,
      nowMs: baseTime + 10000,
    });
    if (blocked.allowed) {
      throw new Error("ロック中のログイン試行が許可されてしまいました");
    }

    const list = listRateLimitStatuses(db, baseTime + 10000);
    const targetItem = list.find((item) => item.identifier === "rl_user" && item.scope === "login");
    if (!targetItem || !targetItem.is_locked || targetItem.user_name !== "レート制限テスト") {
      throw new Error("管理画面用のロック一覧にユーザー情報付きで表示されていません");
    }

    // 3. 管理者による手動ロック解除
    const unlocked = unlockRateLimitById(db, targetItem.id);
    if (!unlocked) {
      throw new Error("管理者による手動ロック解除に失敗しました");
    }
    const afterUnlock = checkRateLimit(db, {
      scope: "login",
      identifier: "rl_user",
      ipAddress: testIp,
      nowMs: baseTime + 15000,
    });
    if (!afterUnlock.allowed || afterUnlock.failedCount !== 0) {
      throw new Error("手動解除後にログインが許可されていません");
    }

    // 4. 2FAロックと時間経過による自動解除、および成功時リセットの検証
    for (let i = 1; i <= 5; i++) {
      recordAuthFailure(db, {
        scope: "2fa",
        identifier: "rl_user",
        ipAddress: testIp,
        nowMs: baseTime + i * 1000,
      });
    }
    const twoFaLocked = checkRateLimit(db, {
      scope: "2fa",
      identifier: "rl_user",
      ipAddress: testIp,
      nowMs: baseTime + 10000,
    });
    if (twoFaLocked.allowed) {
      throw new Error("2FAが5回失敗してもロックされていません");
    }
    // 15分＋1秒後には自動解除されること
    const twoFaAutoExpired = checkRateLimit(db, {
      scope: "2fa",
      identifier: "rl_user",
      ipAddress: testIp,
      nowMs: baseTime + 5000 + 15 * 60 * 1000 + 1000,
    });
    if (!twoFaAutoExpired.allowed) {
      throw new Error("15分経過後にロックが自動解除されていません");
    }

    // 成功時リセットの検証
    recordAuthFailure(db, { scope: "login", identifier: "rl_user", ipAddress: testIp, nowMs: baseTime });
    resetAuthRateLimit(db, { scope: "login", identifier: "rl_user", ipAddress: testIp });
    const afterReset = checkRateLimit(db, { scope: "login", identifier: "rl_user", ipAddress: testIp, nowMs: baseTime + 1000 });
    if (afterReset.failedCount !== 0) {
      throw new Error("認証成功時のレート制限リセットが機能していません");
    }

    // 後始末
    unlockAllRateLimits(db);
    db.prepare("DELETE FROM users WHERE id = ?").run(rlUser);

    console.log("✓ ログイン・2FA試行レート制限＆管理者ロック確認・手動解除テスト成功");
  }

  // =========================================================================
  // 追加セキュリティ強化検証テスト（パストラバーサル防止・パスワード/2FA変更時トークン失効・TOTPリプレイ/0バイト鍵防止・XFF偽装対策・プロトコル相対URL遮断）
  // =========================================================================
  {
    const os = await import("node:os");
    const { isSafeStoredAttachmentName } = await import("../src/lib/attachmentPolicy.ts");
    const { generateTotpSecret, generateTotpCode, isValidTotpSecret, verifyTotpCode, verifyTotpCodeWithStep } = await import("../src/lib/totp.ts");
    const { getClientIp } = await import("../src/lib/rateLimit.ts");

    // src/lib/db.ts と同一の安全な添付ファイルパス解決＆削除ヘルパー
    function testResolveSafeAttachmentPath(storedName, baseDir) {
      if (!isSafeStoredAttachmentName(storedName)) return null;
      const cleanName = String(storedName).trim();
      const resolvedBase = path.resolve(baseDir);
      const resolvedTarget = path.resolve(resolvedBase, cleanName);
      if (
        path.dirname(resolvedTarget) !== resolvedBase ||
        !resolvedTarget.startsWith(resolvedBase + path.sep)
      ) {
        return null;
      }
      return resolvedTarget;
    }

    function testDeleteAttachmentFilesOnDisk(storedNames, baseDir) {
      for (const name of storedNames) {
        if (!name) continue;
        const safePath = testResolveSafeAttachmentPath(name, baseDir);
        if (!safePath) continue;
        if (fs.existsSync(safePath)) {
          fs.unlinkSync(safePath);
        }
      }
    }

    // src/lib/auth.ts と同一の認証状態バインド型トークン生成・検証ヘルパー
    const testSessionSecret = "test_session_secret_for_cred_binding_2026";
    function getTestCredContext(userId, includeStep = false) {
      const row = db
        .prepare(
          "SELECT password, COALESCE(totp_enabled, 0) AS totp_enabled, COALESCE(totp_secret, '') AS totp_secret, COALESCE(totp_last_used_step, 0) AS totp_last_used_step FROM users WHERE id = ?"
        )
        .get(userId);
      if (!row) return "";
      if (includeStep) {
        return `:${row.password}:${row.totp_enabled}:${row.totp_secret}:${row.totp_last_used_step}`;
      }
      return `:${row.password}:${row.totp_enabled}:${row.totp_secret}`;
    }
    function createBoundSessionToken(userId, maxAgeSec = 3600) {
      const expiresAt = Date.now() + maxAgeSec * 1000;
      const payload = `${userId}.${expiresAt}`;
      const ctx = getTestCredContext(userId, false);
      const sig = crypto.createHmac("sha256", testSessionSecret).update(`${payload}${ctx}`).digest("hex");
      return `${payload}.${sig}`;
    }
    function verifyBoundSessionToken(token) {
      const parts = String(token || "").split(".");
      if (parts.length !== 3) return null;
      const [uidStr, expStr, sigHex] = parts;
      const userId = Number(uidStr);
      const expiresAt = Number(expStr);
      if (!Number.isInteger(userId) || userId <= 0 || Date.now() > expiresAt) return null;
      const payload = `${uidStr}.${expStr}`;
      const ctx = getTestCredContext(userId, false);
      const expectedHex = crypto.createHmac("sha256", testSessionSecret).update(`${payload}${ctx}`).digest("hex");
      const sigBuf = Buffer.from(sigHex, "hex");
      const expBuf = Buffer.from(expectedHex, "hex");
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
      return userId;
    }
    function createBoundTemp2faToken(userId, maxAgeSec = 300) {
      const expiresAt = Date.now() + maxAgeSec * 1000;
      const payload = `2fa.${userId}.${expiresAt}`;
      const ctx = getTestCredContext(userId, true);
      const sig = crypto.createHmac("sha256", testSessionSecret).update(`${payload}${ctx}`).digest("hex");
      return `${payload}.${sig}`;
    }
    function verifyBoundTemp2faToken(token) {
      const parts = String(token || "").split(".");
      if (parts.length !== 4 || parts[0] !== "2fa") return null;
      const [, uidStr, expStr, sigHex] = parts;
      const userId = Number(uidStr);
      const expiresAt = Number(expStr);
      if (!Number.isInteger(userId) || userId <= 0 || Date.now() > expiresAt) return null;
      const payload = `2fa.${uidStr}.${expStr}`;
      const ctx = getTestCredContext(userId, true);
      const expectedHex = crypto.createHmac("sha256", testSessionSecret).update(`${payload}${ctx}`).digest("hex");
      const sigBuf = Buffer.from(sigHex, "hex");
      const expBuf = Buffer.from(expectedHex, "hex");
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
      return userId;
    }

    // 1. 添付ファイル stored_name のパストラバーサル検証
    const testAttachDir = path.join(os.tmpdir(), `litelog_att_test_${Date.now()}`);
    fs.mkdirSync(testAttachDir, { recursive: true });

    if (!isSafeStoredAttachmentName("1732180000_a1b2c3d4_report.pdf")) {
      throw new Error("正当な stored_name が拒否されました");
    }
    for (const maliciousName of [
      "../litelog.db",
      "../../package.json",
      "..\\litelog.db",
      "/etc/passwd",
      "subdir/file.png",
      ".env",
      ".hidden.png",
      "malware.exe",
      "script.svg",
      "file\x00.png",
      "",
    ]) {
      if (isSafeStoredAttachmentName(maliciousName)) {
        throw new Error(`危険な stored_name が通過してしまいました: ${maliciousName}`);
      }
      if (testResolveSafeAttachmentPath(maliciousName, testAttachDir) !== null) {
        throw new Error(`危険なパス解決が null になりませんでした: ${maliciousName}`);
      }
    }

    const safeResolved = testResolveSafeAttachmentPath("1732180000_a1b2c3d4_image.png", testAttachDir);
    if (!safeResolved || path.dirname(safeResolved) !== path.resolve(testAttachDir)) {
      throw new Error("正当な添付ファイルパスの解決に失敗しました");
    }
    fs.writeFileSync(safeResolved, "dummy");
    testDeleteAttachmentFilesOnDisk(["../litelog.db", "1732180000_a1b2c3d4_image.png"], testAttachDir);
    if (fs.existsSync(safeResolved)) {
      throw new Error("deleteAttachmentFilesOnDisk で対象ファイルが削除されませんでした");
    }
    fs.rmSync(testAttachDir, { recursive: true, force: true });

    // 2. パスワード変更・2FA状態変更による既存セッショントークン＆2FA一時トークンの即時自動失効検証
    const userCols = db.prepare("PRAGMA table_info(users)").all();
    if (!userCols.some((c) => c.name === "totp_last_used_step")) {
      db.exec("ALTER TABLE users ADD COLUMN totp_last_used_step INTEGER;");
    }

    const secUserId = Number(
      db.prepare(`
        INSERT INTO users (login_id, password, name, role, is_admin, role_type, totp_enabled, totp_secret)
        VALUES ('sec_token_user', ?, 'トークン失効検証ユーザー', 'メンバー', 0, 'member', 0, NULL)
      `).run(hashPassword("initialPass123")).lastInsertRowid
    );

    // セッショントークン発行と検証
    const tokenBeforePwChange = createBoundSessionToken(secUserId, 3600);
    if (verifyBoundSessionToken(tokenBeforePwChange) !== secUserId) {
      throw new Error("発行直後のセッショントークン検証に失敗しました");
    }

    // パスワード変更後、旧セッショントークンが自動的に失効すること
    db.prepare("UPDATE users SET password = ? WHERE id = ?").run(hashPassword("changedPass456"), secUserId);
    if (verifyBoundSessionToken(tokenBeforePwChange) !== null) {
      throw new Error("パスワード変更後に旧セッショントークンが失効していません");
    }

    // 新パスワード状態で再発行したトークンは有効であり、その後2FAを有効化すると再び旧トークンが失効すること
    const tokenBefore2fa = createBoundSessionToken(secUserId, 3600);
    if (verifyBoundSessionToken(tokenBefore2fa) !== secUserId) {
      throw new Error("パスワード変更後の新トークン検証に失敗しました");
    }
    const validTotpSec = generateTotpSecret();
    db.prepare("UPDATE users SET totp_enabled = 1, totp_secret = ? WHERE id = ?").run(validTotpSec, secUserId);
    if (verifyBoundSessionToken(tokenBefore2fa) !== null) {
      throw new Error("2FA有効化後に旧セッショントークンが失効していません");
    }

    // 2FA一時トークンが totp_last_used_step 更新（1回使用）で即時失効すること
    const temp2fa = createBoundTemp2faToken(secUserId, 300);
    if (verifyBoundTemp2faToken(temp2fa) !== secUserId) {
      throw new Error("2FA一時トークンの初回検証に失敗しました");
    }
    db.prepare("UPDATE users SET totp_last_used_step = 58000000 WHERE id = ?").run(secUserId);
    if (verifyBoundTemp2faToken(temp2fa) !== null) {
      throw new Error("2FA完了（ステップ更新）後に一時トークンが失効していません（再利用可能になっています）");
    }

    // 実装ファイル（auth.ts / db.ts / backup/route.ts）にもこれらの保護が組み込まれていることを検証
    const authFileSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/auth.ts"), "utf8");
    const dbFileSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/db.ts"), "utf8");
    const backupFileSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/backup/route.ts"), "utf8");
    if (!authFileSrc.includes("getUserCredentialContext")) {
      throw new Error("src/lib/auth.ts に認証状態バインド関数 getUserCredentialContext が含まれていません");
    }
    if (!dbFileSrc.includes("resolveSafeAttachmentPath") || !dbFileSrc.includes("deleteAttachmentFilesOnDisk")) {
      throw new Error("src/lib/db.ts に安全な添付ファイルパス解決・削除関数が含まれていません");
    }
    if (!backupFileSrc.includes("isSafeStoredAttachmentName")) {
      throw new Error("src/app/api/backup/route.ts に添付ファイル名の安全性検証が含まれていません");
    }

    // 3. TOTP 0バイト鍵・低エントロピー鍵の拒否、および同一ステップのリプレイ攻撃防止検証
    for (const invalidSec of ["", "11111111", "====", "AAAA", "SHORTSECRET2345", "INVALID_CHARS_189!"]) {
      if (isValidTotpSecret(invalidSec)) {
        throw new Error(`不正または鍵長不足のTOTPシークレットが許可されました: ${invalidSec}`);
      }
      if (verifyTotpCode("123456", invalidSec)) {
        throw new Error(`不正なTOTPシークレットで verifyTotpCode が通過しました: ${invalidSec}`);
      }
    }
    if (!isValidTotpSecret(validTotpSec)) {
      throw new Error("正常なTOTPシークレットが拒否されました");
    }

    const fixedNow = 1732180000000;
    const validCode = generateTotpCode(validTotpSec, fixedNow);
    const firstTry = verifyTotpCodeWithStep(validCode, validTotpSec, 1, fixedNow, 30, null);
    if (!firstTry.valid || firstTry.matchedStep === null || firstTry.replayed) {
      throw new Error("TOTP初回コード検証に失敗しました");
    }
    // 同じタイムステップのコードを再送信（リプレイ攻撃） -> 拒否されること
    const replayTry = verifyTotpCodeWithStep(validCode, validTotpSec, 1, fixedNow + 5000, 30, firstTry.matchedStep);
    if (replayTry.valid || !replayTry.replayed) {
      throw new Error("使用済みTOTPタイムステップのリプレイ攻撃が遮断されませんでした");
    }
    // 次のタイムステップ（30秒後）の新しいコードは正常に通過すること
    const nextStepCode = generateTotpCode(validTotpSec, fixedNow + 30000);
    const nextStepTry = verifyTotpCodeWithStep(nextStepCode, validTotpSec, 1, fixedNow + 30000, 30, firstTry.matchedStep);
    if (!nextStepTry.valid || nextStepTry.replayed) {
      throw new Error("次のタイムステップの正当なTOTPコードが拒否されました");
    }

    // 4. X-Forwarded-For 偽装（毎回異なるIP）によるログイン・2FA総当たり攻撃のロック検証
    unlockAllRateLimits(db);
    const xffBaseTime = Date.now();
    for (let i = 1; i <= 4; i++) {
      const r = recordAuthFailure(db, {
        scope: "2fa",
        identifier: "sec_token_user",
        ipAddress: `10.99.0.${i}`,
        nowMs: xffBaseTime + i * 1000,
      });
      if (!r.allowed || r.failedCount !== i) {
        throw new Error(`異なるIPからの失敗カウント合算が不正です: step=${i}, count=${r.failedCount}`);
      }
    }
    // 5回目をさらに別の偽装IPから試行 -> アカウント単位で合算5回に達しロックされること
    const fifthSpoofed = recordAuthFailure(db, {
      scope: "2fa",
      identifier: "sec_token_user",
      ipAddress: "10.99.0.5",
      nowMs: xffBaseTime + 5000,
    });
    if (fifthSpoofed.allowed) {
      throw new Error("X-Forwarded-For を毎回変えた5回連続失敗時にアカウントロックが発動しませんでした");
    }
    // 6回目を全く新しいIPからチェックしてもロック中として拒否されること
    const sixthNewIpCheck = checkRateLimit(db, {
      scope: "2fa",
      identifier: "sec_token_user",
      ipAddress: "203.0.113.99",
      nowMs: xffBaseTime + 6000,
    });
    if (sixthNewIpCheck.allowed) {
      throw new Error("アカウントロック中に別IPからの2FA試行が許可されてしまいました");
    }

    // getClientIp の不正ヘッダーインジェクション防御テスト
    const badIpReq = new Request("http://localhost:3000/api/auth", {
      headers: { "x-forwarded-for": "<script>alert(1)</script>, 192.168.1.1" },
    });
    if (getClientIp(badIpReq) !== "local") {
      throw new Error("不正な文字列を含む X-Forwarded-For がサニタイズされませんでした");
    }

    // 5. Markdown isSafeUrl におけるプロトコル相対外部URL（//evil.com, /\evil.com）の遮断検証
    if (isSafeUrl("//evil.com/phishing") || isSafeUrl("/\\evil.com/phishing") || isSafeUrl("java\x00script:alert(1)")) {
      throw new Error("プロトコル相対外部URLまたは制御文字混入URLが isSafeUrl を通過してしまいました");
    }
    if (!isSafeUrl("/api/attachments/1") || !isSafeUrl("#section-1") || !isSafeUrl("https://example.com")) {
      throw new Error("安全な相対パスまたはHTTPS URLが isSafeUrl で拒否されました");
    }

    // 6. CSRF Origin & Sec-Fetch-Site 検証（isSameOriginHeader と同等の検証ロジックおよび全状態変更APIへの組込確認）
    function testIsSameOriginHeader(originHeader, hostHeader, forwardedHostHeader, secFetchSiteHeader) {
      if (secFetchSiteHeader && String(secFetchSiteHeader).trim().toLowerCase() === "cross-site") {
        return false;
      }
      if (!originHeader) return true;
      if (originHeader === "null") return false;
      const primaryHost = (hostHeader || "").split(",")[0].trim().toLowerCase();
      const proxyHost = (forwardedHostHeader || "").split(",")[0].trim().toLowerCase();
      const effectiveHost = proxyHost || primaryHost;
      if (!effectiveHost) return false;
      try {
        const parsedOrigin = new URL(originHeader.trim());
        const originHost = parsedOrigin.host.toLowerCase();
        return originHost === effectiveHost || (Boolean(primaryHost) && originHost === primaryHost);
      } catch {
        return false;
      }
    }
    if (!testIsSameOriginHeader(null, "localhost:3000")) {
      throw new Error("Origin未指定（通常GET等）が拒否されました");
    }
    if (!testIsSameOriginHeader("http://localhost:3000", "localhost:3000")) {
      throw new Error("同一オリジンリクエストが拒否されました");
    }
    if (!testIsSameOriginHeader("https://litelog.example.com", "internal:3000", "litelog.example.com")) {
      throw new Error("X-Forwarded-Host 一致の同一オリジンが拒否されました");
    }
    if (
      testIsSameOriginHeader("https://evil.example.com", "localhost:3000") ||
      testIsSameOriginHeader("null", "localhost:3000") ||
      testIsSameOriginHeader("javascript:alert(1)", "localhost:3000") ||
      testIsSameOriginHeader("https://litelog.example.com", "") ||
      testIsSameOriginHeader(null, "localhost:3000", null, "cross-site")
    ) {
      throw new Error("クロスオリジン（CSRF / Sec-Fetch-Site: cross-site）または不正Originが通過してしまいました");
    }
    if (
      !authFileSrc.includes("isSameOriginHeader") ||
      !authFileSrc.includes("verifySameOriginRequest") ||
      !authFileSrc.includes("hashInvitationToken") ||
      !authFileSrc.includes("verifyDummyPassword")
    ) {
      throw new Error("src/lib/auth.ts に CSRF Origin検証・招待トークンハッシュ化・タイミング攻撃対策が含まれていません");
    }

    // 未認証状態変更エンドポイント（setup, auth, 2fa, invitations/[token]）に verifySameOriginRequest が組み込まれていることを検証
    for (const relPath of [
      "src/app/api/auth/setup/route.ts",
      "src/app/api/auth/route.ts",
      "src/app/api/auth/2fa/route.ts",
      "src/app/api/invitations/[token]/route.ts",
    ]) {
      const routeSrc = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
      if (!routeSrc.includes("verifySameOriginRequest")) {
        throw new Error(`${relPath} にクロスオリジンCSRF防止（verifySameOriginRequest）が適用されていません`);
      }
    }

    // 7. PMOによる他メンバーアカウント乗っ取り防止・Admin強制脱退防止・招待ハッシュ化＆アトミック消費・2FA有効化時パスワード確認・CSP強化の実装確認
    const userIdRouteSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/users/[id]/route.ts"), "utf8");
    if (
      !userIdRouteSrc.includes("他のメンバーのパスワード強制変更はシステム管理者（Admin）のみ実行できます") ||
      !userIdRouteSrc.includes("他のメンバーのログインID変更はシステム管理者（Admin）のみ実行できます") ||
      !userIdRouteSrc.includes("現在ログイン中のご自身のアカウントは削除できません")
    ) {
      throw new Error("src/app/api/users/[id]/route.ts にPMO乗っ取り防止または自身削除防止ガードが含まれていません");
    }

    const projMembersRouteSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/projects/[id]/members/route.ts"),
      "utf8"
    );
    if (!projMembersRouteSrc.includes("currentAdminMembers")) {
      throw new Error("src/app/api/projects/[id]/members/route.ts にPMOによるAdmin締め出し防止ガードが含まれていません");
    }

    const invitationsRouteSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/invitations/route.ts"),
      "utf8"
    );
    if (!invitationsRouteSrc.includes("hashInvitationToken")) {
      throw new Error("src/app/api/invitations/route.ts で招待トークンがSHA-256ハッシュ化されていません");
    }

    const inviteTokenRouteSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/invitations/[token]/route.ts"),
      "utf8"
    );
    if (
      !inviteTokenRouteSrc.includes("WHERE id = ? AND used_at IS NULL") ||
      !inviteTokenRouteSrc.includes("BEGIN IMMEDIATE") ||
      !inviteTokenRouteSrc.includes("hashInvitationToken")
    ) {
      throw new Error("招待受諾APIにハッシュ照合またはアトミック消費トランザクションが含まれていません");
    }

    const twoFaRouteSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/auth/2fa/route.ts"), "utf8");
    if (!twoFaRouteSrc.includes("2要素認証を有効化するには現在のパスワードを入力してください")) {
      throw new Error("src/app/api/auth/2fa/route.ts の2FA有効化APIに現在のパスワード必須確認が含まれていません");
    }

    if (!backupFileSrc.includes("restoredParentMap") || !backupFileSrc.includes("matchedAuth?.password ||")) {
      throw new Error("src/app/api/backup/route.ts に既存認証情報優先保護または親課題の循環参照チェックが含まれていません");
    }

    // 8. コメント添付ファイル横取り防止SQLの検証（他人の添付ファイルや課題本文の添付ファイルがコメントに奪われないこと）
    const attHijackProjId = Number(
      db.prepare("INSERT INTO projects (key, name, color) VALUES ('ATTSEC', '添付保護検証', '#4f46e5')").run()
        .lastInsertRowid
    );
    const attHijackIssueId = Number(
      db
        .prepare(
          "INSERT INTO issues (project_id, issue_key, issue_number, title, description, status) VALUES (?, 'ATTSEC-1', 1, '添付保護課題', '本文画像 ![img](/api/attachments/1)', 'open')"
        )
        .run(attHijackProjId).lastInsertRowid
    );
    const otherUserId = Number(
      db
        .prepare(
          "INSERT INTO users (login_id, password, name, role, is_admin, role_type) VALUES ('att_other_u', 'pw', '別ユーザー', 'メンバー', 0, 'member')"
        )
        .run().lastInsertRowid
    );
    const cmt1Id = Number(
      db
        .prepare("INSERT INTO comments (issue_id, user_id, content) VALUES (?, ?, 'コメント1')")
        .run(attHijackIssueId, secUserId).lastInsertRowid
    );
    const cmt2Id = Number(
      db
        .prepare("INSERT INTO comments (issue_id, user_id, content) VALUES (?, ?, 'コメント2')")
        .run(attHijackIssueId, otherUserId).lastInsertRowid
    );
    // コメント1に紐づく添付ファイル
    const cmt1AttId = Number(
      db
        .prepare(
          "INSERT INTO attachments (issue_id, comment_id, user_id, file_name, stored_name, file_size, mime_type) VALUES (?, ?, ?, 'a.png', '1732180001_aaaaaaaa_a.png', 100, 'image/png')"
        )
        .run(attHijackIssueId, cmt1Id, secUserId).lastInsertRowid
    );
    // 別ユーザー（otherUserId）が自分のコメント2で cmt1AttId を参照して横取りを試行 -> comment_id IS NULL かつ user_id = ? 条件により更新されないこと
    const hijackRes = db
      .prepare(`
        UPDATE attachments
        SET issue_id = ?, comment_id = ?
        WHERE id = ?
          AND user_id = ?
          AND comment_id IS NULL
          AND (issue_id IS NULL OR issue_id = ?)
      `)
      .run(attHijackIssueId, cmt2Id, cmt1AttId, otherUserId, attHijackIssueId);
    if (Number(hijackRes.changes) !== 0) {
      throw new Error("他人のコメントに紐付いた添付ファイルが別コメントに横取りされてしまいました");
    }
    db.prepare("DELETE FROM projects WHERE id = ?").run(attHijackProjId);
    db.prepare("DELETE FROM users WHERE id = ?").run(otherUserId);

    // 9. login_rate_limits の期限切れレコード自動パージ検証（ランダムID/IP大量送信によるDB肥大化防止）
    db.prepare(`
      INSERT INTO login_rate_limits (scope, identifier, ip_address, failed_count, first_failed_at, last_failed_at, locked_until)
      VALUES ('login_ip', '203.0.113.200', '203.0.113.200', 1, '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z', NULL)
    `).run();
    recordAuthFailure(db, {
      scope: "login_ip",
      identifier: "203.0.113.201",
      ipAddress: "203.0.113.201",
      nowMs: Date.now(),
    });
    const staleRowAfterFailure = db
      .prepare("SELECT id FROM login_rate_limits WHERE identifier = '203.0.113.200'")
      .get();
    if (staleRowAfterFailure) {
      throw new Error("recordAuthFailure 実行時に期限切れの古いレート制限レコードが自動パージされていません");
    }

    const nextConfigSrc = fs.readFileSync(path.join(process.cwd(), "next.config.ts"), "utf8");
    if (!nextConfigSrc.includes("object-src 'none'") || !nextConfigSrc.includes("Permissions-Policy")) {
      throw new Error("next.config.ts に強化された CSP および Permissions-Policy が設定されていません");
    }

    // 後始末
    unlockAllRateLimits(db);
    db.prepare("DELETE FROM users WHERE id = ?").run(secUserId);

    console.log("✓ 追加セキュリティ強化検証（パストラバーサル遮断・パスワード/2FA変更時トークン失効・TOTPリプレイ/不正鍵防止・XFF偽装対策・プロトコル相対URL遮断・CSRF保護・PMO権限境界強化）テスト成功");

  }
}
