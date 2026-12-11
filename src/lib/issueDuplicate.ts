// 課題複製（同一プロジェクト・別プロジェクト・子課題・添付ファイル複製対応）の共通ビジネスロジック
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  ATTACHMENTS_DIR,
  canUserAccessProject,
  deleteAttachmentFilesOnDisk,
  resolveSafeAttachmentPath,
} from "./db";
import {
  getIssueDetailRecord,
  getIssueWithProjectByIdOrKey,
  isIssueProjectArchived,
} from "./issueDetailQueries";
import { createIssueCreatedNotifications } from "./notificationUtils";
import { MAX_LENGTHS, validateMaxLength } from "./validation";

export interface DuplicateIssueActor {
  id: number;
  role_type?: string | null;
  is_admin?: number;
}

export interface DuplicateIssueOptions {
  sourceIdOrKey: string | number;
  actor: DuplicateIssueActor;
  /** 複製後の件名（省略時は「[コピー] 元の件名」） */
  title?: string;
  /** 複製先プロジェクトID（省略時は複製元と同一プロジェクト） */
  targetProjectId?: number;
  /** 担当者を引き継ぐか（デフォルト: true） */
  includeAssignee?: boolean;
  /** 開始日・期限日を引き継ぐか（デフォルト: false＝クリア） */
  includeDates?: boolean;
  /** 親課題の紐付けを引き継ぐか（同一プロジェクト時のみ有効、デフォルト: true） */
  includeParent?: boolean;
  /** 直接の子課題も一緒に複製するか（デフォルト: false） */
  includeChildren?: boolean;
  /** 課題に紐づく添付ファイルも複製するか（デフォルト: false） */
  includeAttachments?: boolean;
  /** 複製元の課題と双方向の関連課題リンクを自動作成するか（デフォルト: false、複製元がアーカイブ済みの場合は無視） */
  linkToSource?: boolean;
  /** 添付ファイル保存ディレクトリ（テスト差し替え用、省略時は ATTACHMENTS_DIR） */
  attachmentsDir?: string;
}

export type DuplicateIssueResult =
  | {
      ok: true;
      issue: Record<string, unknown>;
      duplicatedChildrenCount: number;
      duplicatedAttachmentsCount: number;
      linkedToSource: boolean;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

interface AttachmentRow {
  id: number;
  file_name: string;
  stored_name: string;
  file_size: number;
  mime_type: string;
}

interface ChildIssueRow {
  id: number;
  issue_key: string;
  title: string;
  description: string | null;
  issue_type: string;
  priority: string;
  assignee_id: number | null;
  start_date: string | null;
  due_date: string | null;
}

/**
 * 複製時のデフォルト件名を生成する（文字数上限を超えないよう安全に調整）
 */
export function buildDefaultDuplicateTitle(originalTitle: string): string {
  const prefix = "[コピー] ";
  const cleanOriginal = String(originalTitle || "").trim();
  const maxBodyLen = Math.max(1, MAX_LENGTHS.ISSUE_TITLE - prefix.length);
  const body =
    cleanOriginal.length > maxBodyLen
      ? cleanOriginal.slice(0, maxBodyLen)
      : cleanOriginal;
  return `${prefix}${body}`;
}

/**
 * 課題に紐づく添付ファイルを複製し、本文中の /api/attachments/<id> 参照を新IDへ書き換える
 */
function copyIssueAttachments(
  db: DatabaseSync,
  params: {
    sourceIssueId: number;
    targetIssueId: number;
    actorId: number;
    description: string;
    attachmentsDir: string;
    copiedStoredNames: string[];
  }
): { updatedDescription: string; copiedCount: number } {
  const sourceAttachments = db
    .prepare(
      `
      SELECT id, file_name, stored_name, file_size, mime_type
      FROM attachments
      WHERE issue_id = ? AND comment_id IS NULL
      ORDER BY created_at ASC, id ASC
    `
    )
    .all(params.sourceIssueId) as unknown as AttachmentRow[];

  if (sourceAttachments.length === 0) {
    return { updatedDescription: params.description, copiedCount: 0 };
  }

  if (params.attachmentsDir && !fs.existsSync(params.attachmentsDir)) {
    fs.mkdirSync(params.attachmentsDir, { recursive: true });
  }

  const insertAtt = db.prepare(`
    INSERT INTO attachments (issue_id, comment_id, user_id, file_name, stored_name, file_size, mime_type)
    VALUES (?, NULL, ?, ?, ?, ?, ?)
  `);

  const idMap = new Map<number, number>();
  let copiedCount = 0;

  for (const att of sourceAttachments) {
    const srcPath = resolveSafeAttachmentPath(att.stored_name, params.attachmentsDir);
    if (!srcPath || !fs.existsSync(srcPath)) {
      // ディスク上に実体が存在しない欠損レコードはスキップ
      continue;
    }

    const ext = path.extname(att.stored_name) || path.extname(att.file_name) || "";
    const safeExt = /^[.a-zA-Z0-9_-]{0,16}$/.test(ext) ? ext : "";
    const newStoredName = `${crypto.randomUUID()}${safeExt}`;
    const destPath = resolveSafeAttachmentPath(newStoredName, params.attachmentsDir);
    if (!destPath) {
      continue;
    }

    fs.copyFileSync(srcPath, destPath);
    params.copiedStoredNames.push(newStoredName);

    const res = insertAtt.run(
      params.targetIssueId,
      params.actorId,
      att.file_name,
      newStoredName,
      att.file_size,
      att.mime_type
    );
    const newAttId = Number(res.lastInsertRowid);
    idMap.set(att.id, newAttId);
    copiedCount += 1;
  }

  let updatedDescription = params.description;
  if (idMap.size > 0 && updatedDescription) {
    updatedDescription = updatedDescription.replace(
      /\/api\/attachments\/(\d+)/g,
      (fullMatch, oldIdStr: string) => {
        const mappedId = idMap.get(Number(oldIdStr));
        return mappedId ? `/api/attachments/${mappedId}` : fullMatch;
      }
    );
  }

  return { updatedDescription, copiedCount };
}

/**
 * 複製先プロジェクトで指定された担当者が有効なメンバーか検証し、無効なら null にフォールバックする
 */
function resolveDuplicatedAssigneeId(
  db: DatabaseSync,
  candidateAssigneeId: number | null,
  targetProjectId: number
): number | null {
  if (!candidateAssigneeId) return null;
  const user = db
    .prepare("SELECT id, role_type, is_admin FROM users WHERE id = ?")
    .get(candidateAssigneeId) as
    | { id: number; role_type?: string | null; is_admin?: number }
    | undefined;
  if (!user) return null;

  const canAccess = canUserAccessProject(
    db,
    user.id,
    targetProjectId,
    user.role_type ?? undefined,
    user.is_admin
  );
  return canAccess ? user.id : null;
}

/**
 * 指定された課題を複製する（排他トランザクション内で採番・登録・通知・履歴記録を一括実行）
 */
export function duplicateIssue(
  db: DatabaseSync,
  options: DuplicateIssueOptions
): DuplicateIssueResult {
  const {
    sourceIdOrKey,
    actor,
    includeAssignee = true,
    includeDates = false,
    includeParent = true,
    includeChildren = false,
    includeAttachments = false,
    linkToSource = false,
    attachmentsDir = ATTACHMENTS_DIR,
  } = options;

  const idStr = String(sourceIdOrKey ?? "").trim();
  if (!idStr) {
    return { ok: false, status: 400, error: "複製元の課題IDが不正です" };
  }

  // 1. 複製元課題の存在・アクセス権チェック
  const sourceIssue = getIssueWithProjectByIdOrKey(db, idStr);
  if (!sourceIssue) {
    return { ok: false, status: 404, error: "複製元の課題が見つかりません" };
  }

  if (
    !canUserAccessProject(
      db,
      actor.id,
      Number(sourceIssue.project_id),
      actor.role_type ?? undefined,
      actor.is_admin
    )
  ) {
    return {
      ok: false,
      status: 403,
      error: "この課題を複製する権限がありません（プロジェクトメンバーではありません）",
    };
  }

  // 2. 複製先プロジェクトの存在・アクセス権・アーカイブ状態チェック
  const resolvedTargetProjectId =
    options.targetProjectId !== undefined && options.targetProjectId !== null
      ? Number(options.targetProjectId)
      : Number(sourceIssue.project_id);

  if (!Number.isInteger(resolvedTargetProjectId) || resolvedTargetProjectId <= 0) {
    return { ok: false, status: 400, error: "複製先プロジェクトの指定が不正です" };
  }

  const targetProject = db
    .prepare("SELECT id, key, name, is_archived FROM projects WHERE id = ?")
    .get(resolvedTargetProjectId) as
    | { id: number; key: string; name: string; is_archived?: number }
    | undefined;

  if (!targetProject) {
    return { ok: false, status: 404, error: "指定された複製先プロジェクトが見つかりません" };
  }

  if (
    !canUserAccessProject(
      db,
      actor.id,
      targetProject.id,
      actor.role_type ?? undefined,
      actor.is_admin
    )
  ) {
    return {
      ok: false,
      status: 403,
      error: "複製先プロジェクトに課題を作成する権限がありません（プロジェクトメンバーではありません）",
    };
  }

  if (
    isIssueProjectArchived({
      project_is_archived: targetProject.is_archived,
      project_name: targetProject.name,
    })
  ) {
    return {
      ok: false,
      status: 403,
      error: "アーカイブ済みのプロジェクトには課題を複製できません（読み取り専用）",
    };
  }

  // 3. 件名の正規化・バリデーション
  const rawTitle =
    options.title !== undefined && options.title !== null
      ? String(options.title).trim()
      : buildDefaultDuplicateTitle(sourceIssue.title);

  if (!rawTitle) {
    return { ok: false, status: 400, error: "複製後の件名は必須です" };
  }

  const titleLengthErr = validateMaxLength(rawTitle, MAX_LENGTHS.ISSUE_TITLE, "課題名");
  if (titleLengthErr) {
    return { ok: false, status: 400, error: titleLengthErr };
  }

  // 4. 引き継ぎ項目の解決
  const resolvedAssigneeId = includeAssignee
    ? resolveDuplicatedAssigneeId(db, sourceIssue.assignee_id, targetProject.id)
    : null;

  const isSameProject = targetProject.id === Number(sourceIssue.project_id);
  let resolvedParentId: number | null = null;
  if (includeParent && isSameProject && sourceIssue.parent_id) {
    const parentRow = db
      .prepare("SELECT id, project_id FROM issues WHERE id = ?")
      .get(sourceIssue.parent_id) as { id: number; project_id: number } | undefined;
    if (parentRow && parentRow.project_id === targetProject.id) {
      resolvedParentId = parentRow.id;
    }
  }

  const resolvedStartDate = includeDates ? sourceIssue.start_date : null;
  const resolvedDueDate = includeDates ? sourceIssue.due_date : null;
  const baseDescription = String(sourceIssue.description || "");

  // 子課題一覧の事前取得（includeChildren 指定時のみ）
  const sourceChildren: ChildIssueRow[] = includeChildren
    ? (db
        .prepare(
          `
          SELECT id, issue_key, title, description, issue_type, priority, assignee_id, start_date, due_date
          FROM issues
          WHERE parent_id = ?
          ORDER BY issue_number ASC, id ASC
        `
        )
        .all(sourceIssue.id) as unknown as ChildIssueRow[])
    : [];

  let newIssueId = 0;
  let duplicatedChildrenCount = 0;
  let duplicatedAttachmentsCount = 0;
  let linkedToSource = false;
  const copiedStoredNames: string[] = [];
  // 複製元プロジェクトがアーカイブ済みの場合は読み取り専用のためリンク作成を抑止する
  const canLinkToSource = !isIssueProjectArchived(sourceIssue);

  // 5. 排他トランザクションで採番・登録・添付コピー・子課題複製・通知作成を一括実行
  db.exec("BEGIN IMMEDIATE;");
  try {
    const maxNumRow = db
      .prepare(
        `
        SELECT COALESCE(MAX(issue_number), 0) AS max_num
        FROM issues
        WHERE project_id = ?
      `
      )
      .get(targetProject.id) as { max_num: number };

    let nextNum = maxNumRow.max_num + 1;
    const newIssueKey = `${targetProject.key}-${nextNum}`;

    const insertIssueStmt = db.prepare(`
      INSERT INTO issues (
        project_id, parent_id, assignee_id, created_by,
        issue_key, issue_number, title, description,
        issue_type, status, priority, resolution, start_date, due_date
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, NULL, ?, ?)
    `);

    const insertRes = insertIssueStmt.run(
      targetProject.id,
      resolvedParentId,
      resolvedAssigneeId,
      actor.id,
      newIssueKey,
      nextNum,
      rawTitle,
      baseDescription,
      sourceIssue.issue_type,
      sourceIssue.priority,
      resolvedStartDate,
      resolvedDueDate
    );
    newIssueId = Number(insertRes.lastInsertRowid);

    // 添付ファイルの複製および本文URL置換
    let finalDescription = baseDescription;
    if (includeAttachments) {
      const attResult = copyIssueAttachments(db, {
        sourceIssueId: sourceIssue.id,
        targetIssueId: newIssueId,
        actorId: actor.id,
        description: baseDescription,
        attachmentsDir,
        copiedStoredNames,
      });
      duplicatedAttachmentsCount += attResult.copiedCount;
      if (attResult.updatedDescription !== baseDescription) {
        finalDescription = attResult.updatedDescription;
        db.prepare("UPDATE issues SET description = ? WHERE id = ?").run(
          finalDescription,
          newIssueId
        );
      }
    }

    // アクティビティ履歴を記録
    const insertActivityStmt = db.prepare(`
      INSERT INTO activities (issue_id, user_id, action_type, content)
      VALUES (?, ?, 'created', ?)
    `);
    insertActivityStmt.run(
      newIssueId,
      actor.id,
      `課題 [${newIssueKey}] 「${rawTitle}」を [${sourceIssue.issue_key}] から複製しました`
    );

    // 複製元の課題と双方向の関連課題リンクを自動作成（無向ペアは小さいID→大きいIDに正規化）
    if (linkToSource && canLinkToSource && sourceIssue.id !== newIssueId) {
      const [normSourceId, normTargetId] =
        sourceIssue.id < newIssueId
          ? [sourceIssue.id, newIssueId]
          : [newIssueId, sourceIssue.id];
      db.prepare(
        `
        INSERT OR IGNORE INTO issue_links (source_issue_id, target_issue_id, link_type, created_by)
        VALUES (?, ?, 'related', ?)
      `
      ).run(normSourceId, normTargetId, actor.id);
      linkedToSource = true;

      db.prepare(
        `
        INSERT INTO activities (issue_id, user_id, action_type, content)
        VALUES (?, ?, 'updated', ?)
      `
      ).run(
        sourceIssue.id,
        actor.id,
        `課題 [${sourceIssue.issue_key}] と複製先の課題 [${newIssueKey}] を関連課題としてリンクしました`
      );
    }

    // 担当者アサイン通知・メンション通知の作成
    createIssueCreatedNotifications(db, {
      issueId: newIssueId,
      senderId: actor.id,
      assigneeId: resolvedAssigneeId,
      issueKey: newIssueKey,
      title: rawTitle,
      description: finalDescription,
      notifyUserIds: [],
    });

    // 子課題の一括複製
    for (const child of sourceChildren) {
      nextNum += 1;
      const childKey = `${targetProject.key}-${nextNum}`;
      const childAssigneeId = includeAssignee
        ? resolveDuplicatedAssigneeId(db, child.assignee_id, targetProject.id)
        : null;
      const childStartDate = includeDates ? child.start_date : null;
      const childDueDate = includeDates ? child.due_date : null;
      const childBaseDesc = String(child.description || "");

      const childInsertRes = insertIssueStmt.run(
        targetProject.id,
        newIssueId,
        childAssigneeId,
        actor.id,
        childKey,
        nextNum,
        child.title,
        childBaseDesc,
        child.issue_type,
        child.priority,
        childStartDate,
        childDueDate
      );
      const newChildId = Number(childInsertRes.lastInsertRowid);
      duplicatedChildrenCount += 1;

      let childFinalDesc = childBaseDesc;
      if (includeAttachments) {
        const childAttResult = copyIssueAttachments(db, {
          sourceIssueId: child.id,
          targetIssueId: newChildId,
          actorId: actor.id,
          description: childBaseDesc,
          attachmentsDir,
          copiedStoredNames,
        });
        duplicatedAttachmentsCount += childAttResult.copiedCount;
        if (childAttResult.updatedDescription !== childBaseDesc) {
          childFinalDesc = childAttResult.updatedDescription;
          db.prepare("UPDATE issues SET description = ? WHERE id = ?").run(
            childFinalDesc,
            newChildId
          );
        }
      }

      insertActivityStmt.run(
        newChildId,
        actor.id,
        `課題 [${childKey}] 「${child.title}」を [${child.issue_key}] から複製しました`
      );

      createIssueCreatedNotifications(db, {
        issueId: newChildId,
        senderId: actor.id,
        assigneeId: childAssigneeId,
        issueKey: childKey,
        title: child.title,
        description: childFinalDesc,
        notifyUserIds: [],
      });
    }

    db.exec("COMMIT;");
  } catch (txErr) {
    db.exec("ROLLBACK;");
    // ロールバック時はコピー済みの添付ファイル実体を削除して孤立ファイルを残さない
    if (copiedStoredNames.length > 0) {
      deleteAttachmentFilesOnDisk(copiedStoredNames, attachmentsDir);
    }
    throw txErr;
  }

  const createdIssue = getIssueDetailRecord(db, String(newIssueId), actor.id) as Record<
    string,
    unknown
  >;

  return {
    ok: true,
    issue: createdIssue,
    duplicatedChildrenCount,
    duplicatedAttachmentsCount,
    linkedToSource,
  };
}
