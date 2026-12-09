// 関連課題リンク取得・追加・解除API（プロジェクト横断・双方向関連付け）
import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getDb, canUserAccessProject } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getIssueWithProjectByIdOrKey } from "@/lib/issueDetailQueries";
import {
  createIssueLink,
  deleteIssueLink,
  getRelatedIssuesForUser,
} from "@/lib/issueLinks";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// 関連課題一覧の取得（要ログインセッション・閲覧権限のあるプロジェクトの課題のみ返却）
export async function GET(_request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }

    const { id } = await params;
    const db = getDb();
    const issue = getIssueWithProjectByIdOrKey(db, id);

    if (!issue) {
      return apiError({ status: 404, detail: "課題が見つかりません" });
    }

    if (
      !canUserAccessProject(
        db,
        sessionUser.id,
        Number(issue.project_id),
        sessionUser.role_type,
        sessionUser.is_admin
      )
    ) {
      return apiError({ status: 403, detail: "この課題を閲覧する権限がありません（プロジェクトメンバーではありません）" });
    }

    const relatedIssues = getRelatedIssuesForUser(db, issue.id, sessionUser);
    return NextResponse.json({ relatedIssues });
  } catch (error) {
    logger.error("関連課題取得エラー", { path: "/api/issues/[id]/links", method: "GET" }, error);
    return apiError({ status: 500, detail: "関連課題の取得に失敗しました" });
  }
}

// 関連課題の追加（操作元・関連先の両プロジェクトにアクセス権があるユーザーのみ許可）
export async function POST(request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }

    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as {
      targetIssueId?: number | string;
      targetIssueKey?: string;
    };

    const targetIdOrKey =
      body.targetIssueId !== undefined && body.targetIssueId !== null && String(body.targetIssueId).trim() !== ""
        ? String(body.targetIssueId).trim()
        : typeof body.targetIssueKey === "string"
        ? body.targetIssueKey.trim()
        : "";

    if (!targetIdOrKey) {
      return apiError({ status: 400, detail: "関連付ける課題を指定してください" });
    }

    const db = getDb();
    const result = createIssueLink(db, {
      issueIdOrKey: id,
      targetIdOrKey,
      actor: sessionUser,
      linkType: "related",
    });

    if (!result.ok) {
      return apiError({ status: result.status, detail: result.error || "関連課題の操作に失敗しました" });
    }

    const issue = getIssueWithProjectByIdOrKey(db, id);
    const relatedIssues = issue
      ? getRelatedIssuesForUser(db, issue.id, sessionUser)
      : [];

    return NextResponse.json(
      {
        targetIssueKey: result.targetIssueKey,
        relatedIssues,
      },
      { status: 201 }
    );
  } catch (error) {
    logger.error("関連課題追加エラー", { path: "/api/issues/[id]/links", method: "POST" }, error);
    return apiError({ status: 500, detail: "関連課題の追加に失敗しました" });
  }
}

// 関連課題の解除（操作元・関連先の両プロジェクトにアクセス権があるユーザーのみ許可）
export async function DELETE(request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }

    const { id } = await params;
    const { searchParams } = new URL(request.url);
    let targetIdOrKey =
      searchParams.get("targetIssueId") || searchParams.get("targetIssueKey") || "";

    if (!targetIdOrKey) {
      const body = (await request.json().catch(() => ({}))) as {
        targetIssueId?: number | string;
        targetIssueKey?: string;
      };
      targetIdOrKey =
        body.targetIssueId !== undefined && body.targetIssueId !== null
          ? String(body.targetIssueId).trim()
          : typeof body.targetIssueKey === "string"
          ? body.targetIssueKey.trim()
          : "";
    }

    if (!targetIdOrKey) {
      return apiError({ status: 400, detail: "解除する関連課題を指定してください" });
    }

    const db = getDb();
    const result = deleteIssueLink(db, {
      issueIdOrKey: id,
      targetIdOrKey,
      actor: sessionUser,
      linkType: "related",
    });

    if (!result.ok) {
      return apiError({ status: result.status, detail: result.error || "関連課題の操作に失敗しました" });
    }

    const issue = getIssueWithProjectByIdOrKey(db, id);
    const relatedIssues = issue
      ? getRelatedIssuesForUser(db, issue.id, sessionUser)
      : [];

    return NextResponse.json({ relatedIssues });
  } catch (error) {
    logger.error("関連課題解除エラー", { path: "/api/issues/[id]/links", method: "DELETE" }, error);
    return apiError({ status: 500, detail: "関連課題の解除に失敗しました" });
  }
}
