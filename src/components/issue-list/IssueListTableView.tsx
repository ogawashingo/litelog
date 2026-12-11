// 課題一覧のPC・タブレット用テーブルビュー
"use client";

import React from "react";
import { ChevronDown, FolderTree, Paperclip, Pin } from "lucide-react";
import {
  Issue,
  IssuePriority,
  IssueStatus,
  IssueType,
  SystemSettings,
  User,
} from "@/types";
import { ISSUE_STATUS_CONFIG } from "@/components/IssueBadge";
import { useUser } from "@/components/UserContext";
import { getUserInitials } from "@/lib/userUtils";
import { DatePicker } from "@/components/DatePicker";
import CommentPreviewBadge from "@/components/CommentPreviewBadge";
import RelatedIssuesBadge from "@/components/RelatedIssuesBadge";
import IssueAlertBadge from "@/components/IssueAlertBadge";
import { buildIssueRowMeta, QuickViewMode } from "./issueListUtils";
import IssueListEmptyState from "./IssueListEmptyState";

interface IssueListTableViewProps {
  isLoading: boolean;
  quickView: QuickViewMode;
  totalDisplayedCount: number;
  paginatedIssues: Issue[];
  issueById: Map<number, Issue>;
  childrenByParentId: Map<number, Issue[]>;
  users: User[];
  settings: SystemSettings | null | undefined;
  onSelectIssue: (issue: Issue) => void;
  onUpdateType?: (issueId: number, type: IssueType) => void;
  onUpdateStatus: (issueId: number, status: IssueStatus) => void;
  onUpdateAssignee?: (issueId: number, assigneeId: number | null) => void;
  onUpdatePriority?: (issueId: number, priority: IssuePriority) => void;
  onUpdateDueDate?: (issueId: number, dueDate: string | null) => void;
  onTogglePin?: (issueId: number, nextPinned: boolean) => void;
}

export default function IssueListTableView({
  isLoading,
  quickView,
  totalDisplayedCount,
  paginatedIssues,
  issueById,
  childrenByParentId,
  users,
  settings,
  onSelectIssue,
  onUpdateType,
  onUpdateStatus,
  onUpdateAssignee,
  onUpdatePriority,
  onUpdateDueDate,
  onTogglePin,
}: IssueListTableViewProps) {
  const { isMinimalUi } = useUser();

  // 新UI（C案）用のステータス極小ドット配色（塗りつぶしピルの代わりに1色ドットで視認性を保つ）
  const minimalStatusDotColor: Record<IssueStatus, string> = {
    open: "bg-[#C84B31]",
    in_progress: "bg-[#D97706]",
    resolved: "bg-[#2E7D5B]",
    closed: "bg-[#A8A29E]",
  };

  return (
    <div className="hidden md:block overflow-x-auto">
      <table className="w-full table-fixed min-w-[1020px] text-left text-sm border-collapse">
        <thead>
          <tr
            className={
              isMinimalUi
                ? "bg-transparent border-b border-[var(--min-border)] text-[var(--min-text-subtle)] font-medium text-[12px]"
                : "bg-slate-50/90 border-b border-slate-200 text-slate-600 font-bold text-xs uppercase tracking-wider"
            }
          >
            <th className="py-2.5 px-2.5 w-24 whitespace-nowrap">種別</th>
            <th className="py-2.5 px-3">件名</th>
            <th className="py-2.5 px-2 w-28 text-left whitespace-nowrap">
              <span className="sr-only">コメント・関連課題・添付</span>
            </th>
            <th className="py-2.5 px-2.5 w-36 whitespace-nowrap">担当者</th>
            <th className="py-2.5 px-2.5 w-32 whitespace-nowrap">状態</th>
            <th className="py-2.5 px-2 w-20 text-center whitespace-nowrap">優先度</th>
            <th className="py-2.5 px-2.5 w-[264px] whitespace-nowrap">期限日</th>
          </tr>
        </thead>
        <tbody className={isMinimalUi ? "divide-y divide-[var(--min-border-subtle)]" : "divide-y divide-slate-100"}>
          {isLoading ? (
            <tr>
              <td colSpan={7} className="py-12 text-center text-slate-400">
                <div className="flex flex-col items-center justify-center gap-2 animate-pulse">
                  <div className="w-8 h-8 rounded-full bg-slate-200" />
                  <div className="h-4 w-32 bg-slate-200 rounded" />
                </div>
              </td>
            </tr>
          ) : totalDisplayedCount === 0 ? (
            <tr>
              <td colSpan={7} className="py-12 text-center text-slate-400">
                <IssueListEmptyState quickView={quickView} />
              </td>
            </tr>
          ) : (
            paginatedIssues.map((issue, index) => {
              const {
                dueInfo,
                isClosed,
                isPinned,
                issueAlert,
                nonOverdueAlert,
                isChild,
                isParent,
                childrenCount,
                unclosedChildrenCount,
                hasUnclosedChildren,
                completedChildrenCount,
                parentIssue,
              } = buildIssueRowMeta(issue, issueById, childrenByParentId, settings);

              const assigneeColor = issue.assignee_color || "#4f46e5";
              // 未完了の優先度「高」のみ優先度チップに色をつける（行全体はシンプルフラットを維持）
              const isHighPriorityActive = issue.priority === "high" && !isClosed;

              // 行の背景色（新UIでは色分けを廃止して白／ダーク統一、現行UIは従来の塗り分けを維持）
              const rowBgClass = isMinimalUi
                ? isClosed
                  ? "bg-transparent opacity-55 hover:bg-[var(--min-surface-subtle)]"
                  : "bg-transparent hover:bg-[var(--min-surface-subtle)]"
                : isClosed
                ? "bg-slate-50/60 text-slate-400 hover:bg-slate-100/60"
                : issueAlert?.level === "critical"
                ? "bg-rose-50/15 hover:bg-rose-50/35"
                : issueAlert?.level === "warning"
                ? "bg-amber-50/15 hover:bg-amber-50/35"
                : issueAlert?.level === "caution"
                ? "bg-purple-50/15 hover:bg-purple-50/35"
                : isPinned
                ? "bg-amber-50/40 hover:bg-amber-50/70"
                : hasUnclosedChildren
                ? "issue-parent-row bg-indigo-50/30 hover:bg-indigo-50/60"
                : isChild
                ? "bg-white hover:bg-indigo-50/20"
                : "hover:bg-indigo-50/40";

              return (
                <tr
                  key={issue.id}
                  className={`transition-colors group ${rowBgClass}`}
                >
                  {/* 種別（1行のシンプルなバッジ表示・クリックで直接変更可能） */}
                  <td className="py-2 px-2.5 whitespace-nowrap">
                    <div className="group/type relative inline-flex items-center w-[76px]">
                      <select
                        value={issue.issue_type}
                        aria-label="課題の種別"
                        onChange={(e) => {
                          onUpdateType?.(issue.id, e.target.value as IssueType);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className={
                          isMinimalUi
                            ? "appearance-none w-full h-6 text-xs leading-none font-normal rounded px-2 text-left border border-transparent bg-transparent text-[var(--min-text-muted)] hover:bg-[var(--min-surface-hover)] hover:text-[var(--min-text)] cursor-pointer transition-colors focus:outline-hidden"
                            : `appearance-none w-full h-6 text-xs leading-none font-semibold rounded-md px-3.5 text-center [text-align-last:center] border cursor-pointer transition-colors focus:outline-hidden focus:ring-1 focus:ring-indigo-500 ${
                                issue.issue_type === "task"
                                  ? "bg-indigo-50/90 text-indigo-700 border-indigo-200/70 hover:bg-indigo-100 hover:border-indigo-300"
                                  : issue.issue_type === "bug"
                                  ? "bg-rose-50/90 text-rose-700 border-rose-200/70 hover:bg-rose-100 hover:border-rose-300"
                                  : issue.issue_type === "request"
                                  ? "bg-amber-50/90 text-amber-700 border-amber-200/70 hover:bg-amber-100 hover:border-amber-300"
                                  : "bg-violet-50/90 text-violet-700 border-violet-200/70 hover:bg-violet-100 hover:border-violet-300"
                              }`
                        }
                        title={`種別: ${
                          issue.issue_type === "task"
                            ? "タスク"
                            : issue.issue_type === "bug"
                            ? "バグ"
                            : issue.issue_type === "request"
                            ? "要望"
                            : "その他"
                        }`}
                      >
                        <option value="task" className="text-slate-900 bg-white">
                          タスク
                        </option>
                        <option value="bug" className="text-slate-900 bg-white">
                          バグ
                        </option>
                        <option value="request" className="text-slate-900 bg-white">
                          要望
                        </option>
                        <option value="other" className="text-slate-900 bg-white">
                          その他
                        </option>
                      </select>
                      <ChevronDown
                        className={`w-3 h-3 right-1.5 absolute shrink-0 pointer-events-none opacity-0 group-hover/type:opacity-75 group-focus-within/type:opacity-75 transition-opacity ${
                          isMinimalUi
                            ? "text-[var(--min-text-muted)]"
                            : issue.issue_type === "task"
                            ? "text-indigo-700"
                            : issue.issue_type === "bug"
                            ? "text-rose-700"
                            : issue.issue_type === "request"
                            ? "text-amber-700"
                            : "text-violet-700"
                        }`}
                      />
                    </div>
                  </td>

                  {/* 件名 */}
                  <td className="py-2 px-3 min-w-[260px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <a
                        href={`/issues/${issue.issue_key}`}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey) {
                            e.preventDefault();
                            onSelectIssue(issue);
                          }
                        }}
                        title={
                          parentIssue
                            ? `[${issue.issue_key}] ${issue.title}\n親課題: [${parentIssue.issue_key}] ${parentIssue.title}`
                            : `[${issue.issue_key}] ${issue.title}`
                        }
                        className={`text-left font-normal hover:text-indigo-700 transition-colors min-w-0 flex-1 cursor-pointer text-sm ${
                          isClosed ? "text-slate-500" : "text-slate-800"
                        }`}
                      >
                        <span
                          className={`line-clamp-2 break-words leading-snug ${
                            isClosed ? "line-through" : ""
                          }`}
                        >
                          {issue.title}
                        </span>
                      </a>

                      {/* 親課題の子課題進捗バッジ */}
                      {isParent && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold border whitespace-nowrap ${
                              hasUnclosedChildren
                                ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                : "bg-slate-100 text-slate-500 border-slate-200"
                            }`}
                            title={
                              hasUnclosedChildren
                                ? `子課題: ${completedChildrenCount}/${childrenCount} 完了（未完了 ${unclosedChildrenCount}件）`
                                : `子課題: ${completedChildrenCount}/${childrenCount} すべて完了`
                            }
                          >
                            <FolderTree className="w-3 h-3 shrink-0" />
                            <span>
                              {completedChildrenCount}/{childrenCount}
                            </span>
                          </span>
                        </div>
                      )}

                      {/* ピン留めボタン（ピン済みは常時表示、未ピンは行ホバー時のみ表示） */}
                      {!isClosed && onTogglePin && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePin(issue.id, !isPinned);
                          }}
                          title={
                            isPinned
                              ? "ピン留め（上部固定）を解除"
                              : "一覧の最上部に固定（通知なし・完了で自動解除）"
                          }
                          aria-label={
                            isPinned
                              ? `${issue.issue_key}のピン留めを解除`
                              : `${issue.issue_key}を上部にピン留め`
                          }
                          aria-pressed={isPinned}
                          className={`p-1 rounded-md shrink-0 transition-all cursor-pointer spring-bounce hover:scale-115 active:scale-90 focus-visible:opacity-100 ${
                            isPinned
                              ? "text-amber-500 hover:text-amber-600 hover:bg-amber-100/70 opacity-100"
                              : "text-slate-400 opacity-0 group-hover:opacity-100 hover:text-amber-500 hover:bg-amber-50"
                          }`}
                        >
                          <Pin
                            className={`w-3.5 h-3.5 transition-transform ${
                              isPinned ? "fill-amber-400 rotate-[-15deg] scale-110" : ""
                            }`}
                          />
                        </button>
                      )}
                    </div>
                  </td>

                  {/* コメント・関連課題・添付（固定幅スロットで縦ラインを揃え、片方のみでもズレない配置） */}
                  <td className="hidden md:table-cell py-2 px-2 whitespace-nowrap text-left">
                    {(Boolean(issue.comment_count && issue.comment_count > 0) ||
                      Boolean(issue.related_count && issue.related_count > 0) ||
                      Boolean(issue.attachment_count && issue.attachment_count > 0)) && (
                      <div className="inline-flex items-center gap-1">
                        {/* スロット1: コメント数 */}
                        <span className="inline-flex items-center justify-start w-9 shrink-0">
                          {Boolean(issue.comment_count && issue.comment_count > 0) && (
                            <CommentPreviewBadge
                              issueId={issue.id}
                              commentCount={issue.comment_count}
                              latestCommentContent={issue.latest_comment_content}
                              latestCommentCreatedAt={issue.latest_comment_created_at}
                              latestCommentUserName={issue.latest_comment_user_name}
                              latestCommentUserColor={issue.latest_comment_user_color}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                onSelectIssue(issue);
                              }}
                              placement={index < 2 ? "bottom" : "top"}
                            />
                          )}
                        </span>
                        {/* スロット2: 関連課題数 */}
                        <span className="inline-flex items-center justify-start w-9 shrink-0">
                          {Boolean(issue.related_count && issue.related_count > 0) && (
                            <RelatedIssuesBadge
                              relatedCount={issue.related_count}
                              relatedKeys={issue.related_issue_keys}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                onSelectIssue(issue);
                              }}
                              placement={index < 2 ? "bottom" : "top"}
                            />
                          )}
                        </span>
                        {/* スロット3: 添付ファイル数 */}
                        <span className="inline-flex items-center justify-start w-8 shrink-0">
                          {Boolean(issue.attachment_count && issue.attachment_count > 0) && (
                            <span
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200"
                              title={`添付ファイル ${issue.attachment_count}件`}
                            >
                              <Paperclip className="w-3 h-3 text-slate-500" />
                              <span>{issue.attachment_count}</span>
                            </span>
                          )}
                        </span>
                      </div>
                    )}
                  </td>

                  {/* 担当者（新UIでは丸アイコンを外し、名前だけのすっきり表示） */}
                  <td className="hidden md:table-cell py-2 px-2.5 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      {!isMinimalUi && (
                        <div
                          style={{ backgroundColor: issue.assignee_id ? assigneeColor : "#cbd5e1" }}
                          className="w-6 h-6 rounded-full text-white flex items-center justify-center text-[10px] font-bold shrink-0"
                          title={issue.assignee_name || "未割当"}
                        >
                          {getUserInitials(issue.assignee_name)}
                        </div>
                      )}
                      <select
                        value={issue.assignee_id || ""}
                        onChange={(e) => {
                          const nextId = e.target.value ? Number(e.target.value) : null;
                          onUpdateAssignee?.(issue.id, nextId);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className={
                          isMinimalUi
                            ? `text-[13px] bg-transparent hover:bg-[var(--min-surface-hover)] border border-transparent rounded px-1 py-0.5 cursor-pointer focus:outline-hidden min-w-0 flex-1 truncate ${
                                issue.assignee_id
                                  ? "text-[var(--min-text-secondary)] font-normal"
                                  : "text-[var(--min-text-subtle)] font-normal"
                              }`
                            : "text-sm bg-transparent hover:bg-slate-100 border border-transparent hover:border-slate-300 rounded px-1 py-0.5 text-slate-700 font-medium cursor-pointer focus:outline-hidden focus:ring-1 focus:ring-indigo-500 min-w-0 flex-1 truncate"
                        }
                      >
                        <option value="">未割当</option>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </td>

                  {/* 状態 ＆ 停滞・未着手等のアラートバッジ（幅・高さ・ピル形状を統一して縦揃え表示） */}
                  <td className="hidden md:table-cell py-2 px-2.5 whitespace-nowrap text-left">
                    <div className="flex flex-col items-stretch gap-1 w-[104px]">
                      <div className="relative flex items-center w-full">
                        {isMinimalUi && (
                          <span
                            className={`w-2 h-2 rounded-full left-2 absolute shrink-0 pointer-events-none ${minimalStatusDotColor[issue.status]}`}
                          />
                        )}
                        <select
                          value={issue.status}
                          aria-label="課題の状態"
                          onChange={(e) => {
                            const nextStatus = e.target.value as IssueStatus;
                            if (nextStatus === "closed" && hasUnclosedChildren) {
                              alert(
                                `未完了の子課題が ${unclosedChildrenCount} 件存在するため、親課題を完了にすることはできません。`
                              );
                              return;
                            }
                            onUpdateStatus(issue.id, nextStatus);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className={
                            isMinimalUi
                              ? "appearance-none w-full h-6 text-xs leading-none font-medium rounded pl-6 pr-5 text-left border border-transparent bg-transparent text-[var(--min-text)] hover:bg-[var(--min-surface-hover)] cursor-pointer transition-colors focus:outline-hidden"
                              : `appearance-none w-full h-6 text-xs leading-none font-semibold rounded-full pl-5 pr-5 text-center [text-align-last:center] border cursor-pointer transition-colors ${
                                  ISSUE_STATUS_CONFIG[issue.status].bg
                                } ${ISSUE_STATUS_CONFIG[issue.status].text} ${
                                  ISSUE_STATUS_CONFIG[issue.status].border
                                } focus:outline-hidden focus:ring-1 focus:ring-indigo-500`
                          }
                          title={
                            hasUnclosedChildren
                              ? `未完了の子課題が ${unclosedChildrenCount} 件あるため完了にできません`
                              : undefined
                          }
                        >
                          <option value="open" className="text-slate-900 bg-white">
                            未対応
                          </option>
                          <option value="in_progress" className="text-slate-900 bg-white">
                            処理中
                          </option>
                          <option value="resolved" className="text-slate-900 bg-white">
                            処理済み
                          </option>
                          <option
                            value="closed"
                            disabled={hasUnclosedChildren}
                            className="text-slate-900 bg-white"
                            title={
                              hasUnclosedChildren
                                ? `未完了の子課題が ${unclosedChildrenCount} 件あるため完了にできません`
                                : undefined
                            }
                          >
                            完了
                          </option>
                        </select>
                        <ChevronDown
                          className={`w-3 h-3 right-2 absolute shrink-0 pointer-events-none ${
                            isMinimalUi
                              ? "opacity-40 text-[var(--min-text-muted)]"
                              : `opacity-75 ${ISSUE_STATUS_CONFIG[issue.status].text}`
                          }`}
                        />
                      </div>
                      {/* 期限超過以外のアラートバッジ（新UIでは期限列と重複する「明日/本日締切」を非表示） */}
                      {nonOverdueAlert && (!isMinimalUi || nonOverdueAlert.type !== "unstarted") && (
                        <IssueAlertBadge
                          alert={nonOverdueAlert}
                          size="sm"
                          shape="pill"
                          compact
                          className="w-full"
                        />
                      )}
                    </div>
                  </td>

                  {/* 優先度（未完了の「↑ 高」だけ色をつけ、「中・低」は無色フラットに抑える） */}
                  <td className="hidden md:table-cell py-2 px-2 whitespace-nowrap text-center">
                    <select
                      value={issue.priority}
                      onChange={(e) => {
                        onUpdatePriority?.(issue.id, e.target.value as IssuePriority);
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className={
                        isMinimalUi
                          ? `priority-select ${
                              isHighPriorityActive ? "priority-select-high" : ""
                            } text-xs rounded px-1.5 py-0.5 border border-transparent bg-transparent hover:bg-[var(--min-surface-hover)] cursor-pointer transition-colors focus:outline-hidden ${
                              isHighPriorityActive
                                ? "text-[var(--min-danger)] font-semibold"
                                : "text-[var(--min-text-muted)] font-normal"
                            }`
                          : `priority-select ${
                              isHighPriorityActive ? "priority-select-high" : ""
                            } text-xs rounded-md px-1.5 py-0.5 border cursor-pointer transition-colors focus:outline-hidden focus:ring-1 focus:ring-indigo-500 ${
                              isHighPriorityActive
                                ? "bg-rose-50 text-rose-600 border-rose-200 font-semibold hover:bg-rose-100"
                                : "bg-transparent text-slate-500 border-transparent font-normal hover:bg-slate-100 hover:border-slate-200"
                            }`
                      }
                      title={`優先度: ${
                        issue.priority === "high"
                          ? "高"
                          : issue.priority === "medium"
                          ? "中"
                          : "低"
                      }`}
                    >
                      <option value="high" className="text-slate-900 bg-white">↑ 高</option>
                      <option value="medium" className="text-slate-900 bg-white">→ 中</option>
                      <option value="low" className="text-slate-900 bg-white">↓ 低</option>
                    </select>
                  </td>

                  {/* 期限日 */}
                  <td className="hidden md:table-cell py-2 px-2.5 whitespace-nowrap text-sm">
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <DatePicker
                        value={issue.due_date}
                        onChange={(nextDate) => {
                          onUpdateDueDate?.(issue.id, nextDate);
                        }}
                        placeholder="期限日未設定"
                        variant={isMinimalUi ? "minimal" : "default"}
                        statusHighlight={
                          dueInfo.isOverdue && !isClosed
                            ? "overdue"
                            : dueInfo.isToday && !isClosed
                            ? "today"
                            : "normal"
                        }
                        badge={
                          issue.due_date ? (
                            <span
                              className={
                                isMinimalUi
                                  ? `text-xs shrink-0 tabular-nums ${
                                      dueInfo.isOverdue && !isClosed
                                        ? "text-[var(--min-danger)] font-semibold"
                                        : (dueInfo.isToday || dueInfo.diffDays === 1) && !isClosed
                                        ? "text-[var(--min-warning)] font-medium"
                                        : "text-[var(--min-text-subtle)]"
                                    }`
                                  : `text-xs px-2 py-0.5 rounded-full font-semibold shrink-0 ${
                                      dueInfo.isOverdue && !isClosed
                                        ? "bg-rose-100 text-rose-700 font-bold"
                                        : dueInfo.isToday && !isClosed
                                        ? "bg-amber-100 text-amber-700 font-bold"
                                        : "bg-slate-100 text-slate-600"
                                    }`
                              }
                            >
                              {dueInfo.isOverdue
                                ? `${dueInfo.diffDays}日超過`
                                : dueInfo.isToday
                                ? "本日"
                                : dueInfo.diffDays === 1
                                ? "明日"
                                : `残${dueInfo.diffDays}日`}
                            </span>
                          ) : null
                        }
                      />
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
