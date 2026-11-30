import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import type { OpenRouterChatParams } from "../service/openrouter.service";
import { chatNotebook, extractNotebookDocument, splitNotebookKnowledgeChunks } from "./notebook";
import { extractSpeechDocument } from "./studio-speech-document";
import { parseWebpageHtml } from "./studio-webpage";

describe("notebook unlimited document analysis", () => {
  it("extracts full text from multi-page text documents while keeping speech default limit", async () => {
    const longText = Array.from({ length: 1200 }, (_, i) => `Dòng ${i + 1}: Nội dung phân tích tài liệu dài nhiều trang.`).join("\n");
    expect(longText.length).toBeGreaterThan(30_000);

    const notebookResult = await extractNotebookDocument({ buffer: Buffer.from(longText, "utf8"), fileName: "tai-lieu-dai.txt" });
    expect(notebookResult.text).toBe(longText);

    await expect(extractSpeechDocument({ buffer: Buffer.from(longText, "utf8"), fileName: "tai-lieu-dai.txt" })).rejects.toMatchObject({ status: 413 });
  });

  it("extracts all sheets and all rows beyond 250 rows from Excel workbooks", async () => {
    const workbook = XLSX.utils.book_new();
    for (let sheetIdx = 1; sheetIdx <= 6; sheetIdx += 1) {
      const rows = [["STT", "Tính năng", "Kịch bản"]];
      const rowCount = sheetIdx === 1 ? 320 : 10;
      for (let r = 1; r <= rowCount; r += 1) {
        rows.push([String(r), `Tính năng ${sheetIdx}`, `Kịch bản ${sheetIdx}-${r}`]);
      }
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), `Sheet${sheetIdx}`);
    }
    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;

    const result = await extractNotebookDocument({ buffer, fileName: "kich-ban.xlsx" });
    expect(result.text).toContain("Trang Sheet6");
    expect(result.text).toContain("Kịch bản 1-320");
    expect(result.text).toContain("Kịch bản 6-10");
  });

  it("extracts full webpage HTML when maxCharacters is null", () => {
    const body = `<main><p>${"Nội dung trang web rất dài. ".repeat(800)}</p></main>`;
    const limited = parseWebpageHtml(body, "example.com");
    const unlimited = parseWebpageHtml(body, "example.com", { maxCharacters: null });
    expect(limited.text.length).toBe(10_000);
    expect(unlimited.text.length).toBeGreaterThan(15_000);
  });

  it("sends more than 20 sources and more than 30,000 characters in a single pass", async () => {
    const knowledge = Array.from({ length: 22 }, (_, i) => ({
      title: `Tài liệu ${i + 1}`,
      kind: "file" as const,
      content: `Nguồn số ${i + 1}: ` + "A".repeat(2500),
    }));
    const chat = vi.fn(async (_params: OpenRouterChatParams) => ({ text: "Tổng hợp đủ 22 nguồn." }));

    const result = await chatNotebook(
      {
        instructions: "Phân tích toàn bộ tài liệu",
        knowledge,
        messages: [{ role: "user", content: "Có bao nhiêu nguồn?" }],
      },
      { chat },
    );

    expect(result.reply).toBe("Tổng hợp đủ 22 nguồn.");
    expect(chat).toHaveBeenCalledTimes(1);
    const systemPrompt = String(chat.mock.calls[0][0].messages[0].content);
    expect(systemPrompt).toContain("Tài liệu 1");
    expect(systemPrompt).toContain("Tài liệu 22");
  });

  it("falls back to chunked map-reduce when total knowledge exceeds single-pass threshold", async () => {
    const knowledge = [
      { title: "Phần A", kind: "file" as const, content: "Mục A: 12 kịch bản\n" + "x".repeat(600) },
      { title: "Phần B", kind: "file" as const, content: "Mục B: 18 kịch bản\n" + "y".repeat(600) },
    ];
    expect(splitNotebookKnowledgeChunks(knowledge, 700).length).toBeGreaterThan(1);

    const chat = vi.fn(async params => {
      const system = String(params.messages[0].content);
      if (system.includes("đọc phần 1/")) return { text: "Phần 1 có Mục A: 12 kịch bản" };
      if (system.includes("đọc phần 2/")) return { text: "Phần 2 có Mục B: 18 kịch bản" };
      return { text: "Tổng cộng 30 kịch bản (A: 12, B: 18)." };
    });

    const result = await chatNotebook(
      {
        instructions: "Đếm kịch bản",
        knowledge,
        messages: [{ role: "user", content: "Tổng có bao nhiêu kịch bản?" }],
      },
      { chat, singlePassLimit: 500, chunkLimit: 700 },
    );

    expect(result.reply).toBe("Tổng cộng 30 kịch bản (A: 12, B: 18).");
    expect(chat).toHaveBeenCalledTimes(3);
  });
});
