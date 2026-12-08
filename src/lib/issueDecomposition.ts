// 巨大タスクの細分化支援ユーティリティ（長期課題の分割ヒント判定・チェックリスト行の子課題昇格）
import type { Issue, SystemSettings } from "@/types";
import { parseDateString, diffInDays, getTodayDateString } from "./dateUtils";
import { parseInline, markdownToPlainText } from "./markdownUtils";
import { MAX_LENGTHS } from "./validation";

/** 分割ヒントを表示する開始日〜期限日（または今日〜期限日）の期間しきい値（日数） */
export const LONG_DURATION_THRESHOLD_DAYS = 14;

/** 長期課題の分割ヒント情報 */
export interface LongDurationSplitHint {
  /** 対象期間の日数（date_range: 両端含む日数 / due_only: 今日から期限日までの残り日数） */
  durationDays: number;
  /** 判定の基準（date_range: 開始日〜期限日 / due_only: 開始日未設定のため今日〜期限日） */
  basis: "date_range" | "due_only";
}

/**
 * 開始日〜期限日が長期（14日以上）、または開始日未設定でも期限日が今日から14日以上先であり、
 * かつ子課題が0件の未完了課題に対して、やさしい分割ヒントを表示すべきかを判定します。
 * 該当しない場合は null を返します。
 */
export function getLongDurationSplitHint(
  issue: Pick<Issue, "status" | "start_date" | "due_date">,
  childrenCount: number,
  options?: { settings?: SystemSettings; todayDateStr?: string }
): LongDurationSplitHint | null {
  // 完了済み、または既に子課題がある場合は表示しない
  if (issue.status === "closed" || childrenCount > 0) {
    return null;
  }

  // 期限日が未設定の場合は判定対象外
  if (!issue.due_date) {
    return null;
  }

  const due = parseDateString(issue.due_date);
  if (!due) {
    return null;
  }

  // 1. 開始日・期限日の両方が設定されている場合：開始日〜期限日の両端含む日数で判定
  if (issue.start_date) {
    const start = parseDateString(issue.start_date);
    if (!start) {
      return null;
    }

    const diff = diffInDays(start, due);
    if (diff < 0) {
      return null;
    }

    // 両端を含めた期間日数（例: 12/1 〜 12/14 = 14日間）
    const durationDays = diff + 1;
    if (durationDays < LONG_DURATION_THRESHOLD_DAYS) {
      return null;
    }

    return { durationDays, basis: "date_range" };
  }

  // 2. 開始日が未設定で期限日のみ設定されている場合：今日から期限日が14日以上先かで判定
  const todayStr = options?.todayDateStr ?? getTodayDateString(options?.settings);
  const today = parseDateString(todayStr);
  if (!today) {
    return null;
  }

  const daysUntilDue = diffInDays(today, due);
  if (daysUntilDue < LONG_DURATION_THRESHOLD_DAYS) {
    return null;
  }

  return { durationDays: daysUntilDue, basis: "due_only" };
}

// インラインコード内に単独で書かれた課題キー（例: `EC_NEW-40`, `[IDEA-16]`）を判定する正規表現
const INLINE_CODE_ISSUE_KEY_REGEX = /^\[?[A-Z][A-Z0-9_]{1,14}-\d+\]?$/;
// 一般的な技術規格表記を課題キーと誤認しないための除外リスト
const NON_ISSUE_KEY_CODE_LITERALS = new Set([
  "UTF-8",
  "UTF-16",
  "UTF-32",
  "SHA-1",
  "SHA-256",
  "SHA-512",
  "MD-5",
  "ISO-8601",
  "HTTP-2",
  "HTTP-3",
  "ES-6",
]);

/**
 * チェックリスト行のテキスト内に既に課題キー参照（[KEY-123] や KEY-123、およびバッククォート囲みの `KEY-123`）が含まれているかを判定します。
 */
export function hasIssueKeyReference(rawTaskText: string): boolean {
  if (!rawTaskText || !rawTaskText.trim()) return false;

  const nodes = parseInline(rawTaskText);
  const containsIssueKey = (items: typeof nodes): boolean => {
    for (const node of items) {
      if (node.type === "issue_key") return true;
      if (node.type === "code") {
        const trimmed = node.value.trim();
        const normalized = trimmed.replace(/^\[|\]$/g, "");
        if (
          INLINE_CODE_ISSUE_KEY_REGEX.test(trimmed) &&
          !NON_ISSUE_KEY_CODE_LITERALS.has(normalized)
        ) {
          return true;
        }
      }
      if (
        (node.type === "bold" || node.type === "italic" || node.type === "strike") &&
        containsIssueKey(node.children)
      ) {
        return true;
      }
    }
    return false;
  };

  return containsIssueKey(nodes);
}

/**
 * チェックリスト行のテキストから、子課題の件名として適したプレーンテキストを抽出します。
 * Markdown装飾を除去し、課題件名の最大文字数以内に収めます。
 */
export function extractChecklistChildTitle(
  rawTaskText: string,
  maxLength: number = MAX_LENGTHS.ISSUE_TITLE
): string {
  if (!rawTaskText) return "";
  const plain = markdownToPlainText(rawTaskText).replace(/\s+/g, " ").trim();
  if (!plain) return "";
  if (plain.length <= maxLength) return plain;
  return plain.slice(0, maxLength).trim();
}

/**
 * 課題説明欄（Markdown）の指定行にあるチェックリスト項目を、
 * 作成した子課題の課題キーリンク付き表記（例: `- [ ] [KEY-12] タスク名`）に書き換えます。
 * - 元のインデント・箇条書き記号（-, *, +）・改行コード（LF / CRLF）を保持します
 * - 対象行がチェックリストでない場合や既に該当キーを含む場合は元の文字列をそのまま返します
 */
export function rewriteChecklistLineWithIssueKey(
  description: string,
  lineIndex: number,
  issueKey: string
): string {
  if (!description || !issueKey || lineIndex < 0) return description;

  const newline = description.includes("\r\n") ? "\r\n" : "\n";
  const lines = description.split(/\r?\n/);
  if (lineIndex >= lines.length) return description;

  const targetLine = lines[lineIndex];
  const match = targetLine.match(/^(\s*[-*+]\s+\[[ xX]\]\s+)(.+)$/);
  if (!match) {
    return description;
  }

  const prefix = match[1];
  const taskBody = match[2];

  // 既に同じ課題キーが先頭に付いている場合は二重付与しない
  if (taskBody.startsWith(`[${issueKey}]`) || taskBody.startsWith(`${issueKey} `)) {
    return description;
  }

  lines[lineIndex] = `${prefix}[${issueKey}] ${taskBody}`;
  return lines.join(newline);
}
