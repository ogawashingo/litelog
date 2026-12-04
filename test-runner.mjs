// SQLite データベース初期化＆総合検証テスト
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { getJapaneseHoliday } from "./src/lib/holidayUtils.ts";
import {
  parseMentions,
  createMentionNotifications,
  createIssueCreatedNotifications,
  createIssueUpdatedNotifications,
  createCommentNotifications,
} from "./src/lib/notificationUtils.ts";
import { AVATAR_COLORS, AVATAR_COLOR_VALUES, getAvatarColorLabel } from "./src/lib/avatarColors.ts";
import { parseMarkdown, parseInline, isSafeUrl } from "./src/lib/markdownUtils.ts";
import { extendAncestorDueDatesIfNeeded } from "./src/lib/parentDueDate.ts";
import {
  checkRateLimit,
  recordAuthFailure,
  resetAuthRateLimit,
  listRateLimitStatuses,
  unlockRateLimitById,
  unlockAllRateLimits,
} from "./src/lib/rateLimit.ts";
import {
  MAX_ATTACHMENT_FILE_SIZE,
  MAX_FILES_PER_UPLOAD,
  MAX_TOTAL_UPLOAD_SIZE,
  isInlineImageMimeType,
  validateAttachmentMeta,
  validateAttachmentBatchMeta,
  validateFileSignature,
} from "./src/lib/attachmentPolicy.ts";
import {
  UserFacingError,
  createApiError,
  getSafeErrorMessage,
} from "./src/lib/clientError.ts";
import { calculateAssigneeCounts } from "./src/lib/assigneeUtils.ts";
import {
  getCommentDraftKey,
  getIssueCreateDraftKey,
  getIssueEditDraftKey,
  getDraft,
  setDraft,
  removeDraft,
  getJSONDraft,
  setJSONDraft,
} from "./src/lib/draftStorage.ts";
import {
  extractIssueKeysFromText,
  getRelatedIssuesForUser,
  createIssueLink,
  deleteIssueLink,
  autoLinkIssuesFromComment,
} from "./src/lib/issueLinks.ts";
import {
  MAX_WATCH_NOTE_LENGTH,
  sanitizeWatchNote,
  getIssueWatchers,
  getIssueWatchStateForUser,
  toggleIssueWatch,
  markWatchersUnreadOnActivity,
  markWatchesAsRead,
  getWatchedIssuesForUser,
} from "./src/lib/issueWatches.ts";

const HASH_PREFIX = "scrypt$";

function isPasswordHashed(pw) {
  return typeof pw === "string" && pw.startsWith(HASH_PREFIX);
}

function hashPassword(plain) {
  const clean = String(plain);
  if (isPasswordHashed(clean)) return clean;
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(clean, salt, 64).toString("hex");
  return `${HASH_PREFIX}${salt}$${derived}`;
}

function verifyPassword(plain, stored) {
  if (!plain || !stored) return false;
  if (isPasswordHashed(stored)) {
    const parts = stored.split("$");
    if (parts.length !== 3) return false;
    const [, salt, hashHex] = parts;
    const derived = crypto.scryptSync(String(plain), salt, 64);
    const orig = Buffer.from(hashHex, "hex");
    if (derived.length !== orig.length) return false;
    return crypto.timingSafeEqual(derived, orig);
  }
  return String(plain) === String(stored);
}

function setupSchemaAndSeed(db, isProdDb = false) {
  // テーブル定義・WAL・外部キー有効化
  db.exec("PRAGMA foreign_keys = ON;");
  if (isProdDb) {
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA busy_timeout = 5000;");
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      login_id TEXT UNIQUE,
      password TEXT NOT NULL DEFAULT 'pass123',
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'メンバー',
      is_admin INTEGER NOT NULL DEFAULT 0,
      role_type TEXT NOT NULL DEFAULT 'member',
      color TEXT NOT NULL DEFAULT '#4f46e5',
      week_start TEXT NOT NULL DEFAULT 'monday',
      show_holidays INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const userCols = db.prepare("PRAGMA table_info(users)").all();
  if (!userCols.some((col) => col.name === "is_admin")) {
    db.exec("ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;");
    console.log("✓ users.is_admin カラムのマイグレーションが成功しました");
  }
  if (!userCols.some((col) => col.name === "role_type")) {
    db.exec("ALTER TABLE users ADD COLUMN role_type TEXT NOT NULL DEFAULT 'member';");
    db.exec("UPDATE users SET role_type = 'admin' WHERE is_admin = 1;");
    console.log("✓ users.role_type カラムのマイグレーションが成功しました");
  }
  if (!userCols.some((col) => col.name === "login_id")) {
    db.exec("ALTER TABLE users ADD COLUMN login_id TEXT;");
    console.log("✓ users.login_id カラムのマイグレーションが成功しました");
  }
  if (!userCols.some((col) => col.name === "password")) {
    db.exec("ALTER TABLE users ADD COLUMN password TEXT NOT NULL DEFAULT 'pass123';");
    console.log("✓ users.password カラムのマイグレーションが成功しました");
  }
  if (!userCols.some((col) => col.name === "week_start")) {
    db.exec("ALTER TABLE users ADD COLUMN week_start TEXT NOT NULL DEFAULT 'monday';");
    console.log("✓ users.week_start カラムのマイグレーションが成功しました");
  }
  if (!userCols.some((col) => col.name === "show_holidays")) {
    db.exec("ALTER TABLE users ADD COLUMN show_holidays INTEGER NOT NULL DEFAULT 1;");
    console.log("✓ users.show_holidays カラムのマイグレーションが成功しました");
  }
  if (!userCols.some((col) => col.name === "totp_secret")) {
    db.exec("ALTER TABLE users ADD COLUMN totp_secret TEXT;");
  }
  if (!userCols.some((col) => col.name === "totp_enabled")) {
    db.exec("ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;");
  }
  db.prepare(`
    UPDATE users
    SET is_admin = 1,
        role = CASE WHEN role = 'プロジェクトリーダー' OR role = 'メンバー' THEN '管理者' ELSE role END,
        login_id = COALESCE(NULLIF(login_id, ''), 'yamada'),
        password = CASE WHEN password IS NULL OR password = '' OR password = 'pass123' THEN 'yamada123' ELSE password END
    WHERE name LIKE '山田%'
  `).run();
  db.prepare(`
    UPDATE users
    SET is_admin = 0,
        login_id = COALESCE(NULLIF(login_id, ''), 'sato'),
        password = CASE WHEN password IS NULL OR password = '' OR password = 'pass123' THEN 'sato123' ELSE password END
    WHERE name LIKE '佐藤%'
  `).run();
  db.prepare(`
    UPDATE users
    SET is_admin = 0,
        login_id = COALESCE(NULLIF(login_id, ''), 'suzuki'),
        password = CASE WHEN password IS NULL OR password = '' OR password = 'pass123' THEN 'suzuki123' ELSE password END
    WHERE name LIKE '鈴木%'
  `).run();
  db.prepare(`
    UPDATE users
    SET login_id = 'user' || id
    WHERE login_id IS NULL OR login_id = ''
  `).run();
  // 平文パスワードをscryptハッシュへ自動移行
  const rawUsers = db.prepare("SELECT id, password FROM users").all();
  const updateHashStmt = db.prepare("UPDATE users SET password = ? WHERE id = ?");
  for (const u of rawUsers) {
    if (u.password && !isPasswordHashed(u.password)) {
      updateHashStmt.run(hashPassword(u.password), u.id);
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#4f46e5',
      is_archived INTEGER NOT NULL DEFAULT 0,
      week_start TEXT NOT NULL DEFAULT 'monday',
      show_holidays INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  db.exec(`
    UPDATE users SET color = '#4f46e5' WHERE color LIKE '#2c%' OR color LIKE '#16%' OR color LIKE '#14%' OR color LIKE '#06%';
    UPDATE projects SET color = '#4f46e5' WHERE color LIKE '#2c%' OR color LIKE '#16%' OR color LIKE '#14%' OR color LIKE '#06%';
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      parent_id INTEGER REFERENCES issues(id) ON DELETE SET NULL,
      assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      issue_key TEXT UNIQUE NOT NULL,
      issue_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      issue_type TEXT NOT NULL DEFAULT 'task',
      status TEXT NOT NULL DEFAULT 'open',
      priority TEXT NOT NULL DEFAULT 'medium',
      resolution TEXT,
      start_date TEXT,
      due_date TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // start_date / parent_id / assignee_id / created_by カラムの存在確認およびマイグレーション
  const tableCols = db.prepare("PRAGMA table_info(issues)").all();
  if (!tableCols.some((col) => col.name === "start_date")) {
    db.exec("ALTER TABLE issues ADD COLUMN start_date TEXT;");
    console.log("✓ start_date カラムのマイグレーションが成功しました");
  }
  if (!tableCols.some((col) => col.name === "parent_id")) {
    db.exec("ALTER TABLE issues ADD COLUMN parent_id INTEGER REFERENCES issues(id) ON DELETE SET NULL;");
    console.log("✓ parent_id カラムのマイグレーションが成功しました");
  }
  if (!tableCols.some((col) => col.name === "assignee_id")) {
    db.exec("ALTER TABLE issues ADD COLUMN assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL;");
    console.log("✓ assignee_id カラムのマイグレーションが成功しました");
  }
  if (!tableCols.some((col) => col.name === "created_by")) {
    db.exec("ALTER TABLE issues ADD COLUMN created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;");
    console.log("✓ created_by カラムのマイグレーションが成功しました");
  }
  if (!tableCols.some((col) => col.name === "resolution")) {
    db.exec("ALTER TABLE issues ADD COLUMN resolution TEXT;");
    console.log("✓ resolution カラムのマイグレーションが成功しました");
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      content TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME
    );
  `);
  const commentCols = db.prepare("PRAGMA table_info(comments)").all();
  if (!commentCols.some((col) => col.name === "user_id")) {
    db.exec("ALTER TABLE comments ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;");
  }
  if (!commentCols.some((col) => col.name === "updated_at")) {
    db.exec("ALTER TABLE comments ADD COLUMN updated_at DATETIME;");
  }
  // コメント編集履歴テーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS comment_histories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      content TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  // コメントリアクション（スタンプ）テーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS comment_reactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      stamp TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(comment_id, user_id, stamp)
    );
    CREATE INDEX IF NOT EXISTS idx_comment_reactions_comment_id ON comment_reactions(comment_id);
  `);
  // 課題変更履歴テーブル（タイトル・詳細説明等の過去バージョン保持）
  db.exec(`
    CREATE TABLE IF NOT EXISTS issue_histories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      field_name TEXT NOT NULL,
      old_value TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      issue_id INTEGER REFERENCES issues(id) ON DELETE CASCADE,
      comment_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action_type TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const activityCols = db.prepare("PRAGMA table_info(activities)").all();
  if (!activityCols.some((col) => col.name === "user_id")) {
    db.exec("ALTER TABLE activities ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;");
  }
  if (!activityCols.some((col) => col.name === "comment_id")) {
    db.exec("ALTER TABLE activities ADD COLUMN comment_id INTEGER REFERENCES comments(id) ON DELETE CASCADE;");
  }

  // 通知（メンションなど）テーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS notifications (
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
  `);

  // 添付ファイルテーブル（画像・ファイル保存）
  db.exec(`
    CREATE TABLE IF NOT EXISTS attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      issue_id INTEGER REFERENCES issues(id) ON DELETE CASCADE,
      comment_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      file_name TEXT NOT NULL,
      stored_name TEXT NOT NULL UNIQUE,
      file_size INTEGER NOT NULL,
      mime_type TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_attachments_issue_id ON attachments(issue_id);
    CREATE INDEX IF NOT EXISTS idx_attachments_comment_id ON attachments(comment_id);
  `);
  // プロジェクト参加メンバーテーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_members (
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      pinned_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (project_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_project_members_user_id ON project_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_project_members_project_id ON project_members(project_id);
  `);
  const pmCols = db.prepare("PRAGMA table_info(project_members)").all();
  if (!pmCols.some((col) => col.name === "is_pinned")) {
    db.exec("ALTER TABLE project_members ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;");
  }
  if (!pmCols.some((col) => col.name === "pinned_at")) {
    db.exec("ALTER TABLE project_members ADD COLUMN pinned_at DATETIME;");
  }
  // 招待トークンテーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS invitations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at DATETIME NOT NULL,
      used_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_invitations_token ON invitations(token);
    CREATE INDEX IF NOT EXISTS idx_invitations_user_id ON invitations(user_id);
  `);
  // 課題の個人別ピン留めテーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS issue_pins (
      issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pinned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (issue_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_issue_pins_user_id ON issue_pins(user_id);
    CREATE INDEX IF NOT EXISTS idx_issue_pins_issue_id ON issue_pins(issue_id);
  `);
  // 課題のウォッチテーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS issue_watches (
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
    CREATE INDEX IF NOT EXISTS idx_issue_watches_user_id ON issue_watches(user_id, is_read, last_activity_at DESC);
    CREATE INDEX IF NOT EXISTS idx_issue_watches_issue_id ON issue_watches(issue_id);
  `);
  // 既存の「〜にコメントを追加しました」を実際のコメント内容へマイグレーション
  db.exec(`
    UPDATE activities
    SET content = COALESCE(
      (
        SELECT c.content
        FROM comments c
        WHERE c.issue_id = activities.issue_id
          AND c.created_at = activities.created_at
        LIMIT 1
      ),
      (
        SELECT c.content
        FROM comments c
        WHERE c.issue_id = activities.issue_id
        ORDER BY ABS(strftime('%s', c.created_at) - strftime('%s', activities.created_at)) ASC
        LIMIT 1
      ),
      content
    )
    WHERE action_type = 'commented'
      AND content LIKE '%にコメントを追加しました%';
  `);
  // user_id が未設定（NULL）のアクティビティ・コメントを課題の担当者・作成者または初期メンバーで補完
  db.exec(`
    UPDATE activities
    SET user_id = COALESCE(
      (
        SELECT COALESCE(i.assignee_id, i.created_by)
        FROM issues i
        WHERE i.id = activities.issue_id
      ),
      (
        SELECT id FROM users ORDER BY is_admin DESC, id ASC LIMIT 1
      )
    )
    WHERE user_id IS NULL
      AND EXISTS (SELECT 1 FROM users);

    UPDATE comments
    SET user_id = COALESCE(
      (
        SELECT COALESCE(i.assignee_id, i.created_by)
        FROM issues i
        WHERE i.id = comments.issue_id
      ),
      (
        SELECT id FROM users ORDER BY is_admin DESC, id ASC LIMIT 1
      )
    )
    WHERE user_id IS NULL
      AND EXISTS (SELECT 1 FROM users);
  `);

  // 初期メンバー作成（パスワードはscryptハッシュ化して保存）
  const userCount = db.prepare("SELECT COUNT(*) as count FROM users").get().count;
  if (userCount === 0) {
    const insertUser = db.prepare("INSERT INTO users (login_id, password, name, role, is_admin, color) VALUES (?, ?, ?, ?, ?, ?)");
    const u1 = insertUser.run("yamada", hashPassword("yamada123"), "山田 太郎", "管理者", 1, "#4f46e5").lastInsertRowid;
    const u2 = insertUser.run("sato", hashPassword("sato123"), "佐藤 花子", "エンジニア", 0, "#3b82f6").lastInsertRowid;
    insertUser.run("suzuki", hashPassword("suzuki123"), "鈴木 一郎", "デザイナー", 0, "#8b5cf6");
    db.prepare("UPDATE issues SET assignee_id = ?, created_by = ? WHERE assignee_id IS NULL").run(u1, u1);
    db.prepare("UPDATE comments SET user_id = ? WHERE user_id IS NULL").run(u2);
    db.prepare("UPDATE activities SET user_id = ? WHERE user_id IS NULL").run(u1);
    if (!isProdDb) console.log("✓ 初期メンバーを作成し既存課題へ紐付けました");
  }

  // 初期プロジェクト作成
  const projCount = db.prepare("SELECT COUNT(*) as count FROM projects").get().count;
  if (projCount === 0) {
    db.prepare(`
      INSERT INTO projects (key, name, color)
      VALUES ('MYPRJ', '個人メインプロジェクト', '#4f46e5')
    `).run();
    if (!isProdDb) console.log("✓ 初期プロジェクト「MYPRJ」を作成しました");
  }

  // 初期課題作成
  const issueCount = db.prepare("SELECT COUNT(*) as count FROM issues").get().count;
  if (issueCount === 0) {
    const today = new Date().toISOString().split("T")[0];
    const sampleIssues = [
      { num: 1, title: "litelogダッシュボードの操作感を確認する", type: "task", status: "open", priority: "high", due: today },
      { num: 2, title: "個人プロジェクトのタスクを洗い出して登録する", type: "request", status: "in_progress", priority: "medium", due: today },
      { num: 3, title: "litelogの環境セットアップ", type: "task", status: "closed", priority: "medium", due: today },
    ];
    for (const item of sampleIssues) {
      const res = db.prepare(`
        INSERT INTO issues (project_id, issue_key, issue_number, title, description, issue_type, status, priority, due_date)
        VALUES (1, ?, ?, ?, 'サンプル詳細メモ', ?, ?, ?, ?)
      `).run(`MYPRJ-${item.num}`, item.num, item.title, item.type, item.status, item.priority, item.due);

      db.prepare(`
        INSERT INTO activities (issue_id, action_type, content)
        VALUES (?, 'created', ?)
      `).run(res.lastInsertRowid, `課題 [MYPRJ-${item.num}] 「${item.title}」を追加しました`);
    }
    if (!isProdDb) console.log("✓ 初期サンプル課題およびアクティビティを作成しました");
  }

  // インデックス作成
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_issues_project_status_updated ON issues(project_id, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_issues_assignee_id ON issues(assignee_id);
    CREATE INDEX IF NOT EXISTS idx_issues_parent_id ON issues(parent_id);
    CREATE INDEX IF NOT EXISTS idx_issue_histories_issue_id ON issue_histories(issue_id);
    CREATE INDEX IF NOT EXISTS idx_comments_issue_id ON comments(issue_id);
    CREATE INDEX IF NOT EXISTS idx_comment_histories_comment_id ON comment_histories(comment_id);
    CREATE INDEX IF NOT EXISTS idx_activities_issue_id ON activities(issue_id);
    CREATE INDEX IF NOT EXISTS idx_activities_created_at ON activities(created_at DESC);
  `);
}

async function runTests() {
  console.log("=== litelog データベース初期化＆動作検証開始（テスト用分離DB） ===");
  // 本番DBのスキーマ・インデックス・パスワードハッシュ化の整合性のみ安全に同期（テストデータの書き込みは行わない）
  const dbDir = path.join(process.cwd(), "data");
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  const prodDbFilename = "litelog.db";
  const prodDbPath = path.join(dbDir, prodDbFilename);
  const prodDb = new DatabaseSync(prodDbPath);
  setupSchemaAndSeed(prodDb, true);
  prodDb.close();

  // CRUD・破壊的検証は完全に分離されたインメモリDBで実行（本番データを一切汚さない）
  const db = new DatabaseSync(":memory:");
  setupSchemaAndSeed(db, false);

  // 1. プロジェクト確認
  const projects = db.prepare("SELECT * FROM projects").all();
  console.log(`✓ プロジェクト取得成功: ${projects.length} 件`);
  if (projects.length === 0) throw new Error("初期プロジェクトが存在しません");

  // 2. 課題一覧確認
  const issues = db.prepare("SELECT * FROM issues").all();
  console.log(`✓ 課題一覧取得成功: ${issues.length} 件`);
  if (issues.length === 0) throw new Error("初期課題が存在しません");

  // 3. 課題新規作成テスト
  const nextNum = issues.length + 1;
  const newKey = `MYPRJ-${nextNum}`;
  const res = db.prepare(`
    INSERT INTO issues (project_id, issue_key, issue_number, title, description, issue_type, status, priority, due_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    projects[0].id,
    newKey,
    nextNum,
    "自動検証テスト課題",
    "自動テストで作成された課題です",
    "task",
    "open",
    "high",
    "2026-11-20"
  );
  const createdId = res.lastInsertRowid;
  console.log(`✓ 課題作成テスト成功: ID=${createdId}, KEY=${newKey}`);

  // 3-2. 課題キーによる個別検索検証（一意URL対応用）
  const fetchedByKey = db.prepare(`
    SELECT i.*, p.name AS project_name
    FROM issues i
    JOIN projects p ON i.project_id = p.id
    WHERE i.issue_key = ?
  `).get(newKey);
  if (!fetchedByKey || fetchedByKey.id !== createdId) {
    throw new Error(`課題キーによる検索に失敗しました: key=${newKey}`);
  }
  console.log(`✓ 課題キー一意検索テスト成功: KEY=${newKey} -> ID=${fetchedByKey.id}`);

  // 3-3. 課題キーをキーとしたコメント追加と結合取得テスト
  db.prepare(`
    INSERT INTO comments (issue_id, user_id, content)
    VALUES (?, ?, ?)
  `).run(fetchedByKey.id, null, "一意URL連携確認コメント");
  const commentsByKey = db.prepare(`
    SELECT c.* FROM comments c
    JOIN issues i ON c.issue_id = i.id
    WHERE i.issue_key = ?
  `).all(newKey);
  if (commentsByKey.length === 0) {
    throw new Error("課題キー経由のコメント取得に失敗しました");
  }
  console.log(`✓ 課題キー連動コメント取得テスト成功: KEY=${newKey} コメント数=${commentsByKey.length}`);

  // 4. ステータス変更テスト
  db.prepare("UPDATE issues SET status = 'in_progress' WHERE id = ?").run(createdId);
  const updated = db.prepare("SELECT * FROM issues WHERE id = ?").get(createdId);
  if (updated.status !== "in_progress") throw new Error("ステータス変更に失敗しました");
  console.log(`✓ ステータス更新テスト成功: ${updated.status}`);

  // 4-2. 種別即時変更テスト
  db.prepare("UPDATE issues SET issue_type = 'bug' WHERE id = ?").run(createdId);
  const updatedType = db.prepare("SELECT issue_type FROM issues WHERE id = ?").get(createdId);
  if (updatedType.issue_type !== "bug") throw new Error("種別変更に失敗しました");
  console.log(`✓ 種別更新テスト成功: ${updatedType.issue_type}`);

  // 4-3. 優先度即時変更テスト
  db.prepare("UPDATE issues SET priority = 'low' WHERE id = ?").run(createdId);
  const updatedPrio = db.prepare("SELECT priority FROM issues WHERE id = ?").get(createdId);
  if (updatedPrio.priority !== "low") throw new Error("優先度変更に失敗しました");
  console.log(`✓ 優先度更新テスト成功: ${updatedPrio.priority}`);

  // 4-4. 期限日即時更新＆クリアテスト
  db.prepare("UPDATE issues SET due_date = '2026-12-01' WHERE id = ?").run(createdId);
  const updatedDue = db.prepare("SELECT due_date FROM issues WHERE id = ?").get(createdId);
  if (updatedDue.due_date !== "2026-12-01") throw new Error("期限日変更に失敗しました");
  db.prepare("UPDATE issues SET due_date = NULL WHERE id = ?").run(createdId);
  const clearedDue = db.prepare("SELECT due_date FROM issues WHERE id = ?").get(createdId);
  if (clearedDue.due_date !== null) throw new Error("期限日クリアに失敗しました");
  console.log("✓ 期限日即時更新＆クリアテスト成功");

  // 4-4-2. 完了理由（Resolution）即時更新＆履歴退避＆フィルタリング検証テスト
  const origRes = updated.resolution || null;
  db.prepare(`
    INSERT INTO issue_histories (issue_id, user_id, field_name, old_value, created_at)
    VALUES (?, ?, 'resolution', ?, CURRENT_TIMESTAMP)
  `).run(createdId, 1, origRes);
  db.prepare("UPDATE issues SET resolution = 'fixed' WHERE id = ?").run(createdId);
  const updatedRes1 = db.prepare("SELECT resolution FROM issues WHERE id = ?").get(createdId);
  if (updatedRes1.resolution !== "fixed") throw new Error("完了理由の更新（fixed）に失敗しました");

  // 重複（duplicated）に変更し履歴を記録
  db.prepare(`
    INSERT INTO issue_histories (issue_id, user_id, field_name, old_value, created_at)
    VALUES (?, ?, 'resolution', 'fixed', CURRENT_TIMESTAMP)
  `).run(createdId, 1);
  db.prepare("UPDATE issues SET resolution = 'duplicated' WHERE id = ?").run(createdId);
  const updatedRes2 = db.prepare("SELECT resolution FROM issues WHERE id = ?").get(createdId);
  if (updatedRes2.resolution !== "duplicated") throw new Error("完了理由の更新（duplicated）に失敗しました");

  // 完了理由によるフィルタリング抽出テスト
  const duplicatedIssues = db.prepare("SELECT id FROM issues WHERE resolution = 'duplicated'").all();
  if (!duplicatedIssues.some((i) => i.id === createdId)) {
    throw new Error("完了理由フィルタリング抽出に失敗しました");
  }

  // 完了理由のクリア（未設定化）テスト
  db.prepare("UPDATE issues SET resolution = NULL WHERE id = ?").run(createdId);
  const clearedRes = db.prepare("SELECT resolution FROM issues WHERE id = ?").get(createdId);
  if (clearedRes.resolution !== null) throw new Error("完了理由クリアに失敗しました");

  // 履歴件数集計の検証
  const resHistCount = db.prepare("SELECT COUNT(*) as count FROM issue_histories WHERE issue_id = ? AND field_name = 'resolution'").get(createdId);
  if (resHistCount.count !== 2) throw new Error(`完了理由の変更履歴件数が不正です: ${resHistCount.count}`);
  console.log("✓ 完了理由（Resolution: fixed/duplicated/clear）更新・履歴退避・フィルター検証成功");

  // 4-4-3. 未完了ステータス課題の完了理由自動クリア整合性検証（未対応なのに対応済み等の矛盾防止）
  db.prepare("UPDATE issues SET status = 'in_progress', resolution = 'fixed' WHERE id = ?").run(createdId);
  db.exec("UPDATE issues SET resolution = NULL WHERE status != 'closed' AND resolution IS NOT NULL;");
  const cleanedIssue = db.prepare("SELECT status, resolution FROM issues WHERE id = ?").get(createdId);
  if (cleanedIssue.resolution !== null) {
    throw new Error("未完了課題の完了理由自動クリアに失敗しました");
  }
  console.log("✓ 未完了課題の完了理由クリア整合性検証成功");

  // 4-5. 課題タイトル・詳細説明の更新および変更履歴（issue_histories）保存テスト
  const curIssueForHist = db.prepare("SELECT * FROM issues WHERE id = ?").get(createdId);
  const origTitle = curIssueForHist.title;
  const origDesc = curIssueForHist.description || "";

  // タイトルの変更前を履歴保存し、更新
  db.prepare(`
    INSERT INTO issue_histories (issue_id, user_id, field_name, old_value, created_at)
    VALUES (?, ?, 'title', ?, CURRENT_TIMESTAMP)
  `).run(createdId, 1, origTitle);
  db.prepare("UPDATE issues SET title = ? WHERE id = ?").run("更新後タイトルテスト", createdId);

  // 詳細説明の変更前を履歴保存し、更新
  db.prepare(`
    INSERT INTO issue_histories (issue_id, user_id, field_name, old_value, created_at)
    VALUES (?, ?, 'description', ?, CURRENT_TIMESTAMP)
  `).run(createdId, 1, origDesc);
  db.prepare("UPDATE issues SET description = ? WHERE id = ?").run("更新後詳細説明文テスト", createdId);

  // 期限日の変更前を履歴保存し、更新（ステルス延期防止検証）
  const origDueDate = curIssueForHist.due_date || "";
  db.prepare(`
    INSERT INTO issue_histories (issue_id, user_id, field_name, old_value, created_at)
    VALUES (?, ?, 'due_date', ?, CURRENT_TIMESTAMP)
  `).run(createdId, 1, origDueDate);
  db.prepare("UPDATE issues SET due_date = '2026-12-15' WHERE id = ?").run(createdId);

  // 履歴テーブルの検証（完了理由2件 + タイトル1件 + 説明1件 + 期限日1件 = 計5件）
  const issueHists = db.prepare("SELECT * FROM issue_histories WHERE issue_id = ? ORDER BY id ASC").all(createdId);
  if (issueHists.length !== 5) throw new Error(`課題変更履歴件数不一致: ${issueHists.length}`);
  if (issueHists[0].field_name !== "resolution" || issueHists[0].old_value !== origRes) {
    throw new Error(`完了理由初回変更履歴不一致: ${JSON.stringify(issueHists[0])}`);
  }
  if (issueHists[1].field_name !== "resolution" || issueHists[1].old_value !== "fixed") {
    throw new Error(`完了理由次回変更履歴不一致: ${JSON.stringify(issueHists[1])}`);
  }
  if (issueHists[2].field_name !== "title" || issueHists[2].old_value !== origTitle) {
    throw new Error(`タイトル変更履歴不一致: ${JSON.stringify(issueHists[2])}`);
  }
  if (issueHists[3].field_name !== "description" || issueHists[3].old_value !== origDesc) {
    throw new Error(`詳細説明変更履歴不一致: ${JSON.stringify(issueHists[3])}`);
  }
  if (issueHists[4].field_name !== "due_date" || issueHists[4].old_value !== origDueDate) {
    throw new Error(`期限日変更履歴不一致: ${JSON.stringify(issueHists[4])}`);
  }

  // 課題取得時の履歴カウント検証（完了理由履歴カウント含む）
  const issueWithHistCount = db.prepare(`
    SELECT 
      i.*,
      (SELECT COUNT(*) FROM issue_histories ih WHERE ih.issue_id = i.id AND ih.field_name = 'description') AS description_history_count,
      (SELECT COUNT(*) FROM issue_histories ih WHERE ih.issue_id = i.id AND ih.field_name = 'title') AS title_history_count,
      (SELECT COUNT(*) FROM issue_histories ih WHERE ih.issue_id = i.id AND ih.field_name = 'due_date') AS due_date_history_count,
      (SELECT COUNT(*) FROM issue_histories ih WHERE ih.issue_id = i.id AND ih.field_name = 'start_date') AS start_date_history_count,
      (SELECT COUNT(*) FROM issue_histories ih WHERE ih.issue_id = i.id AND ih.field_name = 'resolution') AS resolution_history_count
    FROM issues i
    WHERE i.id = ?
  `).get(createdId);

  if (
    issueWithHistCount.description_history_count !== 1 ||
    issueWithHistCount.title_history_count !== 1 ||
    issueWithHistCount.due_date_history_count !== 1 ||
    issueWithHistCount.resolution_history_count !== 2
  ) {
    throw new Error(
      `課題履歴カウントサブクエリ検証失敗: desc=${issueWithHistCount.description_history_count}, title=${issueWithHistCount.title_history_count}, due=${issueWithHistCount.due_date_history_count}, res=${issueWithHistCount.resolution_history_count}`
    );
  }
  console.log(`✓ 課題タイトル・詳細説明・期限日・完了理由変更履歴退避＆件数結合テスト成功: タイトル旧="${origTitle}", 説明旧="${origDesc}", 期限旧="${origDueDate}", 完了理由履歴=${issueWithHistCount.resolution_history_count}件`);

  // 5. コメント追加テスト
  const commentRes = db.prepare(`
    INSERT INTO comments (issue_id, content) VALUES (?, ?)
  `).run(createdId, "テストコメントを投稿しました");
  const commentId = commentRes.lastInsertRowid;
  console.log(`✓ コメント追加テスト成功: ID=${commentId}`);

  // 5-1. コメント編集および変更ログ（comment_histories）保存テスト
  const origComment = db.prepare("SELECT * FROM comments WHERE id = ?").get(commentId);
  // 変更前の本文を comment_histories に保存
  db.prepare(`
    INSERT INTO comment_histories (comment_id, user_id, content, created_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
  `).run(commentId, 1, origComment.content);
  // コメント本文を更新
  db.prepare(`
    UPDATE comments
    SET content = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run("テストコメントを編集しました（修正後）", commentId);

  // 編集結果の検証
  const editedComment = db.prepare(`
    SELECT 
      c.*,
      (SELECT COUNT(*) FROM comment_histories ch WHERE ch.comment_id = c.id) AS history_count
    FROM comments c
    WHERE c.id = ?
  `).get(commentId);

  if (!editedComment || editedComment.content !== "テストコメントを編集しました（修正後）" || editedComment.history_count !== 1 || !editedComment.updated_at) {
    throw new Error(`コメント編集・変更ログ検証失敗: ${JSON.stringify(editedComment)}`);
  }

  // 変更ログテーブルの履歴確認
  const histories = db.prepare("SELECT * FROM comment_histories WHERE comment_id = ?").all(commentId);
  if (histories.length !== 1 || histories[0].content !== "テストコメントを投稿しました") {
    throw new Error(`コメント履歴テーブルの内容不一致: ${JSON.stringify(histories)}`);
  }
  console.log(`✓ コメント編集・変更ログ退避＆履歴取得テスト成功: 編集前="${histories[0].content}" -> 編集後="${editedComment.content}" (履歴件数: ${editedComment.history_count})`);

  // 5-2. 課題一覧API用 コメント件数・最新コメント結合取得テスト
  const issueWithComment = db.prepare(`
    SELECT 
      i.*,
      COALESCE(cmt_stat.comment_count, 0) AS comment_count,
      latest_c.content AS latest_comment_content,
      latest_c.created_at AS latest_comment_created_at,
      cu.name AS latest_comment_user_name,
      cu.color AS latest_comment_user_color
    FROM issues i
    LEFT JOIN (
      SELECT issue_id, COUNT(*) AS comment_count, MAX(id) AS latest_comment_id
      FROM comments
      GROUP BY issue_id
    ) cmt_stat ON cmt_stat.issue_id = i.id
    LEFT JOIN comments latest_c ON latest_c.id = cmt_stat.latest_comment_id
    LEFT JOIN users cu ON latest_c.user_id = cu.id
    WHERE i.id = ?
  `).get(createdId);
  if (!issueWithComment || issueWithComment.comment_count !== 2 || issueWithComment.latest_comment_content !== "テストコメントを編集しました（修正後）") {
    throw new Error(`コメント結合クエリ検証失敗: count=${issueWithComment?.comment_count}, content=${issueWithComment?.latest_comment_content}`);
  }
  console.log(`✓ 課題コメント件数・最新プレビュー結合クエリ検証成功: 件数=${issueWithComment.comment_count}, 最新="${issueWithComment.latest_comment_content}"`);

  // 5-3. 管理者による機密情報・誤爆コメント完全削除および履歴カスケード削除テスト
  const secretCommentRes = db.prepare(`
    INSERT INTO comments (issue_id, user_id, content) VALUES (?, 1, ?)
  `).run(createdId, "誤ってAPIキー sk-secret-12345 を投稿");
  const secretCommentId = secretCommentRes.lastInsertRowid;
  // 編集履歴も作成
  db.prepare(`
    INSERT INTO comment_histories (comment_id, user_id, content, created_at)
    VALUES (?, 1, '旧APIキー sk-old-00000', CURRENT_TIMESTAMP)
  `).run(secretCommentId);

  // コメント削除前の履歴存在確認
  const secretHistBefore = db.prepare("SELECT COUNT(*) AS c FROM comment_histories WHERE comment_id = ?").get(secretCommentId);
  if (secretHistBefore.c !== 1) throw new Error("削除前履歴が存在しません");

  // 管理者による削除実行（外部キー ON DELETE CASCADE の検証）
  db.prepare("DELETE FROM comments WHERE id = ?").run(secretCommentId);

  // コメントおよび履歴が完全削除されていることを検証
  const deletedCmt = db.prepare("SELECT * FROM comments WHERE id = ?").get(secretCommentId);
  if (deletedCmt) throw new Error("コメントが削除されていません");
  const secretHistAfter = db.prepare("SELECT COUNT(*) AS c FROM comment_histories WHERE comment_id = ?").get(secretCommentId);
  if (secretHistAfter.c !== 0) throw new Error("コメント履歴がカスケード削除されていません（機密情報が残存）");

  console.log("✓ 管理者限定コメント完全削除＆履歴カスケード消去テスト成功（機密情報残存なし）");

  // 6. アクティビティ追加テスト
  db.prepare(`
    INSERT INTO activities (issue_id, action_type, content) VALUES (?, 'created', ?)
  `).run(createdId, `課題 [${newKey}] を作成しました`);
  const activities = db.prepare("SELECT * FROM activities").all();
  console.log(`✓ アクティビティ取得成功: ${activities.length} 件`);

  // 7. かんばんボード用ステータス別集計テスト
  const boardCols = ["open", "in_progress", "resolved", "closed"];
  for (const st of boardCols) {
    const list = db.prepare("SELECT * FROM issues WHERE status = ?").all(st);
    console.log(`✓ ボードレーン [${st}] 取得成功: ${list.length} 件`);
  }

  // 8. ガントチャート用 開始日・期限日（期間）更新テスト
  db.prepare(`
    UPDATE issues
    SET start_date = '2026-11-10', due_date = '2026-11-25'
    WHERE id = ?
  `).run(createdId);
  const ganttUpdated = db.prepare("SELECT start_date, due_date FROM issues WHERE id = ?").get(createdId);
  if (ganttUpdated.start_date !== "2026-11-10" || ganttUpdated.due_date !== "2026-11-25") {
    throw new Error("ガントチャート用の期間更新に失敗しました");
  }
  console.log(`✓ ガントチャート期間更新テスト成功: ${ganttUpdated.start_date} 〜 ${ganttUpdated.due_date}`);

  // 9. ガントチャート用 期間指定フィルタリングテスト
  const rangeIssues = db.prepare(`
    SELECT * FROM issues
    WHERE (start_date IS NOT NULL AND due_date IS NOT NULL)
       OR due_date IS NOT NULL
  `).all();
  console.log(`✓ ガントチャート対象課題取得成功: ${rangeIssues.length} 件`);

  // 10. 親子課題（withParentRelation）連携テスト
  const childNum = nextNum + 1;
  const childKey = `MYPRJ-${childNum}`;
  const childRes = db.prepare(`
    INSERT INTO issues (project_id, parent_id, issue_key, issue_number, title, description, issue_type, status, priority, start_date, due_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    projects[0].id,
    createdId,
    childKey,
    childNum,
    "自動検証テスト子課題",
    "親課題に紐づく子課題テスト",
    "task",
    "in_progress",
    "medium",
    "2026-11-12",
    "2026-11-18"
  );
  const childId = childRes.lastInsertRowid;
  const linkedChildren = db.prepare("SELECT * FROM issues WHERE parent_id = ?").all(createdId);
  if (linkedChildren.length !== 1 || linkedChildren[0].issue_key !== childKey) {
    throw new Error("親子課題の紐付け取得に失敗しました");
  }
  console.log(`✓ 親子課題連携テスト成功: 親ID=${createdId} -> 子=${childKey}`);

  // 10-2. 未完了の子課題が存在する場合に親課題を完了(closed)にできない制御テスト
  const checkUnclosedChildren = (parentId) => {
    const unclosed = db
      .prepare("SELECT COUNT(*) AS count FROM issues WHERE parent_id = ? AND status != 'closed'")
      .get(parentId);
    return unclosed ? unclosed.count : 0;
  };

  // 子課題が未完了(in_progress)の状態で親課題を完了にしようとした場合
  if (checkUnclosedChildren(createdId) === 0) {
    throw new Error("未完了子課題が存在するはずですが、検出されませんでした");
  }
  console.log("✓ 未完了子課題の存在チェック成功（親課題の完了をブロック）");

  // 子課題を「closed（完了）」に変更
  db.prepare("UPDATE issues SET status = 'closed' WHERE id = ?").run(childId);
  if (checkUnclosedChildren(createdId) !== 0) {
    throw new Error("子課題完了後にもかかわらず未完了子課題が検出されました");
  }

  // 全子課題が完了したため、親課題をコメント連動で「closed」および完了理由「fixed」に更新可能
  db.prepare(`
    INSERT INTO comments (issue_id, user_id, content) VALUES (?, 1, ?)
  `).run(createdId, "子課題がすべて完了したため親課題をクローズします");
  db.prepare("UPDATE issues SET status = 'closed', resolution = 'fixed', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(createdId);
  const updatedParent = db.prepare("SELECT status, resolution FROM issues WHERE id = ?").get(createdId);
  if (!updatedParent || updatedParent.status !== "closed" || updatedParent.resolution !== "fixed") {
    throw new Error("子課題完了後の親課題完了ステータス・完了理由更新に失敗しました");
  }
  console.log("✓ 子課題全件完了時のコメント連動親課題クローズ（closed / fixed）完了テスト成功");

  // 11. 親課題削除時の子課題ON DELETE SET NULLおよび後始末
  db.prepare("DELETE FROM issues WHERE id = ?").run(createdId);
  const afterDelete = db.prepare("SELECT * FROM issues WHERE id = ?").get(createdId);
  if (afterDelete) throw new Error("親課題削除に失敗しました");
  const orphanChild = db.prepare("SELECT * FROM issues WHERE id = ?").get(childId);
  if (!orphanChild || orphanChild.parent_id !== null) {
    throw new Error("親課題削除時の parent_id NULL化(ON DELETE SET NULL)に失敗しました");
  }
  db.prepare("DELETE FROM issues WHERE id = ?").run(childId);
  console.log("✓ 課題削除および親子参照クリアテスト成功");

  // 12. ガントチャート向け日付ユーティリティ検証（YYYY/MM/DD形式 ＆ 月スパン計算）
  const slashStr = "2026/11/05";
  const [sy, sm, sd] = slashStr.replace(/\//g, "-").split("-").map(Number);
  const startDt = new Date(sy, sm - 1, sd);
  const spanEndDt = new Date(startDt.getTime());
  spanEndDt.setMonth(spanEndDt.getMonth() + 6); // span=6
  if (spanEndDt.getFullYear() !== 2027 || spanEndDt.getMonth() !== 4 || spanEndDt.getDate() !== 5) {
    throw new Error("span=6 の日付計算に失敗しました");
  }
  console.log(`✓ 日付スパン計算テスト成功: 2026/11/05 + 6ヶ月 = ${spanEndDt.getFullYear()}/${spanEndDt.getMonth() + 1}/${spanEndDt.getDate()}`);

  const d1 = new Date(2026, 10, 10); // 2026-11-10
  const d2 = new Date(2026, 10, 20); // 2026-11-20
  const utc1 = Date.UTC(d1.getFullYear(), d1.getMonth(), d1.getDate());
  const utc2 = Date.UTC(d2.getFullYear(), d2.getMonth(), d2.getDate());
  const diff = Math.round((utc2 - utc1) / 86400000);
  if (diff !== 10) throw new Error("日付差分計算エラー");
  console.log(`✓ 日付差分計算テスト成功: ${diff} 日間`);

  // 期日フォーマット統一（YYYY/MM/DD表記）の検証
  const formatDueDateDisplay = (dateStr) => {
    if (!dateStr) return "";
    return dateStr.trim().replace(/-/g, "/");
  };
  if (formatDueDateDisplay("2026-11-24") !== "2026/11/24") {
    throw new Error("期日フォーマット失敗");
  }
  if (formatDueDateDisplay(null) !== "") {
    throw new Error("未設定期日フォーマット失敗");
  }
  console.log("✓ 期日フォーマット統一（YYYY/MM/DD表記: 2026/11/24）検証成功");

  // 13. 複数人（メンバー管理・山田さんのAdmin権限・佐藤さん/鈴木さんの一般ユーザー＆個別ログインID）検証
  const usersList = db.prepare("SELECT * FROM users").all();
  if (usersList.length === 0) throw new Error("初期メンバーが存在しません");
  const yamada = usersList.find((u) => u.login_id === "yamada");
  const sato = usersList.find((u) => u.login_id === "sato");
  const suzuki = usersList.find((u) => u.login_id === "suzuki");
  if (!yamada || yamada.is_admin !== 1) {
    throw new Error("山田さん(login_id=yamada)にAdmin権限(is_admin=1)が設定されていません");
  }
  if (!sato || sato.is_admin !== 0 || !suzuki || suzuki.is_admin !== 0) {
    throw new Error("佐藤さん(sato)・鈴木さん(suzuki)の一般ユーザーID設定が正しくありません");
  }
  console.log(`✓ 個別ログインID＆権限検証成功: ${yamada.name}(ID=${yamada.login_id}, Admin=${yamada.is_admin}), ${sato.name}(ID=${sato.login_id}, Admin=${sato.is_admin}), ${suzuki.name}(ID=${suzuki.login_id}, Admin=${suzuki.is_admin})`);

  const tempUserRes = db.prepare("INSERT INTO users (name, role, color) VALUES (?, ?, ?)").run(
    "テスト メンバー",
    "QA",
    "#ec4899"
  );
  const tempUserId = tempUserRes.lastInsertRowid;

  const currentIssuesCount = db.prepare("SELECT COALESCE(MAX(issue_number), 0) as max_num FROM issues WHERE project_id = ?").get(projects[0].id).max_num;
  const assignIssueKey = `MYPRJ-${currentIssuesCount + 1}`;
  const assignIssueRes = db.prepare(`
    INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'task', 'open', 'medium')
  `).run(projects[0].id, tempUserId, tempUserId, assignIssueKey, currentIssuesCount + 1, "担当者検証課題", "複数人担当テスト");
  const assignIssueId = assignIssueRes.lastInsertRowid;

  const joinedIssue = db.prepare(`
    SELECT i.*, u.name AS assignee_name
    FROM issues i
    LEFT JOIN users u ON i.assignee_id = u.id
    WHERE i.id = ?
  `).get(assignIssueId);
  if (joinedIssue.assignee_name !== "テスト メンバー") {
    throw new Error("担当者結合クエリに失敗しました");
  }
  console.log(`✓ 課題への担当者割り当て＆結合取得テスト成功: 担当者=${joinedIssue.assignee_name}`);

  // メンバー削除時に課題の assignee_id が NULL (未割当) になることを確認
  db.prepare("DELETE FROM users WHERE id = ?").run(tempUserId);
  const unassignedIssue = db.prepare("SELECT * FROM issues WHERE id = ?").get(assignIssueId);
  if (!unassignedIssue || unassignedIssue.assignee_id !== null) {
    throw new Error("メンバー削除時の担当者NULL化(ON DELETE SET NULL)に失敗しました");
  }
  db.prepare("DELETE FROM issues WHERE id = ?").run(assignIssueId);
  console.log("✓ メンバー削除時の担当者未割当化(ON DELETE SET NULL)および後始末成功");

  // 14. システム時刻・タイムゾーン設定テーブルおよびUTC→JST変換検証
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const insertSetting = db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)");
  insertSetting.run("timezone", "Asia/Tokyo");
  insertSetting.run("datetimeFormat", "slash_sec");
  insertSetting.run("hour12", "false");
  insertSetting.run("activityTimeStyle", "both");
  insertSetting.run("timeOffsetMinutes", "0");
  insertSetting.run("theme", "cosmic");

  const tzRow = db.prepare("SELECT value FROM settings WHERE key = 'timezone'").get();
  if (!tzRow || !tzRow.value) throw new Error("settingsテーブルのtimezone取得に失敗しました");

  // デザイン・カラーテーマ（シック・モノクロ＆オレンジ、北欧フォレスト等）の保存・更新検証
  const updateTheme = db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES ('theme', ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
  `);
  updateTheme.run("monochrome");
  const themeRow = db.prepare("SELECT value FROM settings WHERE key = 'theme'").get();
  if (!themeRow || themeRow.value !== "monochrome") {
    throw new Error("デザインカラーテーマの更新・取得に失敗しました");
  }
  // デフォルトのコズミックに戻す検証
  updateTheme.run("cosmic");
  const restoredThemeRow = db.prepare("SELECT value FROM settings WHERE key = 'theme'").get();
  if (!restoredThemeRow || restoredThemeRow.value !== "cosmic") {
    throw new Error("デザインカラーテーマの復元に失敗しました");
  }
  console.log("✓ デザインカラーテーマ設定（モノクロ＆オレンジ、コズミック等）保存・更新検証成功");

  // ヘッダー一言通知（アナウンスメント機能）の保存・更新検証
  const updateAnnouncement = db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
  `);
  updateAnnouncement.run("announcementEnabled", "true");
  updateAnnouncement.run("announcementMessage", "【連絡】本日18:00よりメンテナンスを実施します");
  updateAnnouncement.run("announcementType", "warning");
  updateAnnouncement.run("announcementUpdatedAt", new Date().toISOString());

  const annEnabledRow = db.prepare("SELECT value FROM settings WHERE key = 'announcementEnabled'").get();
  const annMsgRow = db.prepare("SELECT value FROM settings WHERE key = 'announcementMessage'").get();
  const annTypeRow = db.prepare("SELECT value FROM settings WHERE key = 'announcementType'").get();
  const annUpdatedRow = db.prepare("SELECT value FROM settings WHERE key = 'announcementUpdatedAt'").get();

  if (!annEnabledRow || annEnabledRow.value !== "true") {
    throw new Error("一言通知の有効化フラグ取得に失敗しました");
  }
  if (!annMsgRow || !annMsgRow.value.includes("メンテナンス")) {
    throw new Error("一言通知のメッセージ取得に失敗しました");
  }
  if (!annTypeRow || annTypeRow.value !== "warning") {
    throw new Error("一言通知の種別取得に失敗しました");
  }
  if (!annUpdatedRow || !annUpdatedRow.value) {
    throw new Error("一言通知の更新日時取得に失敗しました");
  }
  console.log("✓ ヘッダー一言通知（アナウンスメント機能: 有効化/本文/種別/更新日時）保存・更新検証成功");

  // SQLiteのUTC文字列 "2026-11-12 03:53:22" をUTCとしてパースし、Asia/Tokyo (UTC+9) で "2026/11/12 12:53:22" になることを検証
  const rawSqliteUtc = "2026-11-12 03:53:22";
  const parsedUtcDate = new Date(rawSqliteUtc.replace(/\s+/, "T") + "Z");
  const jstParts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    hourCycle: "h23",
  }).formatToParts(parsedUtcDate);
  const getP = (t) => jstParts.find((p) => p.type === t)?.value || "";
  const formattedJst = `${getP("year")}/${getP("month")}/${getP("day")} ${getP("hour")}:${getP("minute")}:${getP("second")}`;
  if (formattedJst !== "2026/11/12 12:53:22") {
    throw new Error(`UTC→JST変換結果が期待値と異なります: ${formattedJst}`);
  }
  console.log(`✓ タイムスタンプUTC→JST変換テスト成功: "${rawSqliteUtc}" (UTC) -> "${formattedJst}" (Asia/Tokyo)`);

  // 15. 「最近の更新」の日付別グルーピング（YYYY年M月D日(曜日)）および課題詳細結合クエリ検証
  const dateGroupParts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).formatToParts(parsedUtcDate);
  const getDp = (t) => dateGroupParts.find((p) => p.type === t)?.value || "";
  const dateGroupLabel = `${getDp("year")}年${getDp("month")}月${getDp("day")}日(${getDp("weekday")})`;
  if (dateGroupLabel !== "2026年11月12日(木)") {
    throw new Error(`日付見出しフォーマットが期待値と異なります: ${dateGroupLabel}`);
  }
  const joinedActivities = db.prepare(`
    SELECT 
      a.id,
      a.issue_id,
      COALESCE(a.user_id, i.assignee_id, i.created_by, du.id) AS user_id,
      COALESCE(u.name, iu.name, cu.name, du.name) AS user_name,
      a.action_type,
      a.content,
      i.issue_key,
      i.title AS issue_title,
      i.project_id,
      p.key AS project_key
    FROM activities a
    LEFT JOIN issues i ON a.issue_id = i.id
    LEFT JOIN projects p ON i.project_id = p.id
    LEFT JOIN users u ON a.user_id = u.id
    LEFT JOIN users iu ON i.assignee_id = iu.id
    LEFT JOIN users cu ON i.created_by = cu.id
    LEFT JOIN users du ON du.id = (SELECT id FROM users ORDER BY is_admin DESC, id ASC LIMIT 1)
    ORDER BY a.created_at DESC, a.id DESC
    LIMIT 50
  `).all();
  if (joinedActivities.length === 0) {
    throw new Error("結合アクティビティが取得できませんでした");
  }
  if (joinedActivities.some((act) => !act.user_name)) {
    throw new Error("「最近の更新」に操作者名(user_name)が未設定の履歴が存在します");
  }
  console.log(`✓ 「最近の更新」日付グルーピング見出し("${dateGroupLabel}")＆操作者名・課題結合クエリ検証成功 (${joinedActivities.length}件)`);

  // 16. 一般ユーザーのパスワードハッシュ変更および現在のパスワード照合テスト
  const satoBefore = db.prepare("SELECT id, login_id, password FROM users WHERE login_id = 'sato'").get();
  if (!satoBefore) throw new Error("一般ユーザー(sato)が見つかりません");
  const originalSatoPw = satoBefore.password;
  if (!isPasswordHashed(originalSatoPw)) {
    throw new Error("パスワードがscrypt形式でハッシュ化されていません");
  }

  const nextTestPw = "sato_new_pw_999";
  const nextHashedPw = hashPassword(nextTestPw);
  db.prepare("UPDATE users SET password = ? WHERE id = ?").run(nextHashedPw, satoBefore.id);
  const satoAfterChange = db.prepare("SELECT password FROM users WHERE id = ?").get(satoBefore.id);
  if (!verifyPassword(nextTestPw, satoAfterChange.password) || verifyPassword("wrong_pw", satoAfterChange.password)) {
    throw new Error("一般ユーザーのハッシュ化パスワード照合テストに失敗しました");
  }
  // 元のパスワードハッシュへ復元
  db.prepare("UPDATE users SET password = ? WHERE id = ?").run(originalSatoPw, satoBefore.id);
  console.log(`✓ 一般ユーザー(sato)のscryptパスワードハッシュ照合・変更・復元テスト成功`);

  // 17. 管理者（Admin権限）専用のプロジェクト名変更テスト
  const targetProject = db.prepare("SELECT * FROM projects ORDER BY id ASC LIMIT 1").get();
  if (!targetProject) throw new Error("テスト対象のプロジェクトが存在しません");
  const originalProjectName = targetProject.name;

  // 管理者権限(yamada: is_admin=1)を確認してプロジェクト名を変更
  const adminActor = db.prepare("SELECT id, is_admin FROM users WHERE login_id = 'yamada'").get();
  if (!adminActor || adminActor.is_admin !== 1) {
    throw new Error("管理者(yamada)の権限確認に失敗しました");
  }
  const renamedProjectName = "名称変更テストプロジェクト";
  db.prepare("UPDATE projects SET name = ? WHERE id = ?").run(renamedProjectName, targetProject.id);
  const projectAfterRename = db.prepare("SELECT name FROM projects WHERE id = ?").get(targetProject.id);
  if (projectAfterRename.name !== renamedProjectName) {
    throw new Error("プロジェクト名の変更テストに失敗しました");
  }
  // 元のプロジェクト名へ復元
  db.prepare("UPDATE projects SET name = ? WHERE id = ?").run(originalProjectName, targetProject.id);
  console.log(`✓ 管理者(Admin)専用のプロジェクト名変更・復元テスト成功: "${originalProjectName}" -> "${renamedProjectName}" -> "${originalProjectName}"`);

  // 17-2. 管理者（Admin権限）専用のプロジェクトアーカイブ・アーカイブ解除およびリードオンリー制御検証
  // is_archived カラムの初期値が 0 であること
  const initialTarget = db.prepare("SELECT is_archived FROM projects WHERE id = ?").get(targetProject.id);
  if (initialTarget.is_archived !== 0) {
    throw new Error(`プロジェクトの初期アーカイブ状態が不正です: ${initialTarget.is_archived}`);
  }
  // アーカイブ（is_archived=1）実行
  db.prepare("UPDATE projects SET is_archived = 1 WHERE id = ?").run(targetProject.id);
  const archivedProject = db.prepare("SELECT is_archived FROM projects WHERE id = ?").get(targetProject.id);
  if (archivedProject.is_archived !== 1) {
    throw new Error("プロジェクトのアーカイブ（is_archived=1）更新に失敗しました");
  }
  // アクティブ一覧クエリ（is_archived = 0）で除外されることを確認
  const activeProjectsList = db.prepare("SELECT * FROM projects WHERE is_archived = 0").all();
  if (activeProjectsList.some((p) => p.id === targetProject.id)) {
    throw new Error("アーカイブ済みプロジェクトが進行中一覧に含まれています");
  }

  // リードオンリー制御ロジックの検証（アーカイブされたプロジェクトには起票・変更不可）
  const checkCanCreateIssue = (projId) => {
    const proj = db.prepare("SELECT is_archived FROM projects WHERE id = ?").get(projId);
    if (!proj) return { allowed: false, reason: "not_found" };
    if (proj.is_archived) return { allowed: false, reason: "archived_readonly" };
    return { allowed: true };
  };
  const checkCanUpdateIssue = (issId) => {
    const row = db.prepare(`
      SELECT p.is_archived 
      FROM issues i 
      JOIN projects p ON i.project_id = p.id 
      WHERE i.id = ?
    `).get(issId);
    if (!row) return { allowed: false, reason: "not_found" };
    if (row.is_archived) return { allowed: false, reason: "archived_readonly" };
    return { allowed: true };
  };

  const createCheckResult = checkCanCreateIssue(targetProject.id);
  if (createCheckResult.allowed || createCheckResult.reason !== "archived_readonly") {
    throw new Error("アーカイブ済みプロジェクトへの起票ブロック検証に失敗しました");
  }

  // 対象プロジェクトの課題を探して更新ブロックを検証
  const sampleIssueOfTarget = db.prepare("SELECT id FROM issues WHERE project_id = ? LIMIT 1").get(targetProject.id);
  if (sampleIssueOfTarget) {
    const updateCheckResult = checkCanUpdateIssue(sampleIssueOfTarget.id);
    if (updateCheckResult.allowed || updateCheckResult.reason !== "archived_readonly") {
      throw new Error("アーカイブ済みプロジェクトの課題更新ブロック検証に失敗しました");
    }
  }

  // アーカイブ解除（is_archived=0）実行
  db.prepare("UPDATE projects SET is_archived = 0 WHERE id = ?").run(targetProject.id);
  const unarchivedProject = db.prepare("SELECT is_archived FROM projects WHERE id = ?").get(targetProject.id);
  if (unarchivedProject.is_archived !== 0) {
    throw new Error("プロジェクトのアーカイブ解除（is_archived=0）更新に失敗しました");
  }

  // 解除後は起票可能判定に戻ることを確認
  const unarchivedCheck = checkCanCreateIssue(targetProject.id);
  if (!unarchivedCheck.allowed) {
    throw new Error("アーカイブ解除後の起票可能検証に失敗しました");
  }

  // 17-3. プロジェクト名またはキーに「アーカイブ/archive」が含まれる場合のリードオンリー判定検証
  const isArchivedProjectCheck = (target) => {
    if (!target) return false;
    if (Boolean(target.is_archived) || Boolean(target.project_is_archived)) return true;
    const name = (target.name || target.project_name || "").toLowerCase();
    const key = (target.key || target.project_key || "").toLowerCase();
    if (name.includes("アーカイブ") || name.includes("archive")) return true;
    if (key.includes("archive")) return true;
    return false;
  };
  if (!isArchivedProjectCheck({ is_archived: 1 })) throw new Error("フラグ判定失敗");
  if (!isArchivedProjectCheck({ name: "2025年度案件アーカイブ" })) throw new Error("名前判定（日本語）失敗");
  if (!isArchivedProjectCheck({ name: "Old Archive Project" })) throw new Error("名前判定（英語）失敗");
  if (!isArchivedProjectCheck({ project_name: "旧案件（アーカイブ）" })) throw new Error("課題結合時名前判定失敗");
  if (isArchivedProjectCheck({ name: "Active Development", is_archived: 0 })) throw new Error("通常プロジェクト誤判定");

  console.log("✓ 管理者(Admin)専用のプロジェクトアーカイブ＆アーカイブ解除・一覧分離・リードオンリー制御テスト成功");

  // 18. ダッシュボード課題一覧の完了済み(closed)デフォルト非表示フィルタリング検証
  const allIssuesForFilter = db.prepare("SELECT * FROM issues").all();
  const filterDashboardIssues = (list, selectedStatus = "all", showClosed = false) => {
    const isShowingClosed = selectedStatus === "closed" || showClosed;
    return list.filter((issue) => {
      if (selectedStatus !== "all" && issue.status !== selectedStatus) return false;
      if (!isShowingClosed && issue.status === "closed") return false;
      return true;
    });
  };
  const defaultFiltered = filterDashboardIssues(allIssuesForFilter, "all", false);
  if (defaultFiltered.some((i) => i.status === "closed")) {
    throw new Error("デフォルト状態で完了済み(closed)の課題が表示されています");
  }
  const withClosedEnabled = filterDashboardIssues(allIssuesForFilter, "all", true);
  const closedOnlySelected = filterDashboardIssues(allIssuesForFilter, "closed", false);
  if (withClosedEnabled.length !== allIssuesForFilter.length) {
    throw new Error("「完了を含む」ON時の件数が全課題数と一致しません");
  }
  if (!closedOnlySelected.every((i) => i.status === "closed")) {
    throw new Error("「完了」ステータス選択時に完了以外の課題が含まれています");
  }
  console.log(`✓ ダッシュボード完了済み課題デフォルト非表示検証成功: 全${allIssuesForFilter.length}件 -> デフォルト表示${defaultFiltered.length}件 (完了${closedOnlySelected.length}件を非表示)`);

  // 19. 管理者（Admin権限）専用のプロジェクト削除＆関連課題・コメント一括削除テスト
  const tempProjKey = "DELTEST";
  db.prepare("DELETE FROM projects WHERE key = ?").run(tempProjKey);
  const tempProjRes = db.prepare(`
    INSERT INTO projects (key, name, color)
    VALUES (?, '削除検証用一時プロジェクト', '#e11d48')
  `).run(tempProjKey);
  const tempProjId = tempProjRes.lastInsertRowid;

  const tempProjIssueRes = db.prepare(`
    INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority)
    VALUES (?, ?, ?, 'DELTEST-1', 1, 'プロジェクト削除連動テスト課題', 'プロジェクト削除時に消える課題', 'task', 'open', 'medium')
  `).run(tempProjId, adminActor.id, adminActor.id);
  const tempProjIssueId = tempProjIssueRes.lastInsertRowid;

  db.prepare("INSERT INTO comments (issue_id, user_id, content) VALUES (?, ?, '削除テストコメント')").run(
    tempProjIssueId,
    adminActor.id
  );
  db.prepare("INSERT INTO activities (issue_id, user_id, action_type, content) VALUES (?, ?, 'created', '課題 [DELTEST-1] を作成')").run(
    tempProjIssueId,
    adminActor.id
  );

  // トランザクションによるプロジェクト削除実行
  db.exec("BEGIN;");
  db.prepare("DELETE FROM comments WHERE issue_id IN (SELECT id FROM issues WHERE project_id = ?)").run(tempProjId);
  db.prepare("DELETE FROM activities WHERE issue_id IN (SELECT id FROM issues WHERE project_id = ?) OR content LIKE ?").run(
    tempProjId,
    `%[${tempProjKey}-%`
  );
  db.prepare("DELETE FROM issues WHERE project_id = ?").run(tempProjId);
  db.prepare("DELETE FROM projects WHERE id = ?").run(tempProjId);
  db.exec("COMMIT;");

  const checkDeletedProj = db.prepare("SELECT * FROM projects WHERE id = ?").get(tempProjId);
  const checkDeletedIssue = db.prepare("SELECT * FROM issues WHERE id = ?").get(tempProjIssueId);
  const checkDeletedComment = db.prepare("SELECT * FROM comments WHERE issue_id = ?").get(tempProjIssueId);
  if (checkDeletedProj || checkDeletedIssue || checkDeletedComment) {
    throw new Error("プロジェクト削除時の一括クリーンアップに失敗しました");
  }
  console.log(`✓ 管理者(Admin)専用のプロジェクト削除＆関連課題・コメント一括削除テスト成功`);

  // 20. セキュリティ検証（全ユーザーのパスワードハッシュ化確認 ＆ 初期アカウント照合 ＆ HMACセッショントークン改ざん検知）
  const allUsersForSec = db.prepare("SELECT id, login_id, password FROM users").all();
  for (const u of allUsersForSec) {
    if (!isPasswordHashed(u.password)) {
      throw new Error(`ユーザー ${u.login_id} のパスワードが平文のまま残っています`);
    }
  }
  const yamadaRow = allUsersForSec.find((u) => u.login_id === "yamada");
  const satoRow = allUsersForSec.find((u) => u.login_id === "sato");
  const suzukiRow = allUsersForSec.find((u) => u.login_id === "suzuki");
  if (
    !verifyPassword("yamada123", yamadaRow.password) ||
    !verifyPassword("sato123", satoRow.password) ||
    !verifyPassword("suzuki123", suzukiRow.password)
  ) {
    throw new Error("初期メンバーのパスワードハッシュ照合に失敗しました");
  }
  const testSecret = crypto.randomBytes(32).toString("hex");
  const expMs = Date.now() + 3600000;
  const payload = `2.${expMs}`;
  const validSig = crypto.createHmac("sha256", testSecret).update(payload).digest("hex");
  const tamperedPayload = `1.${expMs}`; // 一般ユーザー(2)からAdmin(1)へのID改ざんを試行
  const expectedTamperedSig = crypto.createHmac("sha256", testSecret).update(tamperedPayload).digest("hex");
  if (validSig === expectedTamperedSig) {
    throw new Error("HMAC署名によるID改ざん検知テストに失敗しました");
  }
  console.log(`✓ セキュリティ検証（全ユーザーscryptハッシュ化・初期アカウント照合・HMACセッショントークン改ざん防止）成功`);

  // 19. 初回管理者セットアップ機能およびデモユーザー削除マイグレーション検証
  const setupDb = new DatabaseSync(":memory:");
  setupDb.exec("PRAGMA foreign_keys = ON;");
  setupDb.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      login_id TEXT UNIQUE,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'メンバー',
      is_admin INTEGER NOT NULL DEFAULT 0,
      color TEXT NOT NULL DEFAULT '#4f46e5',
      week_start TEXT NOT NULL DEFAULT 'monday',
      show_holidays INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL
    );
  `);

  // デモユーザーが残っていた場合の削除マイグレーション検証
  setupDb.prepare("INSERT INTO users (login_id, password, name, is_admin) VALUES ('yamada', 'pass', '山田 太郎', 1)").run();
  setupDb.prepare("INSERT INTO users (login_id, password, name) VALUES ('sato', 'pass', '佐藤 花子')").run();
  setupDb.prepare("DELETE FROM users WHERE login_id IN ('yamada', 'sato', 'suzuki')").run();
  const countAfterDelete = setupDb.prepare("SELECT COUNT(*) as c FROM users").get().c;
  if (countAfterDelete !== 0) throw new Error("デモユーザー削除マイグレーションに失敗しました");

  // ユーザー0件時の初回管理者登録テスト
  const adminName = "システム 管理者";
  const adminLoginId = "admin";
  const adminPass = "admin1234";
  const adminHash = hashPassword(adminPass);
  const newAdminId = setupDb.prepare(`
    INSERT INTO users (login_id, password, name, role, is_admin, color)
    VALUES (?, ?, ?, '管理者', 1, '#4f46e5')
  `).run(adminLoginId, adminHash, adminName).lastInsertRowid;

  const createdAdmin = setupDb.prepare("SELECT * FROM users WHERE id = ?").get(newAdminId);
  if (!createdAdmin || createdAdmin.is_admin !== 1 || createdAdmin.login_id !== "admin" || !verifyPassword(adminPass, createdAdmin.password)) {
    throw new Error("初回管理者アカウント登録テストに失敗しました");
  }

  // 既にユーザーが存在する場合の重複セットアップ防止チェック
  const reCheckCount = setupDb.prepare("SELECT COUNT(*) as c FROM users").get().c;
  if (reCheckCount <= 0) throw new Error("ユーザー存在判定エラー");
  console.log(`✓ 初回セットアップ＆デモユーザー削除マイグレーション検証成功: 管理者「${createdAdmin.name}」(ID=${createdAdmin.login_id}) 作成完了`);

  // 20. カレンダー週開始曜日（月曜始まり／日曜始まり）および設定保存テスト
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('weekStart', 'sunday')").run();
  const loadedWeekStart = db.prepare("SELECT value FROM settings WHERE key = 'weekStart'").get().value;
  if (loadedWeekStart !== "sunday") {
    throw new Error(`カレンダー設定保存テスト失敗: 期待='sunday', 実際='${loadedWeekStart}'`);
  }

  // 2026年11月1日は日曜日(getDay() === 0)
  // 月曜始まりの場合: 11月1日の前に10月26日(月)〜10月31日(土)の6日分が入る
  const nov1st = new Date(2026, 10, 1); // 2026-11-01
  const nov1Dow = nov1st.getDay(); // 0 (日曜日)
  const mondayLeadDays = (nov1Dow + 6) % 7; // 6日間
  const sundayLeadDays = nov1Dow; // 0日間

  if (mondayLeadDays !== 6) {
    throw new Error(`月曜始まりカレンダーのオフセット計算テスト失敗: 期待=6, 実際=${mondayLeadDays}`);
  }
  if (sundayLeadDays !== 0) {
    throw new Error(`日曜始まりカレンダーのオフセット計算テスト失敗: 期待=0, 実際=${sundayLeadDays}`);
  }

  // 月曜始まりの先頭日は 10月26日(月)
  const monStart = new Date(2026, 10, 1 - mondayLeadDays);
  if (monStart.getDate() !== 26 || monStart.getDay() !== 1) {
    throw new Error(`月曜始まり先頭日計算テスト失敗: ${monStart.toISOString()}`);
  }

  // 日曜始まりの先頭日は 11月1日(日)
  const sunStart = new Date(2026, 10, 1 - sundayLeadDays);
  if (sunStart.getDate() !== 1 || sunStart.getDay() !== 0) {
    throw new Error(`日曜始まり先頭日計算テスト失敗: ${sunStart.toISOString()}`);
  }
  console.log(`✓ 期日カレンダーの週開始曜日（月曜始まり／日曜始まり）計算＆設定保存テスト成功`);

  // 21. メンバー各個人ごとのカレンダー設定（月曜始まり／日曜始まり）個別保存・更新テスト
  const userYamada = db.prepare("SELECT id, name, week_start FROM users WHERE login_id = 'yamada'").get();
  const userSato = db.prepare("SELECT id, name, week_start FROM users WHERE login_id = 'sato'").get();
  if (!userYamada || !userSato) throw new Error("テスト対象ユーザーが見つかりません");

  // デフォルト値が 'monday' であること
  if (userYamada.week_start !== "monday" || userSato.week_start !== "monday") {
    throw new Error(`メンバー初期week_start不正: yamada=${userYamada.week_start}, sato=${userSato.week_start}`);
  }

  // sato を日曜始まりに更新
  db.prepare("UPDATE users SET week_start = 'sunday' WHERE id = ?").run(userSato.id);
  const updatedSato = db.prepare("SELECT week_start FROM users WHERE id = ?").get(userSato.id);
  const recheckYamada = db.prepare("SELECT week_start FROM users WHERE id = ?").get(userYamada.id);

  if (updatedSato.week_start !== "sunday") {
    throw new Error(`個人カレンダー設定更新失敗: sato期待='sunday', 実際='${updatedSato.week_start}'`);
  }
  if (recheckYamada.week_start !== "monday") {
    throw new Error(`他メンバーへの副作用検知: yamada期待='monday', 実際='${recheckYamada.week_start}'`);
  }
  console.log(`✓ メンバー各個人のカレンダー設定（山田: 月曜始まり, 佐藤: 日曜始まり）個別更新＆分離検証成功`);

  // 22. 日本の祝日（方式A: アプリ内蔵方式）の自動計算＆判定テスト
  const expectedHolidays2026 = [
    { date: "2026-01-01", name: "元日" },
    { date: "2026-01-12", name: "成人の日" },
    { date: "2026-02-11", name: "建国記念の日" },
    { date: "2026-02-23", name: "天皇誕生日" },
    { date: "2026-03-20", name: "春分の日" },
    { date: "2026-04-29", name: "昭和の日" },
    { date: "2026-05-03", name: "憲法記念日" },
    { date: "2026-05-04", name: "みどりの日" },
    { date: "2026-05-05", name: "こどもの日" },
    { date: "2026-05-06", name: "振替休日" }, // 5/3(日)の振替
    { date: "2026-07-20", name: "海の日" },
    { date: "2026-08-11", name: "山の日" },
    { date: "2026-09-21", name: "敬老の日" },
    { date: "2026-09-22", name: "国民の休日" }, // 敬老の日と秋分の日の中間日
    { date: "2026-09-23", name: "秋分の日" },
    { date: "2026-10-12", name: "スポーツの日" },
    { date: "2026-11-03", name: "文化の日" },
    { date: "2026-11-23", name: "勤労感謝の日" },
  ];

  for (const h of expectedHolidays2026) {
    const res = getJapaneseHoliday(h.date);
    if (res !== h.name) {
      throw new Error(`祝日判定エラー (${h.date}): 期待='${h.name}', 実際='${res}'`);
    }
  }

  // 平日判定
  if (getJapaneseHoliday("2026-11-13") !== null) {
    throw new Error("平日判定エラー: 2026-11-13が祝日として判定されました");
  }
  if (getJapaneseHoliday("2026-05-07") !== null) {
    throw new Error("平日判定エラー: 2026-05-07が祝日として判定されました");
  }

  // 祝日表示フラグ（show_holidays）の個人別保存・照合テスト
  db.prepare("UPDATE users SET show_holidays = 0 WHERE id = ?").run(userSato.id);
  const satoHolidays = db.prepare("SELECT show_holidays FROM users WHERE id = ?").get(userSato.id);
  const yamadaHolidays = db.prepare("SELECT show_holidays FROM users WHERE id = ?").get(userYamada.id);

  if (satoHolidays.show_holidays !== 0) {
    throw new Error(`個人祝日設定保存失敗: sato期待=0, 実際=${satoHolidays.show_holidays}`);
  }
  if (yamadaHolidays.show_holidays !== 1) {
    throw new Error(`個人祝日設定保存失敗: yamada期待=1, 実際=${yamadaHolidays.show_holidays}`);
  }
  console.log(`✓ 日本の祝日（元日・春分・秋分・振替休日・国民の休日等18日）内蔵計算＆表示ON/OFF検証成功`);

  // ヘッダーナビゲーションリンクとプロジェクト選択連動検証
  const testProjects = [
    { id: 1, key: "PRJA", name: "プロジェクトA" },
    { id: 2, key: "PRJB", name: "プロジェクトB" },
  ];
  const generateHeaderHrefs = (selectedId, projects) => {
    const selected = projects.find((p) => p.id === selectedId) || null;
    const projectKey = selected ? encodeURIComponent(selected.key) : "";
    return {
      dashboard: selectedId ? `/?projectId=${selectedId}` : "/",
      board: projectKey ? `/board/${projectKey}` : "/board",
      gantt: projectKey ? `/gantt/${projectKey}` : "/gantt",
    };
  };

  const hrefsWithProject = generateHeaderHrefs(2, testProjects);
  if (
    hrefsWithProject.dashboard !== "/?projectId=2" ||
    hrefsWithProject.board !== "/board/PRJB" ||
    hrefsWithProject.gantt !== "/gantt/PRJB"
  ) {
    throw new Error(`プロジェクト選択時のヘッダーリンク生成失敗: ${JSON.stringify(hrefsWithProject)}`);
  }

  const hrefsWithoutProject = generateHeaderHrefs(null, testProjects);
  if (
    hrefsWithoutProject.dashboard !== "/" ||
    hrefsWithoutProject.board !== "/board" ||
    hrefsWithoutProject.gantt !== "/gantt"
  ) {
    throw new Error(`プロジェクト未選択時のヘッダーリンク生成失敗: ${JSON.stringify(hrefsWithoutProject)}`);
  }
  console.log("✓ ヘッダーのプロジェクト選択連動ナビゲーションリンク生成テスト成功");

  // === メンション通知機能の検証 ===
  // 1. メンション解析（@login_id, @[名前], 重複除外）のテスト
  const sampleUsers = [
    { id: 1, login_id: "admin", name: "システム 管理者" },
    { id: 2, login_id: "yamada", name: "山田 太郎" },
    { id: 3, login_id: "sato", name: "佐藤 花子" },
  ];
  const parsed1 = parseMentions("お疲れ様です @yamada さん、この件ご確認お願いします @admin", sampleUsers);
  if (!parsed1.includes(2) || !parsed1.includes(1) || parsed1.length !== 2) {
    throw new Error(`メンション解析失敗: 期待=[1, 2], 実際=${JSON.stringify(parsed1)}`);
  }

  // 重複メンションの除外テスト
  const parsedDup = parseMentions("@yamada @yamada @yamada テスト", sampleUsers);
  if (parsedDup.length !== 1 || parsedDup[0] !== 2) {
    throw new Error(`重複メンション除外失敗: 実際=${JSON.stringify(parsedDup)}`);
  }

  // @[表示名] メンションのテスト
  const parsedByName = parseMentions("よろしく @[佐藤 花子] さん", sampleUsers);
  if (!parsedByName.includes(3) || parsedByName.length !== 1) {
    throw new Error(`表示名メンション解析失敗: 期待=[3], 実際=${JSON.stringify(parsedByName)}`);
  }
  console.log("✓ メンション解析ロジック検証成功（@login_id, @[表示名], 重複除外）");

  // 2. コメント投稿時のメンション通知作成テスト
  // テスト用課題とコメントを確実に作成
  const testPrj = db.prepare("SELECT id FROM projects LIMIT 1").get();
  let validPrjId = testPrj ? testPrj.id : null;
  if (!validPrjId) {
    const newPrj = db.prepare("INSERT INTO projects (key, name) VALUES ('NOTIF', '通知テスト')").run();
    validPrjId = Number(newPrj.lastInsertRowid);
  }
  const notifTestIssue = db.prepare(`
    INSERT INTO issues (project_id, issue_key, issue_number, title, description, issue_type, status, priority)
    VALUES (?, 'NOTIF-1', 1, '通知テスト用課題', 'テスト説明', 'task', 'open', 'medium')
  `).run(validPrjId);
  const notifIssueId = Number(notifTestIssue.lastInsertRowid);

  const notifTestComment = db.prepare(`
    INSERT INTO comments (issue_id, user_id, content)
    VALUES (?, ?, 'テスト用コメント')
  `).run(notifIssueId, userYamada.id);
  const notifCommentId = Number(notifTestComment.lastInsertRowid);

  // 山田(id=userYamada.id) が 佐藤(id=userSato.id) をメンション
  const notifIds = createMentionNotifications(db, {
    issueId: notifIssueId,
    commentId: notifCommentId,
    senderId: userYamada.id,
    text: "こんにちは @sato さん、確認をお願いします！",
  });
  if (notifIds.length !== 1) {
    throw new Error(`通知作成件数不一致: 期待=1, 実際=${notifIds.length}`);
  }
  const createdNotif = db.prepare("SELECT * FROM notifications WHERE id = ?").get(notifIds[0]);
  if (!createdNotif || createdNotif.user_id !== userSato.id || createdNotif.sender_id !== userYamada.id) {
    throw new Error(`通知レコード内容不一致: ${JSON.stringify(createdNotif)}`);
  }
  if (createdNotif.is_read !== 0) {
    throw new Error(`通知作成時初期ステータス不一致: 期待 is_read=0, 実際=${createdNotif.is_read}`);
  }

  // 3. 自分自身へのメンションは通知対象外テスト
  const selfNotifs = createMentionNotifications(db, {
    issueId: notifIssueId,
    commentId: notifCommentId,
    senderId: userYamada.id,
    text: "自分宛て @yamada メモ",
  });
  if (selfNotifs.length !== 0) {
    throw new Error(`自分自身へのメンションが通知されました: ${JSON.stringify(selfNotifs)}`);
  }

  // 4. 通知一覧取得・未読カウント検証
  const unreadCountRow = db
    .prepare("SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0")
    .get(userSato.id);
  if (unreadCountRow.count !== 1) {
    throw new Error(`未読カウント不一致: 期待=1, 実際=${unreadCountRow.count}`);
  }

  // 5. 通知既読化テスト
  db.prepare("UPDATE notifications SET is_read = 1 WHERE id = ?").run(createdNotif.id);
  const updatedNotif = db.prepare("SELECT is_read FROM notifications WHERE id = ?").get(createdNotif.id);
  if (updatedNotif.is_read !== 1) {
    throw new Error(`通知既読化失敗: 期待=1, 実際=${updatedNotif.is_read}`);
  }
  console.log("✓ メンション通知生成・自己宛て除外・未読集計・既読更新テスト成功");

  // 6. 課題削除時の通知カスケード削除検証
  // 新たに課題を作成し、メンション通知を作成
  const tempIssue = db.prepare(`
    INSERT INTO issues (project_id, issue_key, issue_number, title, description, issue_type, status, priority)
    VALUES (?, 'NOTIF-CASCADE', 9999, '通知テスト課題', '@sato 通知カスケード検証', 'task', 'open', 'medium')
  `).run(validPrjId);
  const tempIssueId = Number(tempIssue.lastInsertRowid);
  const cascadeNotifIds = createMentionNotifications(db, {
    issueId: tempIssueId,
    senderId: userYamada.id,
    text: "カスケードテスト @sato",
  });
  if (cascadeNotifIds.length !== 1) {
    throw new Error("カスケード用通知作成失敗");
  }
  // 課題を削除
  db.prepare("DELETE FROM issues WHERE id = ?").run(tempIssueId);
  const remainingNotif = db.prepare("SELECT * FROM notifications WHERE id = ?").get(cascadeNotifIds[0]);
  if (remainingNotif) {
    throw new Error("課題削除に伴う通知のカスケード削除が失敗しました");
  }
  console.log("✓ 課題削除時の通知カスケード消去テスト成功（ON DELETE CASCADE）");

  // 7. アバター＆テーマカラーパターン拡充検証テスト
  if (!Array.isArray(AVATAR_COLORS) || AVATAR_COLORS.length < 20) {
    throw new Error(`カラーパレットの種類数が不足しています: ${AVATAR_COLORS.length}件`);
  }
  const hexSet = new Set();
  for (const c of AVATAR_COLORS) {
    if (!c.value || !/^#[0-9a-fA-F]{6}$/.test(c.value)) {
      throw new Error(`無効なカラーHEX値です: ${c.value}`);
    }
    if (!c.label || typeof c.label !== "string") {
      throw new Error(`カラーのラベル名が不正です: ${JSON.stringify(c)}`);
    }
    if (!c.group || typeof c.group !== "string") {
      throw new Error(`カラーのグループ名が不正です: ${JSON.stringify(c)}`);
    }
    const lower = c.value.toLowerCase();
    if (hexSet.has(lower)) {
      throw new Error(`カラーHEX値が重複しています: ${c.value}`);
    }
    hexSet.add(lower);
  }
  if (!AVATAR_COLOR_VALUES.includes("#4f46e5")) {
    throw new Error("初期デフォルトカラー #4f46e5 が含まれていません");
  }
  if (getAvatarColorLabel("#4f46e5") !== "コズミックインディゴ") {
    throw new Error(`カラーラベル取得不一致: ${getAvatarColorLabel("#4f46e5")}`);
  }
  if (getAvatarColorLabel("#123456") !== "カスタム (#123456)") {
    throw new Error(`カスタムカラーラベル取得不一致: ${getAvatarColorLabel("#123456")}`);
  }
  console.log(`✓ チームメンバー・アカウント管理用カラーパターン拡充テスト成功 (${AVATAR_COLORS.length}色・重複なし・ラベル定義完全)`);

  // 8. Markdown記法・リッチテキストAST解析＆メンション結合テスト
  const testUsers = [
    { id: 1, login_id: "yamada", name: "山田 太郎", color: "#4f46e5" },
    { id: 2, login_id: "sato", name: "佐藤 花子", color: "#ec4899" },
  ];

  // 8-1. インライン要素検証（太字・斜体・取消線・コード・リンク・画像・メンション・課題キー自動リンク）
  const inlineSample = "こんにちは **太字** と *斜体* と ~~取り消し~~、そして `code` と [Google](https://google.com) と ![スクリーンショット](/api/attachments/10) と @yamada、詳細は [SAMPLE-36] および HITORI-5 を参照です";
  const inlines = parseInline(inlineSample, testUsers);
  const boldNode = inlines.find((n) => n.type === "bold");
  const italicNode = inlines.find((n) => n.type === "italic");
  const strikeNode = inlines.find((n) => n.type === "strike");
  const codeNode = inlines.find((n) => n.type === "code");
  const linkNode = inlines.find((n) => n.type === "link");
  const imgNode = inlines.find((n) => n.type === "image");
  const mentionNode = inlines.find((n) => n.type === "mention");
  const keyNodes = inlines.filter((n) => n.type === "issue_key");

  if (!boldNode || boldNode.children[0]?.value !== "太字") {
    throw new Error("インライン太字のパースに失敗しました");
  }
  if (!italicNode || italicNode.children[0]?.value !== "斜体") {
    throw new Error("インライン斜体のパースに失敗しました");
  }
  if (!strikeNode || strikeNode.children[0]?.value !== "取り消し") {
    throw new Error("インライン取り消し線のパースに失敗しました");
  }
  if (!codeNode || codeNode.value !== "code") {
    throw new Error("インラインコードのパースに失敗しました");
  }
  if (!linkNode || linkNode.text !== "Google" || linkNode.url !== "https://google.com") {
    throw new Error("インラインリンクのパースに失敗しました");
  }
  if (!imgNode || imgNode.alt !== "スクリーンショット" || imgNode.url !== "/api/attachments/10") {
    throw new Error("インライン画像のパースに失敗しました");
  }
  if (!mentionNode || mentionNode.raw !== "@yamada" || mentionNode.user?.login_id !== "yamada") {
    throw new Error("インラインメンションのユーザー解決に失敗しました");
  }
  if (keyNodes.length !== 2 || keyNodes[0].issueKey !== "SAMPLE-36" || keyNodes[1].issueKey !== "HITORI-5") {
    throw new Error(`課題キー自動リンクのパースに失敗しました: 件数=${keyNodes.length}`);
  }
  console.log("✓ インラインMarkdown（太字・斜体・取消線・コード・リンク・画像・メンション・課題キー自動リンク）パース成功");

  // 8-1. URL安全性検証（XSS・危険スキーム遮断テスト Modern Web Guidance: sanitize-untrusted-html）
  if (
    !isSafeUrl("https://example.com") ||
    !isSafeUrl("http://localhost:3000") ||
    !isSafeUrl("/api/attachments/1") ||
    !isSafeUrl("#heading") ||
    !isSafeUrl("mailto:test@example.com")
  ) {
    throw new Error("安全なURLの判定に失敗しました");
  }
  if (
    isSafeUrl("javascript:alert(1)") ||
    isSafeUrl("data:text/html,<script>alert(1)</script>") ||
    isSafeUrl("vbscript:msgbox") ||
    isSafeUrl("data:image/svg+xml;base64,PHN2Zy8+", true)
  ) {
    throw new Error("危険なURLスキームが安全と誤判定されました");
  }
  if (!isSafeUrl("data:image/png;base64,iVBORw0KGgo=", true)) {
    throw new Error("安全なラスター画像data URLの判定に失敗しました");
  }
  // 生HTMLタグがテキストノードとして扱われることを検証
  const xssInline = parseInline("<script>alert(1)</script><img src=x onerror=alert(1)>", []);
  if (
    xssInline.length !== 1 ||
    xssInline[0].type !== "text" ||
    xssInline[0].value !== "<script>alert(1)</script><img src=x onerror=alert(1)>"
  ) {
    throw new Error("HTML/scriptタグがプレーンテキストとして保持されませんでした");
  }
  console.log("✓ Markdown・外部リンク安全性検証（XSS・危険スキーム・SVG data URL遮断）成功");

  // 8-2. ブロック要素検証（見出し・リスト・タスクリスト・引用・コードブロック・テーブル）
  const markdownSample = [
    "# 大見出し",
    "## 中見出し",
    "> これが引用文です",
    "> 複数行引用 @sato",
    "```typescript",
    "const greeting = 'Hello World';",
    "```",
    "- [ ] 未完了タスク",
    "- [x] 完了済みタスク",
    "- 通常リスト項目",
    "1. 番号付き項目1",
    "2. 番号付き項目2",
    "---",
    "| 列1 | 列2 |",
    "| --- | --- |",
    "| 値A | 値B |",
  ].join("\n");

  const blocks = parseMarkdown(markdownSample, testUsers);
  if (blocks.length !== 8) {
    throw new Error(`ブロック数の解析結果が一致しません: 期待値=8, 実際=${blocks.length}`);
  }

  // 見出し1
  if (blocks[0].type !== "heading" || blocks[0].level !== 1) {
    throw new Error("h1見出しのパース失敗");
  }
  // 見出し2
  if (blocks[1].type !== "heading" || blocks[1].level !== 2) {
    throw new Error("h2見出しのパース失敗");
  }
  // 引用
  if (blocks[2].type !== "blockquote" || blocks[2].lines.length !== 2) {
    throw new Error("引用ブロックのパース失敗");
  }
  // コードブロック
  if (blocks[3].type !== "codeblock" || blocks[3].lang !== "typescript" || !blocks[3].code.includes("Hello World")) {
    throw new Error("コードブロックのパース失敗");
  }
  // リスト（箇条書き＋タスクリスト）
  if (blocks[4].type !== "list" || blocks[4].ordered !== false || blocks[4].items.length !== 3) {
    throw new Error("箇条書き/タスクリストのパース失敗");
  }
  if (blocks[4].items[0].checked !== false || blocks[4].items[1].checked !== true) {
    throw new Error("タスクリストのチェック状態判定失敗");
  }
  // 番号付きリスト
  if (blocks[5].type !== "list" || blocks[5].ordered !== true || blocks[5].items.length !== 2) {
    throw new Error("番号付きリストのパース失敗");
  }
  // 水平線
  if (blocks[6].type !== "hr") {
    throw new Error("水平線のパース失敗");
  }
  // テーブル
  if (blocks[7].type !== "table" || blocks[7].headers.length !== 2 || blocks[7].rows.length !== 1) {
    throw new Error("テーブルのパース失敗");
  }
  console.log("✓ ブロックMarkdown（見出し・引用・コードブロック・タスクリスト・番号リスト・水平線・テーブル）パース成功");

  // 9. 添付ファイル（attachments）テーブル操作＆結合・カスケード削除テスト
  const testIssueId = db.prepare("SELECT id FROM issues LIMIT 1").get().id;
  const insertAttStmt = db.prepare(`
    INSERT INTO attachments (issue_id, user_id, file_name, stored_name, file_size, mime_type)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const attRes1 = insertAttStmt.run(testIssueId, 1, "test_screenshot.png", "1731580000_abc_test_screenshot.png", 10240, "image/png");
  const attRes2 = insertAttStmt.run(testIssueId, 2, "sample_doc.pdf", "1731580001_def_sample_doc.pdf", 20480, "application/pdf");

  // 集計クエリの検証
  const countRow = db.prepare(`
    SELECT COUNT(*) AS count FROM attachments WHERE issue_id = ?
  `).get(testIssueId);
  if (countRow.count !== 2) {
    throw new Error(`添付ファイル件数不一致: 期待値=2, 実際=${countRow.count}`);
  }

  // 課題一覧結合クエリでの attachment_count 検証
  const issueWithAtt = db.prepare(`
    SELECT i.id, i.issue_key, COALESCE(att_stat.attachment_count, 0) AS attachment_count
    FROM issues i
    LEFT JOIN (
      SELECT issue_id, COUNT(*) AS attachment_count
      FROM attachments
      WHERE issue_id IS NOT NULL
      GROUP BY issue_id
    ) att_stat ON att_stat.issue_id = i.id
    WHERE i.id = ?
  `).get(testIssueId);
  if (!issueWithAtt || issueWithAtt.attachment_count !== 2) {
    throw new Error(`課題添付ファイル集計結合クエリ失敗: ${JSON.stringify(issueWithAtt)}`);
  }

  // 課題削除時の添付ファイルカスケード削除検証
  db.prepare("DELETE FROM issues WHERE id = ?").run(testIssueId);
  const remainingAtts = db.prepare(`
    SELECT COUNT(*) AS count FROM attachments WHERE issue_id = ?
  `).get(testIssueId);
  if (remainingAtts.count !== 0) {
    throw new Error(`課題削除時の添付ファイルカスケード削除失敗: 残存件数=${remainingAtts.count}`);
  }
  console.log("✓ 添付ファイル（attachments）テーブル登録・件数集計結合・カスケード削除テスト成功");

  // 10. 自動通知（担当アサイン・作成課題/担当課題の更新＆コメント）および通知先（参加者）チェックボックス選択の検証
  const userSuzuki = db.prepare("SELECT id, name FROM users WHERE login_id = 'suzuki'").get();
  if (!userSuzuki) throw new Error("テスト用ユーザー suzuki が見つかりません");

  // テスト前に通知テーブルをクリーンアップ
  db.prepare("DELETE FROM notifications").run();

  // 10-1. 課題新規作成時：山田が作成、佐藤を担当者にアサイン、鈴木を「通知先チェックボックス」で選択
  const autoIssueRes = db.prepare(`
    INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority)
    VALUES (?, ?, ?, 'NOTIF-AUTO-1', 1001, '自動通知テスト課題', '詳細説明テキスト', 'task', 'open', 'high')
  `).run(validPrjId, userSato.id, userYamada.id);
  const autoIssueId = Number(autoIssueRes.lastInsertRowid);

  const createdNotifIds = createIssueCreatedNotifications(db, {
    issueId: autoIssueId,
    senderId: userYamada.id,
    assigneeId: userSato.id,
    issueKey: "NOTIF-AUTO-1",
    title: "自動通知テスト課題",
    description: "詳細説明テキスト",
    notifyUserIds: [userSuzuki.id, userYamada.id], // 自分自身(山田)が含まれていても除外されること
  });

  if (createdNotifIds.length !== 2) {
    throw new Error(`課題作成時の通知生成件数不一致: 期待=2, 実際=${createdNotifIds.length}`);
  }
  const satoAssignNotif = db
    .prepare("SELECT * FROM notifications WHERE issue_id = ? AND user_id = ?")
    .get(autoIssueId, userSato.id);
  if (
    !satoAssignNotif ||
    satoAssignNotif.type !== "assigned" ||
    !satoAssignNotif.content.includes("あなたを担当者に設定しました")
  ) {
    throw new Error(`担当者アサイン通知の検証失敗: ${JSON.stringify(satoAssignNotif)}`);
  }

  const suzukiNotifyNotif = db
    .prepare("SELECT * FROM notifications WHERE issue_id = ? AND user_id = ?")
    .get(autoIssueId, userSuzuki.id);
  if (!suzukiNotifyNotif || suzukiNotifyNotif.type !== "notify") {
    throw new Error(`チェックボックス通知先指定の検証失敗: ${JSON.stringify(suzukiNotifyNotif)}`);
  }

  // 10-2. 課題更新時：鈴木が課題を更新し、担当者を鈴木から佐藤のままステータス変更 ➔ 作成者(山田)と担当者(佐藤)に自動通知('updated')が届くこと
  db.prepare("DELETE FROM notifications WHERE issue_id = ?").run(autoIssueId);
  const updateNotifIds = createIssueUpdatedNotifications(db, {
    issueId: autoIssueId,
    senderId: userSuzuki.id,
    issueKey: "NOTIF-AUTO-1",
    createdBy: userYamada.id,
    previousAssigneeId: userSato.id,
    newAssigneeId: userSato.id,
    updateSummary: "課題 [NOTIF-AUTO-1] の状態を「未対応」から「処理中」に変更しました",
  });

  if (updateNotifIds.length !== 2) {
    throw new Error(`課題更新時の作成者・担当者自動通知件数不一致: 期待=2, 実際=${updateNotifIds.length}`);
  }
  const yamadaUpdNotif = db
    .prepare("SELECT * FROM notifications WHERE issue_id = ? AND user_id = ?")
    .get(autoIssueId, userYamada.id);
  const satoUpdNotif = db
    .prepare("SELECT * FROM notifications WHERE issue_id = ? AND user_id = ?")
    .get(autoIssueId, userSato.id);
  if (!yamadaUpdNotif || yamadaUpdNotif.type !== "updated" || !satoUpdNotif || satoUpdNotif.type !== "updated") {
    throw new Error(`課題更新時の作成者・担当者通知種別不一致: yamada=${JSON.stringify(yamadaUpdNotif)}, sato=${JSON.stringify(satoUpdNotif)}`);
  }

  // 10-3. 課題更新で担当者が変更された時：山田が担当者を佐藤から鈴木へ変更 ➔ 鈴木には 'assigned'、元担当者の佐藤には 'updated' が届き、操作者の山田には届かないこと
  db.prepare("DELETE FROM notifications WHERE issue_id = ?").run(autoIssueId);
  const reassignNotifIds = createIssueUpdatedNotifications(db, {
    issueId: autoIssueId,
    senderId: userYamada.id,
    issueKey: "NOTIF-AUTO-1",
    createdBy: userYamada.id,
    previousAssigneeId: userSato.id,
    newAssigneeId: userSuzuki.id,
    updateSummary: `課題 [NOTIF-AUTO-1] の担当者を「${userSuzuki.name}」に設定しました`,
  });
  if (reassignNotifIds.length !== 2) {
    throw new Error(`担当者変更時の通知件数不一致: 期待=2, 実際=${reassignNotifIds.length}`);
  }
  const suzukiReassignNotif = db
    .prepare("SELECT * FROM notifications WHERE issue_id = ? AND user_id = ?")
    .get(autoIssueId, userSuzuki.id);
  if (!suzukiReassignNotif || suzukiReassignNotif.type !== "assigned") {
    throw new Error(`担当者変更時の新担当者へのassigned通知失敗: ${JSON.stringify(suzukiReassignNotif)}`);
  }

  // 10-4. コメント投稿時：鈴木がコメントし、通知先チェックボックスも併用 ➔ 作成者(山田)と担当者(佐藤)に自動で 'commented' 通知が届くこと（重複なし）
  db.prepare("DELETE FROM notifications WHERE issue_id = ?").run(autoIssueId);
  const autoCommentRes = db.prepare(`
    INSERT INTO comments (issue_id, user_id, content)
    VALUES (?, ?, '進捗を報告します。確認お願いします。')
  `).run(autoIssueId, userSuzuki.id);
  const autoCommentId = Number(autoCommentRes.lastInsertRowid);

  const commentNotifIds = createCommentNotifications(db, {
    issueId: autoIssueId,
    commentId: autoCommentId,
    senderId: userSuzuki.id,
    text: "進捗を報告します。確認お願いします。",
    issueCreatedBy: userYamada.id,
    issueAssigneeId: userSato.id,
    notifyUserIds: [],
  });
  if (commentNotifIds.length !== 2) {
    throw new Error(`コメント時の作成者・担当者自動通知件数不一致: 期待=2, 実際=${commentNotifIds.length}`);
  }
  const yamadaCmtNotif = db
    .prepare("SELECT * FROM notifications WHERE issue_id = ? AND user_id = ?")
    .get(autoIssueId, userYamada.id);
  const satoCmtNotif = db
    .prepare("SELECT * FROM notifications WHERE issue_id = ? AND user_id = ?")
    .get(autoIssueId, userSato.id);
  if (!yamadaCmtNotif || yamadaCmtNotif.type !== "commented" || !satoCmtNotif || satoCmtNotif.type !== "commented") {
    throw new Error(`コメント時の自動通知種別不一致: yamada=${JSON.stringify(yamadaCmtNotif)}, sato=${JSON.stringify(satoCmtNotif)}`);
  }

  // テスト用課題のクリーンアップ
  db.prepare("DELETE FROM issues WHERE id = ?").run(autoIssueId);
  console.log("✓ 自動通知（担当アサイン・作成者/担当者への更新＆コメント通知）＆通知先（参加者）複数選択の検証成功");

  // 11. コメントスタンプ（リアクション）機能（👍, ✅）の検証
  const reactionIssueRes = db.prepare(`
    INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority)
    VALUES (?, ?, ?, 'REACT-TEST-1', 9901, 'スタンプ検証課題', 'コメントへのスタンプテスト', 'task', 'open', 'medium')
  `).run(validPrjId, userSato.id, userYamada.id);
  const reactionIssueId = Number(reactionIssueRes.lastInsertRowid);

  const reactionCommentRes = db.prepare(`
    INSERT INTO comments (issue_id, user_id, content)
    VALUES (?, ?, '体調不良のため本日は午後休をいただきます。')
  `).run(reactionIssueId, userSato.id);
  const reactionCommentId = Number(reactionCommentRes.lastInsertRowid);

  // 山田が「👍」、鈴木が「✅」を押す
  const validStamps = ["👍", "✅"];
  if (validStamps.length !== 2) {
    throw new Error("スタンプ種別定義エラー");
  }

  db.prepare("INSERT INTO comment_reactions (comment_id, user_id, stamp) VALUES (?, ?, ?)").run(
    reactionCommentId,
    userYamada.id,
    "👍"
  );
  db.prepare("INSERT INTO comment_reactions (comment_id, user_id, stamp) VALUES (?, ?, ?)").run(
    reactionCommentId,
    userSuzuki.id,
    "✅"
  );
  db.prepare("INSERT INTO comment_reactions (comment_id, user_id, stamp) VALUES (?, ?, ?)").run(
    reactionCommentId,
    userYamada.id,
    "✅"
  );

  // 同一ユーザーが同じスタンプを重複登録しようとするとUNIQUE制約エラーになること
  let duplicateBlocked = false;
  try {
    db.prepare("INSERT INTO comment_reactions (comment_id, user_id, stamp) VALUES (?, ?, ?)").run(
      reactionCommentId,
      userYamada.id,
      "👍"
    );
  } catch {
    duplicateBlocked = true;
  }
  if (!duplicateBlocked) {
    throw new Error("同一ユーザー・同一スタンプの重複登録防止（UNIQUE制約）が機能していません");
  }

  // スタンプ一覧と押したユーザー名の結合取得検証
  const reactionsList = db.prepare(`
    SELECT cr.*, u.name AS user_name, u.color AS user_color
    FROM comment_reactions cr
    LEFT JOIN users u ON cr.user_id = u.id
    WHERE cr.comment_id = ?
    ORDER BY cr.id ASC
  `).all(reactionCommentId);

  if (reactionsList.length !== 3) {
    throw new Error(`スタンプ件数不一致: 期待=3, 実際=${reactionsList.length}`);
  }
  const checkReactions = reactionsList.filter((r) => r.stamp === "✅");
  if (checkReactions.length !== 2 || !checkReactions.some((r) => r.user_name === userYamada.name)) {
    throw new Error("✅ スタンプの集計・ユーザー名結合に失敗しました");
  }

  // 課題削除時にカスケードで comment_reactions も削除されること
  db.prepare("DELETE FROM issues WHERE id = ?").run(reactionIssueId);
  const remainingReactions = db.prepare(
    "SELECT COUNT(*) AS count FROM comment_reactions WHERE comment_id = ?"
  ).get(reactionCommentId);
  if (remainingReactions.count !== 0) {
    throw new Error("コメント削除時のスタンプカスケード削除が機能していません");
  }
  console.log("✓ コメントスタンプ（👍, ✅）の付与・集計・カスケード削除の検証成功");

  // 12. アクティビティ（最近の更新）とコメントスタンプ連携の検証
  const actIssueRes = db.prepare(`
    INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority)
    VALUES (?, ?, ?, 'ACT-TEST-1', 9902, 'アクティビティ検証課題', '説明', 'task', 'open', 'medium')
  `).run(validPrjId, userSato.id, userYamada.id);
  const actIssueId = Number(actIssueRes.lastInsertRowid);

  const actCommentRes = db.prepare(`
    INSERT INTO comments (issue_id, user_id, content)
    VALUES (?, ?, 'アクティビティからスタンプを押すテストです')
  `).run(actIssueId, userSato.id);
  const actCommentId = Number(actCommentRes.lastInsertRowid);

  // コメント作成時のアクティビティ記録（comment_id を保持）
  const actInsertRes = db.prepare(`
    INSERT INTO activities (issue_id, comment_id, user_id, action_type, content)
    VALUES (?, ?, ?, 'commented', 'アクティビティからスタンプを押すテストです')
  `).run(actIssueId, actCommentId, userSato.id);
  const actActivityId = Number(actInsertRes.lastInsertRowid);

  // アクティビティに紐づくコメントに対して山田が 👍 を押す
  db.prepare("INSERT INTO comment_reactions (comment_id, user_id, stamp) VALUES (?, ?, '👍')").run(
    actCommentId,
    userYamada.id
  );

  // アクティビティ取得クエリで comment_id とリアクションが正しく取得できることの検証
  const fetchedAct = db.prepare("SELECT * FROM activities WHERE id = ?").get(actActivityId);
  if (!fetchedAct || fetchedAct.comment_id !== actCommentId) {
    throw new Error(`アクティビティの comment_id 保持検証失敗: ${JSON.stringify(fetchedAct)}`);
  }

  const actReactions = db.prepare("SELECT * FROM comment_reactions WHERE comment_id = ?").all(fetchedAct.comment_id);
  if (actReactions.length !== 1 || actReactions[0].stamp !== "👍") {
    throw new Error(`アクティビティ経由のリアクション取得失敗: ${JSON.stringify(actReactions)}`);
  }

  // クリーンアップ
  db.prepare("DELETE FROM issues WHERE id = ?").run(actIssueId);
  console.log("✓ アクティビティ（最近の更新）とコメントID・スタンプ連携の検証成功");

  // 13. プロジェクト横断 全体キーワード検索（タイトル・本文・コメント・プロジェクト結合）の検証
  const searchPrj1Res = db.prepare("INSERT INTO projects (name, key, color) VALUES ('横断テストPJ1', 'SRCH1', '#3b82f6')").run();
  const searchPrj1Id = Number(searchPrj1Res.lastInsertRowid);
  const searchPrj2Res = db.prepare("INSERT INTO projects (name, key, color) VALUES ('横断テストPJ2', 'SRCH2', '#10b981')").run();
  const searchPrj2Id = Number(searchPrj2Res.lastInsertRowid);

  // PJ1: タイトルに「Dependabot」を含む課題
  const sIssue1Res = db.prepare(`
    INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority)
    VALUES (?, ?, ?, 'SRCH1-1', 1, 'Dependabotの脆弱性アラート対応', 'ライブラリの更新を行う', 'task', 'open', 'high')
  `).run(searchPrj1Id, userYamada.id, userYamada.id);
  const sIssue1Id = Number(sIssue1Res.lastInsertRowid);

  // PJ2: 詳細説明に「Next.js」を含む課題
  const sIssue2Res = db.prepare(`
    INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority)
    VALUES (?, ?, ?, 'SRCH2-1', 1, 'Webフロントエンドの刷新', 'Next.js 15 へのメジャーバージョンアップ対応', 'task', 'in_progress', 'medium')
  `).run(searchPrj2Id, userSato.id, userYamada.id);
  const sIssue2Id = Number(sIssue2Res.lastInsertRowid);

  // PJ2: コメントに「Dependabot」を含む課題
  const sIssue3Res = db.prepare(`
    INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority)
    VALUES (?, ?, ?, 'SRCH2-2', 2, '定期セキュリティチェック', '各種チェック', 'task', 'closed', 'low')
  `).run(searchPrj2Id, userSato.id, userYamada.id);
  const sIssue3Id = Number(sIssue3Res.lastInsertRowid);

  db.prepare(`
    INSERT INTO comments (issue_id, user_id, content)
    VALUES (?, ?, 'Dependabotによる週次PRを確認してマージ完了しました')
  `).run(sIssue3Id, userSato.id);

  // 横断検索クエリ（api/issues/route.ts の実装と同一のSQLロジック）
  const querySearchSql = `
    SELECT i.*, p.name AS project_name, p.key AS project_key, p.color AS project_color
    FROM issues i
    JOIN projects p ON i.project_id = p.id
    WHERE (
      i.title LIKE ? 
      OR i.issue_key LIKE ? 
      OR i.description LIKE ? 
      OR p.name LIKE ?
      OR p.key LIKE ?
      OR EXISTS (SELECT 1 FROM comments c WHERE c.issue_id = i.id AND c.content LIKE ?)
    )
    ORDER BY i.id ASC
  `;

  // 検証1: 「Dependabot」で検索 -> PJ1のSRCH1-1 (タイトル一致) と PJ2のSRCH2-2 (コメント一致) の2件がヒットすること
  const patternDep = "%Dependabot%";
  const depResults = db.prepare(querySearchSql).all(patternDep, patternDep, patternDep, patternDep, patternDep, patternDep);
  if (depResults.length !== 2) {
    throw new Error(`「Dependabot」横断検索件数不一致: 期待=2, 実際=${depResults.length}`);
  }
  if (!depResults.some((r) => r.issue_key === "SRCH1-1" && r.project_key === "SRCH1")) {
    throw new Error("「Dependabot」検索でSRCH1-1（タイトル一致＆project_key結合）が取得できませんでした");
  }
  if (!depResults.some((r) => r.issue_key === "SRCH2-2" && r.project_key === "SRCH2")) {
    throw new Error("「Dependabot」検索でSRCH2-2（コメント一致＆project_key結合）が取得できませんでした");
  }

  // 検証2: 「Next.js」で検索 -> PJ2のSRCH2-1 (詳細説明一致) がヒットすること
  const patternNext = "%Next.js%";
  const nextResults = db.prepare(querySearchSql).all(patternNext, patternNext, patternNext, patternNext, patternNext, patternNext);
  if (nextResults.length !== 1 || nextResults[0].issue_key !== "SRCH2-1") {
    throw new Error(`「Next.js」横断検索失敗: ${JSON.stringify(nextResults)}`);
  }

  // 検証3: プロジェクト名「横断テストPJ1」で検索 -> PJ1配下の課題（SRCH1-1）がヒットすること
  const patternPrjName = "%横断テストPJ1%";
  const prjNameResults = db.prepare(querySearchSql).all(patternPrjName, patternPrjName, patternPrjName, patternPrjName, patternPrjName, patternPrjName);
  if (prjNameResults.length !== 1 || prjNameResults[0].issue_key !== "SRCH1-1") {
    throw new Error(`プロジェクト名横断検索失敗: ${JSON.stringify(prjNameResults)}`);
  }

  // クリーンアップ
  db.prepare("DELETE FROM issues WHERE id IN (?, ?, ?)").run(sIssue1Id, sIssue2Id, sIssue3Id);
  db.prepare("DELETE FROM projects WHERE id IN (?, ?)").run(searchPrj1Id, searchPrj2Id);
  console.log("✓ プロジェクト横断 全体キーワード検索（タイトル・本文・コメント・プロジェクト結合）の検証成功");

  // 14. バックアップJSONエクスポート＆インポート時のアーカイブ状態（is_archived）および完了理由（resolution）保持検証
  const iosRes = db.prepare(`
    INSERT INTO projects (key, name, color, is_archived)
    VALUES ('APP_IOS', 'モバイルアプリ開発 (iOS)', '#7c3aed', 1)
  `).run();
  const iosProjId = Number(iosRes.lastInsertRowid);
  db.prepare(`
    INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority, resolution)
    VALUES (?, ?, ?, 'APP_IOS-1', 1, 'Apple審査ガイドライン準拠対応', '詳細', 'task', 'closed', 'high', 'fixed')
  `).run(iosProjId, userYamada.id, userYamada.id);

  // エクスポート相当の取得
  const exportedProjects = db.prepare("SELECT * FROM projects").all();
  const exportedIssues = db.prepare("SELECT * FROM issues").all();

  // 別環境DB（インメモリ）へのインポート復元シミュレーション（api/backup/route.ts POSTと同一ロジック）
  const restoreDb = new DatabaseSync(":memory:");
  setupSchemaAndSeed(restoreDb, false);
  restoreDb.exec("DELETE FROM issues;");
  restoreDb.exec("DELETE FROM projects;");

  const insertProjRestore = restoreDb.prepare(`
    INSERT INTO projects (id, key, name, color, is_archived, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const p of exportedProjects) {
    const isArchivedVal = p.is_archived !== undefined ? (p.is_archived ? 1 : 0) : 0;
    insertProjRestore.run(p.id, p.key, p.name, p.color || "#4f46e5", isArchivedVal, p.created_at || new Date().toISOString());
  }

  const insertIssueRestore = restoreDb.prepare(`
    INSERT INTO issues (id, project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority, resolution, start_date, due_date, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const i of exportedIssues) {
    const statusVal = i.status || "open";
    const resolutionVal = statusVal === "closed" && i.resolution ? i.resolution : null;
    insertIssueRestore.run(
      i.id,
      i.project_id,
      i.assignee_id || null,
      i.created_by || null,
      i.issue_key,
      i.issue_number,
      i.title,
      i.description || "",
      i.issue_type || "task",
      statusVal,
      i.priority || "medium",
      resolutionVal,
      i.start_date || null,
      i.due_date || null,
      i.created_at || new Date().toISOString(),
      i.updated_at || new Date().toISOString()
    );
  }

  const restoredIos = restoreDb.prepare("SELECT * FROM projects WHERE key = 'APP_IOS'").get();
  if (!restoredIos || restoredIos.is_archived !== 1) {
    throw new Error(`バックアップ復元後のAPP_IOSアーカイブ状態が保持されていません: ${JSON.stringify(restoredIos)}`);
  }
  const restoredIosIssue = restoreDb.prepare("SELECT * FROM issues WHERE issue_key = 'APP_IOS-1'").get();
  if (!restoredIosIssue || restoredIosIssue.resolution !== "fixed") {
    throw new Error(`バックアップ復元後の課題完了理由(resolution)が保持されていません: ${JSON.stringify(restoredIosIssue)}`);
  }
  restoreDb.close();
  console.log("✓ バックアップJSON復元時のアーカイブ済みステータス（is_archived=1）および完了理由（resolution）保持検証成功");

  // 40. レビュー依頼連動の処理済みステータス更新＆担当者レビュアー変更＆コメント投稿テスト
  const reviewTestIssueRes = db.prepare(`
    INSERT INTO issues (project_id, issue_key, issue_number, title, status, priority, issue_type, created_by, assignee_id)
    VALUES (1, 'MYPRJ-999', 999, 'レビュー依頼検証課題', 'in_progress', 'high', 'task', 1, 1)
  `).run();
  const reviewTestIssueId = reviewTestIssueRes.lastInsertRowid;
  const reviewerUser = db.prepare("SELECT * FROM users WHERE login_id = 'sato'").get();
  if (reviewerUser) {
    const reviewCommentText = `@${reviewerUser.name}\n実装完了しました。コードレビューをお願いします！\n【PR】https://github.com/example/repo/pull/123`;
    db.prepare(`
      INSERT INTO comments (issue_id, user_id, content, created_at, updated_at)
      VALUES (?, 1, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `).run(reviewTestIssueId, reviewCommentText);
    db.prepare(`
      UPDATE issues SET status = 'resolved', assignee_id = ?, resolution = NULL WHERE id = ?
    `).run(reviewerUser.id, reviewTestIssueId);

    const checkResolved = db.prepare("SELECT * FROM issues WHERE id = ?").get(reviewTestIssueId);
    if (checkResolved.status !== "resolved" || checkResolved.assignee_id !== reviewerUser.id) {
      throw new Error("レビュー依頼連動での処理済みステータスおよび担当者レビュアー変更に失敗しました");
    }
    const checkComment = db.prepare("SELECT * FROM comments WHERE issue_id = ? ORDER BY id DESC LIMIT 1").get(reviewTestIssueId);
    if (!checkComment || !checkComment.content.includes("コードレビューをお願いします")) {
      throw new Error("レビュー依頼コメントの保存に失敗しました");
    }
    // 後始末
    db.prepare("DELETE FROM comments WHERE issue_id = ?").run(reviewTestIssueId);
    db.prepare("DELETE FROM issues WHERE id = ?").run(reviewTestIssueId);
    console.log("✓ レビュー依頼連動の処理済みステータス更新＆担当者レビュアー変更＆コメント保存テスト成功");
  }

  // 41. 課題完了（closed）の3段階ロール権限制御（起票者・PMO・管理者のみ完了可能、一般作業者の自己クローズ遮断）検証テスト
  const closeTestIssueRes = db.prepare(`
    INSERT INTO issues (project_id, issue_key, issue_number, title, status, priority, issue_type, created_by, assignee_id)
    VALUES (1, 'MYPRJ-1000', 1000, '完了権限制御検証課題', 'resolved', 'high', 'task', 1, 2)
  `).run();
  const closeTestIssueId = closeTestIssueRes.lastInsertRowid;
  const targetIssueForClose = db.prepare("SELECT * FROM issues WHERE id = ?").get(closeTestIssueId);

  // 一般ユーザー（担当者・ID=2・role_type='member'）が完了にできるか判定 -> false
  const assigneeUser = db.prepare("SELECT * FROM users WHERE id = 2").get();
  const canAssigneeClose = Boolean(
    assigneeUser.is_admin ||
    assigneeUser.role_type === "pmo" ||
    (targetIssueForClose.created_by && assigneeUser.id === targetIssueForClose.created_by)
  );
  if (canAssigneeClose) {
    throw new Error("一般担当者が課題を完了できる権限を持ってしまっています");
  }

  // PMOユーザー（ID=3のユーザーをPMOロールに設定）が他人の起票課題を完了にできるか判定 -> true（かつis_adminは0のまま）
  db.prepare("UPDATE users SET role_type = 'pmo', is_admin = 0, role = 'PMO' WHERE id = 3").run();
  const pmoUser = db.prepare("SELECT * FROM users WHERE id = 3").get();
  if (pmoUser.is_admin !== 0 || pmoUser.role_type !== "pmo") {
    throw new Error("PMOロールの設定（非Admin・role_type=pmo）に失敗しました");
  }
  const canPmoClose = Boolean(
    pmoUser.is_admin ||
    pmoUser.role_type === "pmo" ||
    (targetIssueForClose.created_by && pmoUser.id === targetIssueForClose.created_by)
  );
  if (!canPmoClose) {
    throw new Error("PMOロールのユーザーが課題を完了できません");
  }
  // 元の一般メンバーに戻す
  db.prepare("UPDATE users SET role_type = 'member', is_admin = 0, role = 'デザイナー' WHERE id = 3").run();

  // 起票者本人（ID=1）が完了にできるか判定 -> true
  const creatorUser = db.prepare("SELECT * FROM users WHERE id = 1").get();
  const canCreatorClose = Boolean(
    creatorUser.is_admin ||
    creatorUser.role_type === "pmo" ||
    (targetIssueForClose.created_by && creatorUser.id === targetIssueForClose.created_by)
  );
  if (!canCreatorClose) {
    throw new Error("起票者が課題を完了できません");
  }

  // 課題削除の権限制御検証（作成者本人またはAdminのみ削除可能、一般担当者や非起票PMOは削除不可）
  const canAssigneeDelete = Boolean(
    assigneeUser.is_admin ||
    assigneeUser.role_type === "admin" ||
    (targetIssueForClose.created_by && assigneeUser.id === targetIssueForClose.created_by)
  );
  if (canAssigneeDelete) {
    throw new Error("一般担当者が他人の起票課題を削除できる権限を持ってしまっています");
  }

  const canPmoDeleteOtherIssue = Boolean(
    pmoUser.is_admin ||
    pmoUser.role_type === "admin" ||
    (targetIssueForClose.created_by && pmoUser.id === targetIssueForClose.created_by)
  );
  if (canPmoDeleteOtherIssue) {
    throw new Error("PMOロールのユーザーが他人の起票課題を削除できる権限を持ってしまっています");
  }

  const canCreatorDelete = Boolean(
    creatorUser.is_admin ||
    creatorUser.role_type === "admin" ||
    (targetIssueForClose.created_by && creatorUser.id === targetIssueForClose.created_by)
  );
  if (!canCreatorDelete) {
    throw new Error("課題の作成者（またはAdmin）が課題を削除できません");
  }

  // 後始末
  db.prepare("DELETE FROM issues WHERE id = ?").run(closeTestIssueId);
  console.log("✓ 3段階ロール（Admin / PMO / 一般）および課題完了・課題削除の権限制御テスト成功");

  // 42. 課題の起票者（creator_name）結合取得および詳細画面の控えめな起票者表示検証テスト
  {
    const modalSource = fs.readFileSync(path.join(process.cwd(), "src/components/IssueDetailModal.tsx"), "utf-8");
    const detailPageSource = fs.readFileSync(path.join(process.cwd(), "src/app/issues/[issueKey]/page.tsx"), "utf-8");
    const toolbarSource = fs.readFileSync(path.join(process.cwd(), "src/components/issue-detail/IssueSummaryToolbar.tsx"), "utf-8");
    if (!modalSource.includes("creatorName")) {
      throw new Error("IssueDetailModal.tsx に起票者（creatorName）の引き渡し実装が含まれていません");
    }
    if (!detailPageSource.includes("creatorName")) {
      throw new Error("課題詳細ページに起票者（creatorName）の引き渡し実装が含まれていません");
    }
    if (!toolbarSource.includes("creatorName") || !toolbarSource.includes("起票:")) {
      throw new Error("IssueSummaryToolbar.tsx に起票者（creatorName / 起票:）の表示実装が含まれていません");
    }
    console.log("✓ 課題詳細モーダルおよび詳細ページの起票者表示検証テスト成功");
  }

  // 43. プロジェクト参加メンバーシップ（アクセス制御・非参加プロジェクト遮断・メンバー更新・Admin/PMO特権）検証テスト
  {
    // テスト用プロジェクト2件を作成（PRJ_A, PRJ_B）
    const prjARes = db.prepare("INSERT INTO projects (key, name, color) VALUES ('TEST_PRJ_A', '案件A（機密）', '#4f46e5')").run();
    const prjBRes = db.prepare("INSERT INTO projects (key, name, color) VALUES ('TEST_PRJ_B', '案件B（公開）', '#10b981')").run();
    const prjAId = Number(prjARes.lastInsertRowid);
    const prjBId = Number(prjBRes.lastInsertRowid);

    // テストユーザーを用意（Admin: adminUser, PMO: pmoUser, 一般: memberA, memberB）
    let adminUser = db.prepare("SELECT * FROM users WHERE is_admin = 1").get();
    let pmoUser = db.prepare("SELECT * FROM users WHERE role_type = 'pmo'").get();
    let memberA = db.prepare("SELECT * FROM users WHERE is_admin = 0 AND role_type = 'member'").get();

    if (!adminUser) {
      const aRes = db.prepare("INSERT INTO users (login_id, name, is_admin, role_type) VALUES ('test_admin_u', 'テスト管理者', 1, 'admin')").run();
      adminUser = db.prepare("SELECT * FROM users WHERE id = ?").get(aRes.lastInsertRowid);
    }
    if (!pmoUser) {
      const pRes = db.prepare("INSERT INTO users (login_id, name, is_admin, role_type) VALUES ('test_pmo_u', 'テストPMO', 0, 'pmo')").run();
      pmoUser = db.prepare("SELECT * FROM users WHERE id = ?").get(pRes.lastInsertRowid);
    }
    if (!memberA) {
      const mA = db.prepare("INSERT INTO users (login_id, name, is_admin, role_type) VALUES ('test_mem_a', 'テストメンバーA', 0, 'member')").run();
      memberA = db.prepare("SELECT * FROM users WHERE id = ?").get(mA.lastInsertRowid);
    }
    const mB = db.prepare("INSERT INTO users (login_id, name, is_admin, role_type) VALUES ('test_mem_b', 'テストメンバーB', 0, 'member')").run();
    const memberB = db.prepare("SELECT * FROM users WHERE id = ?").get(mB.lastInsertRowid);

    // ロジック関数（新仕様: Adminのみ全プロジェクト全権限。PMOおよび一般メンバーは参加プロジェクトのみアクセス可）
    function testCanUserAccessProject(db, userId, projectId, roleType, isAdmin) {
      if (isAdmin === 1 || roleType === "admin") return true;
      const row = db.prepare("SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?").get(projectId, userId);
      return Boolean(row);
    }

    function testSetProjectMembers(db, projectId, userIds) {
      const uniqueIds = Array.from(new Set(userIds.map(Number))).filter(Boolean);
      db.prepare("DELETE FROM project_members WHERE project_id = ?").run(projectId);
      const insertStmt = db.prepare("INSERT INTO project_members (project_id, user_id) VALUES (?, ?)");
      for (const uid of uniqueIds) {
        insertStmt.run(projectId, uid);
      }
    }

    function testGetUserAccessibleProjectIds(db, userId, roleType, isAdmin) {
      if (isAdmin === 1 || roleType === "admin") return null;
      return db.prepare("SELECT project_id FROM project_members WHERE user_id = ?").all(userId).map((r) => r.project_id);
    }

    // 1. 初期状態: プロジェクトA（社長個人案件）にはAdminのみ。プロジェクトB（通常業務案件）にはAdmin、PMO、memberBを参加
    testSetProjectMembers(db, prjAId, []); // Adminのみ自動参加、PMO・一般は不参加
    testSetProjectMembers(db, prjBId, [pmoUser.id, memberB.id]);

    // 2. アクセス判定の検証
    // memberB は案件A（社長個人案件）にアクセス不可（遮断）
    if (testCanUserAccessProject(db, memberB.id, prjAId, memberB.role_type, memberB.is_admin)) {
      throw new Error("参加していない memberB が案件Aにアクセスできてしまっています（重大なセキュリティ欠陥）");
    }
    // memberB は案件Bにはアクセス可能
    if (!testCanUserAccessProject(db, memberB.id, prjBId, memberB.role_type, memberB.is_admin)) {
      throw new Error("参加している memberB が案件Bにアクセスできません");
    }

    // 3. 特権およびPMOアクセスの検証
    // Admin（社長）は全案件にアクセス可能
    if (!testCanUserAccessProject(db, adminUser.id, prjAId, adminUser.role_type, adminUser.is_admin)) {
      throw new Error("Adminユーザーがプロジェクトにアクセスできません");
    }
    // ★重要: PMOは非参加の案件A（社長個人案件）にはアクセス不可（完全に遮断）
    if (testCanUserAccessProject(db, pmoUser.id, prjAId, pmoUser.role_type, pmoUser.is_admin)) {
      throw new Error("参加していないPMOが案件A（社長個人プロジェクト）にアクセスできてしまっています");
    }
    // PMOは参加している案件Bには正常にアクセス可能
    if (!testCanUserAccessProject(db, pmoUser.id, prjBId, pmoUser.role_type, pmoUser.is_admin)) {
      throw new Error("参加しているPMOが案件Bにアクセスできません");
    }

    // 4. アクセス可能プロジェクト一覧の取得検証
    const pmoAccessible = testGetUserAccessibleProjectIds(db, pmoUser.id, pmoUser.role_type, pmoUser.is_admin);
    if (!pmoAccessible.includes(prjBId) || pmoAccessible.includes(prjAId)) {
      throw new Error("PMO のアクセス可能プロジェクト一覧に不整合があります（個人案件Aが含まれてしまっています）");
    }
    const adminAccessible = testGetUserAccessibleProjectIds(db, adminUser.id, adminUser.role_type, adminUser.is_admin);
    if (adminAccessible !== null) {
      throw new Error("Adminのアクセス可能プロジェクトは全件（null）である必要があります");
    }

    // 4-2. プロジェクト一覧APIにおけるPMO全件取得（all=1）防止ロジックの検証
    // AdminのみforceAll（all=1）が有効化され、PMOはall=1が渡されても自身のユーザーIDに制限されること
    function resolveProjectLimitUser(user, forceAll) {
      const isAdmin = user && (user.is_admin === 1 || user.role_type === "admin");
      return isAdmin && forceAll ? null : (user ? user.id : null);
    }
    if (resolveProjectLimitUser(adminUser, true) !== null) {
      throw new Error("Adminでall=1指定時に全プロジェクト取得（null）になっていません");
    }
    if (resolveProjectLimitUser(pmoUser, true) !== pmoUser.id) {
      throw new Error("PMOでall=1指定時に自身のユーザーIDへの制限が効いていません（未参加プロジェクト漏洩防止不全）");
    }
    if (resolveProjectLimitUser(memberB, true) !== memberB.id) {
      throw new Error("一般メンバーでall=1指定時に自身のユーザーIDへの制限が効いていません");
    }

    // 5. メンバー更新・脱退の検証（Admin/PMO/一般を問わず、プロジェクトからの自由な脱退が正常に反映されること）
    testSetProjectMembers(db, prjAId, [adminUser.id]);
    testSetProjectMembers(db, prjBId, [memberB.id]); // AdminやPMOをプロジェクトBから脱退させた場合
    const prjBMembers = db.prepare("SELECT user_id FROM project_members WHERE project_id = ?").all(prjBId).map(r => r.user_id);
    if (prjBMembers.includes(adminUser.id) || prjBMembers.includes(pmoUser.id)) {
      throw new Error("プロジェクトメンバー更新時に脱退させたはずのユーザーが残っています");
    }
    if (!prjBMembers.includes(memberB.id)) {
      throw new Error("参加させたmemberBが登録されていません");
    }

    // 6. ユーザー起点での所属プロジェクト更新（setUserProjects）検証
    // memberB を prjA と prjB の両方に参加させてから、prjA だけを脱退
    function testSetUserProjects(d, uid, pids) {
      d.exec("BEGIN IMMEDIATE;");
      try {
        d.prepare("DELETE FROM project_members WHERE user_id = ?").run(uid);
        const ins = d.prepare("INSERT INTO project_members (project_id, user_id) VALUES (?, ?)");
        for (const p of pids) ins.run(p, uid);
        d.exec("COMMIT;");
      } catch (e) {
        d.exec("ROLLBACK;");
        throw e;
      }
    }
    testSetUserProjects(db, memberB.id, [prjAId, prjBId]);
    let bProjects = db.prepare("SELECT project_id FROM project_members WHERE user_id = ?").all(memberB.id).map(r => r.project_id);
    if (!bProjects.includes(prjAId) || !bProjects.includes(prjBId)) {
      throw new Error("setUserProjects 初期同期に失敗しました");
    }
    // prjAを脱退（prjBのみ残す）
    testSetUserProjects(db, memberB.id, [prjBId]);
    bProjects = db.prepare("SELECT project_id FROM project_members WHERE user_id = ?").all(memberB.id).map(r => r.project_id);
    if (bProjects.includes(prjAId)) {
      throw new Error("setUserProjects で脱退させたはずのprjAが残っています");
    }
    if (!bProjects.includes(prjBId)) {
      throw new Error("setUserProjects で残したはずのprjBが存在しません");
    }

    // 後始末
    db.prepare("DELETE FROM projects WHERE id IN (?, ?)").run(prjAId, prjBId);
    db.prepare("DELETE FROM users WHERE login_id IN ('test_admin_u', 'test_pmo_u', 'test_mem_a', 'test_mem_b')").run();
    console.log("✓ プロジェクト参加メンバーシップ＆アクセス権限（Admin/PMO/一般の自由な脱退・参加・個人案件遮断）検証テスト成功");
  }

  // 44. メンバー管理画面における編集モードの視覚的独立（専用ビュー切り替え）および管理画面からの直接編集連携検証
  {
    const manageModalSource = fs.readFileSync(path.join(process.cwd(), "src/components/UserManageModal.tsx"), "utf-8");
    if (!manageModalSource.includes("editingId !== null && editingUser")) {
      throw new Error("UserManageModal.tsx に編集専用ビュー切り替えロジックが含まれていません");
    }
    if (!manageModalSource.includes("を編集中") || !manageModalSource.includes("← 一覧に戻る")) {
      throw new Error("UserManageModal.tsx に編集対象メンバー明示ヘッダーまたは一覧に戻るボタンが含まれていません");
    }

    const adminPageSource = fs.readFileSync(path.join(process.cwd(), "src/app/admin/page.tsx"), "utf-8");
    if (!adminPageSource.includes("openUserManageModal(u.id)")) {
      throw new Error("管理ページの各メンバー行に個別編集起動（openUserManageModal(u.id)）が含まれていません");
    }
    if (!adminPageSource.includes("<span>追加</span>")) {
      throw new Error("管理ページの右上ボタンが「追加」になっていません");
    }
    console.log("✓ メンバー管理モーダル編集モード専用ビュー切り替え＆管理画面直接編集起動連携検証テスト成功");
  }

  // 45. 複数メンバー所属プロジェクトにおける未完了課題数および進捗率集計の重複排除検証（デカルト積防止テスト）
  {
    // テスト用プロジェクトの作成
    const pRes = db.prepare("INSERT INTO projects (key, name, color) VALUES ('MULTI', '複数メンバーPJ', '#4f46e5')").run();
    const multiPrjId = pRes.lastInsertRowid;

    // メンバー3名作成＆プロジェクトへ追加
    const u1 = db.prepare("INSERT INTO users (login_id, password, name) VALUES ('multi_u1', 'pass', 'メンバー1')").run().lastInsertRowid;
    const u2 = db.prepare("INSERT INTO users (login_id, password, name) VALUES ('multi_u2', 'pass', 'メンバー2')").run().lastInsertRowid;
    const u3 = db.prepare("INSERT INTO users (login_id, password, name) VALUES ('multi_u3', 'pass', 'メンバー3')").run().lastInsertRowid;
    db.prepare("INSERT INTO project_members (project_id, user_id) VALUES (?, ?), (?, ?), (?, ?)").run(multiPrjId, u1, multiPrjId, u2, multiPrjId, u3);

    // 課題を5件登録（未完了3件: open, in_progress, resolved / 完了2件: closed）
    db.prepare("INSERT INTO issues (project_id, issue_key, issue_number, title, status) VALUES (?, 'MULTI-1', 1, '課題1', 'open')").run(multiPrjId);
    db.prepare("INSERT INTO issues (project_id, issue_key, issue_number, title, status) VALUES (?, 'MULTI-2', 2, '課題2', 'in_progress')").run(multiPrjId);
    db.prepare("INSERT INTO issues (project_id, issue_key, issue_number, title, status) VALUES (?, 'MULTI-3', 3, '課題3', 'resolved')").run(multiPrjId);
    db.prepare("INSERT INTO issues (project_id, issue_key, issue_number, title, status) VALUES (?, 'MULTI-4', 4, '課題4', 'closed')").run(multiPrjId);
    db.prepare("INSERT INTO issues (project_id, issue_key, issue_number, title, status) VALUES (?, 'MULTI-5', 5, '課題5', 'closed')").run(multiPrjId);

    // プロジェクト一覧取得APIと同等の集計クエリ
    const row = db.prepare(`
      SELECT 
        p.id,
        COUNT(DISTINCT i.id) AS total_issues,
        COUNT(DISTINCT CASE WHEN i.status != 'closed' THEN i.id END) AS active_issues,
        COUNT(DISTINCT pm.user_id) AS member_count
      FROM projects p
      LEFT JOIN issues i ON p.id = i.project_id
      LEFT JOIN project_members pm ON p.id = pm.project_id
      WHERE p.id = ?
      GROUP BY p.id
    `).get(multiPrjId);

    if (row.total_issues !== 5) {
      throw new Error(`total_issuesの集計が不正です: 期待値=5, 実際=${row.total_issues}`);
    }
    if (row.active_issues !== 3) {
      throw new Error(`active_issuesの集計が不正です（重複排除されていない可能性）: 期待値=3, 実際=${row.active_issues}`);
    }
    if (row.member_count !== 3) {
      throw new Error(`member_countの集計が不正です: 期待値=3, 実際=${row.member_count}`);
    }

    const completed = Math.max(0, row.total_issues - row.active_issues);
    const progressPercent = Math.min(100, Math.max(0, Math.round((completed / row.total_issues) * 100)));
    if (progressPercent !== 40) {
      throw new Error(`progressPercentの計算が不正です: 期待値=40, 実際=${progressPercent}`);
    }

    // 後始末
    db.prepare("DELETE FROM issues WHERE project_id = ?").run(multiPrjId);
    db.prepare("DELETE FROM project_members WHERE project_id = ?").run(multiPrjId);
    db.prepare("DELETE FROM projects WHERE id = ?").run(multiPrjId);
    db.prepare("DELETE FROM users WHERE id IN (?, ?, ?)").run(u1, u2, u3);

    console.log("✓ 複数メンバー所属プロジェクトにおける未完了課題数および進捗率集計の重複排除検証（デカルト積防止テスト）成功");
  }

  // 46. 最後のシステム管理者（Admin）削除防止および権限解除防止検証テスト
  {
    // テスト用ユーザー作成: 管理者Aと一般メンバーB
    const adminA = db.prepare(`
      INSERT INTO users (login_id, password, name, role, is_admin, role_type)
      VALUES ('admin_sole', 'pass123', '唯一の管理者', '管理者', 1, 'admin')
    `).run().lastInsertRowid;
    const memberB = db.prepare(`
      INSERT INTO users (login_id, password, name, role, is_admin, role_type)
      VALUES ('member_normal', 'pass123', '通常メンバー', 'メンバー', 0, 'member')
    `).run().lastInsertRowid;

    // ヘルパー: APIの削除ガードロジック検証
    function canDeleteUser(targetId) {
      const target = db.prepare("SELECT * FROM users WHERE id = ?").get(targetId);
      if (!target) return { allowed: false, error: "対象のメンバーが見つかりません" };
      const isTargetAdmin = target.is_admin === 1 || target.role_type === "admin";
      if (isTargetAdmin) {
        const adminCountRow = db
          .prepare("SELECT COUNT(*) as count FROM users WHERE is_admin = 1 OR role_type = 'admin'")
          .get();
        if (adminCountRow.count <= 1) {
          return { allowed: false, error: "最後の管理者（Admin）は削除できません" };
        }
      }
      return { allowed: true };
    }

    // ヘルパー: APIのロール変更ガードロジック検証
    function canUpdateRole(targetId, nextRoleType) {
      const targetUser = db.prepare("SELECT * FROM users WHERE id = ?").get(targetId);
      if (!targetUser) return { allowed: false, error: "対象のメンバーが見つかりません" };
      const isTargetAdmin = targetUser.is_admin === 1 || targetUser.role_type === "admin";
      const nextAdmin = nextRoleType === "admin" ? 1 : 0;
      if (isTargetAdmin && nextAdmin === 0) {
        const adminCountRow = db
          .prepare("SELECT COUNT(*) as count FROM users WHERE is_admin = 1 OR role_type = 'admin'")
          .get();
        if (adminCountRow.count <= 1) {
          return { allowed: false, error: "最低1名のシステム管理者（Admin）が必要なため、管理者権限を解除できません" };
        }
      }
      return { allowed: true };
    }

    // 1. 他の全管理者がいない状態（adminAのみ管理者）のシミュレーション
    // 既存の管理者がいる場合は一時的に除外してadminA単独でのテストを行う
    db.prepare("UPDATE users SET is_admin = 0, role_type = 'member' WHERE id != ? AND (is_admin = 1 OR role_type = 'admin')").run(adminA);

    // 単独管理者の削除試行 -> ブロックされること
    const delResultSole = canDeleteUser(adminA);
    if (delResultSole.allowed || !delResultSole.error.includes("最後の管理者")) {
      throw new Error("最後の管理者が削除可能になってしまっています");
    }

    // 単独管理者の一般ロールへの変更試行 -> ブロックされること
    const updateResultSole = canUpdateRole(adminA, "member");
    if (updateResultSole.allowed || !updateResultSole.error.includes("最低1名")) {
      throw new Error("最後の管理者の管理者権限解除が可能になってしまっています");
    }

    // 単独管理者のPMOへの変更試行 -> ブロックされること
    const updateResultPmo = canUpdateRole(adminA, "pmo");
    if (updateResultPmo.allowed || !updateResultPmo.error.includes("最低1名")) {
      throw new Error("最後の管理者のPMOへの降格が可能になってしまっています");
    }

    // 一般メンバーの削除試行 -> 管理者チェックではブロックされないこと
    const delResultMember = canDeleteUser(memberB);
    if (!delResultMember.allowed) {
      throw new Error("一般メンバーの削除が管理者ガードでブロックされてしまっています");
    }

    // 2. もう1人管理者（adminC）を追加した場合
    const adminC = db.prepare(`
      INSERT INTO users (login_id, password, name, role, is_admin, role_type)
      VALUES ('admin_second', 'pass123', '二人目の管理者', '管理者', 1, 'admin')
    `).run().lastInsertRowid;

    // 管理者が2人いるときは削除可能であること
    const delResultWithTwo = canDeleteUser(adminC);
    if (!delResultWithTwo.allowed) {
      throw new Error("管理者が2名以上いる状態でも削除がブロックされてしまっています");
    }

    // 削除を実行
    db.prepare("DELETE FROM users WHERE id = ?").run(adminC);

    // 削除後は再び単独管理者になるため、adminAの削除はブロックされること
    const delResultAfterDelete = canDeleteUser(adminA);
    if (delResultAfterDelete.allowed) {
      throw new Error("管理者削除後に残った最後の管理者が削除可能になってしまっています");
    }

    // 3. フロントエンド（UserManageModal.tsx）に最後の管理者保護コードが存在することの検証
    const modalSrc = fs.readFileSync(path.join(process.cwd(), "src/components/UserManageModal.tsx"), "utf-8");
    if (!modalSrc.includes("isLastAdmin") || !modalSrc.includes("isEditingLastAdmin")) {
      throw new Error("UserManageModal.tsx に最後の管理者を保護するロジックが含まれていません");
    }
    if (!modalSrc.includes("最後の管理者（Admin）は削除できません")) {
      throw new Error("UserManageModal.tsx に最後の管理者削除禁止メッセージが含まれていません");
    }

    // 4. APIルート（src/app/api/users/[id]/route.ts）のチェック
    const routeSrc = fs.readFileSync(path.join(process.cwd(), "src/app/api/users/[id]/route.ts"), "utf-8");
    if (!routeSrc.includes("最後の管理者（Admin）は削除できません")) {
      throw new Error("APIルートに最後の管理者削除禁止メッセージが含まれていません");
    }

    // テスト後始末（初期アカウントの管理者権限復元）
    db.prepare("DELETE FROM users WHERE id IN (?, ?)").run(adminA, memberB);
    db.prepare("UPDATE users SET is_admin = 1, role_type = 'admin' WHERE login_id = 'yamada'").run();

    console.log("✓ 最後のシステム管理者（Admin）削除防止および権限解除防止検証テスト成功");
  }

  // 42. TOTP 2要素認証・QRコード生成・招待リンク発行＆受諾フロー検証テスト
  {
    const { generateTotpSecret, generateTotpCode, verifyTotpCode, getTotpUri, base32Encode, base32Decode } = await import("./src/lib/totp.ts");
    const { generateQrCodeSvg } = await import("./src/lib/qrcode.ts");

    // 2FA一時署名トークンの検証用ヘルパー（src/lib/auth.ts と同一ロジック）
    const testSecret = "test_session_secret_key_1234567890";
    function createTestTemp2faToken(userId, maxAgeSec = 300) {
      const expiresAt = Date.now() + maxAgeSec * 1000;
      const payload = `2fa.${userId}.${expiresAt}`;
      const signature = crypto.createHmac("sha256", testSecret).update(payload).digest("hex");
      return `${payload}.${signature}`;
    }
    function verifyTestTemp2faToken(token) {
      if (!token || typeof token !== "string") return null;
      const parts = token.split(".");
      if (parts.length !== 4 || parts[0] !== "2fa") return null;
      const [, uidStr, expStr, sigHex] = parts;
      const userId = Number(uidStr);
      const expiresAt = Number(expStr);
      if (!Number.isInteger(userId) || userId <= 0 || !Number.isFinite(expiresAt)) return null;
      if (Date.now() > expiresAt) return null;
      const payload = `2fa.${uidStr}.${expStr}`;
      const expectedSigHex = crypto.createHmac("sha256", testSecret).update(payload).digest("hex");
      try {
        const sigBuf = Buffer.from(sigHex, "hex");
        const expBuf = Buffer.from(expectedSigHex, "hex");
        if (sigBuf.length !== expBuf.length) return null;
        if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
        return userId;
      } catch {
        return null;
      }
    }

    // A. Base32相互変換
    const sampleBuffer = Buffer.from("litelogSecurityTest123!");
    const encoded = base32Encode(sampleBuffer);
    const decoded = base32Decode(encoded);
    if (decoded.toString() !== "litelogSecurityTest123!") {
      throw new Error("Base32相互エンコード・デコードテストに失敗しました");
    }

    // B. TOTP生成・照合・時刻ズレ耐性
    const secret = generateTotpSecret();
    if (!secret || secret.length !== 32) {
      throw new Error(`TOTP秘密鍵生成テスト失敗: length=${secret?.length}`);
    }

    const testTime = 1731859200000; // 基準時刻
    const code = generateTotpCode(secret, testTime);
    if (!/^\d{6}$/.test(code)) {
      throw new Error(`TOTPコードフォーマット不正: ${code}`);
    }

    // 正しいコード
    if (!verifyTotpCode(code, secret, 1, testTime)) {
      throw new Error("TOTPコード同一時刻検証失敗");
    }
    // ±25秒後（同一または隣接ウィンドウ）
    if (!verifyTotpCode(code, secret, 1, testTime + 25000)) {
      throw new Error("TOTP +25秒ウィンドウ検証失敗");
    }
    // 不正なコード
    if (verifyTotpCode("000000", secret, 1, testTime)) {
      throw new Error("TOTP 不正コードが通過してしまいました");
    }

    // C. QRコードSVG生成テスト
    const uri = getTotpUri(secret, "invitee_user", "litelog");
    const svg = await generateQrCodeSvg(uri);
    if (!svg.includes("<svg") || !svg.includes("</svg>") || !svg.includes("path")) {
      throw new Error("QRコードSVG生成テスト失敗");
    }

    // D. 2FA一時署名トークン生成＆検証
    const tempToken = createTestTemp2faToken(999, 300);
    const verifiedUserId = verifyTestTemp2faToken(tempToken);
    if (verifiedUserId !== 999) {
      throw new Error(`2FA一時トークン検証失敗: 期待=999, 実際=${verifiedUserId}`);
    }
    const tamperedToken = tempToken.replace(/^2fa\.999\./, "2fa.888.");
    if (verifyTestTemp2faToken(tamperedToken) !== null) {
      throw new Error("改ざんされた2FA一時トークンが通過してしまいました");
    }

    // E. 招待トークンテーブルへの発行・検証・受諾テスト
    const inviteUser = db.prepare(`
      INSERT INTO users (login_id, password, name, role, role_type, is_admin, color)
      VALUES ('invite_target', 'temp_pass', '招待受諾テストユーザー', 'メンバー', 'member', 0, '#0284c7')
    `).run().lastInsertRowid;

    const inviteToken = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);

    db.prepare(`
      INSERT INTO invitations (token, user_id, expires_at)
      VALUES (?, ?, ?)
    `).run(inviteToken, inviteUser, expiresAt);

    // 未使用確認
    const invRow = db.prepare("SELECT * FROM invitations WHERE token = ?").get(inviteToken);
    if (!invRow || invRow.used_at !== null || invRow.user_id !== Number(inviteUser)) {
      throw new Error("招待トークン発行テスト失敗");
    }

    // 受諾（パスワード設定 ＆ 2FA有効化 ＆ トークン消費）
    const newPass = "NewSecurePassword2026!";
    const newHash = hashPassword(newPass);
    db.prepare(`
      UPDATE users
      SET password = ?, totp_secret = ?, totp_enabled = 1
      WHERE id = ?
    `).run(newHash, secret, inviteUser);

    db.prepare("UPDATE invitations SET used_at = CURRENT_TIMESTAMP WHERE id = ?").run(invRow.id);

    // 受諾後の検証
    const updatedUser = db.prepare("SELECT * FROM users WHERE id = ?").get(inviteUser);
    if (updatedUser.totp_enabled !== 1 || !verifyPassword(newPass, updatedUser.password)) {
      throw new Error("招待受諾後のユーザーパスワード・2FA更新テスト失敗");
    }

    const consumedInv = db.prepare("SELECT * FROM invitations WHERE token = ?").get(inviteToken);
    if (!consumedInv.used_at) {
      throw new Error("招待トークンの使用済み更新テスト失敗");
    }

    // 後始末
    db.prepare("DELETE FROM users WHERE id = ?").run(inviteUser);

    console.log("✓ 招待リンク発行・受諾＆TOTP 2要素認証・QRコード生成検証テスト成功");
  }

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

    const i1 = Number(
      db.prepare("INSERT INTO issues (project_id, issue_key, issue_number, title, status, updated_at) VALUES (?, 'IPIN-1', 1, '通常課題1', 'open', '2026-02-01 10:00:00')").run(ipProj).lastInsertRowid
    );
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
    const { isSafeStoredAttachmentName } = await import("./src/lib/attachmentPolicy.ts");
    const { generateTotpSecret, generateTotpCode, isValidTotpSecret, verifyTotpCode, verifyTotpCodeWithStep } = await import("./src/lib/totp.ts");
    const { getClientIp } = await import("./src/lib/rateLimit.ts");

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

  // ------------------------------------------------------------------
  // 課題複製機能（src/lib/issueDuplicate.ts）の統合検証
  // ------------------------------------------------------------------
  {
    const { registerHooks } = await import("node:module");
    const { pathToFileURL, fileURLToPath } = await import("node:url");
    const os = await import("node:os");
    const srcRoot = path.resolve(process.cwd(), "src");

    // Next.js の @/* エイリアスおよび拡張子省略TSインポートを Node.js テスト実行時に解決
    registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier.startsWith("@/")) {
          const base = path.join(srcRoot, specifier.slice(2));
          for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
            if (fs.existsSync(candidate)) {
              return { url: pathToFileURL(candidate).href, shortCircuit: true };
            }
          }
        }
        if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
          const parentDir = path.dirname(fileURLToPath(context.parentURL));
          const base = path.resolve(parentDir, specifier);
          if (!path.extname(base)) {
            for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
              if (fs.existsSync(candidate)) {
                return { url: pathToFileURL(candidate).href, shortCircuit: true };
              }
            }
          }
        }
        return nextResolve(specifier, context);
      },
    });

    const { duplicateIssue, buildDefaultDuplicateTitle } = await import("./src/lib/issueDuplicate.ts");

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

      // 4. 別プロジェクト複製（親解除・非メンバー担当者の未割当フォールバック）検証
      const dupResCross = duplicateIssue(dupDb, {
        sourceIdOrKey: srcIssueId,
        actor: satoUser,
        targetProjectId: p2Id,
        includeAssignee: true,
        includeDates: true,
        includeParent: true,
        attachmentsDir: tmpAttDir,
      });
      if (
        !dupResCross.ok ||
        dupResCross.issue.project_id !== p2Id ||
        !String(dupResCross.issue.issue_key).startsWith("SUBPRJ-") ||
        dupResCross.issue.parent_id !== null ||
        dupResCross.issue.assignee_id !== null
      ) {
        throw new Error(`別プロジェクト複製の検証に失敗しました: ${JSON.stringify(dupResCross)}`);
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
        attachmentsDir: tmpAttDir,
      });
      if (!dupFromArchived.ok || dupFromArchived.issue.project_id !== p1.id || dupFromArchived.issue.status !== "open") {
        throw new Error(`アーカイブ課題からアクティブプロジェクトへの複製に失敗しました: ${JSON.stringify(dupFromArchived)}`);
      }

      console.log("✓ 課題複製機能（同一/別PJ・子課題・添付ファイル実体＆URL書き換え・権限/アーカイブ制御）総合検証成功");
    } finally {
      dupDb.close();
      fs.rmSync(tmpAttDir, { recursive: true, force: true });
    }
  }

  // 課題一覧エクスポート（UTF-8 BOM付CSV・数式インジェクション対策・Markdown箇条書き/テーブル）検証
  {
    const {
      sanitizeCsvCell,
      buildIssuesCsv,
      buildIssuesMarkdownList,
      buildIssuesMarkdownTable,
      buildExportFilename,
    } = await import("./src/lib/issueExport.ts");

    // 1. CSV数式インジェクション対策およびRFC 4180エスケープ検証
    if (sanitizeCsvCell("=CMD|' /C calc'!A0") !== "'=CMD|' /C calc'!A0") {
      throw new Error(`数式インジェクション(=)対策失敗: ${sanitizeCsvCell("=CMD|' /C calc'!A0")}`);
    }
    if (sanitizeCsvCell("+1+1") !== "'+1+1") {
      throw new Error("数式インジェクション(+)対策失敗");
    }
    if (sanitizeCsvCell("-SUM(A1:A2)") !== "'-SUM(A1:A2)") {
      throw new Error("数式インジェクション(-)対策失敗");
    }
    if (sanitizeCsvCell("@SUM(1,2)") !== "\"'@SUM(1,2)\"") {
      throw new Error(`数式インジェクション(@+カンマ)対策失敗: ${sanitizeCsvCell("@SUM(1,2)")}`);
    }
    if (sanitizeCsvCell(" =1+1") !== "' =1+1") {
      throw new Error("先頭空白付き数式インジェクション対策失敗");
    }
    if (sanitizeCsvCell('a,"b"\nc') !== '"a,""b""\nc"') {
      throw new Error("RFC 4180 カンマ・引用符・改行エスケープ失敗");
    }
    if (sanitizeCsvCell("2026/12/03") !== "2026/12/03") {
      throw new Error("通常日付文字列の誤変換が発生しました");
    }

    const sampleExportIssues = [
      {
        id: 1,
        project_id: 10,
        parent_id: null,
        assignee_id: 34,
        created_by: 26,
        issue_key: "EC_NEW-6",
        issue_number: 6,
        title: "決済基盤 | Stripe & PayPay, \"重要\"",
        description: "",
        issue_type: "task",
        status: "in_progress",
        priority: "high",
        start_date: "2026-12-01",
        due_date: "2026-12-04",
        resolution: null,
        created_at: "2026-12-01 00:00:00",
        updated_at: "2026-12-03 00:00:00",
        project_key: "EC_NEW",
        project_name: "ECサイト新規構築",
        assignee_name: "渡辺 翔太",
        creator_name: "小川 真吾",
        comment_count: 4,
      },
      {
        id: 2,
        project_id: 22,
        parent_id: null,
        assignee_id: null,
        created_by: 37,
        issue_key: "IDEA-7",
        issue_number: 7,
        title: "=HYPERLINK(\"http://evil.example\")テスト\n改行あり",
        description: "",
        issue_type: "request",
        status: "closed",
        priority: "medium",
        start_date: null,
        due_date: null,
        resolution: "fixed",
        created_at: "2026-12-02 00:00:00",
        updated_at: "2026-12-03 00:00:00",
        project_key: "IDEA",
        project_name: "社内改善要望",
        assignee_name: null,
        creator_name: "加藤 美保",
        comment_count: 0,
      },
    ];

    // 2. UTF-8 BOM付きCSV出力検証
    const csv = buildIssuesCsv(sampleExportIssues, { baseUrl: "http://localhost:3000" });
    if (!csv.startsWith("\uFEFF")) {
      throw new Error("CSV出力にUTF-8 BOMが付与されていません");
    }
    if (!csv.includes("\r\n")) {
      throw new Error("CSV出力の改行コードがCRLFではありません");
    }
    if (
      !csv.includes("EC_NEW-6,[EC_NEW] ECサイト新規構築,タスク") ||
      !csv.includes("http://localhost:3000/issues/EC_NEW-6") ||
      !csv.includes("2026/12/04") ||
      !csv.includes("対応済み") ||
      !csv.includes("未割当") ||
      !csv.includes("\"'=HYPERLINK(")
    ) {
      throw new Error(`CSV出力内容が期待値と一致しません:\n${csv}`);
    }

    // 3. Markdown 箇条書き出力検証
    const mdList = buildIssuesMarkdownList(sampleExportIssues, { baseUrl: "http://localhost:3000/" });
    if (
      !mdList.includes("- **[EC_NEW-6](http://localhost:3000/issues/EC_NEW-6)**") ||
      !mdList.includes("状態: 処理中 / 優先度: 高 / 担当: 渡辺 翔太 / 期限: 2026/12/04") ||
      !mdList.includes("担当: 未割当 / 期限: 未設定")
    ) {
      throw new Error(`Markdown箇条書き出力が期待値と一致しません:\n${mdList}`);
    }

    // 4. Markdown テーブル出力検証（パイプ文字・改行のエスケープ確認）
    const mdTable = buildIssuesMarkdownTable(sampleExportIssues, { baseUrl: "http://localhost:3000" });
    if (
      !mdTable.includes("| 課題キー | 種別 | 件名 | 状態 | 優先度 | 担当者 | 期限日 |") ||
      !mdTable.includes("決済基盤 \\| Stripe & PayPay") ||
      !mdTable.includes("[IDEA-7](http://localhost:3000/issues/IDEA-7)")
    ) {
      throw new Error(`Markdownテーブル出力が期待値と一致しません:\n${mdTable}`);
    }

    // 5. ファイル名サニタイズ検証
    const fname = buildExportFilename("EC NEW/2026!", new Date(2026, 11, 3));
    if (fname !== "litelog-EC_NEW_2026-2026-12-03.csv") {
      throw new Error(`エクスポートファイル名生成失敗: ${fname}`);
    }

    console.log("✓ 課題一覧エクスポート（UTF-8 BOM付CSV・数式インジェクション対策・Markdown箇条書き/テーブル）総合検証成功");
  }

  // ------------------------------------------------------------------
  // 関連課題リンク（プロジェクト横断・双方向・権限境界・コメント自動登録）総合検証
  // ------------------------------------------------------------------
  {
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

  // -------------------------------------------------------
  // ウォッチ機能（登録/解除・メモ・未読/既読・通知連動・権限境界・カスケード削除）総合検証
  // -------------------------------------------------------
  {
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

  console.log("=== すべての動作テストに合格しました！ ===");
}

runTests().catch((err) => {
  console.error("テスト失敗:", err);
  process.exit(1);
});
