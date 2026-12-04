// コメントリアクション（スタンプ）取得・一括付与ヘルパー
import type { DatabaseSync } from "node:sqlite";

// 単一コメントのリアクション一覧を取得
export function getCommentReactions(db: DatabaseSync, commentId: number) {
  return db
    .prepare(`
      SELECT
        cr.id,
        cr.comment_id,
        cr.user_id,
        cr.stamp,
        cr.created_at,
        u.name AS user_name,
        u.color AS user_color
      FROM comment_reactions cr
      LEFT JOIN users u ON cr.user_id = u.id
      WHERE cr.comment_id = ?
      ORDER BY cr.created_at ASC, cr.id ASC
    `)
    .all(commentId);
}

// コメント配列にリアクション一覧（reactions）を一括付与して返す
export function attachReactionsToComments<T extends { id: number }>(
  db: DatabaseSync,
  comments: T[]
): (T & { reactions: unknown[] })[] {
  if (!comments || comments.length === 0) return [];
  const commentIds = comments.map((c) => Number(c.id)).filter(Boolean);
  if (commentIds.length === 0) {
    return comments.map((c) => ({ ...c, reactions: [] }));
  }

  const placeholders = commentIds.map(() => "?").join(",");
  const allReactions = db
    .prepare(`
      SELECT
        cr.id,
        cr.comment_id,
        cr.user_id,
        cr.stamp,
        cr.created_at,
        u.name AS user_name,
        u.color AS user_color
      FROM comment_reactions cr
      LEFT JOIN users u ON cr.user_id = u.id
      WHERE cr.comment_id IN (${placeholders})
      ORDER BY cr.created_at ASC, cr.id ASC
    `)
    .all(...commentIds) as { comment_id: number }[];

  const mapByCommentId = new Map<number, unknown[]>();
  for (const r of allReactions) {
    const cid = Number(r.comment_id);
    const list = mapByCommentId.get(cid) || [];
    list.push(r);
    mapByCommentId.set(cid, list);
  }

  return comments.map((c) => ({
    ...c,
    reactions: mapByCommentId.get(Number(c.id)) || [],
  }));
}
