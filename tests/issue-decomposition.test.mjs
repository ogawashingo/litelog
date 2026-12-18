// 巨大タスク細分化支援（長期課題分割ヒント・チェックリスト行から子課題昇格）の単体検証
import { registerTsAliasHooks } from "./registerTsAlias.mjs";

export async function runIssueDecompositionTests() {
  registerTsAliasHooks();

  const {
    LONG_DURATION_THRESHOLD_DAYS,
    getLongDurationSplitHint,
    hasIssueKeyReference,
    extractChecklistChildTitle,
    rewriteChecklistLineWithIssueKey,
  } = await import("../src/lib/issueDecomposition.ts");
  const { parseMarkdown, parseInline } = await import("../src/lib/markdownUtils.ts");

  if (LONG_DURATION_THRESHOLD_DAYS !== 14) {
    throw new Error(`しきい値定数が想定と異なります: ${LONG_DURATION_THRESHOLD_DAYS}`);
  }

  // 1. 長期課題（14日以上）の分割ヒント判定検証
  const exact14Days = getLongDurationSplitHint(
    { status: "open", start_date: "2026-12-01", due_date: "2026-12-14" },
    0
  );
  if (!exact14Days || exact14Days.durationDays !== 14 || exact14Days.basis !== "date_range") {
    throw new Error(`14日間の長期課題ヒント判定失敗: ${JSON.stringify(exact14Days)}`);
  }

  const long30Days = getLongDurationSplitHint(
    { status: "in_progress", start_date: "2026-12-01", due_date: "2026-12-30" },
    0
  );
  if (!long30Days || long30Days.durationDays !== 30 || long30Days.basis !== "date_range") {
    throw new Error(`30日間の長期課題ヒント判定失敗: ${JSON.stringify(long30Days)}`);
  }

  // 開始日未設定でも期限日が今日から14日以上後ろなら due_only として表示されること
  const dueOnlyExact14 = getLongDurationSplitHint(
    { status: "in_progress", start_date: null, due_date: "2026-12-21" },
    0,
    { todayDateStr: "2026-12-07" }
  );
  if (!dueOnlyExact14 || dueOnlyExact14.durationDays !== 14 || dueOnlyExact14.basis !== "due_only") {
    throw new Error(`期限日のみ(14日先)の長期課題ヒント判定失敗: ${JSON.stringify(dueOnlyExact14)}`);
  }

  const dueOnly55 = getLongDurationSplitHint(
    { status: "in_progress", start_date: null, due_date: "2027-01-31" },
    0,
    { todayDateStr: "2026-12-07" }
  );
  if (!dueOnly55 || dueOnly55.durationDays !== 55 || dueOnly55.basis !== "due_only") {
    throw new Error(`期限日のみ(55日先)の長期課題ヒント判定失敗: ${JSON.stringify(dueOnly55)}`);
  }

  // 開始日未設定で期限日が13日先や過去日の場合は対象外
  if (
    getLongDurationSplitHint(
      { status: "in_progress", start_date: null, due_date: "2026-12-20" },
      0,
      { todayDateStr: "2026-12-07" }
    ) !== null ||
    getLongDurationSplitHint(
      { status: "in_progress", start_date: null, due_date: "2026-12-01" },
      0,
      { todayDateStr: "2026-12-07" }
    ) !== null
  ) {
    throw new Error("期限日のみ(13日先以下・過去日)で分割ヒントが誤表示されました");
  }

  // 13日間は対象外
  if (
    getLongDurationSplitHint(
      { status: "open", start_date: "2026-12-01", due_date: "2026-12-13" },
      0
    ) !== null
  ) {
    throw new Error("13日間の課題に分割ヒントが誤表示されました");
  }

  // 子課題が1件以上ある場合は対象外（開始日あり・なし両方）
  if (
    getLongDurationSplitHint(
      { status: "in_progress", start_date: "2026-12-01", due_date: "2026-12-30" },
      1
    ) !== null ||
    getLongDurationSplitHint(
      { status: "in_progress", start_date: null, due_date: "2027-01-31" },
      1,
      { todayDateStr: "2026-12-07" }
    ) !== null
  ) {
    throw new Error("子課題ありの課題に分割ヒントが誤表示されました");
  }

  // 完了済み（closed）は対象外
  if (
    getLongDurationSplitHint(
      { status: "closed", start_date: "2026-12-01", due_date: "2026-12-30" },
      0
    ) !== null ||
    getLongDurationSplitHint(
      { status: "closed", start_date: null, due_date: "2027-01-31" },
      0,
      { todayDateStr: "2026-12-07" }
    ) !== null
  ) {
    throw new Error("完了済みの課題に分割ヒントが誤表示されました");
  }

  // 期限日未設定・逆転日付は対象外
  if (
    getLongDurationSplitHint({ status: "open", start_date: "2026-12-01", due_date: null }, 0) !==
      null ||
    getLongDurationSplitHint(
      { status: "open", start_date: "2026-12-30", due_date: "2026-12-01" },
      0
    ) !== null
  ) {
    throw new Error("期限日未設定・逆転日付で分割ヒントが誤表示されました");
  }

  // 2. 課題キー参照済み判定検証
  if (!hasIssueKeyReference("[IDEA-16] 設計レビュー")) {
    throw new Error("ブラケット付き課題キー参照の検知に失敗しました");
  }
  if (!hasIssueKeyReference("IDEA-16 設計レビュー")) {
    throw new Error("裸の課題キー参照の検知に失敗しました");
  }
  if (!hasIssueKeyReference("**IDEA-16** 設計レビュー")) {
    throw new Error("太字内課題キー参照の検知に失敗しました");
  }
  if (hasIssueKeyReference("通常のタスク項目")) {
    throw new Error("課題キーを含まない通常テキストが誤検知されました");
  }
  if (!hasIssueKeyReference("`IDEA-16` の仕様調査") || !hasIssueKeyReference("`EC_NEW-40`（新規EC）: 更新中")) {
    throw new Error("バッククォート囲みの課題キー参照の検知に失敗しました");
  }
  if (
    hasIssueKeyReference("`CVE-2026-9104` の脆弱性対応") ||
    hasIssueKeyReference("文字コードを `UTF-8` に統一")
  ) {
    throw new Error("CVE番号や規格名などの非課題キーコード片が誤検知されました");
  }

  // 2-b. parseInline におけるバッククォート課題キー自動リンク＆誤爆防止検証
  const backtickNodes = parseInline("この体験そのまま `SEC_AUTO-22` と `[OPS-5]` に活かそう！");
  const backtickIssueKeys = backtickNodes.filter((n) => n.type === "issue_key").map((n) => n.issueKey);
  if (backtickIssueKeys.join(",") !== "SEC_AUTO-22,OPS-5") {
    throw new Error(`バッククォート課題キーの自動リンク化に失敗しました: ${JSON.stringify(backtickNodes)}`);
  }

  const nonLinkCodeSamples = [
    "`wont_fix`",
    "`git checkout -b SEC_AUTO-22`",
    "`CVE-2026-9104`",
    "`UTF-8`",
    "`AES-256`",
    "`sec_auto-22`",
  ];
  for (const sample of nonLinkCodeSamples) {
    const parsed = parseInline(sample);
    if (parsed.length !== 1 || parsed[0].type !== "code") {
      throw new Error(`非課題キーコードが誤ってリンク化されました (${sample}): ${JSON.stringify(parsed)}`);
    }
  }

  const bareNonIssueSamples = ["CVE-2026-9104 の調査", "AES-256 と AES-256-GCM で暗号化", "UTF-8 対応"];
  for (const sample of bareNonIssueSamples) {
    const parsed = parseInline(sample);
    if (parsed.some((n) => n.type === "issue_key")) {
      throw new Error(`裸のCVE番号や技術規格が誤って課題リンク化されました (${sample}): ${JSON.stringify(parsed)}`);
    }
  }

  // 3. チェックリスト行から子課題件名抽出の検証
  const extracted = extractChecklistChildTitle("**API設計** と [画面仕様](https://example.com) を確認");
  if (extracted !== "API設計 と 画面仕様 を確認") {
    throw new Error(`チェックリスト件名抽出失敗: "${extracted}"`);
  }
  if (extractChecklistChildTitle("   ") !== "") {
    throw new Error("空白のみのチェックリスト件名が空になりませんでした");
  }
  const truncated = extractChecklistChildTitle("あ".repeat(250), 200);
  if (truncated.length !== 200) {
    throw new Error(`最大文字数トリム失敗: length=${truncated.length}`);
  }

  // 4. parseMarkdown の lineIndex / rawTaskText 抽出＆指定行書き換え連携検証
  const sampleMarkdown = [
    "### やることリスト",
    "",
    "- [ ] 同じ名前のタスク",
    "- [x] すでに完了したタスク",
    "- [ ] 同じ名前のタスク",
    "  * [ ] インデント付きサブタスク",
  ].join("\n");

  const blocks = parseMarkdown(sampleMarkdown);
  const listBlock = blocks.find((b) => b.type === "list");
  if (!listBlock || listBlock.type !== "list" || listBlock.items.length !== 4) {
    throw new Error("タスクリストのパース結果が想定と異なります");
  }

  // 2つ目の「同じ名前のタスク」（0始まり行番号=4）だけを正確に書き換えられること
  const secondSameItem = listBlock.items[2];
  if (secondSameItem.lineIndex !== 4 || secondSameItem.rawTaskText !== "同じ名前のタスク") {
    throw new Error(`lineIndex / rawTaskText 抽出失敗: ${JSON.stringify(secondSameItem)}`);
  }

  const rewritten = rewriteChecklistLineWithIssueKey(
    sampleMarkdown,
    secondSameItem.lineIndex,
    "IDEA-20"
  );
  const expectedLines = [
    "### やることリスト",
    "",
    "- [ ] 同じ名前のタスク",
    "- [x] すでに完了したタスク",
    "- [ ] [IDEA-20] 同じ名前のタスク",
    "  * [ ] インデント付きサブタスク",
  ].join("\n");
  if (rewritten !== expectedLines) {
    throw new Error(`チェックリスト行書き換え結果不一致:\n${rewritten}`);
  }

  // インデント・記号保持および二重付与防止の検証
  const rewrittenIndent = rewriteChecklistLineWithIssueKey(rewritten, 5, "IDEA-21");
  if (!rewrittenIndent.includes("  * [ ] [IDEA-21] インデント付きサブタスク")) {
    throw new Error(`インデント付きチェックリスト書き換え失敗:\n${rewrittenIndent}`);
  }
  const rewrittenAgain = rewriteChecklistLineWithIssueKey(rewrittenIndent, 4, "IDEA-20");
  if (rewrittenAgain !== rewrittenIndent) {
    throw new Error("既存キーへの二重付与防止が機能していません");
  }

  // CRLF改行コード保持の検証
  const crlfMarkdown = "- [ ] タスクA\r\n- [ ] タスクB";
  const rewrittenCrlf = rewriteChecklistLineWithIssueKey(crlfMarkdown, 1, "IDEA-22");
  if (rewrittenCrlf !== "- [ ] タスクA\r\n- [ ] [IDEA-22] タスクB") {
    throw new Error(`CRLF改行コード保持失敗: ${JSON.stringify(rewrittenCrlf)}`);
  }

  // チェックリストでない行・範囲外行は変更されないこと
  if (
    rewriteChecklistLineWithIssueKey(sampleMarkdown, 0, "IDEA-99") !== sampleMarkdown ||
    rewriteChecklistLineWithIssueKey(sampleMarkdown, 99, "IDEA-99") !== sampleMarkdown
  ) {
    throw new Error("非対象行に対して誤って書き換えが発生しました");
  }

  console.log("✓ 巨大タスク細分化支援（長期課題分割ヒント・チェックリスト子課題昇格）検証成功");
}
