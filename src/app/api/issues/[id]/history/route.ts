// 課題変更履歴（タイトル・詳細説明の過去バージョン一覧）API
import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getDb, canUserAccessProject } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// 課題の変更履歴（タイトル・詳細説明の過去版）を取得
export async function GET(_request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }

    const { id } = await params;
    const isNumeric = /^\d+$/.test(id);
    const db = getDb();

    // 課題の存在確認
    const issue = db.prepare(`
      SELECT 
        i.id,
        i.project_id,
        i.issue_key,
        i.title,
        i.description,
        i.start_date,
        i.due_date,
        i.created_at,
        i.updated_at,
        u.name AS assignee_name,
        u.color AS assignee_color
      FROM issues i
      LEFT JOIN users u ON i.assignee_id = u.id
      WHERE ${isNumeric ? "i.id = ?" : "i.issue_key = ?"}
    `).get(isNumeric ? Number(id) : id) as {
      id: number;
      project_id: number;
      issue_key: string;
      title: string;
      description: string | null;
      start_date: string | null;
      due_date: string | null;
      created_at: string;
      updated_at: string | null;
      assignee_name: string | null;
      assignee_color: string | null;
    } | undefined;

    if (!issue) {
      return apiError({ status: 404, detail: "対象の課題が見つかりません" });
    }

    // プロジェクトアクセス権チェック
    if (
      !canUserAccessProject(
        db,
        sessionUser.id,
        Number(issue.project_id),
        sessionUser.role_type,
        sessionUser.is_admin
      )
    ) {
      return apiError({ status: 403, detail: "この課題の変更履歴を閲覧する権限がありません（プロジェクトメンバーではありません）" });
    }

    // 課題変更履歴（過去版）を取得（新しい順）
    const histories = db.prepare(`
      SELECT 
        ih.id,
        ih.issue_id,
        ih.user_id,
        ih.field_name,
        ih.old_value,
        ih.created_at,
        u.name AS user_name,
        u.color AS user_color
      FROM issue_histories ih
      LEFT JOIN users u ON ih.user_id = u.id
      WHERE ih.issue_id = ?
      ORDER BY ih.id DESC
    `).all(issue.id);

    return NextResponse.json({
      issue,
      histories,
    });
  } catch (error) {
    logger.error("課題変更履歴取得エラー", { path: "/api/issues/[id]/history", method: "GET" }, error);
    return apiError({ status: 500, detail: "課題変更履歴の取得に失敗しました" });
  }
}
