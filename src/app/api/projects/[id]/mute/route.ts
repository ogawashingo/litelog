// プロジェクトの個人別視界ミュート設定API（ログインユーザーごとに「すべての課題」等からの除外を切り替え）
import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// 視界ミュート状態の更新（is_muted の明示指定、または省略時はトグル）
async function handleMuteUpdate(request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません", request });
    }

    const { id } = await params;
    const projectId = Number(id);
    if (!projectId || isNaN(projectId)) {
      return apiError({ status: 400, detail: "無効なプロジェクトIDです", request });
    }

    const db = getDb();

    // 対象プロジェクトの存在確認
    const project = db
      .prepare("SELECT id, key, name FROM projects WHERE id = ?")
      .get(projectId) as { id: number; key: string; name: string } | undefined;

    if (!project) {
      return apiError({ status: 404, detail: "対象のプロジェクトが見つかりません", request });
    }

    // ログインユーザーが対象プロジェクトに参加しているか確認
    const membership = db
      .prepare(
        "SELECT COALESCE(is_muted, 0) AS is_muted FROM project_members WHERE project_id = ? AND user_id = ?"
      )
      .get(projectId, sessionUser.id) as { is_muted: number } | undefined;

    if (!membership) {
      return apiError({
        status: 403,
        detail: "参加していないプロジェクトはミュート設定できません",
        request,
      });
    }

    // リクエストボディの解析（ボディ空でもトグル動作できるように許容）
    let requestedMuted: boolean | undefined;
    try {
      const text = await request.text();
      if (text.trim()) {
        const body = JSON.parse(text);
        if (body.is_muted !== undefined) {
          requestedMuted = Boolean(body.is_muted);
        }
      }
    } catch {
      return apiError({ status: 400, detail: "リクエスト形式が不正です", request });
    }

    const nextMuted =
      requestedMuted !== undefined ? (requestedMuted ? 1 : 0) : membership.is_muted ? 0 : 1;

    db.prepare(
      "UPDATE project_members SET is_muted = ? WHERE project_id = ? AND user_id = ?"
    ).run(nextMuted, projectId, sessionUser.id);

    const updated = db
      .prepare(
        "SELECT COALESCE(is_muted, 0) AS is_muted FROM project_members WHERE project_id = ? AND user_id = ?"
      )
      .get(projectId, sessionUser.id) as { is_muted: number };

    return NextResponse.json({
      project_id: projectId,
      is_muted: updated.is_muted,
    });
  } catch (error) {
    logger.error("プロジェクト視界ミュート更新エラー", { path: "/api/projects/[id]/mute" }, error);
    return apiError({ status: 500, detail: "視界ミュート設定の更新に失敗しました", request });
  }
}

export async function POST(request: Request, context: RouteParams) {
  return handleMuteUpdate(request, context);
}

export async function PATCH(request: Request, context: RouteParams) {
  return handleMuteUpdate(request, context);
}
