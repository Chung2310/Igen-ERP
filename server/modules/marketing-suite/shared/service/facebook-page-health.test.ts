import { afterEach, expect, it, vi } from "vitest";
import { inspectPage, requireFacebookPage, checkDueFacebookPages } from "./facebook-page-health";
import { facebookPostService } from "./facebook-post.service";

const db = vi.hoisted(() => ({ user: vi.fn(), notify: vi.fn(), findOne: vi.fn(), find: vi.fn(), updateOne: vi.fn(), exists: vi.fn() }));
vi.mock("../model/social-integration.model", () => ({ SocialIntegrationModel: db }));
vi.mock("../../../../model/user.model", () => ({ UserModel: { findOne: db.user } }));
vi.mock("../../../../service/notification.service", () => ({ notificationService: { createNotification: db.notify } }));
const app = { fbAppId: "1", appSecret: "secret" };
const page = { ...app, _id: "integration", displayName: "Demo Page", createdBy: "owner@example.com", companyCode: "A", username: "42", accessToken: "token", isConnected: true, connectedAt: new Date() };
const data = { is_valid: true, app_id: "1", scopes: ["pages_manage_posts", "pages_read_engagement"] };
const reply = (body: unknown, status = 200) => Response.json(body, { status });
function graph() {
  const mock = vi.fn();
  vi.stubGlobal("fetch", mock);
  return mock;
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("checks the Page identity and both permissions before allowing a post", async () => {
  const fetch = graph().mockResolvedValueOnce(reply({ id: "42" })).mockResolvedValueOnce(reply({ data }));
  db.findOne.mockReturnValue({ lean: async () => page });
  db.updateOne.mockResolvedValue({ matchedCount: 1 });
  await requireFacebookPage("A", "42", "token");
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(db.updateOne).toHaveBeenCalledWith(expect.objectContaining({ companyCode: "A", connectedAt: page.connectedAt }),
    { $set: expect.objectContaining({ facebookPublishHealth: "valid" }) });
});

it.each([{ is_valid: false }, { expires_at: 1 }, { data_access_expires_at: 1 }, { scopes: ["pages_manage_posts"] },
  { scopes: ["pages_read_engagement"] }, { granular_scopes: [{ scope: "pages_manage_posts", target_ids: ["99"] }] }])(
  "detects invalid grants %j", async invalid => {
    graph().mockResolvedValueOnce(reply({ id: "42" })).mockResolvedValueOnce(reply({ data: { ...data, ...invalid } }));
    expect(await inspectPage("42", "token", app)).toBe("reconnect");
  });

it("does not accept a token for a different Page", async () => {
  graph().mockResolvedValueOnce(reply({ id: "99" }));
  await expect(facebookPostService.validateToken("42", "token")).rejects.toMatchObject({ code: "FACEBOOK_RECONNECT" });
});

it("distinguishes app authentication failure and timeouts from a revoked Page token", async () => {
  graph().mockResolvedValueOnce(reply({ id: "42" })).mockResolvedValueOnce(reply({ error: { code: 190 } }, 400))
    .mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(reply({ error: { code: 190 } }, 400));
  expect(await inspectPage("42", "token", app)).toBe("unverified");
  expect(await inspectPage("42", "token", app)).toBe("unverified");
  expect(await inspectPage("42", "token", app)).toBe("reconnect");
});

it("periodically flags expired Pages without disconnecting them", async () => {
  db.find.mockReturnValue({ sort: () => ({ limit: () => ({ lean: async () => [page] }) }) });
  db.updateOne.mockResolvedValue({ matchedCount: 1 });
  graph().mockResolvedValueOnce(reply({ error: { code: 190 } }, 400));
  await checkDueFacebookPages();
  expect(db.find).toHaveBeenCalledWith(expect.objectContaining({ isConnected: true, platform: "Facebook", isMock: { $ne: true } }));
  expect(db.updateOne.mock.calls[0][1].$set).toEqual({ facebookCheckedAt: expect.any(Date), facebookPublishHealth: "reconnect" });
});

it.each([200, 500])("recognizes a nested Facebook error in an HTTP %i webhook response", async status => {
  vi.stubEnv("APP_URL", "https://example.invalid");
  vi.stubEnv("N8N_FB_WEBHOOK_URL", "https://example.invalid");
  graph().mockResolvedValueOnce(reply({ status: "error", details: '400 - {"error":{"type":"OAuthException","code":190}}' }, status));
  await expect(facebookPostService.publishToPage("text", "", "", "42", "token", "card", "immediate"))
    .rejects.toMatchObject({ code: "FACEBOOK_RECONNECT" });
});

it("sends a single ERP notification on expiry and clears the warning after reconnect", async () => {
  const expired = { ...page, facebookPublishHealth: "reconnect" };
  db.findOne.mockReturnValueOnce({ lean: async () => page }).mockReturnValue({ lean: async () => expired });
  db.updateOne.mockResolvedValue({ matchedCount: 1 });
  db.user.mockReturnValue({ select: () => ({ lean: async () => ({ _id: "recipient" }) }) });
  graph().mockResolvedValueOnce(reply({ id: "42" })).mockResolvedValueOnce(reply({ data: { ...data, expires_at: 1 } }))
    .mockResolvedValueOnce(reply({ error: { code: 190 } }, 400))
    .mockResolvedValueOnce(reply({ id: "42" })).mockResolvedValueOnce(reply({ data }));
  for (let i = 0; i < 2; i++) {
    await expect(requireFacebookPage("A", "42", "token")).rejects.toMatchObject({ code: "FACEBOOK_RECONNECT" });
  }
  await requireFacebookPage("A", "42", "token");
  expect(db.user).toHaveBeenCalledWith(expect.objectContaining({ companyCode: "A", email: "owner@example.com" }));
  expect(db.notify).toHaveBeenCalledTimes(1);
  expect(db.notify).toHaveBeenCalledWith(expect.objectContaining({
    companyCode: "A", recipientUid: "recipient", title: "Cần đăng nhập lại Facebook",
    body: expect.stringContaining("Demo Page"), action: { tab: "TÍCH HỢP MARKETING" },
  }));
  expect(db.updateOne.mock.calls[2][1].$set.facebookPublishHealth).toBe("valid");
});

it("does not alert on a network error or stale result", async () => {
  db.findOne.mockReturnValue({ lean: async () => page });
  db.updateOne.mockResolvedValueOnce({ matchedCount: 1 }).mockResolvedValueOnce({ matchedCount: 0 });
  graph().mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(reply({ error: { code: 190 } }, 400));
  for (let i = 0; i < 2; i++) {
    await expect(requireFacebookPage("A", "42", "token")).rejects.toMatchObject({ code: "FACEBOOK_CHECK_UNAVAILABLE" });
  }
  expect(db.notify).not.toHaveBeenCalled();
});

it("recovers a rejected Page during preflight and verifies its new posting permissions", async () => {
  const existing = { ...page, facebookRevision: "first", facebookUserId: "owner" };
  db.findOne.mockReturnValueOnce({ lean: async () => existing })
    .mockReturnValueOnce({ select: () => ({ lean: async () => ({ ...existing, facebookUserToken: "private" }) }) })
    .mockReturnValueOnce({ lean: async () => ({ ...existing, accessToken: "new", facebookRevision: "next" }) });
  db.updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
  const fetch = graph().mockResolvedValueOnce(reply({ error: { code: 190 } }, 400))
    .mockResolvedValueOnce(reply({ id: "42", access_token: "new" }))
    .mockResolvedValueOnce(reply({ id: "42" }))
    .mockResolvedValueOnce(reply({ id: "42" }))
    .mockResolvedValueOnce(reply({ data }));
  await expect(requireFacebookPage("A", "42", "token")).resolves.toBe("new");
  expect(fetch.mock.calls[4][0]).toContain("debug_token?input_token=new");
  expect(db.notify).not.toHaveBeenCalled();
});
