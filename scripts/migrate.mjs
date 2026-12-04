// データベーススキーマ初期化・マイグレーション用スクリプト
// アプリ起動前やCI/CD、デプロイ時に明示的に実行可能（スキーマ定義は src/lib/db-helpers/schema.ts に一元化）
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { ensureBaseSchema, runColumnMigrations } from "../src/lib/db-helpers/schema.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const dbDir = path.join(rootDir, "data");
const dbPath =
  process.env.LITELOG_DB_PATH ||
  process.env.BACKLOG_DB_PATH ||
  path.join(dbDir, "litelog.db");

if (dbPath !== ":memory:" && !fs.existsSync(path.dirname(dbPath))) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
}

console.log(`[Migration] データベース移行開始: ${dbPath}`);
const db = new DatabaseSync(dbPath);

// 単一ソースのスキーマ作成およびカラムマイグレーションを実行
ensureBaseSchema(db);
runColumnMigrations(db);

console.log("[Migration] データベース移行が正常に完了しました");
db.close();
