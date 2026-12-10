// litelog オリジナルブランドマーク（L字の軸と積み重なるログバーを表現したミニマルSVG）
import React from "react";

interface LitelogMarkProps {
  className?: string;
}

export default function LitelogMark({ className = "w-6 h-6" }: LitelogMarkProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      {/* L字の軸（litelogの頭文字と記録の土台） */}
      <path
        d="M4 3.5C4 3.22386 4.22386 3 4.5 3H7.5C7.77614 3 8 3.22386 8 3.5V16H20.5C20.7761 16 21 16.2239 21 16.5V19.5C21 19.7761 20.7761 20 20.5 20H4.5C4.22386 20 4 19.7761 4 19.5V3.5Z"
        fill="currentColor"
      />
      {/* 上段ログバー（現在のタスク・タイムライン） */}
      <rect x="10.5" y="4" width="10.5" height="3.5" rx="0.75" fill="currentColor" />
      {/* 中段ログバー（軽やかな余白を生むサブバー） */}
      <rect
        x="10.5"
        y="10"
        width="7"
        height="3.5"
        rx="0.75"
        fill="currentColor"
        fillOpacity="0.4"
      />
    </svg>
  );
}
