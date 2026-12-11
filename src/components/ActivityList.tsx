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
  ArrowUp,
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
  // フィルタ: "all"（すべて）| "high"（優先度高のみ）| "comments"（コメントのみ）
  const [activityFilter, setActivityFilter] = useState<"all" | "high" | "comments">("all");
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

  // 課題ID / 課題キーから優先度を補完するためのルックアップ（APIの issue_priority を優先）
  const issuePriorityLookup = useMemo(() => {
    const byId = new Map<number, Issue["priority"]>();
    const byKey = new Map<string, Issue["priority"]>();
    for (const iss of issues) {
      byId.set(iss.id, iss.priority);
      if (iss.issue_key) byKey.set(iss.issue_key, iss.priority);
    }
    return { byId, byKey };
  }, [issues]);

  const isHighPriorityActivity = (act: Activity, issueKey: string | null): boolean => {
    if (act.issue_priority === "high") return true;
    if (act.issue_priority) return false;
    if (act.issue_id && issuePriorityLookup.byId.get(act.issue_id) === "high") return true;
    if (issueKey && issuePriorityLookup.byKey.get(issueKey) === "high") return true;
    return false;
  };

  // 各フィルタ用件数を集計
  const { highPriorityCount, commentCount } = useMemo(() => {
    let high = 0;
    let comments = 0;
    for (const act of projectFilteredActivities) {
      const { issueKey } = parseActivityDetails(act);
      if (isHighPriorityActivity(act, issueKey)) high += 1;
      if (act.action_type === "commented") comments += 1;
    }
    return { highPriorityCount: high, commentCount: comments };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectFilteredActivities, issuePriorityLookup]);

  // フィルタを適用した表示対象アクティビティ
  const filteredActivities = useMemo(() => {
    if (activityFilter === "all") return projectFilteredActivities;
    if (activityFilter === "comments") {
      return projectFilteredActivities.filter((act) => act.action_type === "commented");
    }
    return projectFilteredActivities.filter((act) => {
      const { issueKey } = parseActivityDetails(act);
      return isHighPriorityActivity(act, issueKey);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectFilteredActivities, activityFilter, issuePriorityLookup]);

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

        {/* シンプルな絞り込み切替（すべて / ↑ 高 / コメント） */}
        <div
          className={
            isMinimalUi
              ? "inline-flex items-center gap-0.5 rounded-md bg-[var(--min-surface-subtle)] p-0.5 border border-[var(--min-border)] text-xs shrink-0"
              : "inline-flex items-center gap-0.5 rounded-lg bg-slate-200/70 p-0.5 text-xs shrink-0"
          }
          role="tablist"
          aria-label="最近の更新フィルター"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activityFilter === "all"}
            onClick={() => setActivityFilter("all")}
            className={`px-2 py-0.5 rounded font-medium transition-colors cursor-pointer ${
              activityFilter === "all"
                ? isMinimalUi
                  ? "bg-[var(--min-bg)] text-[var(--min-text)] shadow-2xs"
                  : "bg-white text-slate-900 shadow-2xs font-semibold"
                : isMinimalUi
                ? "text-[var(--min-text-muted)] hover:text-[var(--min-text)]"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            すべて
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activityFilter === "high"}
            onClick={() => setActivityFilter("high")}
            title="優先度「高」の課題に関する更新だけを表示"
            className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded font-medium transition-colors cursor-pointer ${
              activityFilter === "high"
                ? isMinimalUi
                  ? "bg-rose-500/15 text-[var(--min-danger)] font-semibold"
                  : "bg-rose-50 text-rose-600 shadow-2xs font-semibold"
                : isMinimalUi
                ? "text-[var(--min-text-muted)] hover:text-[var(--min-danger)]"
                : "text-slate-600 hover:text-rose-600"
            }`}
          >
            <ArrowUp className="w-3 h-3 shrink-0" />
            <span>高</span>
            {highPriorityCount > 0 && (
              <span className="text-[10px] opacity-75 tabular-nums ml-0.5">
                {highPriorityCount}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activityFilter === "comments"}
            onClick={() => setActivityFilter("comments")}
            title="コメント投稿だけを表示（状態変更などの事務ログを隠す）"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium transition-colors cursor-pointer ${
              activityFilter === "comments"
                ? isMinimalUi
                  ? "bg-[var(--min-bg)] text-[var(--min-text)] shadow-2xs"
                  : "bg-white text-indigo-700 shadow-2xs font-semibold"
                : isMinimalUi
                ? "text-[var(--min-text-muted)] hover:text-[var(--min-text)]"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span>コメント</span>
            {commentCount > 0 && (
              <span className="text-[10px] opacity-75 tabular-nums">
                {commentCount}
              </span>
            )}
          </button>
        </div>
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
              {activityFilter === "high"
                ? "優先度「高」の更新履歴がありません"
                : activityFilter === "comments"
                ? "コメントの更新履歴がありません"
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
                    {group.completedInGroup > 0 && activityFilter === "all" && (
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
                    const isHighPriority = !isDeleted && isHighPriorityActivity(act, issueKey);
                    // 状態変更・項目更新・削除などの事務ログはコンパクト1行表示に落とし、コメント・新規起票を主役にする
                    const isCompactLog =
                      act.action_type === "status_changed" ||
                      act.action_type === "updated" ||
                      act.action_type === "deleted";

                    // 事務ログ（ステータス変更・完了・担当者/期限変更・削除）のコンパクト1行レンダリング
                    if (isCompactLog) {
                      const strippedMessage = cleanMessage
                        .replace(/^課題\s*\[[^\]]+\]\s*(?:の|と)?/, "")
                        .trim();
                      const compactSummary =
                        diffBadges.length > 0
                          ? diffBadges
                              .map((b) => b.replace(/^\[\s*|\s*\]$/g, ""))
                              .join(" / ")
                          : strippedMessage || meta.badgeLabel;

                      return (
                        <li
                          key={act.id}
                          data-testid={`activity-item-${act.id}`}
                          data-completed={isCompletedHighlight ? "true" : undefined}
                          data-compact-log="true"
                          className={
                            isMinimalUi
                              ? `timeline__stream-item px-0 py-1.5 text-xs transition-colors ${
                                  isDeleted
                                    ? "is_deleted opacity-45"
                                    : "text-[var(--min-text-muted)] hover:bg-[var(--min-surface-subtle)]"
                                }`
                              : `timeline__stream-item px-4 py-1.5 text-xs transition-colors ${
                                  isDeleted
                                    ? "is_deleted bg-slate-50/40 text-slate-400"
                                    : "text-slate-500 hover:bg-slate-50/80"
                                }`
                          }
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                              <span className="shrink-0 opacity-70">{meta.icon}</span>
                              <span
                                className={`shrink-0 ${
                                  isMinimalUi
                                    ? "text-[var(--min-text-secondary)] font-medium"
                                    : "text-slate-600 font-medium"
                                }`}
                              >
                                {act.user_name || "メンバー"}
                              </span>
                              {/* 優先度高かつ未完了の更新のみ控えめな「↑ 高」チップを付与（完了ログは目立たせない） */}
                              {isHighPriority && !isCompletedUpdate && (
                                <span
                                  className={
                                    isMinimalUi
                                      ? "inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[10px] font-semibold bg-rose-500/12 text-[var(--min-danger)] shrink-0"
                                      : "inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[10px] font-semibold bg-rose-50 text-rose-600 border border-rose-200 shrink-0"
                                  }
                                  title="優先度: 高"
                                >
                                  <ArrowUp className="w-2.5 h-2.5 shrink-0" />
                                  <span>高</span>
                                </span>
                              )}
                              {issueKey &&
                                (isClickable ? (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenIssue(act, issueKey)}
                                    disabled={isLoadingThis}
                                    title={`[${issueKey}] ${issueTitle || ""} — ${compactSummary}`}
                                    className="inline-flex items-center gap-1 min-w-0 max-w-[45%] hover:underline cursor-pointer text-left"
                                  >
                                    <span
                                      className={`font-mono shrink-0 ${
                                        isMinimalUi
                                          ? "text-[var(--min-text-secondary)]"
                                          : "text-slate-700 font-semibold"
                                      }`}
                                    >
                                      {issueKey}
                                    </span>
                                    {issueTitle && (
                                      <span className="truncate opacity-80">{issueTitle}</span>
                                    )}
                                  </button>
                                ) : (
                                  <span className="font-mono line-through shrink-0">
                                    {issueKey}
                                  </span>
                                ))}
                              <span
                                className="truncate opacity-75"
                                title={compactSummary}
                              >
                                {compactSummary}
                              </span>
                            </div>
                            <span
                              className="stream-update__meta text-[11px] text-gray-400 shrink-0 tabular-nums"
                              title={formatTimestamp(act.created_at, settings, true)}
                            >
                              {formatActivityTimestamp(act.created_at, settings)}
                            </span>
                          </div>
                        </li>
                      );
                    }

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
                                  : "hover:bg-indigo-50/30"
                              }`
                        }
                      >
                        <div className="stream-update space-y-1.5">
                          {/* 1段目: 操作者・アクションバッジ・優先度高チップ・時刻 */}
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

                              {/* 〇〇さんが 課題を [コメント / 課題を追加] */}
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
                                {/* 優先度「高」の課題へのコメント・新規起票のみ、一覧と統一した淡いローズの「↑ 高」チップを付与 */}
                                {isHighPriority && (
                                  <span
                                    className={
                                      isMinimalUi
                                        ? "inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-rose-500/12 text-[var(--min-danger)] shrink-0"
                                        : "inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-rose-50 text-rose-600 border border-rose-200 shrink-0"
                                    }
                                    title="優先度: 高の課題"
                                  >
                                    <ArrowUp className="w-3 h-3 shrink-0" />
                                    <span>高</span>
                                  </span>
                                )}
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
