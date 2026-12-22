import type { AuthenticatedRequest } from "../middleware/auth";
import { defaultAssistantSettings, type AssistantSettings } from "../../src/shared/assistant-workflow";
import { canPersonalizeAssistant, personalizationMessage } from "./personalization";
import { actorScope } from "./workflows";
import { AssistantSettingsModel, ensureAssistantIndexes } from "./models";
import { AssistantError } from "./policy";
import { defaultAssistantSpeechVoice, isAssistantSpeechVoice } from "../../src/shared/assistant-speech-voices";
import { DEFAULT_ASSISTANT_CHAT_MODEL, isAssistantChatModel } from "../../src/shared/assistant-chat-models";
async function storedSettings(req: AuthenticatedRequest): Promise<AssistantSettings> {
  const scope = actorScope(req);
  await ensureAssistantIndexes();
  await AssistantSettingsModel.updateOne(scope, { $setOnInsert: { ...scope, config: defaultAssistantSettings, version: 0 } }, { upsert: true });
  const row = await AssistantSettingsModel.findOne(scope).lean();
  const config = { ...defaultAssistantSettings, ...row!.config };
  if (typeof config.responseRules !== "string" || !config.responseRules.trim()) config.responseRules = defaultAssistantSettings.responseRules;
  if (!isAssistantSpeechVoice(config.speechVoice)) config.speechVoice = defaultAssistantSpeechVoice;
  if (!isAssistantChatModel(config.chatModel)) config.chatModel = DEFAULT_ASSISTANT_CHAT_MODEL;
  return { ...config, version: row!.version };
}
function effectiveSettings(settings: AssistantSettings, allowed: boolean): AssistantSettings {
  return allowed ? settings : { ...settings, memoryEnabled: false, autoMemoryEnabled: false };
}

export async function getSettings(req: AuthenticatedRequest): Promise<AssistantSettings> {
  return effectiveSettings(await storedSettings(req), await canPersonalizeAssistant(req));
}

export async function saveSettings(req: AuthenticatedRequest, value: AssistantSettings): Promise<AssistantSettings> {
  const allowed = await canPersonalizeAssistant(req);
  if (!allowed && (value.memoryEnabled || value.autoMemoryEnabled)) throw new AssistantError(personalizationMessage, 403);
  const current = await storedSettings(req);
  const config = { ...current, ...value };
  if (!allowed) {
    config.memoryEnabled = current.memoryEnabled;
    config.autoMemoryEnabled = current.autoMemoryEnabled;
  }
  if (typeof config.responseRules !== "string" || !config.responseRules.trim()) config.responseRules = defaultAssistantSettings.responseRules;
  if (!isAssistantSpeechVoice(config.speechVoice)) throw new AssistantError("Giọng đọc đã chọn không hợp lệ.");
  if (!isAssistantChatModel(config.chatModel)) throw new AssistantError("Mô hình trò chuyện đã chọn không hợp lệ.");
  const row = await AssistantSettingsModel.findOneAndUpdate({ ...actorScope(req), version: value.version }, { $set: { config }, $inc: { version: 1 } }, { new: true }).lean();
  if (!row) throw new AssistantError("Cài đặt đã được thay đổi ở nơi khác. Tải lại cài đặt trước khi lưu.", 409);
  return effectiveSettings({ ...defaultAssistantSettings, ...row.config, version: row.version }, allowed);
}
