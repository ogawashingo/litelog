// ログインユーザーのウォッチ一覧取得・既読管理API
import { NextResponse } from "next/server";
import { getDb, getUserAccessibleProjectIds } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getWatchedIssuesForUser, markWatchesAsRead } from "@/lib/issueWatches";

// ウォッチ一覧の取得
export async function GET(request: Request) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json(
        { error: "ログインセッションが確認できません" },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const unreadOnly = searchParams.get("unread") === "true";
    const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit")) || 50));

    const db = getDb();
    const accessibleIds = getUserAccessibleProjectIds(
      db,
      sessionUser.id,
      sessionUser.role_type,
      sessionUser.is_admin
    );

    const result = getWatchedIssuesForUser(db, sessionUser.id, accessibleIds, {
      unreadOnly,
      limit,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("ウォッチ一覧取得エラー:", error);
    return NextResponse.json(
      { error: "ウォッチ一覧の取得に失敗しました" },
      { status: 500 }
    );
  }
}

// ウォッチ項目の既読化（単一課題 or 全件）
export async function PATCH(request: Request) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json(
        { error: "ログインセッションが確認できません" },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      issueId?: number | string;
      all?: boolean;
    };

    const db = getDb();

    if (body.all) {
      const updated = markWatchesAsRead(db, sessionUser.id, { all: true });
      return NextResponse.json({ success: true, updated });
    }

    if (body.issueId) {
      const updated = markWatchesAsRead(db, sessionUser.id, {
        issueId: Number(body.issueId),
      });
      return NextResponse.json({ success: true, updated });
    }

    return NextResponse.json(
      { error: "issueId または all を指定してください" },
      { status: 400 }
    );
  } catch (error) {
    console.error("ウォッチ既読化エラー:", error);
    return NextResponse.json(
      { error: "ウォッチ既読状態の更新に失敗しました" },
      { status: 500 }
    );
  }
}
