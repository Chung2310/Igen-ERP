import { describe, expect, it } from "vitest";
import { formatAssistantResultTable } from "../../shared/assistant-result-table";
import { formatActionPreviewValues, stripMarkdownForPreview } from "./assistant-message-format";

describe("formatActionPreviewValues", () => {
  it("recognizes a bulk attachment preview as one full-width structured table", () => {
    const value = formatAssistantResultTable("Dữ liệu trong tệp", [
      { "Họ và tên": "TEST_HV_01 Nguyễn Minh Anh", "Số điện thoại": "0900000101" },
      { "Họ và tên": "TEST_HV_02 Trần Quốc Bảo", "Số điện thoại": "0900000102" },
    ]);

    const [preview] = formatActionPreviewValues([{ label: "Bản xem trước danh sách", value }]);

    expect(preview.resultTable?.headers).toEqual(["Họ và tên", "Số điện thoại"]);
    expect(preview.resultTable?.rows).toHaveLength(2);
    expect(preview.fullWidth).toBe(true);
  });
});

describe("stripMarkdownForPreview", () => {
  it("strips bold markers, table pipes, and table divider syntax from flattened history previews", () => {
    const raw = "**Giá vàng Việt Nam hôm nay, 26/11/2026** — các mức dưới đây tính bằng **đồng/lượng**: | Sản phẩm | Thương hiệu | Mua vào | Bán ra | Cập nhật | |---|---|---|---|---| | Vàng miến...";
    expect(stripMarkdownForPreview(raw)).toBe(
      "Giá vàng Việt Nam hôm nay, 26/11/2026 — các mức dưới đây tính bằng đồng/lượng: Sản phẩm · Thương hiệu · Mua vào · Bán ra · Cập nhật · Vàng miến...",
    );
  });

  it("strips headings, lists, links, and inline code cleanly", () => {
    const raw = "## Báo cáo\n- Xem [tài liệu](https://example.com) và `SKU_01`\n> Ghi chú **quan trọng";
    expect(stripMarkdownForPreview(raw)).toBe("Báo cáo Xem tài liệu và SKU_01 Ghi chú quan trọng");
  });
});
