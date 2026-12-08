// ガントチャート左ペイン（課題一覧テーブル）の開閉・リサイズ制御カスタムフック
"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  DEFAULT_LEFT_PANE_WIDTH,
  MIN_LEFT_PANE_WIDTH,
  MAX_LEFT_PANE_WIDTH,
} from "./ganttUtils";

const STORAGE_KEY = "litelog-gantt-left-pane-width";
const LEGACY_STORAGE_KEY = "personal-backlog-gantt-left-pane-width";

export function useGanttSplitter() {
  const [isLeftPaneOpen, setIsLeftPaneOpen] = useState(true);
  const [leftPaneWidth, setLeftPaneWidth] = useState<number>(DEFAULT_LEFT_PANE_WIDTH);
  const [isResizingLeftPane, setIsResizingLeftPane] = useState(false);
  const chartContainerRef = useRef<HTMLDivElement>(null);

  // 初回マウント時に保存された左ペイン幅を復元
  useEffect(() => {
    try {
      const saved =
        localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
      if (saved) {
        const parsed = Number(saved);
        if (parsed >= MIN_LEFT_PANE_WIDTH && parsed <= MAX_LEFT_PANE_WIDTH) {
          setLeftPaneWidth(parsed);
        }
      }
    } catch {
      // localStorage参照不可環境は無視
    }
  }, []);

  // 左ペイン幅リサイズ開始
  const handleSplitterMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingLeftPane(true);
  };

  // 左ペイン幅を既定値へリセット
  const handleResetSplitter = () => {
    setLeftPaneWidth(DEFAULT_LEFT_PANE_WIDTH);
    try {
      localStorage.setItem(STORAGE_KEY, String(DEFAULT_LEFT_PANE_WIDTH));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!isResizingLeftPane) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!chartContainerRef.current) return;
      const rect = chartContainerRef.current.getBoundingClientRect();
      const newWidth = Math.min(
        Math.max(e.clientX - rect.left, MIN_LEFT_PANE_WIDTH),
        MAX_LEFT_PANE_WIDTH
      );
      setLeftPaneWidth(newWidth);
    };

    const handleMouseUp = () => {
      setIsResizingLeftPane(false);
      try {
        localStorage.setItem(STORAGE_KEY, String(leftPaneWidth));
      } catch {
        // ignore
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isResizingLeftPane, leftPaneWidth]);

  return {
    isLeftPaneOpen,
    toggleLeftPane: () => setIsLeftPaneOpen((prev) => !prev),
    leftPaneWidth,
    isResizingLeftPane,
    chartContainerRef,
    handleSplitterMouseDown,
    handleResetSplitter,
  };
}
