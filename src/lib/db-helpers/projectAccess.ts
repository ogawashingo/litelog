// プロジェクトアクセス権・参加メンバーシップ管理ヘルパー
import type { DatabaseSync } from "node:sqlite";

// ユーザーが特定プロジェクトにアクセス可能か判定（Adminは全プロジェクトアクセス可、PMOおよび一般メンバーは参加プロジェクトのみ）
export function canUserAccessProject(
  db: DatabaseSync,
  userId: number,
  projectId: number,
  userRoleType?: string,
  isAdmin?: number
): boolean {
  if (isAdmin === 1 || userRoleType === "admin") {
    return true;
  }
  const row = db
    .prepare("SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?")
    .get(projectId, userId);
  return Boolean(row);
}

// ユーザーがアクセス可能なプロジェクトID一覧を取得（Adminの場合は null を返し、全件対象を示す）
export function getUserAccessibleProjectIds(
  db: DatabaseSync,
  userId: number,
  userRoleType?: string,
  isAdmin?: number
): number[] | null {
  if (isAdmin === 1 || userRoleType === "admin") {
    return null; // 全プロジェクト対象
  }
  const rows = db
    .prepare("SELECT project_id FROM project_members WHERE user_id = ?")
    .all(userId) as { project_id: number }[];
  return rows.map((r) => r.project_id);
}

// 横断一覧（「すべての課題」「最近の更新」等）に表示すべきプロジェクトID一覧を取得
// Adminであっても自分が参加しているアクティブ（未アーカイブ）プロジェクトのみを対象とし、
// デフォルトでは視界ミュート中およびアーカイブ済みのプロジェクトを除外する
export function getUserVisibleProjectIds(
  db: DatabaseSync,
  userId: number,
  options?: { includeMuted?: boolean; includeArchived?: boolean }
): number[] {
  const includeMuted = Boolean(options?.includeMuted);
  const includeArchived = Boolean(options?.includeArchived);
  const conditions = ["pm.user_id = ?"];
  if (!includeMuted) {
    conditions.push("COALESCE(pm.is_muted, 0) = 0");
  }
  if (!includeArchived) {
    conditions.push("COALESCE(p.is_archived, 0) = 0");
  }
  const rows = db
    .prepare(
      `SELECT pm.project_id
       FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       WHERE ${conditions.join(" AND ")}`
    )
    .all(userId) as { project_id: number }[];
  return rows.map((r) => r.project_id);
}

// プロジェクトに参加しているユーザー一覧を取得
export function getProjectMemberUsers(db: DatabaseSync, projectId: number) {
  return db
    .prepare(`
      SELECT 
        u.id,
        u.login_id,
        u.name,
        u.role,
        u.role_type,
        u.color,
        u.is_admin,
        pm.created_at AS joined_at
      FROM project_members pm
      JOIN users u ON pm.user_id = u.id
      WHERE pm.project_id = ?
      ORDER BY u.is_admin DESC, u.role_type = 'pmo' DESC, u.id ASC
    `)
    .all(projectId);
}

// プロジェクトの参加メンバーを更新（選択されたメンバーID一覧で正確に同期・脱退。継続メンバーのピン留め状態は保持）
export function setProjectMembers(db: DatabaseSync, projectId: number, userIds: number[]) {
  const rawUniqueIds = Array.from(new Set(userIds.map(Number))).filter(
    (id) => Number.isInteger(id) && id > 0
  );

  // 実在するユーザーIDのみに絞り込み（外部キー制約エラーによる500例外を防止）
  let uniqueIds: number[] = [];
  if (rawUniqueIds.length > 0) {
    const checkPlaceholders = rawUniqueIds.map(() => "?").join(", ");
    const existingRows = db
      .prepare(`SELECT id FROM users WHERE id IN (${checkPlaceholders})`)
      .all(...rawUniqueIds) as { id: number }[];
    uniqueIds = existingRows.map((r) => Number(r.id));
  }

  db.exec("BEGIN IMMEDIATE;");
  try {
    if (uniqueIds.length === 0) {
      db.prepare("DELETE FROM project_members WHERE project_id = ?").run(projectId);
    } else {
      // 選択から外れたメンバーのみ削除し、既存メンバーの is_pinned / pinned_at / created_at を維持する
      const placeholders = uniqueIds.map(() => "?").join(", ");
      db.prepare(
        `DELETE FROM project_members WHERE project_id = ? AND user_id NOT IN (${placeholders})`
      ).run(projectId, ...uniqueIds);

      const insertStmt = db.prepare(
        "INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)"
      );
      for (const uid of uniqueIds) {
        insertStmt.run(projectId, uid);
      }
    }
    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }
}

// ユーザーの所属プロジェクト一覧を更新（選択されたプロジェクトID一覧で正確に同期・脱退。継続プロジェクトのピン留め状態は保持）
export function setUserProjects(db: DatabaseSync, userId: number, projectIds: number[]) {
  const rawUniqueProjectIds = Array.from(new Set(projectIds.map(Number))).filter(
    (id) => Number.isInteger(id) && id > 0
  );

  // 実在するプロジェクトIDのみに絞り込み（外部キー制約エラーによる500例外を防止）
  let uniqueProjectIds: number[] = [];
  if (rawUniqueProjectIds.length > 0) {
    const checkPlaceholders = rawUniqueProjectIds.map(() => "?").join(", ");
    const existingRows = db
      .prepare(`SELECT id FROM projects WHERE id IN (${checkPlaceholders})`)
      .all(...rawUniqueProjectIds) as { id: number }[];
    uniqueProjectIds = existingRows.map((r) => Number(r.id));
  }

  db.exec("BEGIN IMMEDIATE;");
  try {
    if (uniqueProjectIds.length === 0) {
      db.prepare("DELETE FROM project_members WHERE user_id = ?").run(userId);
    } else {
      // 選択から外れたプロジェクトのみ削除し、既存プロジェクトの is_pinned / pinned_at / created_at を維持する
      const placeholders = uniqueProjectIds.map(() => "?").join(", ");
      db.prepare(
        `DELETE FROM project_members WHERE user_id = ? AND project_id NOT IN (${placeholders})`
      ).run(userId, ...uniqueProjectIds);

      const insertStmt = db.prepare(
        "INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)"
      );
      for (const pid of uniqueProjectIds) {
        insertStmt.run(pid, userId);
      }
    }
    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }
}
