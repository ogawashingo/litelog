// データバックアップ・復元モーダルコンポーネント（Modern Web Guidance: dialog 準拠）
"use client";

import React, { useState, useRef, useEffect } from "react";
import { X } from "lucide-react";
import { UserFacingError, createApiError, getSafeErrorMessage } from "@/lib/clientError";

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRestored: () => void;
}

export default function BackupModal({ isOpen, onClose, onRestored }: BackupModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  // ネイティブ <dialog> の表示制御（showModal / close）
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else {
      if (dialog.open) {
        dialog.close();
      }
    }
  }, [isOpen]);

  // Escキーキャンセル時の状態同期
  const handleCancel = (e: React.SyntheticEvent) => {
    e.preventDefault();
    onClose();
  };

  // 背景（Backdrop）クリック時のLight Dismiss
  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      onClose();
    }
  };

  // JSONエクスポート処理
  const handleExport = async () => {
    try {
      setIsExporting(true);
      setMessage(null);

      const res = await fetch("/api/backup");
      if (!res.ok) throw await createApiError(res, "バックアップデータの取得に失敗しました");

      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);

      const a = document.createElement("a");
      const dateStr = new Date().toISOString().split("T")[0];
      a.href = url;
      a.download = `litelog-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setMessage({ text: "バックアップファイルをダウンロードしました", isError: false });
    } catch (err: unknown) {
      setMessage({
        text: getSafeErrorMessage(err, "エクスポートに失敗しました"),
        isError: true,
      });
    } finally {
      setIsExporting(false);
    }
  };

  // JSONインポート処理
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!confirm("データを復元すると、現在のデータはバックアップファイルの内容で上書きされます。よろしいですか？")) {
      e.target.value = "";
      return;
    }

    try {
      setIsImporting(true);
      setMessage(null);

      const text = await file.text();
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new UserFacingError("有効なJSON形式のバックアップファイルを選択してください");
      }

      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(json),
      });

      if (!res.ok) {
        throw await createApiError(res, "インポートに失敗しました");
      }

      setMessage({ text: "データを正常に復元しました！", isError: false });
      setTimeout(() => {
        onRestored();
        onClose();
      }, 1000);
    } catch (err: unknown) {
      setMessage({
        text: getSafeErrorMessage(err, "ファイルの読み込みまたは復元に失敗しました"),
        isError: true,
      });
    } finally {
      setIsImporting(false);
      e.target.value = "";
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
      aria-labelledby="backup-modal-title"
      className="m-auto rounded-lg p-0 backdrop:bg-black/40 outline-none bg-transparent"
    >
      <div
        className="bg-[var(--min-surface)] text-[var(--min-text)] rounded-lg border border-[var(--min-border)] shadow-xl w-[min(92vw,28rem)] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* モーダルヘッダー（フラット見出し） */}
        <div className="px-5 py-4 border-b border-[var(--min-border)] flex items-center justify-between gap-3">
          <h3 id="backup-modal-title" className="font-semibold text-base text-[var(--min-text)]">
            データバックアップ・復元
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="p-1 rounded text-[var(--min-text-muted)] hover:text-[var(--min-text)] hover:bg-[var(--min-surface-hover)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* モーダル本体 */}
        <div className="px-5 py-4 space-y-5">
          <p className="text-xs text-[var(--min-text-muted)] leading-relaxed">
            プロジェクト・課題・コメント・履歴を1つのJSONファイルとして保存・復元できます。
          </p>

          {message && (
            <div
              className={`px-3 py-2.5 rounded-md border text-xs font-medium ${
                message.isError
                  ? "border-[var(--min-danger)] text-[var(--min-danger)] bg-[var(--min-surface-subtle)]"
                  : "border-[var(--min-border)] text-[var(--min-text)] bg-[var(--min-surface-subtle)]"
              }`}
            >
              {message.text}
            </div>
          )}

          {/* バックアップ作成・復元セクション（ヘアライン区切り） */}
          <div className="divide-y divide-[var(--min-border-subtle)] border-y border-[var(--min-border-subtle)]">
            {/* エクスポート */}
            <div className="py-4 space-y-2.5">
              <div>
                <h4 className="font-semibold text-xs text-[var(--min-text)]">
                  バックアップの作成（エクスポート）
                </h4>
                <p className="text-[11px] text-[var(--min-text-muted)] mt-0.5">
                  現在の全データをJSONファイルとしてダウンロードします。
                </p>
              </div>
              <button
                type="button"
                onClick={handleExport}
                disabled={isExporting}
                className="w-full py-2 px-3 rounded-md bg-[var(--min-accent)] hover:bg-[var(--min-accent-hover)] text-[var(--min-accent-fg)] text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isExporting ? "エクスポート中..." : "JSONファイルをダウンロード"}
              </button>
            </div>

            {/* インポート */}
            <div className="py-4 space-y-2.5">
              <div>
                <h4 className="font-semibold text-xs text-[var(--min-text)]">
                  データの復元（インポート）
                </h4>
                <p className="text-[11px] text-[var(--min-text-muted)] mt-0.5">
                  保存済みのバックアップJSONファイルを選択して上書き復元します。
                </p>
              </div>
              <label className="w-full flex items-center justify-center py-2 px-3 rounded-md border border-[var(--min-border)] bg-transparent hover:bg-[var(--min-surface-hover)] text-[var(--min-text)] text-xs font-medium transition-colors cursor-pointer">
                <span>{isImporting ? "復元中..." : "ファイルを選択して復元"}</span>
                <input
                  type="file"
                  accept=".json"
                  onChange={handleFileChange}
                  disabled={isImporting}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* フッター */}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-md border border-[var(--min-border)] text-xs font-medium text-[var(--min-text-secondary)] hover:bg-[var(--min-surface-hover)] hover:text-[var(--min-text)] transition-colors cursor-pointer"
            >
              閉じる
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
