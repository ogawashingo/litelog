// Backlog風かんばんボード プロジェクト別ページ (/board/[projectKey])
"use client";

import React from "react";
import { useParams } from "next/navigation";
import ProjectWorkspaceShell from "@/components/ProjectWorkspaceShell";

export default function ProjectBoardPage() {
  const params = useParams();
  const projectKey = (params?.projectKey as string) || "";
  return <ProjectWorkspaceShell mode="board" projectKey={projectKey} />;
}
