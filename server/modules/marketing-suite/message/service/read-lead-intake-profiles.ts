import { hasAdvancedFeatures } from "../../../../service/erp-features";
import { LeadIntakeProfileModel } from "../model/lead-intake-profile.model";

export async function readLeadIntakeProfiles(
  companyCode: string,
  platform: "facebook" | "zalo" | "tiktok",
  accountId: string,
) {
  if (!await hasAdvancedFeatures(companyCode)) return { account: undefined, company: undefined };
  const profiles = await LeadIntakeProfileModel.find({
    companyCode,
    status: "active",
    $or: [{ platform, accountId }, { platform: { $exists: false } }],
  }).sort({ version: -1 }).lean();
  return {
    account: profiles.find(profile => profile.platform === platform && profile.accountId === accountId),
    company: profiles.find(profile => !profile.platform),
  };
}
