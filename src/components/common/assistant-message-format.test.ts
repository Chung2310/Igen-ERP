import { describe, expect, it } from "vitest";
import { formatAssistantResultTable } from "../../shared/assistant-result-table";
import { formatActionPreviewValues } from "./assistant-message-format";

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
