// デザインカラーテーマ定義およびパレット・メタデータ管理
import { ThemeId } from "@/types";

export interface ThemeConfig {
  id: ThemeId;
  name: string;           // 日本語表示名
  englishName: string;    // 英語名
  description: string;    // 説明
  hasGradient: boolean;   // グラデーションの有無
  badge?: string;         // おすすめ・特徴バッジ
  palette: {
    header: string;       // ヘッダー背景CSS
    headerBorder: string; // ヘッダー下部ボーダーCSS
    primaryBtn: string;   // プライマリボタン（課題追加等）CSS
    accent: string;       // メインアクセントカラー（HEX）
    subAccent: string;    // サブアクセントカラー（HEX）
    background: string;   // 背景基本色（HEX）
    previewBorder: string;// プレビュー用ボーダー色
  };
}

export const DEFAULT_THEME_ID: ThemeId = "minimal-light";

export const THEME_LIST: ThemeConfig[] = [
  {
    id: "minimal-light",
    name: "ミニマル・ライト",
    englishName: "Minimal Light",
    description: "ウォームストーンとインク黒による静謐なライトデザイン。左サイドバー＋ヘアラインリストで作業に集中できます。",
    hasGradient: false,
    badge: "ライト",
    palette: {
      header: "#f7f6f2",
      headerBorder: "#e8e6df",
      primaryBtn: "#171716",
      accent: "#171716",
      subAccent: "#c84b31",
      background: "#ffffff",
      previewBorder: "#e5e3dc",
    },
  },
  {
    id: "minimal-dark",
    name: "ミニマル・ダーク",
    englishName: "Minimal Dark",
    description: "深いチャコールとオフホワイト文字による落ち着いたダークデザイン。目に優しい低コントラスト境界と左サイドバー構成です。",
    hasGradient: false,
    badge: "ダーク",
    palette: {
      header: "#161615",
      headerBorder: "#2a2926",
      primaryBtn: "#eceae4",
      accent: "#eceae4",
      subAccent: "#e06c53",
      background: "#111110",
      previewBorder: "#2a2926",
    },
  },
];

// 新UI（C案ミニマルレイアウト）対象テーマかどうかを判定するヘルパー
export function isMinimalTheme(id: ThemeId | string | undefined): boolean {
  return id === "minimal-light" || id === "minimal-dark";
}

// ダーク系テーマかどうかを判定するヘルパー
export function isDarkTheme(id: ThemeId | string | undefined): boolean {
  return id === "dark" || id === "minimal-dark";
}

// テーマIDからテーマ設定を取得するヘルパー
export function getThemeConfig(id: ThemeId | string | undefined): ThemeConfig {
  const found = THEME_LIST.find((t) => t.id === id);
  return found || THEME_LIST[0];
}
