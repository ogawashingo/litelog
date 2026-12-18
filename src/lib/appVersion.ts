// クライアント・サーバー共通で参照できるシステムバージョン定数
// next.config.ts が起動・ビルド時に自動解決した NEXT_PUBLIC_APP_VERSION を優先し、未設定時は version.json へフォールバック
import versionData from "@/lib/version.json";

export const APP_VERSION: string =
  process.env.NEXT_PUBLIC_APP_VERSION || versionData.version;
