import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../model/company.model";
import { UserModel } from "../model/user.model";
import { timekeepingController } from "./timekeeping.controller";

const gps = { latitude: 10, longitude: 106, allowedRadius: 100, addressName: "Văn phòng" };
const policy = { checkInLimit: "09:00", checkOutLimit: "18:00", lunchBreakStart: "12:00", lunchBreakEnd: "13:00", workingDays: [1, 2], annualLeaveDays: 0 };

function setup(plan: string, timing = "active") {
  const now = Date.now();
  const serviceSubscription = {
    status: timing === "inactive" ? "inactive" : "active",
    startsAt: new Date(now + (timing === "future" ? 60000 : -60000)),
    expiresAt: new Date(now + (timing === "expired" ? -1000 : 60000)),
    contract: { pricing: { plan } },
  };
  vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => ({ serviceSubscription }) }) } as any);
  const company = vi.spyOn(CompanyModel, "findOneAndUpdate").mockReturnValue({ lean: async () => ({ locationConfig: gps }) } as any);
  const employee = vi.spyOn(UserModel, "findOneAndUpdate").mockReturnValue({ select: () => ({ lean: async () => ({}) }) } as any);
  const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const req: any = { user: { companyCode: "A" }, params: { uid: "employee" }, body: gps };
  return { req, res, company, employee };
}
afterEach(() => { vi.restoreAllMocks(); });

it.each(["basic", "advanced", "complete"])("updates only GPS on %s without resetting policies", async plan => {
  const { req, res, company } = setup(plan);
  await timekeepingController.updateCompanyLocation(req, res);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(company.mock.calls[0][1]).toEqual({ $set: {
    "locationConfig.latitude": 10, "locationConfig.longitude": 106,
    "locationConfig.allowedRadius": 100, "locationConfig.addressName": "Văn phòng",
  } });
});

it.each([["basic", "active"], ["advanced", "active"], ["complete", "expired"], ["complete", "inactive"], ["complete", "future"]])("blocks direct policy changes on %s / %s", async (plan, timing) => {
  const { req, res, company, employee } = setup(plan, timing);
  for (const [key, value] of Object.entries(policy)) {
    req.body = { ...gps, [key]: value };
    await timekeepingController.updateCompanyLocation(req, res);
    expect(res.status).toHaveBeenLastCalledWith(403);
  }
  req.body = { useCustom: true, ...policy };
  await timekeepingController.updateEmployeeWorkHours(req, res);
  expect(res.status).toHaveBeenCalledTimes(7);
  expect(res.status).toHaveBeenLastCalledWith(403);
  expect(employee).not.toHaveBeenCalled();
  expect(company).not.toHaveBeenCalled();
});

it("allows active Complete to write company and employee policy including zero leave days", async () => {
  const { req, res, company, employee } = setup("complete");
  req.body = { ...gps, ...policy };
  await timekeepingController.updateCompanyLocation(req, res);
  expect(company.mock.calls[0][1]).toMatchObject({ $set: { annualLeaveDays: 0, "locationConfig.workingDays": [1, 2], "locationConfig.checkInLimit": "09:00" } });
  req.body = { useCustom: true, ...policy };
  await timekeepingController.updateEmployeeWorkHours(req, res);
  expect(employee).toHaveBeenCalledOnce();
  expect(res.status.mock.calls).toEqual([[200], [200]]);
});
