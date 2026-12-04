// Backlog風ガントチャート プロジェクト別ページ (/gantt/[projectKey])
"use client";

import React, { Suspense } from "react";
import { useParams } from "next/navigation";
import ProjectWorkspaceShell from "@/components/ProjectWorkspaceShell";

function ProjectGanttContent() {
  const params = useParams();
  const projectKey = (params?.projectKey as string) || "";
  return <ProjectWorkspaceShell mode="gantt" projectKey={projectKey} />;
}

export default function ProjectGanttPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-transparent flex items-center justify-center">
          <div className="text-slate-500 text-sm animate-pulse">読み込み中...</div>
        </div>
      }
    >
      <ProjectGanttContent />
    </Suspense>
  );
}
