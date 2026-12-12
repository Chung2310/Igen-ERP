import { Router } from "express";
import Joi from "joi";
import { requireAuth, requirePermission } from "../middleware/auth";
import { CompanyModel } from "../model/company.model";

export const companyPaymentRouter = Router();
companyPaymentRouter.use(requireAuth as any);

const companyCode = (req: any) => String(req.user?.companyCode || "").toUpperCase();

const vietqrSchema = Joi.object({
  bankId: Joi.string().trim().allow("").max(20).required(),
  accountNo: Joi.string().trim().allow("").max(50).required(),
  accountName: Joi.string().trim().allow("").max(100).required(),
});

export function resolveCompanyVietqrConfig(company: {
  sepayConfig?: {
    qrBankId?: string;
    qrAccountNumber?: string;
    qrAccountName?: string;
    accountNumbers?: string[];
  };
  vietqrConfig?: {
    bankId?: string;
    accountNo?: string;
    accountName?: string;
  };
} | null | undefined) {
  const sepay = company?.sepayConfig;
  const legacy = company?.vietqrConfig;
  const sepayBankId = String(sepay?.qrBankId || "").trim();
  const sepayAccountNo = String(sepay?.qrAccountNumber || sepay?.accountNumbers?.[0] || "").trim();
  const sepayAccountName = String(sepay?.qrAccountName || "").trim();

  if (sepayBankId && sepayAccountNo) {
    return {
      bankId: sepayBankId,
      accountNo: sepayAccountNo,
      accountName: sepayAccountName || String(legacy?.accountName || "").trim(),
    };
  }

  return {
    bankId: String(legacy?.bankId || sepayBankId || "").trim(),
    accountNo: String(legacy?.accountNo || sepayAccountNo || "").trim(),
    accountName: String(legacy?.accountName || sepayAccountName || "").trim(),
  };
}

// Reading the company's receiving account is needed by payment screens for
// ordinary authenticated users. Only changing the account requires the
// management permission.
companyPaymentRouter.put("/vietqr", requirePermission("settings:manage") as any);

companyPaymentRouter.get("/vietqr", async (req: any, res) => {
  try {
    const company: any = await CompanyModel.findOne({ code: companyCode(req) })
      .select("sepayConfig vietqrConfig")
      .lean();
    return res.json({ data: resolveCompanyVietqrConfig(company) });
  } catch (error: any) {
    return res.status(400).json({ message: error.message });
  }
});

companyPaymentRouter.put("/vietqr", requirePermission("settings:manage") as any, async (req: any, res) => {
  const { error, value } = vietqrSchema.validate(req.body);
  if (error) {
    return res.status(400).json({ message: error.message });
  }

  try {
    await CompanyModel.updateOne(
      { code: companyCode(req) },
      { $set: { vietqrConfig: value } }
    );
    return res.json({ data: value, message: "Đã cập nhật cấu hình VietQR thành công" });
  } catch (error: any) {
    return res.status(400).json({ message: error.message });
  }
});
