import type { ChatOrderFlowInput } from "./chat-ordering/core/types";
import { PageChatFlowModel } from "../model/page-chat-flow.model";
import { normalizeIntakeFields } from "./normalize-intake-fields";
import { hasAdvancedFeatures } from "../../../../service/erp-features";
import { LeadIntakeProfileModel } from "../model/lead-intake-profile.model";

export async function readLeadIntakeProfiles(
  companyCode: string,
  platform: "facebook" | "zalo" | "tiktok",
  accountId: string,
) {
  if (!await hasAdvancedFeatures(companyCode)) return { enabled: false, account: undefined, company: undefined };
  const profiles = await LeadIntakeProfileModel.find({
    companyCode,
    status: "active",
    $or: [{ platform, accountId }, { platform: { $exists: false } }],
  }).sort({ version: -1 }).lean();
  return {
    enabled: true,
    account: profiles.find(profile => profile.platform === platform && profile.accountId === accountId),
    company: profiles.find(profile => !profile.platform),
  };
}

const defaultProfile: NonNullable<ChatOrderFlowInput["intakeProfile"]> = {
  _id: "default-contact", version: 1, goal: "Ghi nhận nhu cầu và liên hệ khi khách muốn mua, đăng ký hoặc đặt lịch.",
  completionMessage: "",
  fields: [
    { key: "name", label: "Họ tên", question: "Cho em xin tên mình được không ạ?" },
    { key: "phone", type: "phone", label: "Số điện thoại", question: "Cho em xin số điện thoại liên hệ được không ạ?" },
    { key: "product", label: "Sản phẩm hoặc dịch vụ", required: false, question: "Ghi nhận lựa chọn đã xác nhận của khách." },
  ],
};

export async function readChatLeadProfile(
  companyCode: string, platform: "facebook" | "zalo" | "tiktok", accountId: string,
): Promise<ChatOrderFlowInput["intakeProfile"]> {
  const { enabled, account, company } = await readLeadIntakeProfiles(companyCode, platform, accountId);
  if (!enabled) return;
  const profile = company?.applyToAllAccounts ? company : account ?? company;
  const scope = { companyCode, pageId: accountId,
    ...(platform === "facebook" ? { $or: [{ platform }, { platform: { $exists: false } }] } : { platform }) };
  const legacy = !profile && accountId ? await PageChatFlowModel.findOne({ ...scope, status: "active" }).lean() : null;
  const source = profile ?? legacy;
  if (!source) {
    // Archiving a profile disables automatic collection, including the default.
    if (await LeadIntakeProfileModel.exists({ companyCode, status: "archived",
      $or: [{ platform, accountId }, { platform: { $exists: false } }] })
      || (accountId && await PageChatFlowModel.exists({ ...scope, status: "archived" }))) return;
    return defaultProfile;
  }
  // Older saved columns can omit the question. Keep their original shape for
  // state snapshots and let the chatbot use the label as a hint.
  const fields = source.fields as NonNullable<ChatOrderFlowInput["intakeProfile"]>["fields"];
  if (!normalizeIntakeFields(fields.map(field => ({ ...field, question: field.question || field.label })))) return;
  return {
    _id: String(source._id || accountId), version: source.version, goal: source.goal, fields,
    legacyPage: Boolean(legacy), completionMessage: source.completionMessage,
    needGroups: (profile?.needGroups || []).flatMap(group =>
      typeof group.key === "string" && typeof group.label === "string"
        ? [{ key: group.key, label: group.label, fieldKeys: [...group.fieldKeys] }] : []),
  };
}
