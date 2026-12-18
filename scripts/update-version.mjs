// Git コミット情報（ハッシュおよびJSTコミット日時）を抽出し version.json を更新するスクリプト
// git コマンドが使えない環境でも .git メタデータから直接解決する
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveVersionInfo } from "../src/lib/versionResolver.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const versionFilePath = path.join(rootDir, "src", "lib", "version.json");

const resolved = resolveVersionInfo(rootDir);

if (resolved.source === "version-json") {
  console.log(`[Version] 既存の version.json を維持します (${resolved.version})`);
  process.exit(0);
}

// 既に同一の commitHash・commitDate が書き込まれている場合は不要なファイル更新を抑止
if (fs.existsSync(versionFilePath)) {
  try {
    const existing = JSON.parse(fs.readFileSync(versionFilePath, "utf8"));
    if (
      existing.commitHash === resolved.commitHash &&
      existing.commitDate === resolved.commitDate &&
      existing.version === resolved.version
    ) {
      console.log(`[Version] 最新状態です (${resolved.version}, source=${resolved.source})`);
      process.exit(0);
    }
  } catch {
    // 破損ファイルは上書き再生成する
  }
}

const data = {
  commitHash: resolved.commitHash,
  commitDate: resolved.commitDate,
  version: resolved.version,
  updatedAt: new Date().toISOString(),
};
fs.writeFileSync(versionFilePath, JSON.stringify(data, null, 2) + "\n", "utf8");
console.log(`[Version] 更新完了: ${resolved.version} (source=${resolved.source})`);
