// ガントチャート トップページ (/gantt)
"use client";

import React, { Suspense } from "react";
import ProjectWorkspaceShell from "@/components/ProjectWorkspaceShell";

export default function GanttIndexPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-transparent flex items-center justify-center">
          <div className="text-slate-500 text-sm animate-pulse">読み込み中...</div>
        </div>
      }
    >
      <ProjectWorkspaceShell mode="gantt" />
    </Suspense>
  );
}
