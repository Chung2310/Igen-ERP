import { afterEach, expect, it, vi } from "vitest";
import { tiktokService } from "./tiktok.service";

afterEach(() => vi.unstubAllGlobals());

function mockResponse(data: unknown, code = "ok", status = 200) {
  const request = vi.fn(async () => Response.json({ data, error: { code } }, { status }));
  vi.stubGlobal("fetch", request);
  return request;
}

it("uses Direct Post permissions instead of the login profile", async () => {
  const request = mockResponse({
    creator_nickname: "Creator", creator_username: "creator", privacy_level_options: ["SELF_ONLY"],
    max_video_post_duration_sec: 90, comment_disabled: false, duet_disabled: true, stitch_disabled: false,
  });
  const result = await tiktokService.getPublishingInfo("test-token");
  expect(request).toHaveBeenCalledWith("https://open.tiktokapis.com/v2/post/publish/creator_info/query/", expect.objectContaining({
    method: "POST", headers: expect.objectContaining({ Authorization: "Bearer test-token" }),
  }));
  expect(result.data).toMatchObject({
    creatorNickname: "Creator", creatorUsername: "creator", privacyLevelOptions: ["SELF_ONLY"],
    maxVideoPostDurationSec: 90, commentDisabled: false, duetDisabled: true, stitchDisabled: false,
  });
});

it.each([
  ["scope_not_authorized", 401, "video.publish"],
  ["spam_risk_too_many_posts", 200, "giới hạn đăng bài"],
  ["spam_risk_user_banned_from_posting", 200, "đang chặn"],
  ["ok", 200, "chưa trả đủ"],
] as const)("blocks publication and explains %s", async (code, status, message) => {
  mockResponse({}, code, status);
  await expect(tiktokService.getPublishingInfo("test-token")).rejects.toThrow(message);
});
