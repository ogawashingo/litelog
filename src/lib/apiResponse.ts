// RFC 7807 (Problem Details for HTTP APIs) 準拠のエラーレスポンスおよび統一APIレスポンスユーティリティ
import { NextResponse } from "next/server";
import { getOrCreateRequestId } from "@/lib/logger";

export interface ApiErrorOptions {
  status: number;
  title?: string;
  detail: string;
  code?: string;
  type?: string;
  invalidParams?: Array<{ name: string; reason: string }>;
  request?: Request | null;
  headers?: Record<string, string>;
}

const DEFAULT_TITLES: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  422: "Unprocessable Entity",
  429: "Too Many Requests",
  500: "Internal Server Error",
  503: "Service Unavailable",
};

/**
 * RFC 7807に準拠しつつ、既存フロントエンドとの完全な後方互換性（errorプロパティ）を保ったエラーレスポンスを生成します
 */
export function apiError(options: ApiErrorOptions): NextResponse {
  const {
    status,
    title = DEFAULT_TITLES[status] || "Error",
    detail,
    code,
    type = `https://litelog.local/errors/${code || status}`,
    invalidParams,
    request,
    headers: extraHeaders = {},
  } = options;

  const requestId = getOrCreateRequestId(request);
  const path = request ? new URL(request.url).pathname : undefined;

  const body = {
    // 既存コードとの後方互換性（data.error で参照されるため）
    error: detail,
    // RFC 7807 準拠フィールド
    type,
    title,
    status,
    detail,
    instance: path,
    code,
    invalidParams,
    requestId,
    timestamp: new Date().toISOString(),
  };

  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/problem+json; charset=utf-8");
  headers.set("X-Request-Id", requestId);

  return NextResponse.json(body, {
    status,
    headers,
  });
}

/**
 * 統一された成功レスポンスを生成します（X-Request-Id ヘッダー付き）
 */
export function apiSuccess<T>(data: T, init?: ResponseInit, request?: Request | null): NextResponse<T> {
  const requestId = getOrCreateRequestId(request);
  const headers = new Headers(init?.headers);
  headers.set("X-Request-Id", requestId);

  return NextResponse.json(data, {
    ...init,
    headers,
  });
}

// よく使われるHTTPエラーレスポンスのショートハンドヘルパー群
export function apiUnauthorized(
  detail: string = "ログインセッションが確認できません",
  request?: Request | null
): NextResponse {
  return apiError({ status: 401, detail, code: "UNAUTHORIZED", request });
}

export function apiForbidden(
  detail: string = "この操作を実行する権限がありません",
  request?: Request | null
): NextResponse {
  return apiError({ status: 403, detail, code: "FORBIDDEN", request });
}

export function apiBadRequest(
  detail: string,
  request?: Request | null,
  code: string = "BAD_REQUEST"
): NextResponse {
  return apiError({ status: 400, detail, code, request });
}

export function apiNotFound(
  detail: string = "対象のリソースが見つかりません",
  request?: Request | null
): NextResponse {
  return apiError({ status: 404, detail, code: "NOT_FOUND", request });
}

export function apiInternalError(
  detail: string = "サーバー内部エラーが発生しました",
  request?: Request | null
): NextResponse {
  return apiError({ status: 500, detail, code: "INTERNAL_ERROR", request });
}
