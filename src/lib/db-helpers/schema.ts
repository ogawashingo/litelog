// データベーススキーマ定義およびマイグレーション処理（アプリ本体・migrate.mjs 共通の単一ソース）
// ※ scripts/migrate.mjs から素の Node.js ESM で直接読み込まれるため、パスエイリアスに依存しない
import type { DatabaseSync } from "node:sqlite";

/**
 * pino と互換のある構造化 JSON エラーログを stderr へ出力します（migrate.mjs 単独実行対応）
 */
function logSchemaError(message: string, err: unknown): void {
  const errObj =
    err instanceof Error
      ? { type: err.name, message: err.message, stack: err.stack }
      : { message: String(err) };
  const payload = {
    level: "error",
    time: new Date().toISOString(),
    service: "litelog",
    module: "schema",
    err: errObj,
    msg: message,
  };
  process.stderr.write(`${JSON.stringify(payload)}\n`);
}

// 全テーブルおよび基本インデックスの作成（冪等）
export function ensureBaseSchema(db: DatabaseSync): void {
  // 外部キー制約・WALモード・ビジータイムアウトの有効化
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");

  // ユーザー（チームメンバー）テーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      login_id TEXT UNIQUE,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'メンバー',
      is_admin INTEGER NOT NULL DEFAULT 0,
      role_type TEXT NOT NULL DEFAULT 'member',
      color TEXT NOT NULL DEFAULT '#4f46e5',
      week_start TEXT NOT NULL DEFAULT 'monday',
      show_holidays INTEGER NOT NULL DEFAULT 1,
      totp_secret TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      totp_last_used_step INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // プロジェクトテーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#4f46e5',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // 課題テーブル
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

  // コメントテーブル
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

  // コメント編集履歴テーブル（過去バージョンの保持）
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

  // 最近の更新・アクティビティテーブル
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

  // 添付ファイルテーブル（画像・ファイル管理）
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

  // システム設定（時刻・タイムゾーン・マイグレーションバージョン管理等）テーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // プロジェクト参加メンバー（メンバーシップ）テーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_members (
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      pinned_at DATETIME,
      is_muted INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (project_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_project_members_user_id ON project_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_project_members_project_id ON project_members(project_id);
  `);

  // 招待トークンテーブル（新規メンバーのワンタイム招待リンク）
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

  // ログイン・2FA試行レート制限テーブル（総当たり攻撃対策・管理画面からのロック確認/解除用）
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
    CREATE INDEX IF NOT EXISTS idx_login_rate_limits_locked_until ON login_rate_limits(locked_until);
    CREATE INDEX IF NOT EXISTS idx_login_rate_limits_updated_at ON login_rate_limits(updated_at DESC);
  `);

  // セッション即時失効（ブラックリスト）テーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS session_revocations (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_session_revocations_expires_at ON session_revocations(expires_at);
  `);

  // プロジェクト別課題テンプレートテーブル
  db.exec(`
    CREATE TABLE IF NOT EXISTS issue_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      content TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_issue_templates_project ON issue_templates(project_id, sort_order ASC);
  `);

  // 課題の個人別ピン留めテーブル（ユーザーごとに重要課題を一覧・ボード上部に固定）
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

  // 関連課題リンクテーブル（同一・別プロジェクト横断の双方向関連付け）
  db.exec(`
    CREATE TABLE IF NOT EXISTS issue_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      target_issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      link_type TEXT NOT NULL DEFAULT 'related',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      CHECK(source_issue_id != target_issue_id),
      UNIQUE(source_issue_id, target_issue_id, link_type)
    );
    CREATE INDEX IF NOT EXISTS idx_issue_links_source ON issue_links(source_issue_id);
    CREATE INDEX IF NOT EXISTS idx_issue_links_target ON issue_links(target_issue_id);
  `);

  // 課題ウォッチテーブル（個人別の課題監視・ウォッチメモ・未読管理）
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

  // 検索・結合高速化のためのインデックス作成
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_issues_project_status_updated ON issues(project_id, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_issues_assignee_id ON issues(assignee_id);
    CREATE INDEX IF NOT EXISTS idx_issues_parent_id ON issues(parent_id);
    CREATE INDEX IF NOT EXISTS idx_issues_resolution ON issues(resolution);
    CREATE INDEX IF NOT EXISTS idx_issue_histories_issue_id ON issue_histories(issue_id);
    CREATE INDEX IF NOT EXISTS idx_comments_issue_id ON comments(issue_id);
    CREATE INDEX IF NOT EXISTS idx_comment_histories_comment_id ON comment_histories(comment_id);
    CREATE INDEX IF NOT EXISTS idx_activities_issue_id ON activities(issue_id);
    CREATE INDEX IF NOT EXISTS idx_activities_created_at ON activities(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_issue_id ON notifications(issue_id);
  `);
}

// 既存DBに対するカラム追加および整合性クリーンアップマイグレーション
export function runColumnMigrations(db: DatabaseSync): void {
  // users テーブルのカラム追加・整合性補完
  try {
    const userCols = db.prepare("PRAGMA table_info(users)").all() as { name: string }[];
    if (!userCols.some((col) => col.name === "is_admin")) {
      db.exec("ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;");
    }
    if (!userCols.some((col) => col.name === "role_type")) {
      db.exec("ALTER TABLE users ADD COLUMN role_type TEXT NOT NULL DEFAULT 'member';");
      db.exec("UPDATE users SET role_type = 'admin' WHERE is_admin = 1;");
    }
    if (!userCols.some((col) => col.name === "login_id")) {
      db.exec("ALTER TABLE users ADD COLUMN login_id TEXT;");
    }
    if (!userCols.some((col) => col.name === "password")) {
      db.exec("ALTER TABLE users ADD COLUMN password TEXT NOT NULL DEFAULT '';");
    }
    if (!userCols.some((col) => col.name === "week_start")) {
      db.exec("ALTER TABLE users ADD COLUMN week_start TEXT NOT NULL DEFAULT 'monday';");
    }
    if (!userCols.some((col) => col.name === "show_holidays")) {
      db.exec("ALTER TABLE users ADD COLUMN show_holidays INTEGER NOT NULL DEFAULT 1;");
    }
    if (!userCols.some((col) => col.name === "totp_secret")) {
      db.exec("ALTER TABLE users ADD COLUMN totp_secret TEXT;");
    }
    if (!userCols.some((col) => col.name === "totp_enabled")) {
      db.exec("ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;");
    }
    if (!userCols.some((col) => col.name === "totp_last_used_step")) {
      db.exec("ALTER TABLE users ADD COLUMN totp_last_used_step INTEGER;");
    }

    // is_admin=1 のユーザーは常に role_type='admin' となるよう整合性を維持
    db.exec("UPDATE users SET role_type = 'admin' WHERE is_admin = 1 AND role_type != 'admin';");

    // login_id が未設定のユーザーにユニークな login_id を補完
    db.prepare(`
      UPDATE users
      SET login_id = 'user' || id
      WHERE login_id IS NULL OR login_id = ''
    `).run();

    // デモ用アカウント（yamada, sato, suzuki）が存在する場合は削除し、本番用初期セットアップ画面へ移行
    try {
      const demoMigrated = db.prepare("SELECT value FROM settings WHERE key = 'migrated_remove_demo_users'").get();
      if (!demoMigrated) {
        db.prepare("DELETE FROM users WHERE login_id IN ('yamada', 'sato', 'suzuki')").run();
        db.prepare(`
          INSERT INTO settings (key, value, updated_at)
          VALUES ('migrated_remove_demo_users', '1', CURRENT_TIMESTAMP)
          ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = CURRENT_TIMESTAMP
        `).run();
      }
    } catch (demoErr) {
      logSchemaError("デモアカウント削除マイグレーションエラー", demoErr);
    }
  } catch (migErr) {
    logSchemaError("users テーブルのマイグレーション確認エラー", migErr);
  }

  // projects テーブルのマイグレーション（is_archived カラム追加）
  try {
    const projCols = db.prepare("PRAGMA table_info(projects)").all() as { name: string }[];
    if (!projCols.some((col) => col.name === "is_archived")) {
      db.exec("ALTER TABLE projects ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0;");
    }
  } catch (projMigErr) {
    logSchemaError("projects テーブルのマイグレーション確認エラー", projMigErr);
  }

  // issues テーブルのカラム追加マイグレーション
  try {
    const tableInfo = db.prepare("PRAGMA table_info(issues)").all() as { name: string }[];
    if (!tableInfo.some((col) => col.name === "start_date")) {
      db.exec("ALTER TABLE issues ADD COLUMN start_date TEXT;");
    }
    if (!tableInfo.some((col) => col.name === "parent_id")) {
      db.exec("ALTER TABLE issues ADD COLUMN parent_id INTEGER REFERENCES issues(id) ON DELETE SET NULL;");
    }
    if (!tableInfo.some((col) => col.name === "assignee_id")) {
      db.exec("ALTER TABLE issues ADD COLUMN assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL;");
    }
    if (!tableInfo.some((col) => col.name === "created_by")) {
      db.exec("ALTER TABLE issues ADD COLUMN created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;");
    }
    if (!tableInfo.some((col) => col.name === "resolution")) {
      db.exec("ALTER TABLE issues ADD COLUMN resolution TEXT;");
    }
    // 未完了（完了以外）の課題に誤って完了理由が設定されている不整合データをクリーンアップ
    db.exec("UPDATE issues SET resolution = NULL WHERE status != 'closed' AND resolution IS NOT NULL;");
  } catch (migErr) {
    logSchemaError("issues テーブルのカラムマイグレーション確認エラー", migErr);
  }

  // comments テーブルのマイグレーション
  try {
    const commentCols = db.prepare("PRAGMA table_info(comments)").all() as { name: string }[];
    if (!commentCols.some((col) => col.name === "user_id")) {
      db.exec("ALTER TABLE comments ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;");
    }
    if (!commentCols.some((col) => col.name === "updated_at")) {
      db.exec("ALTER TABLE comments ADD COLUMN updated_at DATETIME;");
    }
  } catch (migErr) {
    logSchemaError("comments テーブルのカラムマイグレーション確認エラー", migErr);
  }

  // activities テーブルのマイグレーション
  try {
    const activityCols = db.prepare("PRAGMA table_info(activities)").all() as { name: string }[];
    if (!activityCols.some((col) => col.name === "user_id")) {
      db.exec("ALTER TABLE activities ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;");
    }
    if (!activityCols.some((col) => col.name === "comment_id")) {
      db.exec("ALTER TABLE activities ADD COLUMN comment_id INTEGER REFERENCES comments(id) ON DELETE CASCADE;");
    }

    // 既存のコメントアクティビティで comment_id が未設定のものに該当するコメントIDを自動補完
    db.exec(`
      UPDATE activities
      SET comment_id = (
        SELECT c.id FROM comments c
        WHERE c.issue_id = activities.issue_id
          AND c.content = activities.content
        ORDER BY ABS(strftime('%s', c.created_at) - strftime('%s', activities.created_at)) ASC
        LIMIT 1
      )
      WHERE action_type = 'commented' AND comment_id IS NULL;
    `);
  } catch (migErr) {
    logSchemaError("activities テーブルのカラムマイグレーション確認エラー", migErr);
  }

  // project_members テーブルのマイグレーション（個人別ピン留め・視界ミュートカラム追加）
  try {
    const pmCols = db.prepare("PRAGMA table_info(project_members)").all() as { name: string }[];
    if (!pmCols.some((col) => col.name === "is_pinned")) {
      db.exec("ALTER TABLE project_members ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;");
    }
    if (!pmCols.some((col) => col.name === "pinned_at")) {
      db.exec("ALTER TABLE project_members ADD COLUMN pinned_at DATETIME;");
    }
    if (!pmCols.some((col) => col.name === "is_muted")) {
      db.exec("ALTER TABLE project_members ADD COLUMN is_muted INTEGER NOT NULL DEFAULT 0;");
    }
  } catch (pmMigErr) {
    logSchemaError("project_members テーブルのマイグレーション確認エラー", pmMigErr);
  }

  // 完了済み（closed）課題に誤って残存しているピン留めを自動クリーンアップ
  try {
    db.exec("DELETE FROM issue_pins WHERE issue_id IN (SELECT id FROM issues WHERE status = 'closed');");
  } catch (pinCleanupErr) {
    logSchemaError("完了課題ピン留めクリーンアップエラー", pinCleanupErr);
  }
}

// 初期設定・一度限りのデータ移行・初回サンプルデータの投入
export function runInitialDataMigrations(db: DatabaseSync): void {
  // project_members の初期データ移行（初回のみ1回だけ実行）
  try {
    const isMigrated = db
      .prepare("SELECT value FROM settings WHERE key = 'migrated_project_members_initial'")
      .get() as { value: string } | undefined;

    if (!isMigrated) {
      // 1. Adminは全プロジェクトに参加（PMOおよび一般メンバーは担当・参加プロジェクトのみ）
      db.exec(`
        INSERT OR IGNORE INTO project_members (project_id, user_id)
        SELECT p.id, u.id
        FROM projects p
        CROSS JOIN users u
        WHERE u.is_admin = 1 OR u.role_type = 'admin';
      `);

      // 2. 各プロジェクトの課題にアサインされているユーザーを登録
      db.exec(`
        INSERT OR IGNORE INTO project_members (project_id, user_id)
        SELECT DISTINCT i.project_id, i.assignee_id
        FROM issues i
        WHERE i.assignee_id IS NOT NULL;
      `);

      // 3. 各プロジェクトの課題を作成したユーザーを登録
      db.exec(`
        INSERT OR IGNORE INTO project_members (project_id, user_id)
        SELECT DISTINCT i.project_id, i.created_by
        FROM issues i
        WHERE i.created_by IS NOT NULL;
      `);

      // 4. 各プロジェクトの課題にコメントしたユーザーを登録
      db.exec(`
        INSERT OR IGNORE INTO project_members (project_id, user_id)
        SELECT DISTINCT i.project_id, c.user_id
        FROM comments c
        JOIN issues i ON c.issue_id = i.id
        WHERE c.user_id IS NOT NULL;
      `);

      db.prepare(
        "INSERT INTO settings (key, value, updated_at) VALUES ('migrated_project_members_initial', '1', CURRENT_TIMESTAMP)"
      ).run();
    }
  } catch (pmErr) {
    logSchemaError("project_members 初期データ登録エラー", pmErr);
  }

  // デフォルト設定の初期投入（未登録キーのみ）
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)
  `);
  insertSetting.run("timezone", "Asia/Tokyo");
  insertSetting.run("datetimeFormat", "slash_sec");
  insertSetting.run("hour12", "false");
  insertSetting.run("activityTimeStyle", "both");
  insertSetting.run("timeOffsetMinutes", "0");

  // 一度限りのデータマイグレーション（テーマカラー移行・アクティビティ文言移行・操作者ID補完）
  const migVersionRow = db
    .prepare("SELECT value FROM settings WHERE key = 'schema_migration_version'")
    .get() as { value: string } | undefined;
  if (migVersionRow?.value !== "5") {
    try {
      db.exec(`
        UPDATE users SET color = '#4f46e5' WHERE color LIKE '#2c%' OR color LIKE '#16%' OR color LIKE '#14%' OR color LIKE '#06%';
        UPDATE projects SET color = '#4f46e5' WHERE color LIKE '#2c%' OR color LIKE '#16%' OR color LIKE '#14%' OR color LIKE '#06%';
      `);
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
      db.prepare(`
        INSERT INTO settings (key, value, updated_at)
        VALUES ('schema_migration_version', '5', CURRENT_TIMESTAMP)
        ON CONFLICT(key) DO UPDATE SET value = '5', updated_at = CURRENT_TIMESTAMP
      `).run();
    } catch (onceMigErr) {
      logSchemaError("初回データマイグレーションエラー", onceMigErr);
    }
  }

  // 初回データ（プロジェクトが0件の場合に初期投入）
  const projectCount = db.prepare("SELECT COUNT(*) as count FROM projects").get() as { count: number };
  if (projectCount.count === 0) {
    // デフォルトプロジェクト作成
    const insertProj = db.prepare(`
      INSERT INTO projects (key, name, color)
      VALUES ('MYPRJ', 'メインプロジェクト', '#4f46e5')
    `);
    const projResult = insertProj.run();
    const projId = projResult.lastInsertRowid;

    // 初期ユーザーID一覧を取得
    const usersList = db.prepare("SELECT id FROM users ORDER BY id ASC").all() as { id: number }[];
    const defaultUserId = usersList[0]?.id || null;
    const secondUserId = usersList[1]?.id || defaultUserId;

    // サンプル課題作成
    const today = new Date().toISOString().split("T")[0];
    const threeDaysAgo = new Date(Date.now() - 3 * 86400000).toISOString().split("T")[0];
    const tomorrow = new Date(Date.now() + 86400000).toISOString().split("T")[0];
    const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().split("T")[0];

    const sampleIssues = [
      {
        num: 1,
        title: "litelogダッシュボードの操作感を確認する",
        desc: "課題のステータス変更や新規登録、担当者フィルターなどを試してみましょう。",
        type: "task",
        status: "open",
        priority: "high",
        start: threeDaysAgo,
        due: today,
        assignee: defaultUserId,
      },
      {
        num: 2,
        title: "チームプロジェクトの課題を洗い出して登録する",
        desc: "今後やりたいことや抱えている課題を登録し、メンバーに割り当てて管理します。",
        type: "request",
        status: "in_progress",
        priority: "medium",
        start: today,
        due: tomorrow,
        assignee: secondUserId,
      },
      {
        num: 3,
        title: "進捗管理と定期的な課題見直しの習慣化",
        desc: "毎朝ダッシュボードで各メンバーの課題を確認し、ステータスを更新します。",
        type: "other",
        status: "open",
        priority: "low",
        start: today,
        due: nextWeek,
        assignee: defaultUserId,
      },
      {
        num: 4,
        title: "litelog環境のセットアップとメンバー招待",
        desc: "Next.jsとSQLiteを使った複数人対応litelogの基本構築が完了しました。",
        type: "task",
        status: "closed",
        priority: "medium",
        start: threeDaysAgo,
        due: today,
        assignee: defaultUserId,
      },
    ];

    const insertIssue = db.prepare(`
      INSERT INTO issues (project_id, assignee_id, created_by, issue_key, issue_number, title, description, issue_type, status, priority, start_date, due_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertActivity = db.prepare(`
      INSERT INTO activities (issue_id, user_id, action_type, content)
      VALUES (?, ?, ?, ?)
    `);

    for (const item of sampleIssues) {
      const issueKey = `MYPRJ-${item.num}`;
      const res = insertIssue.run(
        projId,
        item.assignee,
        defaultUserId,
        issueKey,
        item.num,
        item.title,
        item.desc,
        item.type,
        item.status,
        item.priority,
        item.start,
        item.due
      );
      const issueId = res.lastInsertRowid;

      insertActivity.run(
        issueId,
        defaultUserId,
        "created",
        `課題 [${issueKey}] 「${item.title}」を登録しました`
      );
    }
  }
}
