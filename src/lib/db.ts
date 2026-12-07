// データベース接続および初期化処理（ファサード＆後方互換エクスポート）
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import fs from "node:fs";
import {
  ensureBaseSchema,
  runColumnMigrations,
  runInitialDataMigrations,
} from "./db-helpers/schema";

// 各責務別ヘルパーを後方互換のため再エクスポート
export {
  ATTACHMENTS_DIR,
  resolveSafeAttachmentPath,
  deleteAttachmentFilesOnDisk,
} from "./db-helpers/attachmentFiles";
export {
  getCommentReactions,
  attachReactionsToComments,
} from "./db-helpers/commentReactions";
export {
  canUserAccessProject,
  getUserAccessibleProjectIds,
  getUserVisibleProjectIds,
  getProjectMemberUsers,
  setProjectMembers,
  setUserProjects,
} from "./db-helpers/projectAccess";
export {
  revokeSessionToken,
  isSessionTokenRevoked,
} from "./db-helpers/sessionRevocations";

// データベースファイルの保存先パス（環境変数 LITELOG_DB_PATH で切り替え可能）
const DB_DIR = path.join(process.cwd(), "data");
const DEFAULT_DB_FILENAME = "litelog.db";
const DB_PATH =
  process.env.LITELOG_DB_PATH ||
  process.env.BACKLOG_DB_PATH ||
  path.join(DB_DIR, DEFAULT_DB_FILENAME);

// ディレクトリが存在しない場合は作成（インメモリDB以外）
if (DB_PATH !== ":memory:" && !fs.existsSync(path.dirname(DB_PATH))) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

let dbInstance: DatabaseSync | null = null;
let isDbInitialized = false;

// シングルトンでデータベースインスタンスを取得
export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = new DatabaseSync(DB_PATH);
    if (!isDbInitialized) {
      initDb(dbInstance);
      isDbInitialized = true;
    }
  }
  return dbInstance;
}

// テーブル作成および初期データの投入（デプロイ時スクリプトからも呼び出し可能）
export function initDb(db: DatabaseSync): void {
  ensureBaseSchema(db);
  runColumnMigrations(db);
  runInitialDataMigrations(db);
}
