// 課題コメント編集履歴取得API
import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getDb, canUserAccessProject } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

interface RouteParams {
  params: Promise<{ id: string; commentId: string }>;
}

// 指定したコメントの編集履歴（過去バージョン一覧）を取得
export async function GET(_request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }

    const { id, commentId } = await params;
    const isNumericIssue = /^\d+$/.test(id);
    const commentIdNum = Number(commentId);

    if (!commentIdNum || isNaN(commentIdNum)) {
      return apiError({ status: 400, detail: "不正なコメントIDです" });
    }

    const db = getDb();

    // 課題の存在確認
    const issue = db.prepare(
      `SELECT id, project_id FROM issues WHERE ${isNumericIssue ? "id = ?" : "issue_key = ?"}`
    ).get(isNumericIssue ? Number(id) : id) as { id: number; project_id: number } | undefined;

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
      return apiError({ status: 403, detail: "このコメントの履歴を閲覧する権限がありません（プロジェクトメンバーではありません）" });
    }

    // 対象コメントの取得（現在の最新版）
    const comment = db.prepare(`
      SELECT 
        c.*,
        u.name AS user_name,
        u.color AS user_color
      FROM comments c
      LEFT JOIN users u ON c.user_id = u.id
      WHERE c.id = ? AND c.issue_id = ?
    `).get(commentIdNum, issue.id) as {
      id: number;
      issue_id: number;
      user_id: number | null;
      content: string;
      created_at: string;
      updated_at: string | null;
      user_name: string | null;
      user_color: string | null;
    } | undefined;

    if (!comment) {
      return apiError({ status: 404, detail: "対象のコメントが見つかりません" });
    }

    // 編集履歴（過去版）を取得（新しい順）
    const histories = db.prepare(`
      SELECT 
        ch.id,
        ch.comment_id,
        ch.user_id,
        ch.content,
        ch.created_at,
        u.name AS user_name,
        u.color AS user_color
      FROM comment_histories ch
      LEFT JOIN users u ON ch.user_id = u.id
      WHERE ch.comment_id = ?
      ORDER BY ch.id DESC
    `).all(commentIdNum);

    return NextResponse.json({
      comment,
      histories,
    });
  } catch (error) {
    logger.error("コメント履歴取得エラー", { path: "/api/issues/[id]/comments/[commentId]/history", method: "GET" }, error);
    return apiError({ status: 500, detail: "コメント履歴の取得に失敗しました" });
  }
}
