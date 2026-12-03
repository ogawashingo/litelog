// 課題複製API（POST /api/issues/[id]/duplicate、数値ID・課題キー両対応）
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { duplicateIssue } from "@/lib/issueDuplicate";
import { logger } from "@/lib/logger";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// 指定された課題を複製（同一プロジェクト・別プロジェクト・子課題・添付ファイル複製対応）
export async function POST(request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json(
        { error: "ログインセッションが確認できません" },
        { status: 401 }
      );
    }

    const { id } = await params;
    if (!id || !id.trim()) {
      return NextResponse.json({ error: "無効な課題IDです" }, { status: 400 });
    }

    // リクエストボディ解析（空ボディもデフォルトオプションとして許容）
    let body: Record<string, unknown> = {};
    try {
      const rawText = await request.text();
      if (rawText.trim()) {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>;
        } else {
          return NextResponse.json(
            { error: "リクエスト形式が不正です" },
            { status: 400 }
          );
        }
      }
    } catch {
      return NextResponse.json(
        { error: "リクエスト形式が不正です" },
        { status: 400 }
      );
    }

    const db = getDb();
    const result = duplicateIssue(db, {
      sourceIdOrKey: id,
      actor: {
        id: sessionUser.id,
        role_type: sessionUser.role_type,
        is_admin: sessionUser.is_admin,
      },
      title: typeof body.title === "string" ? body.title : undefined,
      targetProjectId:
        body.targetProjectId !== undefined && body.targetProjectId !== null
          ? Number(body.targetProjectId)
          : undefined,
      includeAssignee:
        body.includeAssignee !== undefined ? Boolean(body.includeAssignee) : true,
      includeDates:
        body.includeDates !== undefined ? Boolean(body.includeDates) : false,
      includeParent:
        body.includeParent !== undefined ? Boolean(body.includeParent) : true,
      includeChildren:
        body.includeChildren !== undefined ? Boolean(body.includeChildren) : false,
      includeAttachments:
        body.includeAttachments !== undefined ? Boolean(body.includeAttachments) : false,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json(
      {
        issue: result.issue,
        duplicatedChildrenCount: result.duplicatedChildrenCount,
        duplicatedAttachmentsCount: result.duplicatedAttachmentsCount,
      },
      { status: 201 }
    );
  } catch (error) {
    logger.error("課題複製エラー", { path: "/api/issues/[id]/duplicate", method: "POST" }, error);
    return NextResponse.json(
      { error: "課題の複製に失敗しました" },
      { status: 500 }
    );
  }
}
