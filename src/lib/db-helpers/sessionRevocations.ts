// セッショントークン失効（ブラックリスト）管理ヘルパー
import { logger } from "@/lib/logger";
import type { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";

/**
 * ログアウト時等にセッショントークンを即座に失効（ブラックリスト登録）します
 */
export function revokeSessionToken(
  db: DatabaseSync,
  rawToken: string,
  userId: number,
  expiresAtMs: number
): void {
  try {
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const nowMs = Date.now();
    // 期限切れレコードのパージ
    db.prepare("DELETE FROM session_revocations WHERE expires_at < ?").run(nowMs);
    // ブラックリスト登録
    db.prepare(`
      INSERT INTO session_revocations (token_hash, user_id, expires_at)
      VALUES (?, ?, ?)
      ON CONFLICT(token_hash) DO NOTHING
    `).run(tokenHash, userId, expiresAtMs);
  } catch (err) {
    logger.error("セッショントークン失効登録エラー", { module: "sessionRevocations" }, err);
  }
}

/**
 * 指定されたトークンが失効済み（ブラックリスト登録済み）かを照合します
 */
export function isSessionTokenRevoked(db: DatabaseSync, rawToken: string): boolean {
  try {
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const row = db
      .prepare("SELECT 1 FROM session_revocations WHERE token_hash = ?")
      .get(tokenHash);
    return Boolean(row);
  } catch {
    return false;
  }
}
