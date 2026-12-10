// 課題の遅延・停滞・未着手等のアラート警告バッジコンポーネント
"use client";

import React from "react";
import { AlertTriangle, Hourglass, Zap, UserX } from "lucide-react";
import { IssueAlert, IssueAlertType } from "@/lib/issueAlerts";
import { useUser } from "./UserContext";

interface IssueAlertBadgeProps {
  alert: IssueAlert | null;
  size?: "sm" | "md";
  showIcon?: boolean;
  shape?: "rounded" | "pill";
  compact?: boolean;
  className?: string;
}

export default function IssueAlertBadge({
  alert,
  size = "md",
  showIcon = true,
  shape = "rounded",
  compact = false,
  className = "",
}: IssueAlertBadgeProps) {
  const { isMinimalUi } = useUser();
  if (!alert) return null;

  // アラート種類に応じたアイコン
  const renderIcon = (type: IssueAlertType, iconClassName: string) => {
    switch (type) {
      case "overdue":
        return <AlertTriangle className={iconClassName} />;
      case "stalled":
        return <Hourglass className={iconClassName} />;
      case "unstarted":
        return <Zap className={iconClassName} />;
      case "unassigned":
        return <UserX className={iconClassName} />;
    }
  };

  // スタイル設定（緊急度・重要度に応じた配色）
  let styleClasses = "";
  let iconColor = "";

  if (alert.level === "critical") {
    styleClasses = "bg-rose-50 text-rose-700 border-rose-200/90 shadow-2xs font-bold";
    iconColor = "text-rose-600";
  } else if (alert.level === "warning") {
    styleClasses = "bg-amber-50 text-amber-800 border-amber-200/90 shadow-2xs font-bold";
    iconColor = "text-amber-600";
  } else {
    styleClasses = "bg-purple-50 text-purple-800 border-purple-200/90 shadow-2xs font-medium";
    iconColor = "text-purple-600";
  }

  // 角丸スタイル（ピル型または角丸四角）
  const shapeClass =
    shape === "pill" ? "rounded-full" : size === "sm" ? "rounded" : "rounded-md";

  const sizeClasses =
    size === "sm"
      ? "h-6 text-[11px] leading-none px-2 gap-1"
      : "h-6 text-xs leading-none px-2.5 gap-1.5";

  const iconSizeClass = size === "sm" ? "w-3 h-3" : "w-3.5 h-3.5";

  // compact指定時はステータスとの重複を避けた短縮ラベルを優先表示
  const displayLabel = compact ? (alert.compactLabel ?? alert.label) : alert.label;

  // 新UI（C案）ではピル枠・背景塗り・アイコンを廃し、静かなテキストのみで表示
  if (isMinimalUi) {
    const minimalColorClass =
      alert.level === "critical"
        ? "text-[var(--min-danger)] font-semibold"
        : alert.level === "warning"
        ? "text-[var(--min-warning)] font-medium"
        : "text-[var(--min-text-subtle)] font-normal";

    return (
      <span
        className={`inline-flex items-center whitespace-nowrap shrink-0 text-[11px] leading-tight pl-2 ${minimalColorClass} ${className}`}
        title={alert.description}
      >
        <span className="truncate">{displayLabel}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center whitespace-nowrap border shrink-0 transition-colors ${shapeClass} ${styleClasses} ${sizeClasses} ${className}`}
      title={alert.description}
    >
      {showIcon && renderIcon(alert.type, `${iconSizeClass} ${iconColor} shrink-0`)}
      <span className="truncate">{displayLabel}</span>
    </span>
  );
}
