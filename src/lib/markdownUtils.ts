// Markdownおよびメンションの解析・AST変換ユーティリティ
import type { User } from "../types";

export type InlineNode =
  | { type: "text"; value: string }
  | { type: "mention"; raw: string; user?: User }
  | { type: "issue_key"; issueKey: string; raw: string }
  | { type: "bold"; children: InlineNode[] }
  | { type: "italic"; children: InlineNode[] }
  | { type: "strike"; children: InlineNode[] }
  | { type: "code"; value: string }
  | { type: "link"; text: string; url: string }
  | { type: "image"; alt: string; url: string }
  | { type: "br" };

export interface ListItem {
  checked?: boolean; // undefinedなら通常リスト、true/falseならタスクリスト
  children: InlineNode[];
  /** タスクリスト項目の元Markdownテキストにおける0始まり行番号 */
  lineIndex?: number;
  /** タスクリスト項目のチェックボックス以降の生テキスト */
  rawTaskText?: string;
}

export type BlockNode =
  | { type: "heading"; level: number; children: InlineNode[] }
  | { type: "codeblock"; lang: string; code: string }
  | { type: "blockquote"; lines: InlineNode[][] }
  | { type: "list"; ordered: boolean; items: ListItem[] }
  | { type: "table"; headers: InlineNode[][]; rows: InlineNode[][][] }
  | { type: "hr" }
  | { type: "paragraph"; lines: InlineNode[][] };

// インラインコード内に単独で書かれた課題キー（例: `SEC_AUTO-22`, `[IDEA-16]`）を判定する正規表現
const INLINE_CODE_ISSUE_KEY_REGEX = /^\[?[A-Z][A-Z0-9_]{1,14}-\d+\]?$/;

// 一般的な技術規格表記を課題キーリンクと誤認しないための除外リスト
export const NON_ISSUE_KEY_LITERALS = new Set([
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
  "AES-128",
  "AES-256",
  "RSA-2048",
  "RSA-4096",
  "TLS-1",
]);

/**
 * インラインコード文字列が「課題キー単体（例: `SEC_AUTO-22` や `[OPS-5]`）」であれば
 * 正規化した課題キー（ブラケットなし）を返し、それ以外は null を返す
 */
export function extractInlineCodeIssueKey(codeValue: string): string | null {
  const trimmed = codeValue.trim();
  if (!INLINE_CODE_ISSUE_KEY_REGEX.test(trimmed)) {
    return null;
  }
  const normalized = trimmed.replace(/^\[|\]$/g, "");
  if (NON_ISSUE_KEY_LITERALS.has(normalized)) {
    return null;
  }
  return normalized;
}

/**
 * テキスト内のインライン要素（太字、斜体、打ち消し線、インラインコード、リンク、メンション等）をパースする
 */
export function parseInline(text: string, users: User[] = []): InlineNode[] {
  if (!text) return [];

  // トークン単位で切り出すための正規表現パターン
  // 1: コード: `...`
  // 2: 画像: ![alt](url)
  // 3: 太字: **...** または __...__
  // 4: 取り消し線: ~~...~~
  // 5: 斜体: *...* または _..._
  // 6: リンク: [text](url)
  // 7: 自動URL: https?://...
  // 8: メンション: @login_id または @[表示名]
  // 9: 課題キー自動リンク: [KEY-123] または KEY-123（CVE-2026-9104 等の多段ハイフン表記は除外）
  const inlineRegex =
    /(`[^`\n]+`)|(!\[[^\]\n]*\]\([^)\s]+\))|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(~~[^~\n]+~~)|(\*[^*\n]+\*|_[^_\n]+_)|(\[[^\]\n]+\]\([^)\s]+\))|(https?:\/\/[a-zA-Z0-9_\-.~:/?#\[\]@!$&'()*+,;=%]+)|(@[a-zA-Z0-9_.-]+|@\[[^\]\n]+\])|(\[([A-Z][A-Z0-9_]*-\d+)\]|(?<![a-zA-Z0-9_\/-])([A-Z][A-Z0-9_]*-\d+)(?![a-zA-Z0-9_-]))/g;

  const result: InlineNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = inlineRegex.exec(text)) !== null) {
    // マッチの手前の通常テキスト
    if (match.index > lastIndex) {
      result.push({
        type: "text",
        value: text.slice(lastIndex, match.index),
      });
    }

    const matchedStr = match[0];

    if (match[1]) {
      // インラインコード: `code`（中身が課題キー単体の場合は自動リンクとして扱う）
      const codeVal = matchedStr.slice(1, -1);
      const inlineIssueKey = extractInlineCodeIssueKey(codeVal);
      if (inlineIssueKey) {
        result.push({
          type: "issue_key",
          issueKey: inlineIssueKey,
          raw: codeVal.trim(),
        });
      } else {
        result.push({ type: "code", value: codeVal });
      }
    } else if (match[2]) {
      // 画像: ![alt](url)
      const imgMatch = matchedStr.match(/^!\[([^\]]*)\]\((.+)\)$/);
      if (imgMatch) {
        result.push({
          type: "image",
          alt: imgMatch[1],
          url: imgMatch[2],
        });
      } else {
        result.push({ type: "text", value: matchedStr });
      }
    } else if (match[3]) {
      // 太字: **bold** または __bold__
      const inner = matchedStr.slice(2, -2);
      result.push({
        type: "bold",
        children: parseInline(inner, users),
      });
    } else if (match[4]) {
      // 取り消し線: ~~strike~~
      const inner = matchedStr.slice(2, -2);
      result.push({
        type: "strike",
        children: parseInline(inner, users),
      });
    } else if (match[5]) {
      // 斜体: *italic* または _italic_
      const inner = matchedStr.slice(1, -1);
      result.push({
        type: "italic",
        children: parseInline(inner, users),
      });
    } else if (match[6]) {
      // リンク: [text](url)
      const linkMatch = matchedStr.match(/^\[([^\]]+)\]\((.+)\)$/);
      if (linkMatch) {
        result.push({
          type: "link",
          text: linkMatch[1],
          url: linkMatch[2],
        });
      } else {
        result.push({ type: "text", value: matchedStr });
      }
    } else if (match[7]) {
      // 自動URLリンク
      result.push({
        type: "link",
        text: matchedStr,
        url: matchedStr,
      });
    } else if (match[8]) {
      // メンション: @login_id または @[表示名]
      let targetUser: User | undefined;
      if (matchedStr.startsWith("@[") && matchedStr.endsWith("]")) {
        const rawName = matchedStr.slice(2, -1);
        targetUser = users.find((u) => u.name === rawName);
      } else {
        const rawLoginId = matchedStr.slice(1).toLowerCase();
        targetUser = users.find((u) => u.login_id.toLowerCase() === rawLoginId);
      }

      result.push({
        type: "mention",
        raw: matchedStr,
        user: targetUser,
      });
    } else if (match[9]) {
      // 課題キー自動リンク: [SAMPLE-36] または SAMPLE-36（技術規格表記は除外）
      const raw = matchedStr;
      const keyMatch = raw.match(/^\[?([A-Z][A-Z0-9_]*-\d+)\]?$/);
      const issueKey = keyMatch ? keyMatch[1] : raw;
      if (!raw.startsWith("[") && NON_ISSUE_KEY_LITERALS.has(issueKey)) {
        result.push({
          type: "text",
          value: raw,
        });
      } else {
        result.push({
          type: "issue_key",
          issueKey,
          raw,
        });
      }
    }

    lastIndex = inlineRegex.lastIndex;
  }

  // 残りのテキスト
  if (lastIndex < text.length) {
    result.push({
      type: "text",
      value: text.slice(lastIndex),
    });
  }

  return result;
}

/**
 * テーブルの区切り行かを判定する（例: |---|:---:|---:|）
 */
function isTableDelimiter(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return false;
  const inner = trimmed.slice(1, -1);
  const cells = inner.split("|");
  return (
    cells.length > 0 &&
    cells.every((c) => /^\s*:?-+:?\s*$/.test(c))
  );
}

/**
 * テーブル行のセル配列を抽出する
 */
function extractTableCells(line: string): string[] {
  const trimmed = line.trim();
  let content = trimmed;
  if (content.startsWith("|")) content = content.slice(1);
  if (content.endsWith("|")) content = content.slice(0, -1);
  return content.split("|").map((c) => c.trim());
}

/**
 * Markdownテキスト全体をブロック要素のツリー（AST）にパースする
 */
export function parseMarkdown(text: string, users: User[] = []): BlockNode[] {
  if (!text) return [];

  const rawLines = text.split(/\r?\n/);
  const blocks: BlockNode[] = [];

  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i];
    const trimmed = line.trim();

    // 空行はスキップ
    if (trimmed === "") {
      i++;
      continue;
    }

    // 1. コードブロック (```lang)
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith("```")) {
        codeLines.push(rawLines[i]);
        i++;
      }
      if (i < rawLines.length && rawLines[i].trim().startsWith("```")) {
        i++; // 閉じ ``` を消費
      }
      blocks.push({
        type: "codeblock",
        lang,
        code: codeLines.join("\n"),
      });
      continue;
    }

    // 2. 水平線 (---, ***, ___)
    if (/^(?:---|___|\*\*\*)\s*$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    // 3. 見出し (# ～ ####)
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length,
        children: parseInline(headingMatch[2].trim(), users),
      });
      i++;
      continue;
    }

    // 4. 引用 (> text)
    if (trimmed.startsWith(">")) {
      const quoteLines: InlineNode[][] = [];
      while (i < rawLines.length && rawLines[i].trim().startsWith(">")) {
        const quoteContent = rawLines[i].trim().replace(/^>\s?/, "");
        quoteLines.push(parseInline(quoteContent, users));
        i++;
      }
      blocks.push({
        type: "blockquote",
        lines: quoteLines,
      });
      continue;
    }

    // 5. テーブル判定 (| ... | かつ次行が区切り行)
    if (
      trimmed.startsWith("|") &&
      trimmed.endsWith("|") &&
      i + 1 < rawLines.length &&
      isTableDelimiter(rawLines[i + 1])
    ) {
      const headers = extractTableCells(trimmed).map((c) => parseInline(c, users));
      i += 2; // ヘッダー行と区切り行をスキップ
      const rows: InlineNode[][][] = [];
      while (
        i < rawLines.length &&
        rawLines[i].trim().startsWith("|") &&
        rawLines[i].trim().endsWith("|")
      ) {
        const cells = extractTableCells(rawLines[i]).map((c) => parseInline(c, users));
        rows.push(cells);
        i++;
      }
      blocks.push({
        type: "table",
        headers,
        rows,
      });
      continue;
    }

    // 6. リスト（箇条書き、番号付き、タスクリスト）
    const isTaskList = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.test(trimmed);
    const isUnordered = /^[-*+]\s+(.*)$/.test(trimmed);
    const isOrdered = /^\d+\.\s+(.*)$/.test(trimmed);

    if (isTaskList || isUnordered || isOrdered) {
      const ordered = isOrdered && !isTaskList && !isUnordered;
      const items: ListItem[] = [];

      while (i < rawLines.length) {
        const curLine = rawLines[i].trim();
        const taskMatch = curLine.match(/^[-*+]\s+\[([ xX])\]\s*(.*)$/);
        const unordMatch = curLine.match(/^[-*+]\s+(.*)$/);
        const ordMatch = curLine.match(/^\d+\.\s+(.*)$/);

        if (taskMatch) {
          items.push({
            checked: taskMatch[1].toLowerCase() === "x",
            children: parseInline(taskMatch[2], users),
            lineIndex: i,
            rawTaskText: taskMatch[2],
          });
          i++;
        } else if (!ordered && unordMatch) {
          items.push({
            children: parseInline(unordMatch[1], users),
          });
          i++;
        } else if (ordered && ordMatch) {
          items.push({
            children: parseInline(ordMatch[1], users),
          });
          i++;
        } else {
          // リストの終了
          break;
        }
      }

      blocks.push({
        type: "list",
        ordered,
        items,
      });
      continue;
    }

    // 7. 通常の段落（空行または他のブロック開始行まで）
    const paragraphLines: InlineNode[][] = [];
    while (i < rawLines.length) {
      const cur = rawLines[i];
      const curTrim = cur.trim();
      if (curTrim === "") break;
      // 他のブロック要素（コード、見出し、引用、水平線、リスト、テーブル）が始まったら段落終了
      if (
        curTrim.startsWith("```") ||
        /^(?:---|___|\*\*\*)\s*$/.test(curTrim) ||
        /^(#{1,4})\s+/.test(cur) ||
        curTrim.startsWith(">") ||
        /^[-*+]\s+/.test(curTrim) ||
        /^\d+\.\s+/.test(curTrim) ||
        (curTrim.startsWith("|") && curTrim.endsWith("|") && i + 1 < rawLines.length && isTableDelimiter(rawLines[i + 1]))
      ) {
        break;
      }
      paragraphLines.push(parseInline(cur, users));
      i++;
    }

    if (paragraphLines.length > 0) {
      blocks.push({
        type: "paragraph",
        lines: paragraphLines,
      });
    }
  }

  return blocks;
}

/**
 * リンクや画像URLが安全なプロトコルを使用しているか検証する（XSS対策・Modern Web Guidance: security, sanitize-untrusted-html）
 * - 許可: http, https, mailto, 相対パス (/ または #)
 * - 危険スキーム（javascript:, data:, vbscript: 等）を遮断
 */
export function isSafeUrl(url: string, allowDataImage = false): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) return false;

  // 相対パスまたはアンカーリンクは許可（ただし //evil.com や /\evil.com 等のプロトコル相対外部URLは遮断）
  if (
    /^\/(?!\/|\\)/.test(trimmed) ||
    trimmed.startsWith("#") ||
    ((trimmed.startsWith("./") || trimmed.startsWith("../")) && !trimmed.includes("\\"))
  ) {
    return true;
  }

  // 画像ノードにおいて安全なラスター画像の data:image/ のみ許可（SVGはスクリプトを含み得るため除外）
  if (allowDataImage && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(trimmed)) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    return protocol === "http:" || protocol === "https:" || protocol === "mailto:";
  } catch {
    // URL パースに失敗した場合は危険とみなして不許可
    return false;
  }
}

/**
 * インラインノード配列をプレーンテキストへ変換する内部ヘルパー
 */
function inlineNodesToPlainText(nodes: InlineNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
          return node.value;
        case "mention":
          return node.raw;
        case "issue_key":
          return node.raw;
        case "bold":
        case "italic":
        case "strike":
          return inlineNodesToPlainText(node.children);
        case "code":
          return node.value;
        case "link":
          return node.text;
        case "image": {
          const alt = node.alt.trim();
          if (!alt) return "[画像]";
          const shortAlt = alt.length > 30 ? `${alt.slice(0, 30)}…` : alt;
          return `[画像: ${shortAlt}]`;
        }
        case "br":
          return "\n";
        default:
          return "";
      }
    })
    .join("");
}

/**
 * Markdownテキストから装飾記号を除去し、タイムライン等のプレビュー向けプレーンテキストを生成する
 * - 見出し(#)・太字(**)・斜体(*)・取り消し線(~~)・インラインコード(`)・リンクURL・引用(>)を除去
 * - 画像は `[画像]` または `[画像: alt]` に置換し、一覧性を維持
 */
export function markdownToPlainText(text: string): string {
  if (!text) return "";

  const blocks = parseMarkdown(text);
  const parts: string[] = [];

  for (const block of blocks) {
    switch (block.type) {
      case "heading": {
        const line = inlineNodesToPlainText(block.children).trim();
        if (line) parts.push(line);
        break;
      }
      case "paragraph":
      case "blockquote": {
        const lines = block.lines
          .map((line) => inlineNodesToPlainText(line).trimEnd())
          .filter((line) => line.length > 0);
        if (lines.length > 0) parts.push(lines.join("\n"));
        break;
      }
      case "list": {
        const lines = block.items
          .map((item, idx) => {
            const content = inlineNodesToPlainText(item.children).trim();
            if (!content) return "";
            if (typeof item.checked === "boolean") {
              return `${item.checked ? "[x]" : "[ ]"} ${content}`;
            }
            if (block.ordered) {
              return `${idx + 1}. ${content}`;
            }
            return `・${content}`;
          })
          .filter(Boolean);
        if (lines.length > 0) parts.push(lines.join("\n"));
        break;
      }
      case "codeblock": {
        const trimmedCode = block.code.trim();
        parts.push(trimmedCode || "[コード]");
        break;
      }
      case "table": {
        const rows: string[] = [];
        const headerLine = block.headers
          .map((cell) => inlineNodesToPlainText(cell).trim())
          .join(" | ");
        if (headerLine.trim()) rows.push(headerLine);
        for (const row of block.rows) {
          const rowLine = row
            .map((cell) => inlineNodesToPlainText(cell).trim())
            .join(" | ");
          if (rowLine.trim()) rows.push(rowLine);
        }
        if (rows.length > 0) parts.push(rows.join("\n"));
        break;
      }
      case "hr":
        // 水平線はプレビューでは省略
        break;
      default:
        break;
    }
  }

  return parts.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
