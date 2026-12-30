import express from "express";
import { once } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../model/company.model";
import { defaultAssistantSettings } from "../../src/shared/assistant-workflow";
import { canPersonalizeAssistant, personalizationGuard } from "./personalization";
import { getSettings, saveSettings } from "./settings";
import { assistantMemoryContext, saveAssistantMemory } from "./memory";
import { listWorkflows } from "./workflows";
import { defaultWorkflow, operationById } from "./catalog";

const state = vi.hoisted(() => ({ workflowRead: vi.fn(), config: {} as Record<string, unknown> }));
vi.mock("../middleware/auth", () => ({ getEffectivePermissions: async () => new Set(["*"]) }));
vi.mock("../middleware/require-module", () => ({ getModuleStateForCompany: async () => ({ exists: true }), resolveModuleAccess: () => true }));
vi.mock("./models", () => ({
  ensureAssistantIndexes: async () => {},
  AssistantWorkflowModel: { find: state.workflowRead },
  AssistantSettingsModel: {
    updateOne: async () => {},
    findOne: () => ({ lean: async () => ({ config: state.config, version: 0 }) }),
    findOneAndUpdate: (_filter: unknown, update: any) => ({ lean: async () => {
      state.config = update.$set.config;
      return { config: state.config, version: 1 };
    } }),
  },
}));

afterEach(() => { vi.restoreAllMocks(); });
const req = () => ({ user: { companyCode: "ERP", role: "admin", id: "actor" } } as any);
function tenant(plan: string) {
  const sub = { status: "active", expiresAt: new Date(Date.now() + 60000), contract: { pricing: { plan } } };
  vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => ({ serviceSubscription: sub }) }) } as any);
  return sub;
}

it.each(["basic", "advanced", "complete"])("gates personal endpoints without restricting ordinary turns on %s", async plan => {
  const sub = tenant(plan);
  const app = express();
  app.use((request, _res, next) => { Object.assign(request, req()); next(); });
  app.use(personalizationGuard);
  app.use((_request, res) => { res.sendStatus(204); });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("No port");
    const request = (path: string, method = "GET") => fetch("http://127.0.0.1:" + addr.port + path + "?companyCode=OTHER", { method });
    for (const [path, method] of [["/projects", "GET"], ["/projects", "PUT"], ["/projects/p/files", "POST"], ["/memory", "GET"], ["/memory/1", "DELETE"], ["/conversations/id/memory", "PATCH"],
      ["/workflows", "GET"], ["/workflows/a/interpret", "POST"], ["/workflows/a/reset", "POST"],
      ["/prompt-templates", "POST"], ["/prompt-templates/a/favorite", "PATCH"]]) {
      expect((await request(path, method)).status, path).toBe(plan === "basic" ? 403 : 204);
    }
    for (const path of ["/settings", "/turn", "/conversations"]) expect((await request(path)).status).toBe(204);
    sub.expiresAt = new Date(0);
    expect((await request("/memory")).status).toBe(403);
  } finally { server.close(); }
});

it("does not load saved workflow overrides or user memories on Basic", async () => {
  tenant("basic");
  const request = req();
  const workflows = await listWorkflows(request);
  expect(workflows.find(w => w.actionId === "training.update")).toEqual(defaultWorkflow(operationById("training.update")!));
  expect(state.workflowRead).not.toHaveBeenCalled();
  expect(await assistantMemoryContext(request, "tên của tôi")).toEqual([]);
  await expect(saveAssistantMemory(request, "Tôi thích câu trả lời ngắn")).rejects.toThrow(/Nâng cao/);
});

it("uses Ngọc Huyền even when a saved preference or old client selects another voice", async () => {
  tenant("advanced");
  state.config = { ...defaultAssistantSettings, speechVoice: "hue_female_huonggiang_full_48k-fhg" };
  const settings = await getSettings(req());
  expect(settings.speechVoice).toBe("hn_female_ngochuyen_full_48k-fhg");
  expect((await saveSettings(req(), { ...settings, speechVoice: "bella" })).speechVoice).toBe(settings.speechVoice);
});

it("preserves stored memory preferences through downgrade, unrelated saves and reactivation", async () => {
  const sub = tenant("advanced");
  state.config = { ...defaultAssistantSettings, memoryEnabled: true, autoMemoryEnabled: true };
  expect((await getSettings(req())).memoryEnabled).toBe(true);
  sub.contract.pricing.plan = "basic";
  const settings = await getSettings(req());
  expect(settings).toMatchObject({ memoryEnabled: false, autoMemoryEnabled: false });
  await expect(saveSettings(req(), { ...settings, memoryEnabled: true })).rejects.toThrow(/Nâng cao/);
  expect((await saveSettings(req(), { ...settings, enterToSend: false })).memoryEnabled).toBe(false);
  sub.contract.pricing.plan = "complete";
  expect(await getSettings(req())).toMatchObject({ memoryEnabled: true, autoMemoryEnabled: true, enterToSend: false });
  sub.status = "cancelled";
  expect(await canPersonalizeAssistant(req())).toBe(false);
});
