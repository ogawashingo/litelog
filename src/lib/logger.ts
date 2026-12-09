// pino ベースの構造化ロガーおよびリクエストトレーサビリティユーティリティ
import crypto from "node:crypto";
import pino, { type DestinationStream, type Logger as PinoLogger, type LoggerOptions } from "pino";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogContext {
  requestId?: string;
  userId?: number | string;
  path?: string;
  method?: string;
  durationMs?: number;
  statusCode?: number;
  event?: string;
  [key: string]: unknown;
}

const VALID_LOG_LEVELS = new Set(["fatal", "error", "warn", "info", "debug", "trace", "silent"]);

// 機密情報の自動マスク対象パス（トップレベルおよび1階層ネストをカバー）
export const REDACT_PATHS: string[] = [
  "password",
  "newPassword",
  "currentPassword",
  "passwordHash",
  "token",
  "sessionToken",
  "tempToken",
  "inviteToken",
  "accessToken",
  "refreshToken",
  "secret",
  "totpSecret",
  "totp_secret",
  "recoveryCode",
  "recoveryCodes",
  "cookie",
  "authorization",
  "*.password",
  "*.newPassword",
  "*.currentPassword",
  "*.passwordHash",
  "*.token",
  "*.sessionToken",
  "*.tempToken",
  "*.inviteToken",
  "*.accessToken",
  "*.refreshToken",
  "*.secret",
  "*.totpSecret",
  "*.totp_secret",
  "*.recoveryCode",
  "*.recoveryCodes",
  "*.cookie",
  "*.authorization",
  "headers.cookie",
  "headers.authorization",
];

// 同一リクエスト内で生成した requestId を共有するためのキャッシュ（GC対象のためメモリリークなし）
const requestIdCache = new WeakMap<Request, string>();

/**
 * 環境変数から有効なログレベルを解決します
 */
export function resolveLogLevel(
  envLevel: string | undefined = process.env.LOG_LEVEL,
  nodeEnv: string | undefined = process.env.NODE_ENV
): string {
  const normalized = envLevel?.trim().toLowerCase();
  if (normalized && VALID_LOG_LEVELS.has(normalized)) {
    return normalized;
  }
  return nodeEnv === "production" ? "info" : "debug";
}

/**
 * リクエストヘッダーから RequestId を抽出、または新規生成します。
 * 同一 Request インスタンスに対しては同じ ID を返し、ログとレスポンスヘッダーの整合性を保ちます。
 */
export function getOrCreateRequestId(request?: Request | null): string {
  if (!request) {
    return crypto.randomUUID();
  }

  const cached = requestIdCache.get(request);
  if (cached) {
    return cached;
  }

  const existing =
    request.headers.get("x-request-id") ||
    request.headers.get("x-correlation-id") ||
    request.headers.get("traceparent");

  const resolved = existing && existing.trim() ? existing.trim().slice(0, 128) : crypto.randomUUID();
  requestIdCache.set(request, resolved);
  return resolved;
}

/**
 * Request オブジェクトからログ用の基本コンテキストを抽出します
 */
export function extractRequestContext(request?: Request | null): LogContext {
  if (!request) {
    return {};
  }
  let path: string | undefined;
  try {
    path = new URL(request.url).pathname;
  } catch {
    path = undefined;
  }
  return {
    requestId: getOrCreateRequestId(request),
    method: request.method,
    ...(path ? { path } : {}),
  };
}

/**
 * コンテキストとエラーオブジェクトを pino 出力用に正規化します。
 * 誤って context.error に Error インスタンスが渡された場合も err として安全に展開します。
 */
function buildLogPayload(context?: LogContext, error?: unknown): Record<string, unknown> {
  const payload: Record<string, unknown> = context ? { ...context } : {};

  // 第2引数に { error } が渡された場合のフォールバック吸収
  let targetError = error;
  if (targetError === undefined && payload.error !== undefined) {
    targetError = payload.error;
    delete payload.error;
  }

  if (targetError !== undefined) {
    if (targetError instanceof Error) {
      payload.err = targetError;
    } else if (typeof targetError === "object" && targetError !== null) {
      payload.err = targetError;
    } else {
      payload.err = { message: String(targetError) };
    }
  }

  return payload;
}

export interface AppLogger {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext, error?: unknown): void;
  error(message: string, context?: LogContext, error?: unknown): void;
  child(bindings: LogContext): AppLogger;
}

function wrapPinoLogger(instance: PinoLogger): AppLogger {
  return {
    debug(message: string, context?: LogContext) {
      instance.debug(buildLogPayload(context), message);
    },
    info(message: string, context?: LogContext) {
      instance.info(buildLogPayload(context), message);
    },
    warn(message: string, context?: LogContext, error?: unknown) {
      instance.warn(buildLogPayload(context, error), message);
    },
    error(message: string, context?: LogContext, error?: unknown) {
      instance.error(buildLogPayload(context, error), message);
    },
    child(bindings: LogContext): AppLogger {
      return wrapPinoLogger(instance.child(bindings));
    },
  };
}

/**
 * pino ロガーインスタンスを生成します（テストやカスタム出力先にも対応）
 */
export function createAppLogger(options?: {
  level?: string;
  destination?: DestinationStream;
}): AppLogger {
  const pinoOptions: LoggerOptions = {
    level: options?.level ?? resolveLogLevel(),
    base: { service: "litelog" },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level(label) {
        return { level: label };
      },
    },
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
    serializers: {
      err: pino.stdSerializers.err,
    },
  };

  const instance = options?.destination ? pino(pinoOptions, options.destination) : pino(pinoOptions);
  return wrapPinoLogger(instance);
}

// アプリ全体で共有するデフォルトロガー
export const logger: AppLogger = createAppLogger();

/**
 * リクエストコンテキスト（requestId / method / path）を束縛した子ロガーを生成します
 */
export function createRequestLogger(request?: Request | null, extra?: LogContext): AppLogger {
  return logger.child({
    ...extractRequestContext(request),
    ...(extra || {}),
  });
}
