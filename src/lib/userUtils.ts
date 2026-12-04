// ユーザー表示用ユーティリティ関数

// 名前からアバター表示用の頭文字（1〜2文字）を取得
export function getUserInitials(name?: string | null): string {
  if (!name) return "未";
  const trimmed = name.trim();
  if (!trimmed) return "未";
  // スペース区切りの場合は姓の1文字目＋名の1文字目、そうでなければ先頭2文字
  const parts = trimmed.split(/[\s　]+/);
  if (parts.length >= 2 && parts[0].length > 0 && parts[1].length > 0) {
    return `${parts[0][0]}${parts[1][0]}`;
  }
  return trimmed.slice(0, 2);
}
