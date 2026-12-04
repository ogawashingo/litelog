// 課題のウォッチ登録・解除・メモ更新API
import { NextResponse } from "next/server";
import { getDb, canUserAccessProject } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { MAX_WATCH_NOTE_LENGTH, toggleIssueWatch } from "@/lib/issueWatches";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// 対象課題をIDまたは課題キーで取得し、アクセス権限を検証する共通処理
async function resolveAccessibleIssue(id: string) {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return {
      errorResponse: NextResponse.json(
        { error: "ログインセッションが確認できません" },
        { status: 401 }
      ),
    };
  }

  if (!id || !id.trim()) {
    return {
      errorResponse: NextResponse.json({ error: "無効な課題IDです" }, { status: 400 }),
    };
  }

  const db = getDb();
  const isNumeric = /^\d+$/.test(id);
  const issue = db
    .prepare(
      `SELECT id, project_id, issue_key
       FROM issues
       WHERE ${isNumeric ? "id = ?" : "issue_key = ?"}`
    )
    .get(isNumeric ? Number(id) : id) as
    | { id: number; project_id: number; issue_key: string }
    | undefined;

  if (!issue) {
    return {
      errorResponse: NextResponse.json({ error: "対象の課題が見つかりません" }, { status: 404 }),
    };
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
    return {
      errorResponse: NextResponse.json(
        { error: "この課題をウォッチする権限がありません（プロジェクトメンバーではありません）" },
        { status: 403 }
      ),
    };
  }

  return { db, sessionUser, issue };
}

// ウォッチ登録・解除・メモ更新（POST / PATCH 共通）
async function handleWatchUpdate(request: Request, { params }: RouteParams) {
  try {
    const { id } = await params;
    const resolved = await resolveAccessibleIssue(id);
    if ("errorResponse" in resolved && resolved.errorResponse) {
      return resolved.errorResponse;
    }

    const { db, sessionUser, issue } = resolved;

    let requestedWatched: boolean | undefined;
    let requestedNote: string | undefined;

    try {
      const text = await request.text();
      if (text.trim()) {
        const body = JSON.parse(text) as { is_watched?: unknown; note?: unknown };
        if (body.is_watched !== undefined) {
          requestedWatched = Boolean(body.is_watched);
        }
        if (body.note !== undefined) {
          const rawNote = String(body.note);
          if (rawNote.length > MAX_WATCH_NOTE_LENGTH) {
            return NextResponse.json(
              { error: `ウォッチメモは${MAX_WATCH_NOTE_LENGTH}文字以内で入力してください` },
              { status: 400 }
            );
          }
          requestedNote = rawNote;
        }
      }
    } catch {
      return NextResponse.json({ error: "リクエスト形式が不正です" }, { status: 400 });
    }

    const state = toggleIssueWatch(db, issue.id, sessionUser.id, {
      isWatched: requestedWatched,
      note: requestedNote,
    });

    return NextResponse.json({
      issue_id: issue.id,
      issue_key: issue.issue_key,
      ...state,
    });
  } catch (error) {
    console.error("課題ウォッチ更新エラー:", error);
    return NextResponse.json(
      { error: "課題のウォッチ設定の更新に失敗しました" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request, context: RouteParams) {
  return handleWatchUpdate(request, context);
}

export async function PATCH(request: Request, context: RouteParams) {
  return handleWatchUpdate(request, context);
}

// ウォッチ解除（DELETE）
export async function DELETE(_request: Request, { params }: RouteParams) {
  try {
    const { id } = await params;
    const resolved = await resolveAccessibleIssue(id);
    if ("errorResponse" in resolved && resolved.errorResponse) {
      return resolved.errorResponse;
    }

    const { db, sessionUser, issue } = resolved;
    const state = toggleIssueWatch(db, issue.id, sessionUser.id, { isWatched: false });

    return NextResponse.json({
      issue_id: issue.id,
      issue_key: issue.issue_key,
      ...state,
    });
  } catch (error) {
    console.error("課題ウォッチ解除エラー:", error);
    return NextResponse.json(
      { error: "課題のウォッチ解除に失敗しました" },
      { status: 500 }
    );
  }
}
