// 課題一覧の空状態（0件時）表示コンポーネント
"use client";

import React from "react";
import { CheckCircle2, Filter, CalendarCheck, Eye } from "lucide-react";
import { QuickViewMode } from "./issueListUtils";

interface IssueListEmptyStateProps {
  quickView: QuickViewMode;
}

export default function IssueListEmptyState({ quickView }: IssueListEmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-2">
      {quickView === "today" ? (
        <>
          <CheckCircle2 className="w-8 h-8 text-emerald-500" />
          <p className="text-sm font-semibold text-slate-700">今日のマイタスクはありません</p>
          <p className="text-xs text-slate-400">
            現在、至急対応が必要な課題や処理中の課題はありません。順調です！
          </p>
        </>
      ) : quickView === "watched" ? (
        <>
          <Eye className="w-8 h-8 text-teal-500" />
          <p className="text-sm font-semibold text-slate-700">ウォッチ中の課題はありません</p>
          <p className="text-xs text-slate-400">
            課題詳細の「ウォッチ」を押すと、担当外の課題でも更新・コメント時に通知が届き、ここに一覧表示されます（一覧の上部固定は「ピン」を使います）。
          </p>
        </>
      ) : quickView === "review" ? (
        <>
          <CheckCircle2 className="w-8 h-8 text-emerald-500" />
          <p className="text-sm font-semibold text-slate-700">レビュー待ちの課題はありません</p>
          <p className="text-xs text-slate-400">すべての作業完了レビューが完了しています！✨</p>
        </>
      ) : quickView === "stalled" ? (
        <>
          <CheckCircle2 className="w-8 h-8 text-emerald-500" />
          <p className="text-sm font-semibold text-slate-700">要フォローの課題はありません</p>
          <p className="text-xs text-slate-400">
            停滞・遅延している課題はなく、プロジェクトは順調に進行しています！✨
          </p>
        </>
      ) : quickView === "undated" ? (
        <>
          <CalendarCheck className="w-8 h-8 text-emerald-500" />
          <p className="text-sm font-semibold text-slate-700">すべての課題に期限日が設定されています！🎉</p>
          <p className="text-xs text-slate-400">
            期限未設定の課題はゼロ件です。計画的なプロジェクト管理が維持されています！✨
          </p>
        </>
      ) : (
        <>
          <Filter className="w-8 h-8 text-slate-300" />
          <p className="text-sm font-medium">該当する課題が見つかりません</p>
          <p className="text-xs text-slate-400">
            フィルター条件を変更するか、「課題の追加」から新しい課題を登録してください。
          </p>
        </>
      )}
    </div>
  );
}
