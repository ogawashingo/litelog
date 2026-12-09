// 添付ファイル実体の保存先解決・安全削除ヘルパー
import { logger } from "@/lib/logger";
import path from "node:path";
import fs from "node:fs";
import { isSafeStoredAttachmentName } from "@/lib/attachmentPolicy";

const DB_DIR = path.join(process.cwd(), "data");

// 添付ファイル（画像等）の実体保存先ディレクトリ
export const ATTACHMENTS_DIR =
  process.env.LITELOG_ATTACHMENTS_DIR ||
  process.env.BACKLOG_ATTACHMENTS_DIR ||
  path.join(DB_DIR, "attachments");

// 保存先ディレクトリが存在しない場合は作成
if (ATTACHMENTS_DIR && !fs.existsSync(ATTACHMENTS_DIR)) {
  fs.mkdirSync(ATTACHMENTS_DIR, { recursive: true });
}

// 保存ファイル名（stored_name）の安全性を検証し、ATTACHMENTS_DIR 直下の絶対パスを解決する（パストラバーサル防止）
export function resolveSafeAttachmentPath(
  storedName: unknown,
  baseDir: string = ATTACHMENTS_DIR
): string | null {
  if (!isSafeStoredAttachmentName(storedName)) {
    return null;
  }
  const cleanName = String(storedName).trim();
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, cleanName);

  // 解決後のパスが必ず ATTACHMENTS_DIR 直下のファイルであることを厳密に検証
  if (
    path.dirname(resolvedTarget) !== resolvedBase ||
    !resolvedTarget.startsWith(resolvedBase + path.sep)
  ) {
    return null;
  }
  return resolvedTarget;
}

// ディスク上の添付ファイル実体を安全に一括削除する（パストラバーサル防止付き）
export function deleteAttachmentFilesOnDisk(
  storedNames: Array<string | null | undefined>,
  baseDir: string = ATTACHMENTS_DIR
): void {
  for (const name of storedNames) {
    if (!name) continue;
    const safePath = resolveSafeAttachmentPath(name, baseDir);
    if (!safePath) continue;
    try {
      if (fs.existsSync(safePath)) {
        fs.unlinkSync(safePath);
      }
    } catch (err) {
      logger.error("添付ファイル実体削除エラー", { module: "attachmentFiles" }, err);
    }
  }
}
