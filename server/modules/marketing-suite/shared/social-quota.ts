import { randomUUID } from "node:crypto";
import { CompanyModel } from "../../../model/company.model";
import { UserModel } from "../../../model/user.model";
import { capacities } from "../../../../src/shared/erpLimits";
import { includesAdvancedFeatures } from "../../../service/erp-features";
import { SocialIntegrationModel } from "./model/social-integration.model";

type Account = { platform: string; username: string };
const personalFields = [
  ["Facebook", "facebookIntegration", "pageId"],
  ["Zalo", "zaloIntegration", "oaId"],
  ["TikTok", "tiktokIntegration", "username"],
] as const;

function personalAccounts(profile: Record<string, any>): Account[] {
  return personalFields.flatMap(([platform, field, id]) => {
    const account = profile[field];
    return account?.isConnected ? [{ platform, username: String(account[id] || "") }] : [];
  });
}

function key({ platform, username }: Account) {
  return platform + ":" + username.trim();
}

async function limitFor(companyCode: string) {
  const company = await CompanyModel.findOne({ code: companyCode }).select("serviceSubscription").lean();
  if (!company || !includesAdvancedFeatures(company.serviceSubscription)) return 0;
  const plan = company.serviceSubscription?.contract?.pricing?.plan;
  // Preserve legacy access until a subscription tier is assigned.
  return plan == null ? null : plan === "complete" ? capacities.complete.social : capacities.advanced.social;
}

async function connected(companyCode: string) {
  const [company, users] = await Promise.all([
    SocialIntegrationModel.find({ companyCode, isConnected: true }).select("platform username").lean(),
    UserModel.find({ companyCode, $or: personalFields.map(([, field]) => ({ [field + ".isConnected"]: true })) })
      .select(personalFields.map(([, field, id]) => field + ".isConnected " + field + "." + id).join(" ")).lean(),
  ]);
  const keys = new Set<string>();
  for (const row of company) {
    if (row.username) keys.add(key({ platform: row.platform, username: row.username }));
  }
  for (const user of users) for (const account of personalAccounts(user)) {
    if (account.username) keys.add(key(account));
  }
  return keys;
}

export async function socialQuota(companyCode: string) {
  const [limit, accounts] = await Promise.all([limitFor(companyCode), connected(companyCode)]);
  return { used: accounts.size, limit };
}

export class SocialQuotaError extends Error {
  readonly code = "SOCIAL_ACCOUNT_LIMIT";
  readonly status = 403;
  readonly statusCode = 403;
  constructor(limit: number) {
    super(limit === 0
      ? "Gói hiện tại không cho phép kết nối thêm Facebook, TikTok hoặc Zalo OA."
      : "Đã hết hạn mức " + limit + " tài khoản Facebook, TikTok và Zalo OA. Hãy ngắt bớt kết nối hoặc nâng gói.");
  }
}

// Serialize admission and persistence across API processes, including OAuth callbacks.
export async function withSocialQuota<T>(companyCode: string, accounts: Account[], save: () => Promise<T>): Promise<T> {
  if (!accounts.length) return save();
  if (accounts.some(account => !account.username.trim())) {
    throw Object.assign(new Error("Thiếu định danh tài khoản kết nối."), { status: 400, statusCode: 400 });
  }
  const code = companyCode.trim().toUpperCase();
  if (!code) throw new SocialQuotaError(0);
  const limit = await limitFor(code);
  if (limit === null) return save();
  const locks = CompanyModel.db.db!.collection<{ _id: string; owner: string; until: Date }>("social_connection_locks");
  const owner = randomUUID();
  try {
    await locks.updateOne({ _id: code, until: { $lte: new Date() } },
      { $set: { owner, until: new Date(Date.now() + 120000) } }, { upsert: true });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    throw Object.assign(new Error("Doanh nghiệp đang kết nối tài khoản khác. Vui lòng thử lại."), { statusCode: 409, status: 409 });
  }
  try {
    const current = await connected(code);
    const added = new Set(accounts.map(key).filter(id => !current.has(id)));
    if (added.size && current.size + added.size > limit) throw new SocialQuotaError(limit);
    return await save();
  } finally {
    await locks.deleteOne({ _id: code, owner });
  }
}

export async function withPersonalSocialQuota<T>(userId: string, changes: Record<string, unknown>, save: () => Promise<T>) {
  const accounts = personalAccounts(changes);
  if (!accounts.length) return save();
  const user = await UserModel.findById(userId).select("companyCode").lean();
  return withSocialQuota(user?.companyCode || "", accounts, save);
}
