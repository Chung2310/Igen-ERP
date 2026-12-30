import { afterEach, expect, it, vi } from "vitest";
import { SocialIntegrationModel } from "../model/social-integration.model";
import { pageRequest, recover } from "./facebook-token";

const url = "https://graph.facebook.com/v25.0/me/messages?access_token=old";
const rejection = () => Response.json({ error: { code: 190 } }, { status: 400 });
function setup(overrides = {}, modifiedCount = 1) {
  const account = { _id: "id", username: "123", companyCode: "ERP", facebookUserId: "u",
    facebookRevision: "rev", accessToken: "old", facebookUserToken: "private", ...overrides };
  vi.spyOn(SocialIntegrationModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => account }) } as never);
  const save = vi.spyOn(SocialIntegrationModel, "updateOne").mockResolvedValue({ modifiedCount } as never);
  const graph = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", graph);
  return { graph, save };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("encrypts the grant and omits it from default queries", () => {
  vi.stubEnv("SUPERADMIN_ENCRYPTION_KEY", "ab".repeat(32));
  const account = new SocialIntegrationModel({ facebookUserToken: "private" });
  expect(account.toObject().facebookUserToken).toMatch(/^v1\./);
  expect(account.facebookUserToken).toBe("private");
  expect(SocialIntegrationModel.schema.path("facebookUserToken").options.select).toBe(false);
});

it("shares a recovery, verifies ownership, and guards each retry", async () => {
  const { graph, save } = setup();
  graph.mockResolvedValueOnce(Response.json({ id: "123", access_token: "new" }))
    .mockResolvedValueOnce(Response.json({ id: "123" }));
  const send = vi.fn(async (target: string) => target.endsWith("=old") ? rejection() : Response.json({ ok: true }));
  const guard = vi.fn(async () => {});
  const request = pageRequest("123", "old", send, guard);
  const results = await Promise.all([request(url), request(url)]);
  expect(results.every(result => result.ok)).toBe(true);
  expect(graph).toHaveBeenCalledTimes(2);
  expect(graph.mock.calls[0][1]?.headers).toEqual({ Authorization: "Bearer private" });
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ companyCode: "ERP", facebookRevision: "rev", username: "123" }),
    { $set: expect.objectContaining({ accessToken: "new", facebookReconnectRequired: false }) });
  expect(guard).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenCalledTimes(4);
  await request(url);
  expect(send.mock.calls[4][0]).toContain("access_token=new");
});

it.each([{}, { facebookUserExpiresAt: new Date(0) }, { facebookUserToken: undefined }])("flags invalid or missing grants", async overrides => {
  const { graph, save } = setup(overrides);
  graph.mockResolvedValueOnce(rejection());
  const send = vi.fn(async () => rejection());
  await pageRequest("123", "old", send)(url);
  expect(send).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(expect.anything(), { $set: { facebookReconnectRequired: true } });
});

it("never retries uncertain deliveries or transient failures", async () => {
  const { graph, save } = setup();
  const send = vi.fn().mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(new Response("", { status: 503 }));
  const request = pageRequest("123", "old", send);
  await expect(request(url)).rejects.toThrow("timeout");
  expect((await request(url)).status).toBe(503);
  expect(send).toHaveBeenCalledTimes(2);
  expect(graph).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it("does not overwrite a reconnection or publish with an uncommitted token", async () => {
  const { graph } = setup({}, 0);
  graph.mockResolvedValueOnce(Response.json({ id: "123", access_token: "new" }))
    .mockResolvedValueOnce(Response.json({ id: "123" }));
  await expect(recover("123", "old")).resolves.toBeNull();
});
it("cannot obtain a different account's token", async () => {
  const { graph, save } = setup({ accessToken: "different" });
  await pageRequest("123", "old", async () => rejection())(url);
  expect(graph).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});
