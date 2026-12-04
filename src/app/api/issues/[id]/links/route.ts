// 関連課題リンク取得・追加・解除API（プロジェクト横断・双方向関連付け）
import { NextResponse } from "next/server";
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
      return NextResponse.json({ error: "ログインセッションが確認できません" }, { status: 401 });
    }

    const { id } = await params;
    const db = getDb();
    const issue = getIssueWithProjectByIdOrKey(db, id);

    if (!issue) {
      return NextResponse.json({ error: "課題が見つかりません" }, { status: 404 });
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
      return NextResponse.json(
        { error: "この課題を閲覧する権限がありません（プロジェクトメンバーではありません）" },
        { status: 403 }
      );
    }

    const relatedIssues = getRelatedIssuesForUser(db, issue.id, sessionUser);
    return NextResponse.json({ relatedIssues });
  } catch (error) {
    console.error("関連課題取得エラー:", error);
    return NextResponse.json({ error: "関連課題の取得に失敗しました" }, { status: 500 });
  }
}

// 関連課題の追加（操作元・関連先の両プロジェクトにアクセス権があるユーザーのみ許可）
export async function POST(request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ error: "ログインセッションが確認できません" }, { status: 401 });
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
      return NextResponse.json(
        { error: "関連付ける課題を指定してください" },
        { status: 400 }
      );
    }

    const db = getDb();
    const result = createIssueLink(db, {
      issueIdOrKey: id,
      targetIdOrKey,
      actor: sessionUser,
      linkType: "related",
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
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
    console.error("関連課題追加エラー:", error);
    return NextResponse.json({ error: "関連課題の追加に失敗しました" }, { status: 500 });
  }
}

// 関連課題の解除（操作元・関連先の両プロジェクトにアクセス権があるユーザーのみ許可）
export async function DELETE(request: Request, { params }: RouteParams) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ error: "ログインセッションが確認できません" }, { status: 401 });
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
      return NextResponse.json(
        { error: "解除する関連課題を指定してください" },
        { status: 400 }
      );
    }

    const db = getDb();
    const result = deleteIssueLink(db, {
      issueIdOrKey: id,
      targetIdOrKey,
      actor: sessionUser,
      linkType: "related",
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    const issue = getIssueWithProjectByIdOrKey(db, id);
    const relatedIssues = issue
      ? getRelatedIssuesForUser(db, issue.id, sessionUser)
      : [];

    return NextResponse.json({ relatedIssues });
  } catch (error) {
    console.error("関連課題解除エラー:", error);
    return NextResponse.json({ error: "関連課題の解除に失敗しました" }, { status: 500 });
  }
}
