// 関連課題リンク（プロジェクト横断・双方向関連付け）の共通ロジック・認可ヘルパー
import type { DatabaseSync } from "node:sqlite";

export interface LinkActor {
  id: number;
  role_type?: string;
  is_admin?: number;
}

export interface RelatedIssueRecord {
  id: number;
  project_id: number;
  issue_key: string;
  issue_number: number;
  title: string;
  issue_type: string;
  status: string;
  priority: string;
  start_date: string | null;
  due_date: string | null;
  assignee_id: number | null;
  assignee_name: string | null;
  assignee_color: string | null;
  project_name: string;
  project_key: string;
  project_color: string;
  project_is_archived: number;
  link_type: string;
  link_created_at: string;
}

interface IssueAccessRow {
  id: number;
  project_id: number;
  issue_key: string;
  project_is_archived?: number;
  project_name?: string;
}

// ユーザーが指定プロジェクトへアクセス可能か判定（src/lib/db.ts の canUserAccessProject と同一ルール）
function canActorAccessProject(
  db: DatabaseSync,
  actor: LinkActor,
  projectId: number
): boolean {
  if (actor.is_admin === 1 || actor.role_type === "admin") {
    return true;
  }
  const row = db
    .prepare("SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?")
    .get(projectId, actor.id);
  return Boolean(row);
}

// プロジェクトがアーカイブ済み（読み取り専用）か判定
function isProjectReadOnly(row: {
  project_is_archived?: number;
  project_name?: string;
}): boolean {
  return Boolean(
    row.project_is_archived ||
      (row.project_name &&
        (row.project_name.includes("アーカイブ") ||
          row.project_name.toLowerCase().includes("archive")))
  );
}

// 数値IDまたは課題キーから課題＋プロジェクト情報を取得
function findIssueForLink(
  db: DatabaseSync,
  idOrKey: string | number
): IssueAccessRow | undefined {
  const raw = String(idOrKey).trim();
  if (!raw) return undefined;
  const isNumeric = /^\d+$/.test(raw);
  return db
    .prepare(
      `
      SELECT i.id, i.project_id, i.issue_key, p.is_archived AS project_is_archived, p.name AS project_name
      FROM issues i
      JOIN projects p ON i.project_id = p.id
      WHERE ${isNumeric ? "i.id = ?" : "UPPER(i.issue_key) = UPPER(?)"}
    `
    )
    .get(isNumeric ? Number(raw) : raw) as IssueAccessRow | undefined;
}

/**
 * テキスト（コメント本文等）から課題キー（例: EC_NEW-26, [IDEA-12]）を重複なしで抽出する。
 * コードブロック（```...```）やインラインコード（`...`）内の文字列は誤検出防止のため除外する。
 */
export function extractIssueKeysFromText(text: string): string[] {
  if (!text) return [];

  // 1. フェンスコードブロックを除去
  let sanitized = text.replace(/```[\s\S]*?```/g, " ");
  // 2. インラインコードを除去
  sanitized = sanitized.replace(/`[^`\n]+`/g, " ");
  // 3. URL内の文字列（パスやクエリにたまたま含まれるパターン）を除去
  sanitized = sanitized.replace(/https?:\/\/[^\s)\]]+/g, " ");

  const regex =
    /\[([A-Z][A-Z0-9_]*-\d+)\]|(?<![a-zA-Z0-9_\/])([A-Z][A-Z0-9_]*-\d+)(?![a-zA-Z0-9_])/g;
  const keys = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = regex.exec(sanitized)) !== null) {
    const key = (match[1] || match[2] || "").toUpperCase();
    if (key) {
      keys.add(key);
    }
  }
  return Array.from(keys);
}

/**
 * 指定課題の関連課題一覧を取得する（閲覧ユーザーがアクセス権を持つプロジェクトの課題のみ返却）
 */
export function getRelatedIssuesForUser(
  db: DatabaseSync,
  issueId: number,
  actor: LinkActor
): RelatedIssueRecord[] {
  const rows = db
    .prepare(
      `
      SELECT
        i.id,
        i.project_id,
        i.issue_key,
        i.issue_number,
        i.title,
        i.issue_type,
        i.status,
        i.priority,
        i.start_date,
        i.due_date,
        i.assignee_id,
        u.name AS assignee_name,
        u.color AS assignee_color,
        p.name AS project_name,
        p.key AS project_key,
        p.color AS project_color,
        p.is_archived AS project_is_archived,
        il.link_type,
        il.created_at AS link_created_at
      FROM issue_links il
      JOIN issues i
        ON i.id = CASE
          WHEN il.source_issue_id = ? THEN il.target_issue_id
          ELSE il.source_issue_id
        END
      JOIN projects p ON i.project_id = p.id
      LEFT JOIN users u ON i.assignee_id = u.id
      WHERE il.source_issue_id = ? OR il.target_issue_id = ?
      ORDER BY il.created_at DESC, il.id DESC
    `
    )
    .all(issueId, issueId, issueId) as unknown as RelatedIssueRecord[];

  // 非参加プロジェクトの課題は一切返さない（権限境界の強制）
  return rows.filter((row) => canActorAccessProject(db, actor, Number(row.project_id)));
}

export interface CreateIssueLinkResult {
  ok: boolean;
  status: number;
  error?: string;
  alreadyExists?: boolean;
  targetIssueKey?: string;
}

/**
 * 2つの課題間に関連課題リンク（双方向・無向）を作成する。
 * 操作元・関連先の両プロジェクトへのアクセス権を持つユーザーのみ許可し、
 * 関連先プロジェクトに権限がない場合は存在有無を漏らさないため 404 を返す。
 */
export function createIssueLink(
  db: DatabaseSync,
  params: {
    issueIdOrKey: string | number;
    targetIdOrKey: string | number;
    actor: LinkActor;
    linkType?: "related";
  }
): CreateIssueLinkResult {
  const { issueIdOrKey, targetIdOrKey, actor, linkType = "related" } = params;

  const sourceIssue = findIssueForLink(db, issueIdOrKey);
  if (!sourceIssue) {
    return { ok: false, status: 404, error: "対象の課題が見つかりません" };
  }

  if (!canActorAccessProject(db, actor, sourceIssue.project_id)) {
    return {
      ok: false,
      status: 403,
      error: "この課題を編集する権限がありません（プロジェクトメンバーではありません）",
    };
  }

  if (isProjectReadOnly(sourceIssue)) {
    return {
      ok: false,
      status: 403,
      error: "この課題が属するプロジェクトはアーカイブされているため、関連課題を変更できません（読み取り専用）",
    };
  }

  const targetIssue = findIssueForLink(db, targetIdOrKey);
  // 関連先の課題が存在しない、またはアクセス権がない場合は一律 404（非公開課題の存在有無を秘匿）
  if (!targetIssue || !canActorAccessProject(db, actor, targetIssue.project_id)) {
    return { ok: false, status: 404, error: "関連先の課題が見つかりません" };
  }

  if (sourceIssue.id === targetIssue.id) {
    return { ok: false, status: 400, error: "自分自身を関連課題に追加することはできません" };
  }

  // 無向リンク（related）は常に (小さいID, 大きいID) に正規化して重複を防止
  const [normSource, normTarget] =
    sourceIssue.id < targetIssue.id
      ? [sourceIssue.id, targetIssue.id]
      : [targetIssue.id, sourceIssue.id];

  const existing = db
    .prepare(
      `
      SELECT id FROM issue_links
      WHERE source_issue_id = ? AND target_issue_id = ? AND link_type = ?
    `
    )
    .get(normSource, normTarget, linkType);

  if (existing) {
    return {
      ok: false,
      status: 409,
      alreadyExists: true,
      targetIssueKey: targetIssue.issue_key,
      error: `課題 [${targetIssue.issue_key}] はすでに関連付けられています`,
    };
  }

  db.prepare(
    `
    INSERT INTO issue_links (source_issue_id, target_issue_id, link_type, created_by)
    VALUES (?, ?, ?, ?)
  `
  ).run(normSource, normTarget, linkType, actor.id);

  return {
    ok: true,
    status: 201,
    targetIssueKey: targetIssue.issue_key,
  };
}

export interface DeleteIssueLinkResult {
  ok: boolean;
  status: number;
  error?: string;
}

/**
 * 2つの課題間の関連課題リンクを解除する。
 * 操作元・関連先の両プロジェクトへのアクセス権を持つユーザーのみ解除可能。
 */
export function deleteIssueLink(
  db: DatabaseSync,
  params: {
    issueIdOrKey: string | number;
    targetIdOrKey: string | number;
    actor: LinkActor;
    linkType?: "related";
  }
): DeleteIssueLinkResult {
  const { issueIdOrKey, targetIdOrKey, actor, linkType = "related" } = params;

  const sourceIssue = findIssueForLink(db, issueIdOrKey);
  if (!sourceIssue) {
    return { ok: false, status: 404, error: "対象の課題が見つかりません" };
  }

  if (!canActorAccessProject(db, actor, sourceIssue.project_id)) {
    return {
      ok: false,
      status: 403,
      error: "この課題を編集する権限がありません（プロジェクトメンバーではありません）",
    };
  }

  if (isProjectReadOnly(sourceIssue)) {
    return {
      ok: false,
      status: 403,
      error: "この課題が属するプロジェクトはアーカイブされているため、関連課題を変更できません（読み取り専用）",
    };
  }

  const targetIssue = findIssueForLink(db, targetIdOrKey);
  if (!targetIssue || !canActorAccessProject(db, actor, targetIssue.project_id)) {
    return { ok: false, status: 404, error: "関連先の課題が見つかりません" };
  }

  const [normSource, normTarget] =
    sourceIssue.id < targetIssue.id
      ? [sourceIssue.id, targetIssue.id]
      : [targetIssue.id, sourceIssue.id];

  const result = db
    .prepare(
      `
      DELETE FROM issue_links
      WHERE source_issue_id = ? AND target_issue_id = ? AND link_type = ?
    `
    )
    .run(normSource, normTarget, linkType);

  if (result.changes === 0) {
    return { ok: false, status: 404, error: "指定された関連付けは見つかりません" };
  }

  return { ok: true, status: 200 };
}

/**
 * コメント本文に含まれる課題キーを抽出し、投稿者がアクセス権を持つ実在課題を自動で関連課題に登録する。
 * （自課題・重複・非参加プロジェクト・存在しないキーは静かにスキップ）
 */
export function autoLinkIssuesFromComment(
  db: DatabaseSync,
  params: {
    issueId: number;
    content: string;
    actor: LinkActor;
  }
): string[] {
  const { issueId, content, actor } = params;
  const keys = extractIssueKeysFromText(content);
  if (keys.length === 0) return [];

  const addedKeys: string[] = [];

  for (const key of keys) {
    const target = findIssueForLink(db, key);
    if (!target) continue;
    if (target.id === issueId) continue;
    if (!canActorAccessProject(db, actor, target.project_id)) continue;

    const [normSource, normTarget] =
      issueId < target.id ? [issueId, target.id] : [target.id, issueId];

    const res = db
      .prepare(
        `
        INSERT OR IGNORE INTO issue_links (source_issue_id, target_issue_id, link_type, created_by)
        VALUES (?, ?, 'related', ?)
      `
      )
      .run(normSource, normTarget, actor.id);

    if (res.changes > 0) {
      addedKeys.push(target.issue_key);
    }
  }

  return addedKeys;
}

/**
 * 課題一覧に対して、ログインユーザーが閲覧権限を持つ関連課題の件数（related_count）と
 * 課題キー一覧（related_issue_keys）を1回のクエリ（大量時はチャンク分割）で一括付与する。
 * 非参加プロジェクトの関連課題は件数にもキー一覧にも含めない（権限境界・存在漏洩防止）。
 */
export function attachRelatedIssueSummaries<T extends { id: number }>(
  db: DatabaseSync,
  issues: T[],
  actor: LinkActor
): Array<T & { related_count: number; related_issue_keys: string[] }> {
  if (issues.length === 0) {
    return [];
  }

  const isAdmin = actor.is_admin === 1 || actor.role_type === "admin";
  const issueIdSet = new Set<number>(issues.map((item) => Number(item.id)));
  const allIds = Array.from(issueIdSet);

  // issue_id -> 閲覧可能な関連課題キーの重複なし配列
  const keysMap = new Map<number, string[]>();
  const keySeenMap = new Map<number, Set<string>>();

  const addKey = (ownerId: number, otherKey: string) => {
    let seen = keySeenMap.get(ownerId);
    if (!seen) {
      seen = new Set<string>();
      keySeenMap.set(ownerId, seen);
      keysMap.set(ownerId, []);
    }
    if (!seen.has(otherKey)) {
      seen.add(otherKey);
      keysMap.get(ownerId)!.push(otherKey);
    }
  };

  // SQLite バインド変数上限を安全に回避するためチャンク分割
  const CHUNK_SIZE = 300;
  for (let start = 0; start < allIds.length; start += CHUNK_SIZE) {
    const chunk = allIds.slice(start, start + CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(", ");

    // source -> target 方向 および target -> source 方向の両方を取得し、相手側プロジェクトの閲覧権限を厳格チェック
    const sql = isAdmin
      ? `
        SELECT
          il.source_issue_id AS owner_id,
          ti.issue_key AS other_key
        FROM issue_links il
        JOIN issues ti ON ti.id = il.target_issue_id
        WHERE il.source_issue_id IN (${placeholders})
        UNION ALL
        SELECT
          il.target_issue_id AS owner_id,
          si.issue_key AS other_key
        FROM issue_links il
        JOIN issues si ON si.id = il.source_issue_id
        WHERE il.target_issue_id IN (${placeholders})
      `
      : `
        SELECT
          il.source_issue_id AS owner_id,
          ti.issue_key AS other_key
        FROM issue_links il
        JOIN issues ti ON ti.id = il.target_issue_id
        WHERE il.source_issue_id IN (${placeholders})
          AND EXISTS (
            SELECT 1 FROM project_members pm
            WHERE pm.project_id = ti.project_id AND pm.user_id = ?
          )
        UNION ALL
        SELECT
          il.target_issue_id AS owner_id,
          si.issue_key AS other_key
        FROM issue_links il
        JOIN issues si ON si.id = il.source_issue_id
        WHERE il.target_issue_id IN (${placeholders})
          AND EXISTS (
            SELECT 1 FROM project_members pm
            WHERE pm.project_id = si.project_id AND pm.user_id = ?
          )
      `;

    const queryParams = isAdmin
      ? [...chunk, ...chunk]
      : [...chunk, actor.id, ...chunk, actor.id];

    const rows = db.prepare(sql).all(...queryParams) as {
      owner_id: number;
      other_key: string;
    }[];

    for (const row of rows) {
      if (issueIdSet.has(row.owner_id) && row.other_key) {
        addKey(row.owner_id, row.other_key);
      }
    }
  }

  return issues.map((item) => {
    const keys = keysMap.get(Number(item.id)) || [];
    return {
      ...item,
      related_count: keys.length,
      related_issue_keys: keys,
    };
  });
}
