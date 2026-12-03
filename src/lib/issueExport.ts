// 課題一覧のCSVエクスポートおよびMarkdownコピー用ユーティリティ（外部依存ゼロ）
import type { Issue } from "../types";

export interface IssueExportOptions {
  /** 課題URLを生成するためのベースオリジン（例: "http://localhost:3000"） */
  baseUrl?: string;
}

// 課題ステータスの日本語表示名マッピング
const STATUS_LABELS: Record<string, string> = {
  open: "未対応",
  in_progress: "処理中",
  resolved: "処理済み",
  closed: "完了",
};

// 課題種別の日本語表示名マッピング
const TYPE_LABELS: Record<string, string> = {
  task: "タスク",
  bug: "バグ",
  request: "要望",
  other: "その他",
};

// 優先度の日本語表示名マッピング
const PRIORITY_LABELS: Record<string, string> = {
  high: "高",
  medium: "中",
  low: "低",
};

// 完了理由の日本語表示名マッピング
const RESOLUTION_LABELS_MAP: Record<string, string> = {
  fixed: "対応済み",
  wont_fix: "対応しない",
  invalid: "無効",
  duplicated: "重複",
  cannot_reproduce: "再現しない",
};

// Excel等のスプレッドシートで数式実行（CSVインジェクション）を引き起こす先頭文字パターン
// 先頭の半角/全角スペース等の直後に =, +, -, @, タブ, 復帰が来る場合も対象とする
const CSV_FORMULA_TRIGGER_RE = /^[\s\u3000]*[=+\-@\t\r]/;

/**
 * 課題キーからパーマリンクURLを生成する（baseUrl未指定時は空文字）
 */
export function buildIssueUrl(issueKey: string, baseUrl?: string): string {
  const cleanKey = (issueKey || "").trim();
  const cleanBase = (baseUrl || "").trim().replace(/\/+$/, "");
  if (!cleanKey || !cleanBase) return "";
  return `${cleanBase}/issues/${encodeURIComponent(cleanKey)}`;
}

/**
 * YYYY-MM-DD 形式の日付を YYYY/MM/DD 表示へ整形する（未設定時は空文字）
 */
export function formatExportDate(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  if (!trimmed) return "";
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[1]}/${match[2]}/${match[3]}`;
  }
  return trimmed;
}

/**
 * CSVセル値を安全にエスケープする
 * - Excel数式インジェクション（CSVインジェクション）対策として危険な先頭文字に "'" を付与
 * - RFC 4180 に準拠し、カンマ・ダブルクォート・改行を含む場合はダブルクォートで囲む
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = String(value);

  // 数式インジェクション対策（先頭が =, +, -, @, タブ, 復帰 の場合はシングルクォートで無害化）
  if (str.length > 0 && CSV_FORMULA_TRIGGER_RE.test(str)) {
    str = `'${str}`;
  }

  // RFC 4180 準拠のエスケープ
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * 課題一覧から UTF-8 BOM 付き CSV 文字列を生成する（日本語Excel文字化け対策・CRLF改行）
 */
export function buildIssuesCsv(
  issues: Issue[],
  options: IssueExportOptions = {}
): string {
  const headers = [
    "課題キー",
    "プロジェクト",
    "種別",
    "件名",
    "状態",
    "完了理由",
    "優先度",
    "担当者",
    "起票者",
    "開始日",
    "期限日",
    "コメント数",
    "URL",
  ];

  const rows: string[] = [headers.map((h) => sanitizeCsvCell(h)).join(",")];

  for (const issue of issues) {
    const projectLabel = issue.project_key
      ? issue.project_name
        ? `[${issue.project_key}] ${issue.project_name}`
        : issue.project_key
      : issue.project_name || "";

    const cells = [
      issue.issue_key,
      projectLabel,
      TYPE_LABELS[issue.issue_type] || issue.issue_type || "",
      issue.title,
      STATUS_LABELS[issue.status] || issue.status || "",
      issue.resolution ? RESOLUTION_LABELS_MAP[issue.resolution] || issue.resolution : "",
      PRIORITY_LABELS[issue.priority] || issue.priority || "",
      issue.assignee_name || "未割当",
      issue.creator_name || "",
      formatExportDate(issue.start_date),
      formatExportDate(issue.due_date),
      issue.comment_count ?? 0,
      buildIssueUrl(issue.issue_key, options.baseUrl),
    ];

    rows.push(cells.map((cell) => sanitizeCsvCell(cell)).join(","));
  }

  // UTF-8 BOM を先頭に付与し、Excel 標準の CRLF で結合
  return `\uFEFF${rows.join("\r\n")}\r\n`;
}

/**
 * Markdown インラインテキスト向けに改行・連続空白を整形する
 */
function normalizeMarkdownInline(text: string): string {
  return (text || "").replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Markdown テーブルセル内のパイプ文字・改行を安全にエスケープする
 */
export function escapeMarkdownTableCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  return normalizeMarkdownInline(String(value)).replace(/\|/g, "\\|");
}

/**
 * 課題一覧から「Markdown箇条書きリスト」を生成する（日報・朝会・Slack共有向け）
 */
export function buildIssuesMarkdownList(
  issues: Issue[],
  options: IssueExportOptions = {}
): string {
  if (issues.length === 0) return "";

  return issues
    .map((issue) => {
      const url = buildIssueUrl(issue.issue_key, options.baseUrl);
      const keyPart = url ? `**[${issue.issue_key}](${url})**` : `**${issue.issue_key}**`;
      const title = normalizeMarkdownInline(issue.title);
      const statusLabel = STATUS_LABELS[issue.status] || issue.status;
      const priorityLabel = PRIORITY_LABELS[issue.priority] || issue.priority;
      const assigneeLabel = issue.assignee_name || "未割当";
      const dueLabel = formatExportDate(issue.due_date) || "未設定";

      const metaParts = [
        `状態: ${statusLabel}`,
        `優先度: ${priorityLabel}`,
        `担当: ${assigneeLabel}`,
        `期限: ${dueLabel}`,
      ];

      return `- ${keyPart} ${title}（${metaParts.join(" / ")}）`;
    })
    .join("\n");
}

/**
 * 課題一覧から「Markdownテーブル」を生成する（週次報告・Notion・AI要約プロンプト向け）
 */
export function buildIssuesMarkdownTable(
  issues: Issue[],
  options: IssueExportOptions = {}
): string {
  if (issues.length === 0) return "";

  const lines: string[] = [
    "| 課題キー | 種別 | 件名 | 状態 | 優先度 | 担当者 | 期限日 |",
    "| :--- | :---: | :--- | :---: | :---: | :--- | :---: |",
  ];

  for (const issue of issues) {
    const url = buildIssueUrl(issue.issue_key, options.baseUrl);
    const safeKey = escapeMarkdownTableCell(issue.issue_key);
    const keyCell = url ? `[${safeKey}](${url})` : safeKey;
    const typeCell = escapeMarkdownTableCell(TYPE_LABELS[issue.issue_type] || issue.issue_type);
    const titleCell = escapeMarkdownTableCell(issue.title);
    const statusCell = escapeMarkdownTableCell(STATUS_LABELS[issue.status] || issue.status);
    const priorityCell = escapeMarkdownTableCell(PRIORITY_LABELS[issue.priority] || issue.priority);
    const assigneeCell = escapeMarkdownTableCell(issue.assignee_name || "未割当");
    const dueCell = escapeMarkdownTableCell(formatExportDate(issue.due_date) || "-");

    lines.push(
      `| ${keyCell} | ${typeCell} | ${titleCell} | ${statusCell} | ${priorityCell} | ${assigneeCell} | ${dueCell} |`
    );
  }

  return lines.join("\n");
}

/**
 * エクスポート用CSVの安全なファイル名を生成する（例: litelog-EC_NEW-2026-12-03.csv）
 */
export function buildExportFilename(prefix?: string, now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const safePrefix = (prefix || "issues")
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "issues";

  return `litelog-${safePrefix}-${y}-${m}-${d}.csv`;
}
