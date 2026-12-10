// デザイン・カラーテーマ設定セクション
"use client";

import React, { useState, useEffect } from "react";
import { Palette, Check, RotateCcw } from "lucide-react";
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
  // デザイン・カラーテーマ選択用State
  const [selectedTheme, setSelectedTheme] = useState<ThemeId>(settings.theme || "minimal-light");
  const [isSavingTheme, setIsSavingTheme] = useState(false);

  // コンテキストの設定が読み込まれたらドラフトに同期
  useEffect(() => {
    setSelectedTheme(settings.theme || "minimal-light");
  }, [settings]);

  // テーマカードクリック時のリアルタイム試着プレビュー
  const handleSelectTheme = (themeId: ThemeId) => {
    setSelectedTheme(themeId);
    setPreviewTheme(themeId);
  };

  // 選択中テーマのワークスペース全体への永続保存（Admin専用）
  const handleSaveTheme = async () => {
    if (!currentUser?.is_admin) {
      onSaveMessage("デザインテーマの保存は管理者（Admin権限）のみ実行できます");
      return;
    }
    setIsSavingTheme(true);
    onSaveMessage(null);
    try {
      const updated = await updateSettings({ theme: selectedTheme });
      setPreviewTheme(null);
      const conf = getThemeConfig(updated.theme);
      onSaveMessage(`デザインテーマを「${conf.name}」に変更・保存しました！`);
      setTimeout(() => onSaveMessage(null), 5000);
    } catch {
      onSaveMessage("デザインテーマの保存に失敗しました");
    } finally {
      setIsSavingTheme(false);
    }
  };

  // 試着プレビューの解除（元に戻す）
  const handleResetThemePreview = () => {
    setSelectedTheme(settings.theme || "minimal-light");
    setPreviewTheme(null);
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
          カードをクリックすると画面全体がリアルタイムで試着プレビューされます
        </span>
      </div>

      <div className="p-6 space-y-6">
        {/* テーマ選択カード一覧（ミニマル・ライト / ミニマル・ダークの2種類） */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {THEME_LIST.map((theme) => {
            const isSelected = selectedTheme === theme.id;
            const isCurrentSaved = settings.theme === theme.id;
            const isPreviewing = previewTheme === theme.id;
            const isDarkCard = theme.id === "minimal-dark";

            return (
              <div
                key={theme.id}
                onClick={() => handleSelectTheme(theme.id)}
                className={`relative rounded-md border p-4 cursor-pointer transition-colors duration-150 flex flex-col justify-between group ${
                  isSelected
                    ? "border-[var(--min-text)] bg-[var(--min-surface-subtle)]"
                    : "border-[var(--min-border)] hover:border-[var(--min-text-muted)] bg-[var(--min-surface)]"
                }`}
              >
                {/* カード上部: テーマ名 & バッジ */}
                <div>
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
                    <div className="flex items-center gap-1.5">
                      {isCurrentSaved && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[var(--min-surface-hover)] text-[var(--min-text-muted)]">
                          保存中
                        </span>
                      )}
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

                {/* カード下部: 選択ステータス */}
                <div className="mt-3 pt-2.5 border-t border-[var(--min-border-subtle)] flex items-center justify-between">
                  <span className="text-xs text-[var(--min-text-muted)]">
                    {isPreviewing ? "プレビュー中" : "クリックでプレビュー"}
                  </span>
                  {isSelected ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--min-text)] bg-[var(--min-surface-hover)] px-2 py-0.5 rounded">
                      <Check className="w-3 h-3 stroke-[2.5]" />
                      選択中
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-[var(--min-text-subtle)] group-hover:text-[var(--min-text)]">
                      選択する
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* テーマ保存・プレビュー操作フッター */}
        <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
              <span>選択中のテーマ:</span>
              <span className="text-indigo-600 font-extrabold">
                {getThemeConfig(selectedTheme).name}
              </span>
              {previewTheme && previewTheme !== settings.theme && (
                <span className="bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold px-1.5 py-0.5 rounded-full">
                  試着プレビュー中
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              「このデザインを保存する」をクリックすると、ワークスペース全体の標準デザインとして反映されます。
            </p>
          </div>

          <div className="flex items-center gap-2">
            {previewTheme && (
              <button
                type="button"
                onClick={handleResetThemePreview}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-sm font-medium text-slate-700 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>試着を解除</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSaveTheme}
              disabled={isSavingTheme}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold text-sm shadow-xs transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span>{isSavingTheme ? "保存中..." : "このデザインを保存する"}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
