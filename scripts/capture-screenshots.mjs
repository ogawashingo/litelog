// GitHub README用のサンプルスクリーンショット自動撮影スクリプト
// 既存の本番・開発DB（data/litelog.db）には一切触れず、/tmp配下の一時DBを使って撮影します。
// 使い方: node scripts/capture-screenshots.mjs

import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const OUTPUT_DIR = path.join(ROOT_DIR, "docs", "images");
const PORT = Number(process.env.SCREENSHOT_PORT || 3099);
const BASE_URL = `http://127.0.0.1:${PORT}`;

// 一時DBおよび添付ファイルディレクトリを /tmp 配下に作成（プロジェクト内データを保護）
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "litelog-screenshot-"));
const tmpDbPath = path.join(tmpDir, "screenshot.db");
const tmpAttachmentsDir = path.join(tmpDir, "attachments");
fs.mkdirSync(tmpAttachmentsDir, { recursive: true });

// scrypt形式でパスワードをハッシュ化（src/lib/auth.ts と同一形式）
function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto.scryptSync(String(plainPassword), salt, 64).toString("hex");
  return `scrypt$${salt}$${derivedKey}`;
}

// ローカルタイム（JST等）で YYYY-MM-DD を返すヘルパー
function formatDateOffset(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// SQLite CURRENT_TIMESTAMP 互換の UTC 日時文字列（分単位のオフセット指定）
function formatUtcTimestampOffset(offsetMinutes) {
  const d = new Date(Date.now() + offsetMinutes * 60 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${y}-${m}-${day} ${hh}:${mm}:${ss}`;
}

// 一時DBにスキーマ初期化と公開用サンプルデータを投入
function seedScreenshotDb() {
  console.log(`[1/4] 一時DBを初期化中: ${tmpDbPath}`);
  execFileSync(process.execPath, [path.join(ROOT_DIR, "scripts", "migrate.mjs")], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      LITELOG_DB_PATH: tmpDbPath,
      LITELOG_ATTACHMENTS_DIR: tmpAttachmentsDir,
    },
    stdio: "inherit",
  });

  const db = new DatabaseSync(tmpDbPath);
  db.exec("PRAGMA foreign_keys = ON;");

  const demoPasswordHash = hashPassword("DemoPass123!");

  // 公開用の架空チームメンバー（3名）
  // ※ src/lib/db.ts の旧シード削除処理（yamada/sato/suzuki）と重複しないログインIDを使用
  const insertUser = db.prepare(`
    INSERT INTO users (login_id, password, name, role, is_admin, role_type, color, week_start, show_holidays)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'monday', 1)
  `);
  const yamadaId = Number(
    insertUser.run("takahashi", demoPasswordHash, "高橋 健一", "プロジェクトマネージャー", 1, "admin", "#4f46e5")
      .lastInsertRowid
  );
  const satoId = Number(
    insertUser.run("tanaka", demoPasswordHash, "田中 美咲", "UIデザイナー", 0, "member", "#ec4899")
      .lastInsertRowid
  );
  const suzukiId = Number(
    insertUser.run("watanabe", demoPasswordHash, "渡辺 翔太", "エンジニア", 0, "member", "#0ea5e9")
      .lastInsertRowid
  );

  // プロジェクト（2件）
  const insertProject = db.prepare(`
    INSERT INTO projects (key, name, color, is_archived)
    VALUES (?, ?, ?, 0)
  `);
  const webPrjId = Number(insertProject.run("WEB", "Webサイトリニューアル", "#4f46e5").lastInsertRowid);
  const appPrjId = Number(insertProject.run("APP", "モバイルアプリ改善", "#10b981").lastInsertRowid);

  // プロジェクトメンバー紐付け
  const insertMember = db.prepare(`
    INSERT INTO project_members (project_id, user_id, is_pinned, pinned_at)
    VALUES (?, ?, ?, ?)
  `);
  const nowTs = formatUtcTimestampOffset(-60);
  for (const uid of [yamadaId, satoId, suzukiId]) {
    insertMember.run(webPrjId, uid, uid === yamadaId ? 1 : 0, uid === yamadaId ? nowTs : null);
    insertMember.run(appPrjId, uid, 0, null);
  }

  // サンプル課題（親課題・子課題、全ステータス、期限近・未着手警告がバランス良く見える構成）
  const insertIssue = db.prepare(`
    INSERT INTO issues (
      project_id, parent_id, assignee_id, created_by,
      issue_key, issue_number, title, description,
      issue_type, status, priority, resolution,
      start_date, due_date, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const web1Id = Number(
    insertIssue.run(
      webPrjId,
      null,
      yamadaId,
      yamadaId,
      "WEB-1",
      1,
      "トップページのデザイン刷新とレスポンシブ実装",
      "新しいブランドガイドラインに沿ってトップページ全体のデザインを刷新し、PC・モバイル双方のレスポンシブ実装を完了する。",
      "task",
      "in_progress",
      "high",
      null,
      formatDateOffset(-3),
      formatDateOffset(6),
      formatUtcTimestampOffset(-240),
      formatUtcTimestampOffset(-35)
    ).lastInsertRowid
  );

  const web2Id = Number(
    insertIssue.run(
      webPrjId,
      web1Id,
      yamadaId,
      yamadaId,
      "WEB-2",
      2,
      "ヒーローセクションの文言確定と最終レイアウト確認",
      "ファーストビューのキャッチコピーとCTAボタン配置を確定する。",
      "task",
      "open",
      "high",
      null,
      formatDateOffset(-2),
      formatDateOffset(0), // 本日締切（未着手警告を表示）
      formatUtcTimestampOffset(-180),
      formatUtcTimestampOffset(-25)
    ).lastInsertRowid
  );

  const web3Id = Number(
    insertIssue.run(
      webPrjId,
      web1Id,
      satoId,
      yamadaId,
      "WEB-3",
      3,
      "ダークモード対応のカラーパレット設計",
      "主要コンポーネントのコントラスト比を確認し、ダークテーマ用トークンを定義する。",
      "request",
      "in_progress",
      "medium",
      null,
      formatDateOffset(-1),
      formatDateOffset(1), // 明日締切
      formatUtcTimestampOffset(-150),
      formatUtcTimestampOffset(-18)
    ).lastInsertRowid
  );

  const web4Id = Number(
    insertIssue.run(
      webPrjId,
      web1Id,
      suzukiId,
      satoId,
      "WEB-4",
      4,
      "モバイル表示時のヘッダーナビゲーション崩れを修正",
      "幅375px以下の端末でヘッダーのメニューボタンが折り返される不具合を修正済み。確認待ち。",
      "bug",
      "resolved",
      "high",
      "fixed",
      formatDateOffset(-4),
      formatDateOffset(2),
      formatUtcTimestampOffset(-120),
      formatUtcTimestampOffset(-12)
    ).lastInsertRowid
  );

  const web5Id = Number(
    insertIssue.run(
      webPrjId,
      null,
      satoId,
      yamadaId,
      "WEB-5",
      5,
      "ワイヤーフレーム作成とチーム内レビュー",
      "主要画面のワイヤーフレームを作成し、関係者レビューの合意を取得。",
      "task",
      "closed",
      "medium",
      "fixed",
      formatDateOffset(-6),
      formatDateOffset(-2),
      formatUtcTimestampOffset(-300),
      formatUtcTimestampOffset(-90)
    ).lastInsertRowid
  );

  const app1Id = Number(
    insertIssue.run(
      appPrjId,
      null,
      suzukiId,
      yamadaId,
      "APP-1",
      1,
      "プッシュ通知の既読同期パフォーマンス改善",
      "通知一覧を開いた際の既読ステータス同期処理をバッチ化してレスポンスを高速化する。",
      "request",
      "open",
      "low",
      null,
      formatDateOffset(2),
      formatDateOffset(9),
      formatUtcTimestampOffset(-95),
      formatUtcTimestampOffset(-8)
    ).lastInsertRowid
  );

  const app2Id = Number(
    insertIssue.run(
      appPrjId,
      null,
      yamadaId,
      yamadaId,
      "APP-2",
      2,
      "次期リリースに向けたQAチェックリスト整備",
      "主要フローの確認項目を整理し、リリース前のスモークテスト手順を最新化する。",
      "other",
      "in_progress",
      "medium",
      null,
      formatDateOffset(-1),
      formatDateOffset(4),
      formatUtcTimestampOffset(-60),
      formatUtcTimestampOffset(-4)
    ).lastInsertRowid
  );

  // コメントとアクティビティ（ダッシュボード右下の「最近の更新」用）
  const insertComment = db.prepare(`
    INSERT INTO comments (issue_id, user_id, content, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const c1Id = Number(
    insertComment.run(
      web4Id,
      suzukiId,
      "レスポンシブ幅のブレークポイントを見直して修正しました。iPhone SE相当の幅でも崩れないことを確認済みです。",
      formatUtcTimestampOffset(-12)
    ).lastInsertRowid
  );
  const c2Id = Number(
    insertComment.run(
      web3Id,
      satoId,
      "コントラスト比 AA 基準を満たす配色案をまとめました。明日午前中に共有します！",
      formatUtcTimestampOffset(-18)
    ).lastInsertRowid
  );

  const insertActivity = db.prepare(`
    INSERT INTO activities (issue_id, comment_id, user_id, action_type, content, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertActivity.run(
    web4Id,
    c1Id,
    suzukiId,
    "commented",
    "レスポンシブ幅のブレークポイントを見直して修正しました。iPhone SE相当の幅でも崩れないことを確認済みです。",
    formatUtcTimestampOffset(-12)
  );
  insertActivity.run(
    web4Id,
    null,
    suzukiId,
    "status_changed",
    "ステータスを「処理中」から「処理済み」に変更しました",
    formatUtcTimestampOffset(-13)
  );
  insertActivity.run(
    web3Id,
    c2Id,
    satoId,
    "commented",
    "コントラスト比 AA 基準を満たす配色案をまとめました。明日午前中に共有します！",
    formatUtcTimestampOffset(-18)
  );
  insertActivity.run(
    app2Id,
    null,
    yamadaId,
    "created",
    "課題「次期リリースに向けたQAチェックリスト整備」を追加しました",
    formatUtcTimestampOffset(-25)
  );
  insertActivity.run(
    app1Id,
    null,
    yamadaId,
    "created",
    "課題「プッシュ通知の既読同期パフォーマンス改善」を追加しました",
    formatUtcTimestampOffset(-40)
  );

  db.close();
  console.log("[1/4] サンプルデータの投入が完了しました。");
}

// サーバー起動待機
async function waitForServer(url, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/login`, { redirect: "manual" });
      if (res.status >= 200 && res.status < 500) {
        return;
      }
    } catch {
      // 起動待機中
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`サーバー起動がタイムアウトしました (${url})`);
}

async function main() {
  seedScreenshotDb();

  console.log(`[2/4] 一時サーバーを起動中 (${BASE_URL})...`);
  const nextBin = path.join(ROOT_DIR, "node_modules", ".bin", "next");
  const serverProc = spawn(nextBin, ["start", "-p", String(PORT), "-H", "127.0.0.1"], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      LITELOG_DB_PATH: tmpDbPath,
      LITELOG_ATTACHMENTS_DIR: tmpAttachmentsDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  serverProc.stdout.on("data", (chunk) => {
    const text = chunk.toString();
    if (text.trim()) {
      process.stdout.write(`[server] ${text}`);
    }
  });
  serverProc.stderr.on("data", (chunk) => {
    const text = chunk.toString();
    if (text.trim()) {
      process.stderr.write(`[server] ${text}`);
    }
  });

  try {
    await waitForServer(BASE_URL);
    console.log("[3/4] Playwright でスクリーンショットを撮影中...");

    const browser = await chromium.launch({ headless: true });
    // 既存画像（3360x1810）と同じ Retina 2x 解像度に設定
    const context = await browser.newContext({
      viewport: { width: 1680, height: 905 },
      deviceScaleFactor: 2,
      locale: "ja-JP",
      timezoneId: "Asia/Tokyo",
    });
    const page = await context.newPage();

    // ログイン画面へアクセスし、デモ用Adminユーザーでログイン
    await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
    await page.fill('input[placeholder*="ログインID"]', "takahashi");
    await page.fill('input[type="password"]', "DemoPass123!");
    await page.click('button:has-text("ログインする")');
    await page.waitForURL(`${BASE_URL}/`, { timeout: 30000 });

    // 1. ダッシュボード撮影
    await page
      .locator("text=トップページのデザイン刷新とレスポンシブ実装")
      .filter({ visible: true })
      .first()
      .waitFor({ state: "visible", timeout: 20000 });
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUTPUT_DIR, "dashboard.png") });
    console.log("  -> docs/images/dashboard.png を保存しました");

    // 2. かんばんボード撮影
    await page.goto(`${BASE_URL}/board`, { waitUntil: "networkidle" });
    await page
      .locator("text=ヒーローセクションの文言確定と最終レイアウト確認")
      .filter({ visible: true })
      .first()
      .waitFor({ state: "visible", timeout: 20000 });
    // 完了カラムも見えるように「完了を表示」トグルがオフならクリック
    const showClosedBoardBtn = page.locator('button:has-text("完了を非表示"), button:has-text("完了を含む")').first();
    if (await showClosedBoardBtn.isVisible().catch(() => false)) {
      const btnText = await showClosedBoardBtn.innerText();
      if (btnText.includes("非表示") || !btnText.includes("表示中")) {
        await showClosedBoardBtn.click();
        await page.waitForTimeout(500);
      }
    }
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUTPUT_DIR, "board.png") });
    console.log("  -> docs/images/board.png を保存しました");

    // 3. ガントチャート撮影
    await page.goto(`${BASE_URL}/gantt`, { waitUntil: "networkidle" });
    await page
      .locator("text=トップページのデザイン刷新とレスポンシブ実装")
      .filter({ visible: true })
      .first()
      .waitFor({ state: "visible", timeout: 20000 });
    // 完了課題も含めて表示するとガントチャートの充実感が伝わりやすい
    const showClosedGanttBtn = page.locator('button:has-text("完了を含む")').first();
    if (await showClosedGanttBtn.isVisible().catch(() => false)) {
      await showClosedGanttBtn.click();
      await page.waitForTimeout(500);
    }
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUTPUT_DIR, "gantt.png") });
    console.log("  -> docs/images/gantt.png を保存しました");

    await browser.close();
    console.log("[4/4] すべてのスクリーンショット撮影が完了しました！");
  } finally {
    // 一時サーバーを終了し、/tmp の一時ファイルのみ片付け
    serverProc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 500));
    if (!serverProc.killed) {
      serverProc.kill("SIGKILL");
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("撮影処理でエラーが発生しました:", err);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  process.exit(1);
});
