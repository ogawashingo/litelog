// 管理者専用：ログイン・2FA試行レート制限（ロック状態）の取得および手動解除API
import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { createRequestLogger, logger } from "@/lib/logger";
import {
  RATE_LIMIT_POLICIES,
  listRateLimitStatuses,
  unlockAllRateLimits,
  unlockRateLimitById,
} from "@/lib/rateLimit";

// 現在のロック中・失敗試行一覧の取得（Admin限定）
export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }
    if (sessionUser.is_admin !== 1) {
      return apiError({ status: 403, detail: "ログインロック状況の確認はシステム管理者（Admin）のみ実行できます" });
    }

    const db = getDb();
    const items = listRateLimitStatuses(db);
    const lockedCount = items.filter((item) => item.is_locked).length;

    return NextResponse.json({
      items,
      lockedCount,
      policies: RATE_LIMIT_POLICIES,
    });
  } catch (error) {
    logger.error("レート制限一覧取得エラー", { path: "/api/admin/rate-limits", method: "GET" }, error);
    return apiError({ status: 500, detail: "ログインロック状況の取得に失敗しました" });
  }
}

// ロックの手動解除（Admin限定：?id=X で個別解除、?all=true で一括解除）
export async function DELETE(request: Request) {
  const reqLog = createRequestLogger(request);
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが確認できません" });
    }
    if (sessionUser.is_admin !== 1) {
      return apiError({ status: 403, detail: "ログインロックの解除はシステム管理者（Admin）のみ実行できます" });
    }

    const db = getDb();
    const { searchParams } = new URL(request.url);
    const all = searchParams.get("all") === "true";
    const idParam = searchParams.get("id");

    if (all) {
      const clearedCount = unlockAllRateLimits(db);
      reqLog.info("管理者が全ログインレート制限を一括解除しました", {
        event: "admin.rate_limits_cleared_all",
        userId: sessionUser.id,
        clearedCount,
      });
      return NextResponse.json({
        success: true,
        clearedCount,
        message: `すべてのログイン制限（${clearedCount}件）を解除しました`,
      });
    }

    const targetId = Number(idParam);
    if (!targetId || isNaN(targetId)) {
      return apiError({ status: 400, detail: "解除対象のIDを指定してください" });
    }

    const removed = unlockRateLimitById(db, targetId);
    if (!removed) {
      return apiError({ status: 404, detail: "対象のロック情報が見つかりません" });
    }

    reqLog.info("管理者がログインレート制限を個別解除しました", {
      event: "admin.rate_limit_cleared",
      userId: sessionUser.id,
      targetId,
    });
    return NextResponse.json({
      success: true,
      message: "ログイン制限を解除しました",
    });
  } catch (error) {
    reqLog.error("レート制限解除エラー", {}, error);
    return apiError({ status: 500, detail: "ログイン制限の解除に失敗しました", request });
  }
}
