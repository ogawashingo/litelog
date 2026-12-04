// 課題ウォッチ機能の共通データベース操作・ヘルパー
import type { DatabaseSync } from "node:sqlite";
import type { IssueWatcher, WatchedIssue } from "@/types";

// ウォッチメモの最大文字数
export const MAX_WATCH_NOTE_LENGTH = 500;

/**
 * ウォッチメモ文字列をサニタイズ（トリム・文字数制限）
 */
export function sanitizeWatchNote(note: unknown): string {
  if (note === null || note === undefined) return "";
  return String(note).trim().slice(0, MAX_WATCH_NOTE_LENGTH);
}

/**
 * 指定課題をウォッチしているユーザー一覧を取得
 */
export function getIssueWatchers(db: DatabaseSync, issueId: number): IssueWatcher[] {
  try {
    return db
      .prepare(
        `
        SELECT
          iw.user_id,
          u.name AS user_name,
          u.color AS user_color,
          iw.created_at
        FROM issue_watches iw
        LEFT JOIN users u ON iw.user_id = u.id
        WHERE iw.issue_id = ?
        ORDER BY iw.created_at ASC, iw.id ASC
      `
      )
      .all(issueId) as unknown as IssueWatcher[];
  } catch {
    return [];
  }
}

/**
 * 指定課題に対するログインユーザーのウォッチ状態およびウォッチャー一覧を取得
 */
export function getIssueWatchStateForUser(
  db: DatabaseSync,
  issueId: number,
  userId: number
): {
  is_watched: number;
  watch_note: string | null;
  watch_count: number;
  watchers: IssueWatcher[];
} {
  const myWatch = db
    .prepare("SELECT note FROM issue_watches WHERE issue_id = ? AND user_id = ?")
    .get(issueId, userId) as { note: string } | undefined;

  const watchers = getIssueWatchers(db, issueId);

  return {
    is_watched: myWatch ? 1 : 0,
    watch_note: myWatch ? myWatch.note : null,
    watch_count: watchers.length,
    watchers,
  };
}

/**
 * 課題のウォッチ登録・解除およびメモ更新を実行
 */
export function toggleIssueWatch(
  db: DatabaseSync,
  issueId: number,
  userId: number,
  options?: { isWatched?: boolean; note?: string }
): {
  is_watched: number;
  watch_note: string | null;
  watch_count: number;
  watchers: IssueWatcher[];
} {
  const existing = db
    .prepare("SELECT id, note FROM issue_watches WHERE issue_id = ? AND user_id = ?")
    .get(issueId, userId) as { id: number; note: string } | undefined;

  const hasNoteUpdate = options?.note !== undefined;
  const sanitizedNote = hasNoteUpdate ? sanitizeWatchNote(options?.note) : undefined;

  // isWatched が明示指定されておらず note のみ指定された場合はウォッチ維持/登録してメモを更新
  const nextWatched =
    options?.isWatched !== undefined
      ? options.isWatched
        ? 1
        : 0
      : hasNoteUpdate
      ? 1
      : existing
      ? 0
      : 1;

  if (nextWatched === 1) {
    if (existing) {
      if (hasNoteUpdate) {
        db.prepare(
          `
          UPDATE issue_watches
          SET note = ?, updated_at = CURRENT_TIMESTAMP
          WHERE issue_id = ? AND user_id = ?
        `
        ).run(sanitizedNote ?? "", issueId, userId);
      }
    } else {
      db.prepare(
        `
        INSERT INTO issue_watches (issue_id, user_id, note, is_read, last_activity_at, created_at, updated_at)
        VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `
      ).run(issueId, userId, sanitizedNote ?? "");
    }
  } else {
    db.prepare("DELETE FROM issue_watches WHERE issue_id = ? AND user_id = ?").run(
      issueId,
      userId
    );
  }

  return getIssueWatchStateForUser(db, issueId, userId);
}

/**
 * 課題に更新・コメントがあった際、操作者以外のウォッチャーを未読状態に更新
 */
export function markWatchersUnreadOnActivity(
  db: DatabaseSync,
  issueId: number,
  actorUserId: number
): number {
  try {
    const result = db
      .prepare(
        `
        UPDATE issue_watches
        SET is_read = 0,
            last_activity_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE issue_id = ? AND user_id != ?
      `
      )
      .run(issueId, actorUserId);
    return Number(result.changes || 0);
  } catch {
    // テーブル未作成環境（一部単体テスト等）では無視
    return 0;
  }
}

/**
 * ユーザーのウォッチ項目を既読化（単一課題または全件）
 */
export function markWatchesAsRead(
  db: DatabaseSync,
  userId: number,
  options: { issueId?: number; all?: boolean }
): number {
  if (options.all) {
    const res = db
      .prepare(
        `
        UPDATE issue_watches
        SET is_read = 1, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ? AND is_read = 0
      `
      )
      .run(userId);
    return Number(res.changes || 0);
  }

  if (options.issueId) {
    const res = db
      .prepare(
        `
        UPDATE issue_watches
        SET is_read = 1, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ? AND issue_id = ? AND is_read = 0
      `
      )
      .run(userId, options.issueId);
    return Number(res.changes || 0);
  }

  return 0;
}

/**
 * ユーザーのウォッチ中課題一覧・総件数・未読件数を取得（アクセス可能なプロジェクトのみ）
 */
export function getWatchedIssuesForUser(
  db: DatabaseSync,
  userId: number,
  accessibleProjectIds: number[] | null,
  options?: { unreadOnly?: boolean; limit?: number }
): {
  watches: WatchedIssue[];
  unreadCount: number;
  totalCount: number;
} {
  if (accessibleProjectIds !== null && accessibleProjectIds.length === 0) {
    return { watches: [], unreadCount: 0, totalCount: 0 };
  }

  const limit = Math.min(200, Math.max(1, options?.limit || 50));
  const baseWhereParts: string[] = ["iw.user_id = ?"];
  const baseParams: (number | string)[] = [userId];

  if (accessibleProjectIds !== null) {
    const placeholders = accessibleProjectIds.map(() => "?").join(",");
    baseWhereParts.push(`i.project_id IN (${placeholders})`);
    baseParams.push(...accessibleProjectIds);
  }

  const baseWhere = baseWhereParts.join(" AND ");

  // 総件数・未読件数を集計
  const statRow = db
    .prepare(
      `
      SELECT
        COUNT(*) AS total_count,
        SUM(CASE WHEN iw.is_read = 0 THEN 1 ELSE 0 END) AS unread_count
      FROM issue_watches iw
      JOIN issues i ON iw.issue_id = i.id
      WHERE ${baseWhere}
    `
    )
    .get(...baseParams) as { total_count: number; unread_count: number | null } | undefined;

  const listWhereParts = [...baseWhereParts];
  if (options?.unreadOnly) {
    listWhereParts.push("iw.is_read = 0");
  }
  const listWhere = listWhereParts.join(" AND ");

  const watches = db
    .prepare(
      `
      SELECT
        iw.id AS watch_id,
        i.id AS issue_id,
        i.issue_key,
        i.title,
        i.issue_type,
        i.status,
        i.priority,
        i.due_date,
        i.project_id,
        p.key AS project_key,
        p.name AS project_name,
        p.color AS project_color,
        COALESCE(p.is_archived, 0) AS project_is_archived,
        i.assignee_id,
        u.name AS assignee_name,
        u.color AS assignee_color,
        iw.note,
        iw.is_read,
        iw.last_activity_at,
        iw.created_at AS watch_created_at,
        i.updated_at AS issue_updated_at
      FROM issue_watches iw
      JOIN issues i ON iw.issue_id = i.id
      JOIN projects p ON i.project_id = p.id
      LEFT JOIN users u ON i.assignee_id = u.id
      WHERE ${listWhere}
      ORDER BY iw.is_read ASC, iw.last_activity_at DESC, iw.id DESC
      LIMIT ?
    `
    )
    .all(...baseParams, limit) as unknown as WatchedIssue[];

  return {
    watches,
    unreadCount: Number(statRow?.unread_count || 0),
    totalCount: Number(statRow?.total_count || 0),
  };
}
