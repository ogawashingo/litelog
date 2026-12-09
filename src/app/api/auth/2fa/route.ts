// src/app/api/auth/2fa/route.ts
// 2要素認証（TOTP）ログイン検証・セットアップ・有効化・無効化API
import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiResponse";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  createSessionToken,
  getSessionCookieOptions,
  getSessionUser,
  verifyPassword,
  verifySameOriginRequest,
  verifyTemp2faToken,
} from "@/lib/auth";
import {
  generateTotpSecret,
  getTotpUri,
  isValidTotpSecret,
  verifyTotpCodeWithStep,
} from "@/lib/totp";
import { generateQrCodeSvg } from "@/lib/qrcode";
import { createRequestLogger, logger } from "@/lib/logger";
import {
  checkRateLimit,
  formatRetryAfterJa,
  getClientIp,
  recordAuthFailure,
  resetAuthRateLimit,
} from "@/lib/rateLimit";

/**
 * ログイン時の2FA検証（ID・パスワード照合後に発行された一時トークンと6桁コードの照合）
 */
export async function POST(request: Request) {
  const reqLog = createRequestLogger(request);
  try {
    if (!verifySameOriginRequest(request)) {
      return apiError({ status: 403, detail: "不正なオリジンからのリクエストです" });
    }
    const db = getDb();
    const body = await request.json();
    const { tempToken, code } = body;

    if (!tempToken || !code) {
      return apiError({ status: 400, detail: "認証トークンと2要素認証コード（6桁）を入力してください" });
    }

    const userId = verifyTemp2faToken(tempToken);
    if (!userId) {
      return apiError({ status: 401, detail: "認証セッションの有効期限が切れました。再度ログインしてください" });
    }

    const userRow = db.prepare(`
      SELECT id, login_id, name, role, is_admin, role_type, color, week_start, show_holidays, totp_secret, totp_enabled, totp_last_used_step, created_at
      FROM users
      WHERE id = ?
    `).get(userId) as {
      id: number;
      login_id: string;
      name: string;
      role: string;
      is_admin: number;
      role_type?: string;
      color: string;
      week_start: string;
      show_holidays: number;
      totp_secret: string | null;
      totp_enabled: number;
      totp_last_used_step: number | null;
      created_at: string;
    } | undefined;

    if (!userRow || userRow.totp_enabled !== 1 || !userRow.totp_secret) {
      return apiError({ status: 400, detail: "2要素認証の設定が見つかりません" });
    }

    const clientIp = getClientIp(request);

    // 2FAコードの総当たり防止レート制限チェック
    const limitStatus = checkRateLimit(db, {
      scope: "2fa",
      identifier: userRow.login_id,
      ipAddress: clientIp,
    });
    if (!limitStatus.allowed) {
      return NextResponse.json(
        {
          error: `2要素認証の失敗回数が上限に達したため一時ロック中です。${formatRetryAfterJa(limitStatus.retryAfterSec)}後に再試行するか、管理者へロック解除をご依頼ください`,
          retryAfterSec: limitStatus.retryAfterSec,
          lockedUntil: limitStatus.lockedUntil,
        },
        { status: 429, headers: { "Retry-After": String(limitStatus.retryAfterSec) } }
      );
    }

    // TOTPコードの検証（前後30秒の時刻ズレ許容 ＆ 同一タイムステップのリプレイ再利用防止）
    const verifyResult = verifyTotpCodeWithStep(
      String(code),
      userRow.totp_secret,
      1,
      Date.now(),
      30,
      userRow.totp_last_used_step
    );
    if (!verifyResult.valid) {
      const nextLimit = recordAuthFailure(db, {
        scope: "2fa",
        identifier: userRow.login_id,
        ipAddress: clientIp,
      });
      if (!nextLimit.allowed) {
        return NextResponse.json(
          {
            error: `2要素認証コードの失敗が規定回数に達したため一時ロックしました。${formatRetryAfterJa(nextLimit.retryAfterSec)}後に再試行するか、管理者へロック解除をご依頼ください`,
            retryAfterSec: nextLimit.retryAfterSec,
          },
          { status: 429, headers: { "Retry-After": String(nextLimit.retryAfterSec) } }
        );
      }
      if (verifyResult.replayed) {
        return apiError({ status: 401, detail: "この2要素認証コードは既に使用されています。認証アプリに次のコードが表示されるまでお待ちください" });
      }
      return apiError({ status: 401, detail: "2要素認証コードが正しくありません。スマホの認証アプリをご確認ください" });
    }

    // 使用済みタイムステップを記録（同一コードのリプレイ攻撃および一時トークンの再利用を防止）
    if (verifyResult.matchedStep !== null) {
      db.prepare("UPDATE users SET totp_last_used_step = ? WHERE id = ?").run(
        verifyResult.matchedStep,
        userRow.id
      );
    }

    // 2FA検証成功：該当ユーザーの失敗カウントをリセット
    resetAuthRateLimit(db, {
      scope: "2fa",
      identifier: userRow.login_id,
      ipAddress: clientIp,
    });

    const user = {
      id: userRow.id,
      login_id: userRow.login_id,
      name: userRow.name,
      role: userRow.role,
      is_admin: userRow.is_admin,
      role_type: userRow.role_type || (userRow.is_admin === 1 ? "admin" : "member"),
      color: userRow.color,
      week_start: userRow.week_start || "monday",
      show_holidays: userRow.show_holidays !== 0,
      totp_enabled: 1,
      created_at: userRow.created_at,
    };

    // 正式な署名付きセッショントークンを発行してログイン完了！
    const sessionToken = createSessionToken(user.id);
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, sessionToken, getSessionCookieOptions());

    reqLog.info("2FAログイン検証成功", {
      event: "auth.2fa_login_success",
      userId: user.id,
    });
    return NextResponse.json({ authenticated: true, user });
  } catch (error) {
    reqLog.error("2FA検証エラー", { event: "auth.2fa_login_error" }, error);
    return apiError({ status: 500, detail: "2要素認証の検証に失敗しました", request });
  }
}

/**
 * ログイン中ユーザーの2FAセットアップ情報取得（新しいシークレットキーとQRコードSVGを生成）
 */
export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが必要です" });
    }

    const secret = generateTotpSecret();
    const uri = getTotpUri(secret, sessionUser.login_id, "litelog");
    const qrSvg = await generateQrCodeSvg(uri);

    return NextResponse.json({
      secret,
      uri,
      qrSvg,
      accountName: sessionUser.login_id,
      issuer: "litelog",
    });
  } catch (error) {
    logger.error("2FAセットアップ情報生成エラー", { path: "/api/auth/2fa", method: "GET" }, error);
    return apiError({ status: 500, detail: "2FA設定情報の生成に失敗しました" });
  }
}

/**
 * 2FAの有効化（QRコード読み取り後のテストコード検証に成功したらDBへ保存して有効化）
 */
export async function PUT(request: Request) {
  const reqLog = createRequestLogger(request);
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが必要です" });
    }

    const body = await request.json();
    const { secret, code, password } = body;

    if (!secret || !code) {
      return apiError({ status: 400, detail: "シークレットと6桁コードが必要です" });
    }

    const cleanSecret = String(secret).trim();
    if (!isValidTotpSecret(cleanSecret)) {
      return apiError({ status: 400, detail: "無効な2要素認証シークレット形式です。QRコードを再生成してください" });
    }

    const db = getDb();
    const clientIp = getClientIp(request);

    // パスワード照合および2FAコード試行のレート制限チェック
    const pwLimitStatus = checkRateLimit(db, {
      scope: "login",
      identifier: sessionUser.login_id,
      ipAddress: clientIp,
    });
    if (!pwLimitStatus.allowed) {
      return NextResponse.json(
        {
          error: `パスワード照合の失敗回数が上限に達したため一時ロック中です。${formatRetryAfterJa(pwLimitStatus.retryAfterSec)}後に再試行するか、管理者へロック解除をご依頼ください`,
          retryAfterSec: pwLimitStatus.retryAfterSec,
        },
        { status: 429, headers: { "Retry-After": String(pwLimitStatus.retryAfterSec) } }
      );
    }

    const totpLimitStatus = checkRateLimit(db, {
      scope: "2fa",
      identifier: sessionUser.login_id,
      ipAddress: clientIp,
    });
    if (!totpLimitStatus.allowed) {
      return NextResponse.json(
        {
          error: `2要素認証の失敗回数が上限に達したため一時ロック中です。${formatRetryAfterJa(totpLimitStatus.retryAfterSec)}後に再試行するか、管理者へロック解除をご依頼ください`,
          retryAfterSec: totpLimitStatus.retryAfterSec,
        },
        { status: 429, headers: { "Retry-After": String(totpLimitStatus.retryAfterSec) } }
      );
    }

    const currentUserRow = db
      .prepare("SELECT password, COALESCE(totp_enabled, 0) AS totp_enabled FROM users WHERE id = ?")
      .get(sessionUser.id) as { password: string; totp_enabled: number } | undefined;

    if (!currentUserRow) {
      return apiError({ status: 404, detail: "ユーザーが見つかりません" });
    }

    // 離席中端末での無断2FA設定（ロックアウト攻撃）および既存2FA無断上書きを防ぐため、現在のパスワード照合を必須化
    if (!password) {
      return apiError({ status: 400, detail: currentUserRow.totp_enabled === 1
              ? "既に2要素認証が有効です。再設定する場合は現在のパスワードを入力してください"
              : "2要素認証を有効化するには現在のパスワードを入力してください" });
    }
    if (!verifyPassword(String(password), currentUserRow.password)) {
      const nextPwLimit = recordAuthFailure(db, {
        scope: "login",
        identifier: sessionUser.login_id,
        ipAddress: clientIp,
      });
      if (!nextPwLimit.allowed) {
        return NextResponse.json(
          {
            error: `パスワード照合の失敗が規定回数に達したため一時ロックしました。${formatRetryAfterJa(nextPwLimit.retryAfterSec)}後に再試行してください`,
            retryAfterSec: nextPwLimit.retryAfterSec,
          },
          { status: 429, headers: { "Retry-After": String(nextPwLimit.retryAfterSec) } }
        );
      }
      return apiError({ status: 401, detail: "現在のパスワードが正しくありません" });
    }

    const verifyResult = verifyTotpCodeWithStep(String(code), cleanSecret, 1);
    if (!verifyResult.valid) {
      const nextTotpLimit = recordAuthFailure(db, {
        scope: "2fa",
        identifier: sessionUser.login_id,
        ipAddress: clientIp,
      });
      if (!nextTotpLimit.allowed) {
        return NextResponse.json(
          {
            error: `2要素認証コードの失敗が規定回数に達したため一時ロックしました。${formatRetryAfterJa(nextTotpLimit.retryAfterSec)}後に再試行してください`,
            retryAfterSec: nextTotpLimit.retryAfterSec,
          },
          { status: 429, headers: { "Retry-After": String(nextTotpLimit.retryAfterSec) } }
        );
      }
      return apiError({ status: 400, detail: "認証コードが一致しません。スマホアプリに表示されている最新の6桁を入力してください" });
    }

    resetAuthRateLimit(db, {
      scope: "login",
      identifier: sessionUser.login_id,
      ipAddress: clientIp,
    });
    resetAuthRateLimit(db, {
      scope: "2fa",
      identifier: sessionUser.login_id,
      ipAddress: clientIp,
    });

    db.prepare(`
      UPDATE users
      SET totp_secret = ?, totp_enabled = 1, totp_last_used_step = ?
      WHERE id = ?
    `).run(cleanSecret, verifyResult.matchedStep, sessionUser.id);

    // 2FA状態の変更により旧セッショントークンは失効するため、操作者本人のCookieを再発行
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, createSessionToken(sessionUser.id), getSessionCookieOptions());

    reqLog.info("2要素認証を有効化しました", {
      event: "auth.2fa_enabled",
      userId: sessionUser.id,
      clientIp,
    });
    return NextResponse.json({ success: true, message: "2要素認証を有効化しました" });
  } catch (error) {
    reqLog.error("2FA有効化エラー", { event: "auth.2fa_enable_error" }, error);
    return apiError({ status: 500, detail: "2要素認証の有効化に失敗しました", request });
  }
}

/**
 * 2FAの無効化（パスワード再確認の上で解除）
 */
export async function DELETE(request: Request) {
  const reqLog = createRequestLogger(request);
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return apiError({ status: 401, detail: "ログインセッションが必要です" });
    }

    const body = await request.json();
    const { password } = body;

    const db = getDb();
    const clientIp = getClientIp(request);
    const limitStatus = checkRateLimit(db, {
      scope: "login",
      identifier: sessionUser.login_id,
      ipAddress: clientIp,
    });
    if (!limitStatus.allowed) {
      return NextResponse.json(
        {
          error: `パスワード照合の失敗回数が上限に達したため一時ロック中です。${formatRetryAfterJa(limitStatus.retryAfterSec)}後に再試行するか、管理者へロック解除をご依頼ください`,
          retryAfterSec: limitStatus.retryAfterSec,
        },
        { status: 429, headers: { "Retry-After": String(limitStatus.retryAfterSec) } }
      );
    }

    const userRow = db.prepare("SELECT password FROM users WHERE id = ?").get(sessionUser.id) as { password: string } | undefined;
    if (!userRow || !verifyPassword(String(password), userRow.password)) {
      const nextLimit = recordAuthFailure(db, {
        scope: "login",
        identifier: sessionUser.login_id,
        ipAddress: clientIp,
      });
      if (!nextLimit.allowed) {
        return NextResponse.json(
          {
            error: `パスワード照合の失敗が規定回数に達したため一時ロックしました。${formatRetryAfterJa(nextLimit.retryAfterSec)}後に再試行してください`,
            retryAfterSec: nextLimit.retryAfterSec,
          },
          { status: 429, headers: { "Retry-After": String(nextLimit.retryAfterSec) } }
        );
      }
      return apiError({ status: 401, detail: "パスワードが正しくありません" });
    }

    resetAuthRateLimit(db, {
      scope: "login",
      identifier: sessionUser.login_id,
      ipAddress: clientIp,
    });

    db.prepare(`
      UPDATE users
      SET totp_secret = NULL, totp_enabled = 0, totp_last_used_step = NULL
      WHERE id = ?
    `).run(sessionUser.id);

    // 2FA解除後の認証状態で操作者本人のセッションCookieを再発行
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, createSessionToken(sessionUser.id), getSessionCookieOptions());

    reqLog.info("2要素認証を無効化しました", {
      event: "auth.2fa_disabled",
      userId: sessionUser.id,
      clientIp,
    });
    return NextResponse.json({ success: true, message: "2要素認証を解除しました" });
  } catch (error) {
    reqLog.error("2FA無効化エラー", { event: "auth.2fa_disable_error" }, error);
    return apiError({ status: 500, detail: "2要素認証の解除に失敗しました", request });
  }
}
