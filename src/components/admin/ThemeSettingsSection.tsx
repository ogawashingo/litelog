// デザイン・カラーテーマ設定セクション
"use client";

import React, { useState } from "react";
import { Palette, Check } from "lucide-react";
import { User, SystemSettings, ThemeId } from "@/types";
import { THEME_LIST, getThemeConfig } from "@/lib/themeConfig";

interface ThemeSettingsSectionProps {
  currentUser: User | null;
  settings: SystemSettings;
  updateSettings: (next: Partial<SystemSettings>) => Promise<SystemSettings>;
  previewTheme: ThemeId | null;
  setPreviewTheme: (themeId: ThemeId | null) => void;
  onSaveMessage: (msg: string | null) => void;
}

export default function ThemeSettingsSection({
  currentUser,
  settings,
  updateSettings,
  previewTheme,
  setPreviewTheme,
  onSaveMessage,
}: ThemeSettingsSectionProps) {
  const [isSavingTheme, setIsSavingTheme] = useState(false);

  // 現在適用中のテーマ（切り替え直後の即時反映を含む）
  const activeTheme: ThemeId = previewTheme || settings.theme || "minimal-light";

  // テーマカードクリック時に即時反映・保存（Admin専用）
  const handleSelectTheme = async (themeId: ThemeId) => {
    if (isSavingTheme || themeId === activeTheme) return;

    if (!currentUser?.is_admin) {
      onSaveMessage("デザインテーマの変更は管理者（Admin権限）のみ実行できます");
      return;
    }

    setIsSavingTheme(true);
    onSaveMessage(null);
    // クリック直後に画面全体へ即時反映
    setPreviewTheme(themeId);
    try {
      const updated = await updateSettings({ theme: themeId });
      setPreviewTheme(null);
      const conf = getThemeConfig(updated.theme);
      onSaveMessage(`デザインテーマを「${conf.name}」に変更しました`);
      setTimeout(() => onSaveMessage(null), 5000);
    } catch {
      setPreviewTheme(null);
      onSaveMessage("デザインテーマの変更に失敗しました");
    } finally {
      setIsSavingTheme(false);
    }
  };

  return (
    <section className="bg-white rounded-xl shadow-xs border border-indigo-100/80 overflow-hidden">
      <div className="bg-slate-50/80 border-b border-indigo-100/60 px-6 py-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Palette className="w-5 h-5 text-indigo-600" />
          <h2 className="font-bold text-slate-800 text-base sm:text-lg">
            デザイン・カラーテーマ設定
          </h2>
        </div>
        <span className="text-xs sm:text-sm text-slate-500">
          カードをクリックするとワークスペース全体のデザインが即座に切り替わります
        </span>
      </div>

      <div className="p-6">
        {/* テーマ選択カード一覧（ミニマル・ライト / ミニマル・ダークの2種類） */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {THEME_LIST.map((theme) => {
            const isSelected = activeTheme === theme.id;
            const isDarkCard = theme.id === "minimal-dark";

            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => handleSelectTheme(theme.id)}
                disabled={isSavingTheme}
                className={`relative text-left w-full rounded-md border p-4 cursor-pointer disabled:cursor-wait transition-colors duration-150 flex flex-col justify-between group ${
                  isSelected
                    ? "border-[var(--min-text)] bg-[var(--min-surface-subtle)]"
                    : "border-[var(--min-border)] hover:border-[var(--min-text-muted)] bg-[var(--min-surface)]"
                }`}
              >
                {/* カード上部: テーマ名 */}
                <div className="w-full">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[var(--min-text)] text-sm">
                          {theme.name}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--min-text-subtle)] font-mono">
                        {theme.englishName}
                      </span>
                    </div>
                  </div>

                  {/* ミニマル・左サイドバー構成のビジュアルプレビュー */}
                  <div
                    style={{
                      backgroundColor: theme.palette.background,
                      borderColor: theme.palette.previewBorder,
                    }}
                    className="rounded border mb-3 h-20 flex overflow-hidden select-none"
                  >
                    <div
                      style={{
                        backgroundColor: theme.palette.header,
                        borderRight: `1px solid ${theme.palette.headerBorder}`,
                      }}
                      className="w-16 p-2 flex flex-col justify-between shrink-0"
                    >
                      <span
                        className="text-[10px] font-semibold tracking-tight"
                        style={{ color: isDarkCard ? "#eceae4" : "#171716" }}
                      >
                        litelog
                      </span>
                      <div className="space-y-1">
                        <div
                          className="h-1.5 w-10 rounded-xs opacity-35"
                          style={{ backgroundColor: theme.palette.accent }}
                        />
                        <div
                          className="h-1.5 w-8 rounded-xs opacity-20"
                          style={{ backgroundColor: theme.palette.accent }}
                        />
                      </div>
                    </div>
                    <div className="flex-1 p-2.5 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <div
                          className="h-2 w-16 rounded-xs opacity-70"
                          style={{ backgroundColor: theme.palette.accent }}
                        />
                        <div
                          style={{ backgroundColor: theme.palette.primaryBtn }}
                          className="h-3.5 w-8 rounded-xs"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <div
                          className="h-1.5 w-full rounded-xs opacity-15"
                          style={{ backgroundColor: theme.palette.accent }}
                        />
                        <div
                          className="h-1.5 w-4/5 rounded-xs opacity-15"
                          style={{ backgroundColor: theme.palette.accent }}
                        />
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--min-text-muted)] leading-relaxed">
                    {theme.description}
                  </p>
                </div>

                {/* カード下部: 適用ステータス */}
                <div className="w-full mt-3 pt-2.5 border-t border-[var(--min-border-subtle)] flex items-center justify-between">
                  <span className="text-xs text-[var(--min-text-muted)]">
                    {isSelected
                      ? isSavingTheme
                        ? "切り替え中..."
                        : "現在適用中"
                      : "クリックで切り替え"}
                  </span>
                  {isSelected ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--min-text)] bg-[var(--min-surface-hover)] px-2 py-0.5 rounded">
                      <Check className="w-3 h-3 stroke-[2.5]" />
                      適用中
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-[var(--min-text-subtle)] group-hover:text-[var(--min-text)]">
                      切り替える
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
