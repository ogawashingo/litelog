// 課題一覧エクスポート（CSV・Markdown）の統合検証
import { registerTsAliasHooks } from "./registerTsAlias.mjs";

export async function runIssueExportTests() {
  registerTsAliasHooks();
    const {
      sanitizeCsvCell,
      buildIssuesCsv,
      buildIssuesMarkdownList,
      buildIssuesMarkdownTable,
      buildExportFilename,
    } = await import("../src/lib/issueExport.ts");

    // 1. CSV数式インジェクション対策およびRFC 4180エスケープ検証
    if (sanitizeCsvCell("=CMD|' /C calc'!A0") !== "'=CMD|' /C calc'!A0") {
      throw new Error(`数式インジェクション(=)対策失敗: ${sanitizeCsvCell("=CMD|' /C calc'!A0")}`);
    }
    if (sanitizeCsvCell("+1+1") !== "'+1+1") {
      throw new Error("数式インジェクション(+)対策失敗");
    }
    if (sanitizeCsvCell("-SUM(A1:A2)") !== "'-SUM(A1:A2)") {
      throw new Error("数式インジェクション(-)対策失敗");
    }
    if (sanitizeCsvCell("@SUM(1,2)") !== "\"'@SUM(1,2)\"") {
      throw new Error(`数式インジェクション(@+カンマ)対策失敗: ${sanitizeCsvCell("@SUM(1,2)")}`);
    }
    if (sanitizeCsvCell(" =1+1") !== "' =1+1") {
      throw new Error("先頭空白付き数式インジェクション対策失敗");
    }
    if (sanitizeCsvCell('a,"b"\nc') !== '"a,""b""\nc"') {
      throw new Error("RFC 4180 カンマ・引用符・改行エスケープ失敗");
    }
    if (sanitizeCsvCell("2026/12/03") !== "2026/12/03") {
      throw new Error("通常日付文字列の誤変換が発生しました");
    }

    const sampleExportIssues = [
      {
        id: 1,
        project_id: 10,
        parent_id: null,
        assignee_id: 34,
        created_by: 26,
        issue_key: "EC_NEW-6",
        issue_number: 6,
        title: "決済基盤 | Stripe & PayPay, \"重要\"",
        description: "",
        issue_type: "task",
        status: "in_progress",
        priority: "high",
        start_date: "2026-12-01",
        due_date: "2026-12-04",
        resolution: null,
        created_at: "2026-12-01 00:00:00",
        updated_at: "2026-12-03 00:00:00",
        project_key: "EC_NEW",
        project_name: "ECサイト新規構築",
        assignee_name: "渡辺 翔太",
        creator_name: "小川 真吾",
        comment_count: 4,
      },
      {
        id: 2,
        project_id: 22,
        parent_id: null,
        assignee_id: null,
        created_by: 37,
        issue_key: "IDEA-7",
        issue_number: 7,
        title: "=HYPERLINK(\"http://evil.example\")テスト\n改行あり",
        description: "",
        issue_type: "request",
        status: "closed",
        priority: "medium",
        start_date: null,
        due_date: null,
        resolution: "fixed",
        created_at: "2026-12-02 00:00:00",
        updated_at: "2026-12-03 00:00:00",
        project_key: "IDEA",
        project_name: "社内改善要望",
        assignee_name: null,
        creator_name: "加藤 美保",
        comment_count: 0,
      },
    ];

    // 2. UTF-8 BOM付きCSV出力検証
    const csv = buildIssuesCsv(sampleExportIssues, { baseUrl: "http://localhost:3000" });
    if (!csv.startsWith("\uFEFF")) {
      throw new Error("CSV出力にUTF-8 BOMが付与されていません");
    }
    if (!csv.includes("\r\n")) {
      throw new Error("CSV出力の改行コードがCRLFではありません");
    }
    if (
      !csv.includes("EC_NEW-6,[EC_NEW] ECサイト新規構築,タスク") ||
      !csv.includes("http://localhost:3000/issues/EC_NEW-6") ||
      !csv.includes("2026/12/04") ||
      !csv.includes("対応済み") ||
      !csv.includes("未割当") ||
      !csv.includes("\"'=HYPERLINK(")
    ) {
      throw new Error(`CSV出力内容が期待値と一致しません:\n${csv}`);
    }

    // 3. Markdown 箇条書き出力検証
    const mdList = buildIssuesMarkdownList(sampleExportIssues, { baseUrl: "http://localhost:3000/" });
    if (
      !mdList.includes("- **[EC_NEW-6](http://localhost:3000/issues/EC_NEW-6)**") ||
      !mdList.includes("状態: 処理中 / 優先度: 高 / 担当: 渡辺 翔太 / 期限: 2026/12/04") ||
      !mdList.includes("担当: 未割当 / 期限: 未設定")
    ) {
      throw new Error(`Markdown箇条書き出力が期待値と一致しません:\n${mdList}`);
    }

    // 4. Markdown テーブル出力検証（パイプ文字・改行のエスケープ確認）
    const mdTable = buildIssuesMarkdownTable(sampleExportIssues, { baseUrl: "http://localhost:3000" });
    if (
      !mdTable.includes("| 課題キー | 種別 | 件名 | 状態 | 優先度 | 担当者 | 期限日 |") ||
      !mdTable.includes("決済基盤 \\| Stripe & PayPay") ||
      !mdTable.includes("[IDEA-7](http://localhost:3000/issues/IDEA-7)")
    ) {
      throw new Error(`Markdownテーブル出力が期待値と一致しません:\n${mdTable}`);
    }

    // 5. ファイル名サニタイズ検証
    const fname = buildExportFilename("EC NEW/2026!", new Date(2026, 11, 3));
    if (fname !== "litelog-EC_NEW_2026-2026-12-03.csv") {
      throw new Error(`エクスポートファイル名生成失敗: ${fname}`);
    }

    console.log("✓ 課題一覧エクスポート（UTF-8 BOM付CSV・数式インジェクション対策・Markdown箇条書き/テーブル）総合検証成功");
}
