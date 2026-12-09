// ログインユーザーのウォッチ一覧取得・既読管理API
import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getDb, getUserAccessibleProjectIds } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getWatchedIssuesForUser, markWatchesAsRead } from "@/lib/issueWatches";

// ウォッチ一覧の取得
export async function GET(request: Request) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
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
    logger.error("ウォッチ一覧取得エラー", { path: "/api/watches", method: "GET" }, error);
    return apiError({ status: 500, detail: "ウォッチ一覧の取得に失敗しました" });
  }
}

// ウォッチ項目の既読化（単一課題 or 全件）
export async function PATCH(request: Request) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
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

    return apiError({ status: 400, detail: "issueId または all を指定してください" });
  } catch (error) {
    logger.error("ウォッチ既読化エラー", { path: "/api/watches", method: "PATCH" }, error);
    return apiError({ status: 500, detail: "ウォッチ既読状態の更新に失敗しました" });
  }
}
