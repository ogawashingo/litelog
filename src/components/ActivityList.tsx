// 最近の更新・アクティビティウィジェットコンポーネント（本家Backlog風の日付別グルーピング＆課題詳細モーダル直接起動対応）
"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  History,
  PlusCircle,
  CheckCircle,
  CheckCircle2,
  MessageSquare,
  Trash2,
  Edit3,
  ChevronUp,
  ChevronDown,
  ExternalLink,
} from "lucide-react";
import { Activity, Issue, Project, CommentReaction } from "@/types";
import { getUserInitials } from "@/lib/userUtils";
import { useUser } from "./UserContext";
import CommentReactionBar from "./CommentReactionBar";
import { markdownToPlainText } from "@/lib/markdownUtils";
import {
  formatActivityTimestamp,
  formatTimestamp,
  getActivityDateGroup,
} from "@/lib/dateUtils";

interface ActivityListProps {
  activities: Activity[];
  issues?: Issue[];
  projects?: Project[];
  selectedProjectId?: number | null;
  onSelectIssue?: (issue: Issue) => void;
  targetHeight?: number | null;
}

// アクティビティ文言から課題キー・件名・変更差分バッジ（[ 状態: ... ] 等）・完了遷移フラグを抽出するヘルパー
export function parseActivityDetails(act: Activity): {
  issueKey: string | null;
  issueTitle: string | null;
  diffBadges: string[];
  cleanMessage: string;
  isCompletedUpdate: boolean;
} {
  let issueKey = act.issue_key || null;
  let issueTitle = act.issue_title || null;
  const raw = act.content || "";

  // DB結合でキーやタイトルが取得できない場合（削除済み課題など）は正規表現で抽出
  if (!issueKey) {
    const keyMatch = raw.match(/\[([A-Z0-9_-]+-\d+)\]/i);
    if (keyMatch) {
      issueKey = keyMatch[1];
    }
  }
  if (!issueTitle) {
    const titleMatch = raw.match(/「([^」]+)」/);
    if (titleMatch && (act.action_type === "created" || act.action_type === "deleted")) {
      issueTitle = titleMatch[1];
    }
  }

  const diffBadges: string[] = [];
  let isCompletedUpdate = false;

  if (act.action_type === "status_changed") {
    const stMatch = raw.match(/(?:状態|ステータス)を「([^」]+)」から「([^」]+)」に変更/);
    if (stMatch) {
      diffBadges.push(`[ 状態: ${stMatch[1]} → ${stMatch[2]} ]`);
      if (stMatch[2] === "完了") {
        isCompletedUpdate = true;
        // 完了理由が括弧書きで含まれている場合はあわせて表示（例: （完了理由: 対応済み） / （対応しない））
        const reasonMatch = raw.match(/（(?:完了理由:\s*)?([^）]+)）/);
        if (reasonMatch) {
          diffBadges.push(`[ 完了理由: ${reasonMatch[1].trim()} ]`);
        }
      }
    }
  } else if (act.action_type === "updated") {
    const assigneeMatch = raw.match(/担当者を「([^」]+)」に設定/);
    if (assigneeMatch) {
      diffBadges.push(`[ 担当者: ${assigneeMatch[1]} ]`);
    } else if (raw.includes("担当者を未割当にしました")) {
      diffBadges.push("[ 担当者: 未割当 ]");
    }

    const dueMatch = raw.match(/期限日を「([^」]+)」に設定/);
    if (dueMatch) {
      diffBadges.push(`[ 期限日: ${dueMatch[1]} ]`);
    } else if (raw.includes("期限日を未設定にしました")) {
      diffBadges.push("[ 期限日: 未設定 ]");
    }

    const prioMatch = raw.match(/優先度を「([^」]+)」に変更/);
    if (prioMatch) {
      diffBadges.push(`[ 優先度: ${prioMatch[1]} ]`);
    }
  }

  return {
    issueKey,
    issueTitle,
    diffBadges,
    cleanMessage: raw,
    isCompletedUpdate,
  };
}

export default function ActivityList({
  activities,
  issues = [],
  projects = [],
  selectedProjectId = null,
  onSelectIssue,
  targetHeight,
}: ActivityListProps) {
  const { settings, currentUser, isMinimalUi } = useUser();

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [onlyCompleted, setOnlyCompleted] = useState(false);
  const [loadingIssueId, setLoadingIssueId] = useState<number | null>(null);
  const [localActivities, setLocalActivities] = useState<Activity[]>(activities);

  // 親からの activities 変更をローカル state に同期
  useEffect(() => {
    setLocalActivities(activities);
  }, [activities]);

  // アクティビティ内のコメントへのリアクション更新ハンドラ
  const handleActivityReactionUpdated = (
    commentId: number,
    nextReactions: CommentReaction[]
  ) => {
    setLocalActivities((prev) =>
      prev.map((act) =>
        act.comment_id === commentId ? { ...act, reactions: nextReactions } : act
      )
    );
  };

  // アクションタイプ別のアイコンと本家Backlog風アクションバッジ設定
  const getActionMeta = (
    actionType: Activity["action_type"],
    isCompletedUpdate = false
  ) => {
    // 新UI（C案）ではアクション種別ごとの多色バッジを抑え、静かなニュートラル配色に統一
    if (isMinimalUi) {
      const minimalBadge =
        "bg-[var(--min-surface-hover)] text-[var(--min-text-secondary)] border-[var(--min-border)]";
      if (actionType === "status_changed" && isCompletedUpdate) {
        return {
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-[var(--min-text-muted)] shrink-0" />,
          particle: "課題を",
          badgeLabel: "完了",
          badgeClass: `activity-completed-badge ${minimalBadge}`,
        };
      }
      switch (actionType) {
        case "created":
          return {
            icon: <PlusCircle className="w-3.5 h-3.5 text-[var(--min-text-muted)] shrink-0" />,
            particle: "課題を",
            badgeLabel: "課題を追加",
            badgeClass: minimalBadge,
          };
        case "status_changed":
          return {
            icon: <CheckCircle className="w-3.5 h-3.5 text-[var(--min-text-muted)] shrink-0" />,
            particle: "課題を",
            badgeLabel: "更新",
            badgeClass: minimalBadge,
          };
        case "commented":
          return {
            icon: <MessageSquare className="w-3.5 h-3.5 text-[var(--min-text-muted)] shrink-0" />,
            particle: "課題に",
            badgeLabel: "コメント",
            badgeClass: minimalBadge,
          };
        case "deleted":
          return {
            icon: <Trash2 className="w-3.5 h-3.5 text-[var(--min-danger)] shrink-0" />,
            particle: "課題を",
            badgeLabel: "削除",
            badgeClass:
              "bg-[var(--min-danger-bg)] text-[var(--min-danger)] border-[var(--min-border)]",
          };
        case "updated":
        default:
          return {
            icon: <Edit3 className="w-3.5 h-3.5 text-[var(--min-text-muted)] shrink-0" />,
            particle: "課題を",
            badgeLabel: "更新",
            badgeClass: minimalBadge,
          };
      }
    }

    if (actionType === "status_changed" && isCompletedUpdate) {
      return {
        icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
        particle: "課題を",
        badgeLabel: "完了",
        badgeClass:
          "activity-completed-badge bg-emerald-100 text-emerald-800 border-emerald-300",
      };
    }

    switch (actionType) {
      case "created":
        return {
          icon: <PlusCircle className="w-3.5 h-3.5 text-violet-600" />,
          particle: "課題を",
          badgeLabel: "課題を追加",
          badgeClass: "bg-violet-100 text-violet-800 border-violet-200",
        };
      case "status_changed":
        return {
          icon: <CheckCircle className="w-3.5 h-3.5 text-sky-600" />,
          particle: "課題を",
          badgeLabel: "更新",
          badgeClass: "bg-sky-100 text-sky-800 border-sky-200",
        };
      case "commented":
        return {
          icon: <MessageSquare className="w-3.5 h-3.5 text-indigo-600" />,
          particle: "課題に",
          badgeLabel: "コメント",
          badgeClass: "bg-indigo-100 text-indigo-800 border-indigo-200",
        };
      case "deleted":
        return {
          icon: <Trash2 className="w-3.5 h-3.5 text-rose-500" />,
          particle: "課題を",
          badgeLabel: "削除",
          badgeClass: "bg-rose-100 text-rose-800 border-rose-200",
        };
      case "updated":
      default:
        return {
          icon: <Edit3 className="w-3.5 h-3.5 text-amber-600" />,
          particle: "課題を",
          badgeLabel: "更新",
          badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
        };
    }
  };

  // ダッシュボード選択プロジェクトに応じたアクティビティの絞り込み（未選択時は全件表示）
  const projectFilteredActivities = useMemo(() => {
    if (!selectedProjectId) return localActivities;

    const targetProj = projects.find((p) => p.id === selectedProjectId);
    return localActivities.filter((act) => {
      if (act.project_id === selectedProjectId) return true;
      // 削除済み課題などで project_id が NULL の場合はキープレフィックスで判定
      if (!act.project_id && targetProj) {
        const { issueKey } = parseActivityDetails(act);
        if (issueKey && issueKey.startsWith(`${targetProj.key}-`)) {
          return true;
        }
      }
      return false;
    });
  }, [localActivities, selectedProjectId, projects]);

  // 完了になったアクティビティ件数を集計
  const completedCount = useMemo(() => {
    return projectFilteredActivities.filter(
      (act) => parseActivityDetails(act).isCompletedUpdate
    ).length;
  }, [projectFilteredActivities]);

  // 「完了のみ」フィルタを適用した表示対象アクティビティ
  const filteredActivities = useMemo(() => {
    if (!onlyCompleted) return projectFilteredActivities;
    return projectFilteredActivities.filter(
      (act) => parseActivityDetails(act).isCompletedUpdate
    );
  }, [projectFilteredActivities, onlyCompleted]);

  // 日付（YYYY年M月D日(曜日)）ごとにアクティビティをグルーピング
  const groupedTimeline = useMemo(() => {
    const groups: {
      dateKey: string;
      dateLabel: string;
      items: Activity[];
      completedInGroup: number;
    }[] = [];

    for (const act of filteredActivities) {
      const { dateKey, dateLabel } = getActivityDateGroup(act.created_at, settings);
      const isCompleted = parseActivityDetails(act).isCompletedUpdate;
      const lastGroup = groups[groups.length - 1];
      if (!lastGroup || lastGroup.dateKey !== dateKey) {
        groups.push({
          dateKey,
          dateLabel,
          items: [act],
          completedInGroup: isCompleted ? 1 : 0,
        });
      } else {
        lastGroup.items.push(act);
        if (isCompleted) {
          lastGroup.completedInGroup += 1;
        }
      }
    }

    return groups;
  }, [filteredActivities, settings]);

  // アクティビティ内の課題クリック時に詳細モーダルを開く処理
  const handleOpenIssue = async (act: Activity, fallbackKey: string | null) => {
    if (!onSelectIssue || act.action_type === "deleted") return;

    // 1. まず手元の issues リストから探す
    const localFound = issues.find(
      (i) =>
        (act.issue_id && i.id === act.issue_id) ||
        (fallbackKey && i.issue_key === fallbackKey)
    );
    if (localFound) {
      onSelectIssue(localFound);
      return;
    }

    // 2. 手元にない場合（別プロジェクトでフィルタ中など）はAPIから取得して開く
    if (act.issue_id) {
      try {
        setLoadingIssueId(act.issue_id);
        const res = await fetch(`/api/issues/${act.issue_id}`);
        if (res.ok) {
          const data = await res.json();
          if (data?.issue) {
            onSelectIssue(data.issue);
          }
        }
      } catch (err) {
        console.error("アクティビティからの課題取得エラー:", err);
      } finally {
        setLoadingIssueId(null);
      }
    }
  };

  // PCサイズ（lg以上）かつ展開時にプロジェクト一覧の高さと同期
  const isSyncHeight = !isCollapsed && typeof targetHeight === "number" && targetHeight > 0;

  return (
    <div
      className={
        isMinimalUi
          ? "bg-transparent pt-2 transition-all"
          : `bg-white rounded-lg shadow-xs border border-gray-200 overflow-hidden transition-all ${
              isSyncHeight ? "lg:flex lg:flex-col lg:h-[var(--sync-height)]" : ""
            }`
      }
      style={
        !isMinimalUi && isSyncHeight
          ? ({ "--sync-height": `${Math.max(targetHeight, 600)}px` } as React.CSSProperties)
          : undefined
      }
    >
      {/* ウィジェットヘッダー（新UIでは枠なし・時計アイコンなしのフラット見出し） */}
      <div
        className={
          isMinimalUi
            ? "px-0 py-2 border-b border-[var(--min-border)] bg-transparent flex items-center justify-between gap-2 shrink-0"
            : "px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0"
        }
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            title={isCollapsed ? "最近の更新を展開" : "最近の更新を折りたたむ"}
            className={
              isMinimalUi
                ? "p-1 rounded hover:bg-[var(--min-surface-hover)] text-[var(--min-text-muted)] hover:text-[var(--min-text)] transition-colors cursor-pointer"
                : "p-1 rounded-md hover:bg-slate-200 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
            }
          >
            {isCollapsed ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronUp className="w-4 h-4" />
            )}
          </button>
          {!isMinimalUi && <History className="w-4 h-4 text-indigo-600 shrink-0" />}
          <h3
            className={
              isMinimalUi
                ? "font-semibold text-[var(--min-text)] text-sm tracking-tight"
                : "font-bold text-slate-800 text-base"
            }
          >
            最近の更新
          </h3>
        </div>

        {/* 完了になった更新のみを素早く確認できるトグルフィルタ */}
        {(completedCount > 0 || onlyCompleted) && (
          <button
            type="button"
            onClick={() => setOnlyCompleted((prev) => !prev)}
            aria-pressed={onlyCompleted}
            title={
              onlyCompleted
                ? "すべての更新を表示する"
                : "完了になった更新だけを表示する"
            }
            className={
              isMinimalUi
                ? `activity-completed-filter inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer shrink-0 ${
                    onlyCompleted
                      ? "bg-[var(--min-accent)] text-[var(--min-accent-fg)] border-[var(--min-accent)]"
                      : "bg-transparent text-[var(--min-text-muted)] border-[var(--min-border)] hover:bg-[var(--min-surface-hover)] hover:text-[var(--min-text)]"
                  }`
                : `activity-completed-filter inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border transition-colors cursor-pointer shrink-0 ${
                    onlyCompleted
                      ? "is-active bg-emerald-600 text-white border-emerald-700 shadow-2xs hover:bg-emerald-700"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                  }`
            }
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>完了のみ</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[11px] font-bold ${
                onlyCompleted
                  ? "bg-white/20 text-white"
                  : "bg-emerald-100 text-emerald-800"
              }`}
            >
              {completedCount}
            </span>
          </button>
        )}
      </div>

      {/* タイムライン本体 */}
      {!isCollapsed && (
        <div
          className={`overflow-y-auto divide-y divide-gray-100 ${
            isSyncHeight ? "lg:flex-1 lg:min-h-0 max-lg:max-h-[640px]" : "max-h-[640px]"
          }`}
        >
          {groupedTimeline.length === 0 ? (
            <p className="text-xs text-gray-400 text-center py-8">
              {onlyCompleted
                ? "完了になった更新履歴がありません"
                : "該当する更新履歴がありません"}
            </p>
          ) : (
            groupedTimeline.map((group) => (
              <div key={group.dateKey} className="timeline">
                {/* 本家Backlog風の日付見出し（新UIではフラットな区切り見出し） */}
                <h4
                  className={
                    isMinimalUi
                      ? "timeline__date sticky top-0 z-10 bg-[var(--min-bg)] border-b border-[var(--min-border-subtle)] px-0 py-2 text-xs font-medium text-[var(--min-text-muted)] flex items-center justify-between"
                      : "timeline__date sticky top-0 z-10 bg-slate-100 border-y border-slate-200/90 px-4 py-1.5 text-sm font-bold text-slate-800 flex items-center justify-between shadow-2xs"
                  }
                >
                  <span className={isMinimalUi ? "text-[var(--min-text-secondary)]" : "font-bold text-slate-900"}>
                    {group.dateLabel}
                  </span>
                  <span className="flex items-center gap-2">
                    {group.completedInGroup > 0 && !onlyCompleted && (
                      <span
                        className={
                          isMinimalUi
                            ? "text-[11px] text-[var(--min-text-muted)] tabular-nums"
                            : "activity-completed-date-pill inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200"
                        }
                      >
                        {!isMinimalUi && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                        <span>完了 {group.completedInGroup}</span>
                      </span>
                    )}
                    <span className={isMinimalUi ? "text-[11px] text-[var(--min-text-subtle)] tabular-nums" : "text-xs font-semibold text-slate-500"}>
                      {group.items.length} 件
                    </span>
                  </span>
                </h4>

                {/* その日のアクティビティストリーム (ul.timeline__stream) */}
                <ul className="timeline__stream divide-y divide-gray-100">
                  {group.items.map((act) => {
                    const {
                      issueKey,
                      issueTitle,
                      diffBadges,
                      cleanMessage,
                      isCompletedUpdate,
                    } = parseActivityDetails(act);
                    const meta = getActionMeta(act.action_type, isCompletedUpdate);

                    // 課題が存在しクリック可能かどうかを判定
                    const isDeleted =
                      act.action_type === "deleted" ||
                      (!act.issue_id &&
                        !issues.some((i) => issueKey && i.issue_key === issueKey));
                    const isClickable = Boolean(onSelectIssue && !isDeleted && (act.issue_id || issueKey));
                    const isLoadingThis = Boolean(act.issue_id && loadingIssueId === act.issue_id);
                    const isCompletedHighlight = isCompletedUpdate && !isDeleted;

                    return (
                      <li
                        key={act.id}
                        data-testid={`activity-item-${act.id}`}
                        data-completed={isCompletedHighlight ? "true" : undefined}
                        className={
                          isMinimalUi
                            ? `timeline__stream-item px-0 py-3 text-[13px] transition-colors ${
                                isDeleted ? "is_deleted opacity-50" : ""
                              }`
                            : `timeline__stream-item px-4 py-3 text-sm transition-colors ${
                                isDeleted
                                  ? "is_deleted bg-slate-50/50 text-slate-400"
                                  : isCompletedHighlight
                                    ? "activity-item-completed bg-emerald-50/45 hover:bg-emerald-50/80"
                                    : "hover:bg-indigo-50/30"
                              }`
                        }
                      >
                        <div className="stream-update space-y-1.5">
                          {/* 1段目: 操作者・アクションバッジ・時刻 */}
                          <div className="stream-update__title flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              {/* ユーザーアバター（新UIでは重複する丸アイコンを非表示） */}
                              {!isMinimalUi && (
                                <span
                                  style={{
                                    backgroundColor: act.user_color || "#4f46e5",
                                  }}
                                  className="w-5.5 h-5.5 rounded-full text-white flex items-center justify-center text-[10px] font-bold shrink-0 shadow-2xs"
                                  title={act.user_name || "システム"}
                                >
                                  {getUserInitials(act.user_name || "システム")}
                                </span>
                              )}

                              {/* 〇〇さんが 課題を [更新] */}
                              <span className="stream-update__text flex items-center gap-1 flex-wrap text-gray-700">
                                <span className={isMinimalUi ? "font-medium text-[var(--min-text)]" : "font-bold text-gray-900"}>
                                  {act.user_name || "メンバー"}
                                </span>
                                <span className="text-gray-500">
                                  さんが {meta.particle}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs border ${
                                    isMinimalUi ? "font-medium" : "font-bold"
                                  } ${meta.badgeClass}`}
                                >
                                  {!isMinimalUi && meta.icon}
                                  <span>{meta.badgeLabel}</span>
                                </span>
                              </span>
                            </div>

                            {/* 相対時刻・絶対時刻ツールチップ (stream-update__meta) */}
                            <span
                              className="stream-update__meta text-xs text-gray-400 shrink-0 tabular-nums"
                              title={formatTimestamp(act.created_at, settings, true)}
                            >
                              {formatActivityTimestamp(act.created_at, settings)}
                            </span>
                          </div>

                          {/* 2段目: 課題キー + 件名リンク & 変更差分 / コメントプレビュー */}
                          <div className={`stream-update__content space-y-1.5 ${isMinimalUi ? "pl-0" : "pl-6"}`}>
                            {/* 課題サマリー行 (stream-update__summary) */}
                            {issueKey ? (
                              isClickable ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenIssue(act, issueKey)}
                                  disabled={isLoadingThis}
                                  title={`クリックして [${issueKey}] の課題詳細を開く`}
                                  className={`stream-update__summary group/link w-full text-left flex items-center gap-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                                    isMinimalUi
                                      ? "hover:bg-[var(--min-surface-hover)] px-1 -mx-1"
                                      : isCompletedHighlight
                                      ? "hover:bg-emerald-100/70"
                                      : "hover:bg-indigo-50/70"
                                  }`}
                                >
                                  <span
                                    className={`Key group-hover/link:underline shrink-0 ${
                                      isMinimalUi
                                        ? "font-mono text-xs text-[var(--min-text-muted)] group-hover/link:text-[var(--min-text)]"
                                        : isCompletedHighlight
                                        ? "activity-completed-key font-bold text-emerald-700 group-hover/link:text-emerald-900"
                                        : "font-bold text-indigo-700 group-hover/link:text-indigo-900"
                                    }`}
                                  >
                                    {issueKey}
                                  </span>
                                  <span
                                    className={`truncate ${
                                      isMinimalUi
                                        ? "font-normal text-[var(--min-text)]"
                                        : isCompletedHighlight
                                        ? "activity-completed-title font-medium text-slate-800 group-hover/link:text-emerald-900"
                                        : "font-normal text-slate-800 group-hover/link:text-indigo-800"
                                    }`}
                                  >
                                    {issueTitle || "課題を開く"}
                                  </span>
                                  <ExternalLink
                                    className={`w-3 h-3 opacity-0 group-hover/link:opacity-100 transition-opacity shrink-0 ml-auto ${
                                      isMinimalUi
                                        ? "text-[var(--min-text-muted)]"
                                        : isCompletedHighlight
                                        ? "text-emerald-600"
                                        : "text-indigo-600"
                                    }`}
                                  />
                                </button>
                              ) : (
                                <div className="stream-update__summary flex items-center gap-1.5 text-gray-400">
                                  <span className="font-mono font-semibold line-through">
                                    {issueKey}
                                  </span>
                                  <span className="italic">
                                    この課題は削除されました
                                    {issueTitle ? `（「${issueTitle}」）` : ""}
                                  </span>
                                </div>
                              )
                            ) : null}

                            {/* 変更差分バッジ ([ 状態: 処理中 ] 等) または コメント本文プレビュー (stream-update__content-block) */}
                            {act.action_type === "commented" ? (
                              <div className="space-y-1.5">
                                <div
                                  onClick={() => {
                                    if (!isClickable) return;
                                    if (
                                      typeof window !== "undefined" &&
                                      window.getSelection()?.toString()
                                    ) {
                                      return;
                                    }
                                    handleOpenIssue(act, issueKey);
                                  }}
                                  className={`stream-update__content-block bg-slate-50 border border-slate-200/90 rounded-md px-3 py-2 text-slate-800 break-words leading-relaxed ${
                                    isClickable
                                      ? "hover:border-indigo-300 hover:bg-indigo-50/20 cursor-pointer transition-colors"
                                      : ""
                                  }`}
                                >
                                  {/* タイムラインの一覧性を保つためMD記号を除去したプレーンテキストで最大4行まで表示 */}
                                  <p className="whitespace-pre-line line-clamp-4 text-sm text-slate-700">
                                    {markdownToPlainText(cleanMessage) || cleanMessage}
                                  </p>
                                </div>
                                {act.comment_id && act.issue_id && (
                                  <div onClick={(e) => e.stopPropagation()}>
                                    <CommentReactionBar
                                      issueId={act.issue_id}
                                      commentId={act.comment_id}
                                      reactions={act.reactions || []}
                                      currentUserId={currentUser?.id || null}
                                      currentUserName={currentUser?.name || null}
                                      currentUserColor={currentUser?.color || null}
                                      className="pl-0"
                                      onReactionsUpdated={(cid, nextReactions) => {
                                        handleActivityReactionUpdated(cid, nextReactions);
                                      }}
                                    />
                                  </div>
                                )}
                              </div>
                            ) : diffBadges.length > 0 ? (
                              <div className="stream-update__content-block flex flex-wrap items-center gap-1.5">
                                {diffBadges.map((badge, idx) => (
                                  <span
                                    key={idx}
                                    className={`update-value inline-block font-mono text-xs font-semibold px-2 py-0.5 rounded border ${
                                      isCompletedHighlight
                                        ? "activity-completed-diff text-emerald-800 bg-emerald-50 border-emerald-200"
                                        : "text-gray-600 bg-gray-100 border-gray-200"
                                    }`}
                                  >
                                    {badge}
                                  </span>
                                ))}
                              </div>
                            ) : !issueKey ? (
                              <p className="text-gray-700 leading-relaxed break-words">
                                {cleanMessage}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
