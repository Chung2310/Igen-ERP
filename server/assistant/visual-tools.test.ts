import express from "express";
import { once } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../model/company.model";
import { visualToolsGuard, notebookOutputGuard } from "./visual-tools";

afterEach(() => { vi.restoreAllMocks(); });

it.each(["basic", "advanced", "complete"])("checks the live plan before AI visuals and history on %s", async plan => {
  const subscription = { status: "active", expiresAt: new Date(Date.now() + 60000), contract: { pricing: { plan } } };
  const lookup = vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => ({ serviceSubscription: subscription }) }) } as any);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { user: { companyCode: "ERP", role: "admin" } }); next(); });
  app.use(visualToolsGuard);
  app.post("/agents/notebook/chat", notebookOutputGuard);
  app.use((_req, res) => { res.sendStatus(204); });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("No port");
    const call = (path: string, method: string, body?: object) => fetch("http://127.0.0.1:" + addr.port + path + "?companyCode=OTHER", {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const expected = plan === "complete" ? 204 : 403;
    for (const [method, path] of [["POST", "charts"], ["GET", "charts"], ["GET", "charts/id"], ["DELETE", "charts/id"],
      ["POST", "charts/id/edit"], ["POST", "slides"], ["GET", "slides"], ["GET", "slides/id"], ["PATCH", "slides/id"], ["POST", "mindmaps"]]) {
      expect((await call("/studio/" + path, method)).status, method + " " + path).toBe(expected);
    }
    expect(lookup).toHaveBeenCalledWith({ code: "ERP" });
    const notebook = (body: object) => call("/agents/notebook/chat", "POST", body);
    for (const outputKind of ["chart", "mindmap"]) expect((await notebook({ outputKind })).status).toBe(expected);
    expect((await notebook({ instructions: "Từ nội dung phân tích, tạo biểu đồ bằng tiếng Việt." })).status).toBe(expected);
    for (const body of [{ instructions: "Phân tích tài liệu" }, { outputKind: "report" }, { outputKind: "infographic" }]) {
      expect((await notebook(body)).status).toBe(204);
    }
    for (const path of ["/turn", "/studio/images", "/studio/videos", "/studio/transcriptions"]) {
      expect((await call(path, "POST")).status).toBe(204);
    }
    subscription.expiresAt = new Date(0);
    expect((await call("/studio/slides", "POST")).status).toBe(403);
  } finally { server.close(); }
});
