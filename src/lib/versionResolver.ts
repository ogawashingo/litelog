// Git コミット情報（短縮ハッシュ・JST日時）を環境非依存で解決するユーティリティ
// git コマンドが使えない環境（Docker builder やサンドボックス）でも .git メタデータから直接取得する
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

export interface ResolvedVersionInfo {
  commitHash: string;
  commitDate: string;
  version: string;
  source: "env" | "git-cli" | "dot-git" | "version-json" | "fallback";
}

/**
 * Unix タイムスタンプ（秒）を常に日本標準時（Asia/Tokyo）の YYYY/MM/DD HH:mm 形式へ変換する
 */
export function formatJstDateTime(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000);
  const parts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map = new Map<string, string>();
  for (const part of parts) {
    if (part.type !== "literal") {
      map.set(part.type, part.value);
    }
  }
  const year = map.get("year") ?? "0000";
  const month = map.get("month") ?? "00";
  const day = map.get("day") ?? "00";
  // 一部ロケール実装で 0時 が "24" になる場合を "00" へ正規化
  const rawHour = map.get("hour") ?? "00";
  const hour = rawHour === "24" ? "00" : rawHour;
  const minute = map.get("minute") ?? "00";
  return `${year}/${month}/${day} ${hour}:${minute}`;
}

/**
 * プロジェクトルートの .git パス（通常ディレクトリまたは worktree の gitdir ファイル）を解決する
 */
function resolveGitDir(rootDir: string): string | null {
  const dotGitPath = path.join(rootDir, ".git");
  if (!fs.existsSync(dotGitPath)) {
    return null;
  }
  const stat = fs.statSync(dotGitPath);
  if (stat.isDirectory()) {
    return dotGitPath;
  }
  if (stat.isFile()) {
    const content = fs.readFileSync(dotGitPath, "utf8").trim();
    const match = content.match(/^gitdir:\s*(.+)$/i);
    if (match) {
      return path.resolve(rootDir, match[1].trim());
    }
  }
  return null;
}

/**
 * packed-refs から指定された ref 名（例: refs/heads/main）に対応するフルハッシュを検索する
 */
function readPackedRef(gitDir: string, refName: string): string | null {
  const packedPath = path.join(gitDir, "packed-refs");
  if (!fs.existsSync(packedPath)) {
    return null;
  }
  const lines = fs.readFileSync(packedPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("^")) {
      continue;
    }
    const [hash, name] = trimmed.split(/\s+/);
    if (name === refName && hash && /^[0-9a-f]{40}$/i.test(hash)) {
      return hash;
    }
  }
  return null;
}

/**
 * .git/logs/HEAD や .git/logs/refs/... の末尾から、対象フルハッシュに一致するコミット日時（Unix秒）を取得する
 */
function readCommitEpochFromReflog(logFilePath: string, fullHash: string): number | null {
  if (!fs.existsSync(logFilePath)) {
    return null;
  }
  const lines = fs.readFileSync(logFilePath, "utf8").trim().split(/\r?\n/);
  const lowerTarget = fullHash.toLowerCase();

  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    // reflog 形式: <old40> <new40> <name> <email> <unixSeconds> <tz>\t<message>
    const match = line.match(/^[0-9a-f]{40}\s+([0-9a-f]{40})\s+.*>\s+(\d+)\s+[+-]\d{4}\t/i);
    if (match && match[1].toLowerCase() === lowerTarget) {
      const sec = Number(match[2]);
      if (Number.isFinite(sec) && sec > 0) {
        return sec;
      }
    }
  }
  return null;
}

/**
 * git コマンドを使わずに .git メタデータ（HEAD / refs / packed-refs / logs）から直接コミット情報を取得する
 */
export function readGitInfoFromDotGit(rootDir: string): { commitHash: string; commitDate: string } | null {
  const gitDir = resolveGitDir(rootDir);
  if (!gitDir) {
    return null;
  }

  const headPath = path.join(gitDir, "HEAD");
  if (!fs.existsSync(headPath)) {
    return null;
  }

  const headContent = fs.readFileSync(headPath, "utf8").trim();
  let fullHash: string | null = null;
  let refName: string | null = null;
  let refFilePathForMtime: string = headPath;

  const refMatch = headContent.match(/^ref:\s*(.+)$/);
  if (refMatch) {
    refName = refMatch[1].trim();
    const looseRefPath = path.join(gitDir, refName);
    if (fs.existsSync(looseRefPath)) {
      const val = fs.readFileSync(looseRefPath, "utf8").trim();
      if (/^[0-9a-f]{40}$/i.test(val)) {
        fullHash = val;
        refFilePathForMtime = looseRefPath;
      }
    }
    if (!fullHash) {
      fullHash = readPackedRef(gitDir, refName);
      if (fullHash) {
        refFilePathForMtime = path.join(gitDir, "packed-refs");
      }
    }
  } else if (/^[0-9a-f]{40}$/i.test(headContent)) {
    fullHash = headContent;
  }

  if (!fullHash) {
    return null;
  }

  // reflog（logs/HEAD → logs/<refName>）から正確なコミット日時（Unix秒）を取得
  let epochSec = readCommitEpochFromReflog(path.join(gitDir, "logs", "HEAD"), fullHash);
  if (epochSec === null && refName) {
    epochSec = readCommitEpochFromReflog(path.join(gitDir, "logs", refName), fullHash);
  }
  // shallow clone 等で reflog が存在しない場合は ref ファイルの更新日時へフォールバック
  if (epochSec === null && fs.existsSync(refFilePathForMtime)) {
    epochSec = Math.floor(fs.statSync(refFilePathForMtime).mtimeMs / 1000);
  }

  const commitHash = fullHash.slice(0, 7);
  const commitDate = epochSec !== null ? formatJstDateTime(epochSec) : formatJstDateTime(Math.floor(Date.now() / 1000));
  return { commitHash, commitDate };
}

/**
 * システムバージョン文字列を解決する
 * 優先順位: 環境変数 → git CLI → .git 直接読み取り → version.json → unknown
 */
export function resolveVersionInfo(
  rootDir: string,
  options?: { env?: NodeJS.ProcessEnv; skipGitCommand?: boolean }
): ResolvedVersionInfo {
  const env = options?.env ?? process.env;

  // 1. 環境変数による明示指定（CI/CD・Docker build-arg 等）
  const envHash = (env.LITELOG_GIT_COMMIT || env.GIT_COMMIT || "").trim();
  const envDate = (env.LITELOG_GIT_COMMIT_DATE || env.GIT_COMMIT_DATE || "").trim();
  if (envHash) {
    const shortHash = envHash.slice(0, 7);
    const dateStr = envDate || formatJstDateTime(Math.floor(Date.now() / 1000));
    return {
      commitHash: shortHash,
      commitDate: dateStr,
      version: `ver: ${shortHash} (${dateStr})`,
      source: "env",
    };
  }

  // 2. git コマンドが利用できる場合は最も正確なコミットハッシュとUnix秒を取得
  if (!options?.skipGitCommand) {
    try {
      const commitHash = execSync("git rev-parse --short=7 HEAD", {
        cwd: rootDir,
        stdio: ["pipe", "pipe", "ignore"],
      })
        .toString()
        .trim();
      const epochStr = execSync("git log -1 --format=%ct", {
        cwd: rootDir,
        stdio: ["pipe", "pipe", "ignore"],
      })
        .toString()
        .trim();
      const epochSec = Number(epochStr);
      if (commitHash && Number.isFinite(epochSec) && epochSec > 0) {
        const commitDate = formatJstDateTime(epochSec);
        return {
          commitHash,
          commitDate,
          version: `ver: ${commitHash} (${commitDate})`,
          source: "git-cli",
        };
      }
    } catch {
      // git コマンドが使えない環境では次の .git 直接読み取りへフォールバック
    }
  }

  // 3. .git メタデータ直接読み取り（Docker builder や git 無効環境向け）
  try {
    const dotGitInfo = readGitInfoFromDotGit(rootDir);
    if (dotGitInfo) {
      return {
        commitHash: dotGitInfo.commitHash,
        commitDate: dotGitInfo.commitDate,
        version: `ver: ${dotGitInfo.commitHash} (${dotGitInfo.commitDate})`,
        source: "dot-git",
      };
    }
  } catch {
    // 読み取り失敗時は既存 version.json へフォールバック
  }

  // 4. 既存 src/lib/version.json からのフォールバック
  const versionFilePath = path.join(rootDir, "src", "lib", "version.json");
  if (fs.existsSync(versionFilePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(versionFilePath, "utf8")) as {
        commitHash?: string;
        commitDate?: string;
        version?: string;
      };
      if (parsed.version) {
        return {
          commitHash: parsed.commitHash || "unknown",
          commitDate: parsed.commitDate || "unknown",
          version: parsed.version,
          source: "version-json",
        };
      }
    } catch {
      // パース失敗時は最終フォールバックへ
    }
  }

  return {
    commitHash: "unknown",
    commitDate: "unknown",
    version: "ver: unknown",
    source: "fallback",
  };
}
