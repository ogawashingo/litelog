// 所属プロジェクト選択用コンポーネント（検索フィルター・一括操作付きリスト形式）
"use client";

import React, { useState } from "react";
import { Search } from "lucide-react";

export interface ProjectSelectorItem {
  id: number;
  key: string;
  name: string;
  color: string;
}

interface ProjectSelectorProps {
  projects: ProjectSelectorItem[];
  selectedIds: number[];
  onChange: (ids: number[]) => void;
  label?: string;
}

export default function ProjectSelector({
  projects,
  selectedIds,
  onChange,
  label = "所属プロジェクト",
}: ProjectSelectorProps) {
  const [filterText, setFilterText] = useState("");

  const filtered = projects.filter((p) => {
    if (!filterText.trim()) return true;
    const q = filterText.toLowerCase();
    return p.key.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
  });

  const toggleProject = (id: number) => {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const selectAll = () => {
    onChange(projects.map((p) => p.id));
  };

  const clearAll = () => {
    onChange([]);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-bold text-slate-700">{label}:</span>
          <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full font-mono">
            {selectedIds.length} / {projects.length} 件選択中
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={selectAll}
            className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer"
          >
            全選択
          </button>
          <span className="text-slate-300">|</span>
          <button
            type="button"
            onClick={clearAll}
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 hover:underline cursor-pointer"
          >
            全解除
          </button>
        </div>
      </div>

      {/* 検索入力欄 */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="プロジェクトキーまたは名前で絞り込み..."
          className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-md text-xs placeholder:text-slate-400 focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
        />
      </div>

      {/* プロジェクトリスト（カード/行表示） */}
      <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 bg-white shadow-2xs">
        {filtered.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-400">
            一致するプロジェクトがありません
          </div>
        ) : (
          filtered.map((p) => {
            const isChecked = selectedIds.includes(p.id);
            return (
              <div
                key={p.id}
                onClick={() => toggleProject(p.id)}
                className={`flex items-center justify-between gap-2.5 px-3 py-2 text-xs cursor-pointer select-none transition-colors ${
                  isChecked
                    ? "bg-indigo-50/70 hover:bg-indigo-100/60 border-l-3 border-indigo-600"
                    : "hover:bg-slate-50 bg-white"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={(e) => {
                      e.stopPropagation();
                      toggleProject(p.id);
                    }}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4 shrink-0 cursor-pointer"
                  />
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 shadow-2xs"
                    style={{ backgroundColor: p.color || "#4f46e5" }}
                  />
                  <span className="font-mono font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 text-[11px] shrink-0">
                    {p.key}
                  </span>
                  <span
                    className={`truncate text-xs ${
                      isChecked ? "font-bold text-slate-900" : "font-medium text-slate-700"
                    }`}
                  >
                    {p.name}
                  </span>
                </div>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded shrink-0 transition-colors ${
                    isChecked
                      ? "bg-indigo-100 text-indigo-800 border border-indigo-200"
                      : "bg-slate-100 text-slate-400 border border-slate-200"
                  }`}
                >
                  {isChecked ? "参加中" : "未参加"}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
