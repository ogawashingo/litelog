// Next.js 設定（セキュリティレスポンスヘッダー定義・Docker standaloneビルド対応・バージョン自動解決）
import type { NextConfig } from "next";
import { resolveVersionInfo } from "./src/lib/versionResolver";

const resolvedVersion = resolveVersionInfo(process.cwd());

const nextConfig: NextConfig = {
  // Docker 用にスタンドアロン出力を有効化
  output: "standalone",
  // 起動・ビルド時の最新Gitコミット情報をクライアント側へ自動注入（追跡ファイルを汚さずに常に最新化）
  env: {
    NEXT_PUBLIC_APP_VERSION: resolvedVersion.version,
  },
  // pino は内部で動的読み込みを行うためサーバーバンドルから除外
  serverExternalPackages: ["pino"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            // モダンブラウザ向けクリックジャッキング・ベースURL改ざん・オブジェクト実行保護（Modern Web Guidance: security §1.4）
            key: "Content-Security-Policy",
            value: "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none';",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            // 不要なブラウザハードウェア・センサーAPIの無効化
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
        ],
      },
      {
        // 添付ファイル配信（private, max-age=3600）を除く全APIレスポンスで共有キャッシュ・ブラウザキャッシュを抑止
        source: "/api/((?!attachments/).*)",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, private",
          },
          {
            key: "Vary",
            value: "Cookie",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
