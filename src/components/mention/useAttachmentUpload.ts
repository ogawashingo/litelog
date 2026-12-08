// リッチテキストエディタのファイル添付（選択・ペースト・ドラッグ＆ドロップ）カスタムフック
"use client";

import React, { useState, useCallback } from "react";
import { Attachment } from "@/types";
import {
  isInlineImageMimeType,
  validateAttachmentBatchMeta,
} from "@/lib/attachmentPolicy";

interface UseAttachmentUploadParams {
  value: string;
  onChange: (value: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  issueId?: number;
  onAttachmentUploaded?: (attachment: Attachment) => void;
}

export function useAttachmentUpload({
  value,
  onChange,
  textareaRef,
  containerRef,
  issueId,
  onAttachmentUploaded,
}: UseAttachmentUploadParams) {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [isDragging, setIsDragging] = useState(false);

  // ファイルアップロード共通処理
  const uploadFiles = useCallback(
    async (files: File[]) => {
      if (!files || files.length === 0) return;

      // 送信前にクライアント側で件数・サイズ・拡張子・MIMEタイプを検証
      const preCheck = validateAttachmentBatchMeta(
        files.map((file) => ({
          name: file.name,
          size: file.size,
          type: file.type,
        }))
      );
      if (!preCheck.ok) {
        setUploadError(preCheck.error);
        return;
      }

      setIsUploading(true);
      setUploadError("");

      try {
        const formData = new FormData();
        if (issueId) {
          formData.append("issueId", String(issueId));
        }
        for (const file of files) {
          formData.append("file", file);
        }

        const res = await fetch("/api/attachments", {
          method: "POST",
          body: formData,
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setUploadError(err.error || "ファイルのアップロードに失敗しました");
          return;
        }

        const data = await res.json();
        const attachmentsList: Attachment[] = data.attachments || [data];

        // Markdown テキストをカーソル位置または末尾に挿入
        const markdownToInsert = attachmentsList
          .map((att) => {
            const isImg = isInlineImageMimeType(att.mime_type);
            return isImg
              ? `\n![${att.file_name}](${att.url})\n`
              : `\n[${att.file_name}](${att.url})\n`;
          })
          .join("");

        if (textareaRef.current) {
          const ta = textareaRef.current;
          const start = ta.selectionStart || 0;
          const end = ta.selectionEnd || 0;
          const before = value.slice(0, start);
          const after = value.slice(end);
          const nextVal = before + markdownToInsert + after;
          onChange(nextVal);
          setTimeout(() => {
            ta.focus();
            const newPos = start + markdownToInsert.length;
            ta.setSelectionRange(newPos, newPos);
          }, 50);
        } else {
          onChange(value + (value ? "\n" : "") + markdownToInsert);
        }

        if (onAttachmentUploaded) {
          for (const att of attachmentsList) {
            onAttachmentUploaded(att);
          }
        }
      } catch (err) {
        console.error("アップロードエラー:", err);
        setUploadError("通信エラーによりアップロードに失敗しました");
      } finally {
        setIsUploading(false);
      }
    },
    [issueId, value, onChange, textareaRef, onAttachmentUploaded]
  );

  // クリップボードからの画像ペースト検知 (Cmd/Ctrl + V)
  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      const filesToUpload: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === "file") {
          const file = item.getAsFile();
          if (file) {
            if (isInlineImageMimeType(file.type) && (!file.name || file.name === "image.png")) {
              const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
              const extByMime: Record<string, string> = {
                "image/png": "png",
                "image/jpeg": "jpg",
                "image/gif": "gif",
                "image/webp": "webp",
              };
              const ext = extByMime[file.type.toLowerCase()] || "png";
              const namedFile = new File([file], `screenshot_${timestamp}.${ext}`, {
                type: file.type,
              });
              filesToUpload.push(namedFile);
            } else {
              filesToUpload.push(file);
            }
          }
        }
      }

      if (filesToUpload.length > 0) {
        e.preventDefault();
        uploadFiles(filesToUpload);
      }
    },
    [uploadFiles]
  );

  // ドラッグ＆ドロップ検知
  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer?.types?.includes("Files")) {
      e.preventDefault();
      setIsDragging(true);
    }
  }, []);

  const handleDragLeave = useCallback(
    (e: React.DragEvent) => {
      if (!containerRef.current?.contains(e.relatedTarget as Node)) {
        setIsDragging(false);
      }
    },
    [containerRef]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        e.preventDefault();
        setIsDragging(false);
        uploadFiles(Array.from(e.dataTransfer.files));
      }
    },
    [uploadFiles]
  );

  return {
    isUploading,
    uploadError,
    setUploadError,
    isDragging,
    uploadFiles,
    handlePaste,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  };
}
