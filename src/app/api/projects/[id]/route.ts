// プロジェクト情報（プロジェクト名・テーマカラー）更新・削除API（管理者専用）
import { getDb, canUserAccessProject, deleteAttachmentFilesOnDisk } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { MAX_LENGTHS, validateHexColor, validateMaxLength } from "@/lib/validation";
import { logger } from "@/lib/logger";
import {
  apiBadRequest,
  apiForbidden,
  apiInternalError,
  apiNotFound,
  apiSuccess,
  apiUnauthorized,
} from "@/lib/apiResponse";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// プロジェクト名の変更・アーカイブ情報更新（Admin管理者またはPMOが実行可能）
export async function PATCH(request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiUnauthorized(undefined, request);
    }
    if (sessionUser.is_admin !== 1 && sessionUser.role_type !== "pmo") {
      return apiForbidden("プロジェクトの設定変更は管理者（Admin）またはPMOのみ実行できます", request);
    }

    const { id } = await params;
    const projectId = Number(id);
    if (!projectId || isNaN(projectId)) {
      return apiBadRequest("無効なプロジェクトIDです", request);
    }

    const db = getDb();
    const body = await request.json();
    const { name, color, is_archived } = body;

    // 対象プロジェクトの存在確認
    const existing = db
      .prepare("SELECT * FROM projects WHERE id = ?")
      .get(projectId) as { id: number; key: string; name: string; color: string; is_archived?: number } | undefined;

    if (!existing) {
      return apiNotFound("対象のプロジェクトが見つかりません", request);
    }

    // 参加権限チェック（Adminは全件、PMOは参加しているプロジェクトのみ変更可能）
    const canAccess = canUserAccessProject(
      db,
      sessionUser.id,
      projectId,
      sessionUser.role_type,
      sessionUser.is_admin
    );
    if (!canAccess) {
      return apiForbidden("このプロジェクトの設定を変更する権限がありません（参加していません）", request);
    }

    // 更新項目の決定
    let nextName = existing.name;
    if (name !== undefined) {
      const trimmedName = String(name).trim();
      if (!trimmedName) {
        return apiBadRequest("プロジェクト名は空にできません", request);
      }
      const nameLengthErr = validateMaxLength(trimmedName, MAX_LENGTHS.PROJECT_NAME, "プロジェクト名");
      if (nameLengthErr) {
        return apiBadRequest(nameLengthErr, request);
      }
      nextName = trimmedName;
    }

    let nextColor = existing.color;
    if (color !== undefined && String(color).trim()) {
      const trimmedColor = String(color).trim();
      const colorErr = validateHexColor(trimmedColor);
      if (colorErr) {
        return apiBadRequest(colorErr, request);
      }
      nextColor = trimmedColor;
    }
    const nextArchived = is_archived !== undefined ? (is_archived ? 1 : 0) : (existing.is_archived || 0);

    db.prepare("UPDATE projects SET name = ?, color = ?, is_archived = ? WHERE id = ?").run(
      nextName,
      nextColor,
      nextArchived,
      projectId
    );

    // 課題集計付きで更新後のプロジェクト情報を取得して返却
    const updated = db
      .prepare(`
        SELECT 
          p.id,
          p.key,
          p.name,
          p.color,
          COALESCE(p.is_archived, 0) AS is_archived,
          p.created_at,
          COUNT(i.id) AS total_issues,
          SUM(CASE WHEN i.status != 'closed' THEN 1 ELSE 0 END) AS active_issues,
          SUM(CASE WHEN i.status != 'closed' AND i.due_date IS NOT NULL AND i.due_date < date('now', 'localtime') THEN 1 ELSE 0 END) AS overdue_issues
        FROM projects p
        LEFT JOIN issues i ON p.id = i.project_id
        WHERE p.id = ?
        GROUP BY p.id
      `)
      .get(projectId);

    return apiSuccess(updated, undefined, request);
  } catch (error) {
    logger.error("プロジェクト更新エラー", { path: "/api/projects/[id]", method: "PATCH" }, error);
    return apiInternalError("プロジェクト情報の更新に失敗しました", request);
  }
}

export async function PUT(request: Request, context: RouteParams) {
  return PATCH(request, context);
}

// プロジェクトの削除（Admin管理者のみ実行可能・関連する課題やコメントも一括削除）
export async function DELETE(request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiUnauthorized(undefined, request);
    }
    if (sessionUser.is_admin !== 1) {
      return apiForbidden("プロジェクトの削除は管理者（Admin権限）のみ実行できます", request);
    }

    const { id } = await params;
    const projectId = Number(id);
    if (!projectId || isNaN(projectId)) {
      return apiBadRequest("無効なプロジェクトIDです", request);
    }

    const db = getDb();

    // 対象プロジェクトの存在確認
    const existing = db
      .prepare("SELECT * FROM projects WHERE id = ?")
      .get(projectId) as { id: number; key: string; name: string; color: string } | undefined;

    if (!existing) {
      return apiNotFound("対象のプロジェクトが見つかりません", request);
    }

    // 最低1件のプロジェクトは残す制約チェック
    const totalRow = db
      .prepare("SELECT COUNT(*) as count FROM projects")
      .get() as { count: number };
    if (totalRow.count <= 1) {
      return apiBadRequest("最低1件のプロジェクトが必要なため削除できません", request);
    }

    // 削除前に対象プロジェクト配下の課題・コメントに紐づく添付ファイル名を取得
    const attachmentsToDelete = db
      .prepare(`
        SELECT stored_name FROM attachments
        WHERE issue_id IN (SELECT id FROM issues WHERE project_id = ?)
           OR comment_id IN (
             SELECT c.id FROM comments c
             JOIN issues i ON c.issue_id = i.id
             WHERE i.project_id = ?
           )
      `)
      .all(projectId, projectId) as { stored_name: string }[];

    // トランザクションで関連するコメント・アクティビティ・課題・プロジェクトを一括削除
    db.exec("BEGIN;");
    try {
      db.prepare(`
        DELETE FROM comments
        WHERE issue_id IN (SELECT id FROM issues WHERE project_id = ?)
      `).run(projectId);

      db.prepare(`
        DELETE FROM activities
        WHERE issue_id IN (SELECT id FROM issues WHERE project_id = ?)
           OR (issue_id IS NULL AND content LIKE ?)
      `).run(projectId, `課題 [${existing.key}-%`);

      db.prepare("DELETE FROM issues WHERE project_id = ?").run(projectId);
      db.prepare("DELETE FROM projects WHERE id = ?").run(projectId);

      db.exec("COMMIT;");
    } catch (txErr) {
      db.exec("ROLLBACK;");
      throw txErr;
    }

    // ディスク上の添付ファイル実体をクリーンアップ
    deleteAttachmentFilesOnDisk(attachmentsToDelete.map((a) => a.stored_name));

    return apiSuccess(
      {
        success: true,
        deletedProject: existing,
        message: `プロジェクト [${existing.key}] 「${existing.name}」を削除しました`,
      },
      undefined,
      request
    );
  } catch (error) {
    logger.error("プロジェクト削除エラー", { path: "/api/projects/[id]", method: "DELETE" }, error);
    return apiInternalError("プロジェクトの削除に失敗しました", request);
  }
}
