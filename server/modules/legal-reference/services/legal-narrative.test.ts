import { expect, it, vi } from "vitest";
import { analyzeLegalSituation } from "./legal-narrative";
import { openrouterChat } from "../../../service/openrouter.service";
vi.mock("../../../service/openrouter.service", () => ({ openrouterChat: vi.fn() }));
it("expands everyday phrasing without changing the facts", async () => {
  const query = "Sếp ép em tăng ca mỗi tối";
  const result = await analyzeLegalSituation(query);
  expect(result.search).toContain("làm thêm giờ");
  expect(result.search).toContain(query);
  expect((await analyzeLegalSituation("Tôi bị đuổi")).question).toContain("chỗ ở");
  expect(openrouterChat).not.toHaveBeenCalled();
});

it("uses model terms only for retrieval and falls back on invalid output", async () => {
  const query = "Hàng xóm xây tường lấn sang sân nhà em";
  vi.mocked(openrouterChat).mockResolvedValueOnce({ text: '{"terms":"ranh giới bất động sản"}' } as Awaited<ReturnType<typeof openrouterChat>>);
  expect((await analyzeLegalSituation(query)).search).toBe("ranh giới bất động sản " + query);
  expect(openrouterChat).toHaveBeenCalledWith(expect.objectContaining({ maxRetries: 1 }));
  vi.mocked(openrouterChat).mockRejectedValueOnce(new Error("timeout"));
  expect(await analyzeLegalSituation(query)).toEqual({ search: query });
});
