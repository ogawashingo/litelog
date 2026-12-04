// かんばんボード用の列定義および期限日表示ユーティリティ
import { IssueStatus } from "@/types";
import { formatDueDateDisplay } from "@/lib/dateUtils";

export interface BoardColumnConfig {
  status: IssueStatus;
  title: string;
  badgeBg: string;
  badgeText: string;
  headerBorder: string;
}

// 4つのBacklog標準ステータス定義
export const BOARD_COLUMNS: BoardColumnConfig[] = [
  {
    status: "open",
    title: "未対応",
    badgeBg: "bg-rose-100",
    badgeText: "text-rose-700",
    headerBorder: "border-t-rose-500",
  },
  {
    status: "in_progress",
    title: "処理中",
    badgeBg: "bg-sky-100",
    badgeText: "text-sky-700",
    headerBorder: "border-t-sky-500",
  },
  {
    status: "resolved",
    title: "処理済み",
    badgeBg: "bg-violet-100",
    badgeText: "text-violet-700",
    headerBorder: "border-t-violet-500",
  },
  {
    status: "closed",
    title: "完了",
    badgeBg: "bg-slate-100",
    badgeText: "text-slate-600",
    headerBorder: "border-t-slate-400",
  },
];

export interface BoardDueInfo {
  label: string;
  fullDate: string;
  color: string;
  isOverdue: boolean;
  isToday: boolean;
}

// 期限日の表示スタイル・超過判定を算出
export function getBoardDueInfo(dueDateStr: string | null, isClosed: boolean): BoardDueInfo | null {
  if (!dueDateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dueDateStr);
  due.setHours(0, 0, 0, 0);

  const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  // 期日の表記を YYYY/MM/DD 形式（例: 2026/11/24）に統一して表示
  const formattedDate = formatDueDateDisplay(dueDateStr);

  if (isClosed) {
    return {
      label: formattedDate,
      fullDate: formattedDate,
      color: "text-slate-500 whitespace-nowrap",
      isOverdue: false,
      isToday: false,
    };
  }

  if (diffDays < 0) {
    return {
      label: `${formattedDate} (${Math.abs(diffDays)}日超過)`,
      fullDate: `${formattedDate} (${Math.abs(diffDays)}日超過)`,
      color:
        "text-rose-600 font-semibold bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200 whitespace-nowrap",
      isOverdue: true,
      isToday: false,
    };
  }
  if (diffDays === 0) {
    return {
      label: `${formattedDate} (今日)`,
      fullDate: `${formattedDate} (今日期限)`,
      color:
        "text-amber-700 font-semibold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 whitespace-nowrap",
      isOverdue: false,
      isToday: true,
    };
  }
  return {
    label: formattedDate,
    fullDate: formattedDate,
    color: "text-slate-600 whitespace-nowrap",
    isOverdue: false,
    isToday: false,
  };
}
