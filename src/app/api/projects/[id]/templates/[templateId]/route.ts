// プロジェクト別課題テンプレート更新・削除API
import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getDb, canUserAccessProject } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { canManageIssues, isArchivedProject } from "@/types";

interface RouteParams {
  params: Promise<{ id: string; templateId: string }>;
}

// テンプレート更新（PMO / 管理者限定）
export async function PUT(request: Request, { params }: RouteParams) {
  try {
    const { id, templateId } = await params;
    const projectId = Number(id);
    const tmplId = Number(templateId);
    if (!projectId || !tmplId || isNaN(projectId) || isNaN(tmplId)) {
      return apiError({ status: 400, detail: "無効なIDです" });
    }

    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }

    if (!canManageIssues(sessionUser)) {
      return apiError({ status: 403, detail: "テンプレートの編集にはAdminまたはPMO権限が必要です" });
    }

    const db = getDb();
    const project = db.prepare("SELECT id, is_archived FROM projects WHERE id = ?").get(projectId) as
      | { id: number; is_archived: number }
      | undefined;
    if (!project) {
      return apiError({ status: 404, detail: "対象のプロジェクトが見つかりません" });
    }

    // プロジェクト参加権限チェック（Adminは全件、PMOは参加しているプロジェクトのみ更新可能）
    const canAccess = canUserAccessProject(
      db,
      sessionUser.id,
      projectId,
      sessionUser.role_type,
      sessionUser.is_admin
    );
    if (!canAccess) {
      return apiError({ status: 403, detail: "参加していないプロジェクトのテンプレートを編集する権限がありません" });
    }

    if (isArchivedProject(project)) {
      return apiError({ status: 400, detail: "アーカイブ済みプロジェクトは編集できません" });
    }

    const existing = db
      .prepare("SELECT * FROM issue_templates WHERE id = ? AND project_id = ?")
      .get(tmplId, projectId);
    if (!existing) {
      return apiError({ status: 404, detail: "対象のテンプレートが見つかりません" });
    }

    const body = await request.json();
    const name = String(body.name || "").trim();
    const description = body.description !== undefined ? String(body.description).trim() || null : undefined;
    const content = String(body.content || "").trim();
    const sortOrder = body.sort_order !== undefined ? Number(body.sort_order) || 0 : undefined;

    if (!name) {
      return apiError({ status: 400, detail: "テンプレート名は必須です" });
    }
    if (!content) {
      return apiError({ status: 400, detail: "テンプレート本文（Markdown）は必須です" });
    }

    db.prepare(`
      UPDATE issue_templates 
      SET name = ?, description = COALESCE(?, description), content = ?, sort_order = COALESCE(?, sort_order), updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND project_id = ?
    `).run(name, description, content, sortOrder, tmplId, projectId);

    const updated = db.prepare("SELECT * FROM issue_templates WHERE id = ?").get(tmplId);

    return NextResponse.json({ template: updated, message: "テンプレートを更新しました" });
  } catch (error) {
    logger.error("PUT /api/projects/[id]/templates/[templateId] error", { path: "/api/projects/[id]/templates/[templateId]", method: "PUT" }, error);
    return apiError({ status: 500, detail: "テンプレートの更新に失敗しました" });
  }
}

// テンプレート削除（PMO / 管理者限定）
export async function DELETE(_request: Request, { params }: RouteParams) {
  try {
    const { id, templateId } = await params;
    const projectId = Number(id);
    const tmplId = Number(templateId);
    if (!projectId || !tmplId || isNaN(projectId) || isNaN(tmplId)) {
      return apiError({ status: 400, detail: "無効なIDです" });
    }

    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }

    if (!canManageIssues(sessionUser)) {
      return apiError({ status: 403, detail: "テンプレートの削除にはAdminまたはPMO権限が必要です" });
    }

    const db = getDb();
    const project = db.prepare("SELECT id, is_archived FROM projects WHERE id = ?").get(projectId) as
      | { id: number; is_archived: number }
      | undefined;
    if (!project) {
      return apiError({ status: 404, detail: "対象のプロジェクトが見つかりません" });
    }

    // プロジェクト参加権限チェック（Adminは全件、PMOは参加しているプロジェクトのみ削除可能）
    const canAccess = canUserAccessProject(
      db,
      sessionUser.id,
      projectId,
      sessionUser.role_type,
      sessionUser.is_admin
    );
    if (!canAccess) {
      return apiError({ status: 403, detail: "参加していないプロジェクトのテンプレートを削除する権限がありません" });
    }

    if (isArchivedProject(project)) {
      return apiError({ status: 400, detail: "アーカイブ済みプロジェクトは編集できません" });
    }

    const res = db.prepare("DELETE FROM issue_templates WHERE id = ? AND project_id = ?").run(tmplId, projectId);
    if (res.changes === 0) {
      return apiError({ status: 404, detail: "対象のテンプレートが見つかりません" });
    }

    return NextResponse.json({ message: "テンプレートを削除しました" });
  } catch (error) {
    logger.error("DELETE /api/projects/[id]/templates/[templateId] error", { path: "/api/projects/[id]/templates/[templateId]", method: "DELETE" }, error);
    return apiError({ status: 500, detail: "テンプレートの削除に失敗しました" });
  }
}
