import Joi from "joi";
import mongoose from "mongoose";
import type { AuthenticatedRequest } from "../middleware/auth";
import { UserModel } from "../model/user.model";
import { UserAssistantAgentModel, ensureAssistantIndexes } from "./models";
import { actorScope } from "./workflows";
import { AssistantError } from "./policy";

export type AssistantAgentShareScope = "private" | "company" | "users";

const agentId = Joi.string().guid({ version: ["uuidv4"] }).required();
const knowledgeItem = Joi.object({
  id: agentId,
  title: Joi.string().trim().max(120).required(),
  kind: Joi.string().valid("text", "link", "file").required(),
  content: Joi.string().max(30000).required(),
  createdAt: Joi.string().isoDate().required(),
}).unknown(false);

export const assistantAgentFieldsSchema = Joi.object({
  name: Joi.string().trim().max(50).required(),
  description: Joi.string().trim().max(150).allow("").required(),
  instructions: Joi.string().trim().min(1).max(10000).required(),
  avoid: Joi.string().allow("").max(2000).required(),
  tone: Joi.string().max(60).required(),
  avatar: Joi.number().integer().min(0).max(5).required(),
  favorite: Joi.boolean().required(),
  openingQuestions: Joi.array().max(5).items(Joi.string().max(160).allow("")).required(),
  knowledge: Joi.array().max(20).items(knowledgeItem).required(),
}).unknown(false);

export const createAssistantAgentSchema = assistantAgentFieldsSchema.append({ id: agentId });
export const updateAssistantAgentFavoriteSchema = Joi.object({ favorite: Joi.boolean().required() }).unknown(false);
export const updateAssistantAgentShareSchema = Joi.object({
  shareScope: Joi.string().valid("private", "company", "users").required(),
  sharedWithUserIds: Joi.array().max(100).items(Joi.string().trim().min(1).max(120)).default([]),
}).unknown(false);

type AssistantAgentFields = {
  name: string;
  description: string;
  instructions: string;
  avoid: string;
  tone: string;
  avatar: number;
  favorite: boolean;
  openingQuestions: string[];
  knowledge: Array<{ id: string; title: string; kind: "text" | "link" | "file"; content: string; createdAt: string }>;
};

function agentScope(req: AuthenticatedRequest) {
  return actorScope(req);
}

function actorDisplayName(req: AuthenticatedRequest): string {
  const user = req.user as { displayName?: string; email?: string } | undefined;
  return (user?.displayName || user?.email || "").trim().slice(0, 120);
}

function toPublicAgent(row: any, options?: { isSharedWithMe?: boolean; ownerNameOverride?: string }) {
  const shareScope: AssistantAgentShareScope =
    row.shareScope === "company" || row.shareScope === "users" ? row.shareScope : "private";
  const sharedWithUserIds = Array.isArray(row.sharedWithUserIds)
    ? row.sharedWithUserIds.map((id: unknown) => String(id))
    : [];
  const isSharedWithMe = options?.isSharedWithMe === true;
  return {
    id: String(row.agentId),
    name: row.name,
    description: row.description || "",
    instructions: row.instructions,
    avoid: row.avoid || "",
    tone: row.tone || "Tự động",
    avatar: Number.isInteger(row.avatar) ? row.avatar : 0,
    favorite: isSharedWithMe ? false : row.favorite === true,
    openingQuestions: Array.isArray(row.openingQuestions) ? row.openingQuestions : [],
    knowledge: Array.isArray(row.knowledge) ? row.knowledge : [],
    shareScope,
    sharedWithUserIds: isSharedWithMe ? [] : sharedWithUserIds,
    ownerName: (options?.ownerNameOverride || row.ownerName || "").trim(),
    isSharedWithMe,
  };
}

export async function listUserAssistantAgents(req: AuthenticatedRequest) {
  const scope = agentScope(req);
  await ensureAssistantIndexes();
  const [ownRows, sharedRows] = await Promise.all([
    UserAssistantAgentModel.find(scope).sort({ updatedAt: -1, _id: -1 }).lean(),
    UserAssistantAgentModel.find({
      companyCode: scope.companyCode,
      userId: { $ne: scope.userId },
      $or: [
        { shareScope: "company" },
        { shareScope: "users", sharedWithUserIds: scope.userId },
      ],
    }).sort({ updatedAt: -1, _id: -1 }).lean(),
  ]);

  const ownerNameMap = new Map<string, string>();
  const ownerObjectIds = Array.from(
    new Set(sharedRows.map((row: any) => String(row.userId || "")).filter((id) => mongoose.Types.ObjectId.isValid(id))),
  );
  if (ownerObjectIds.length > 0) {
    const owners = await UserModel.find({
      _id: { $in: ownerObjectIds },
      companyCode: scope.companyCode,
    }).select("displayName email").lean();
    for (const owner of owners as Array<{ _id: unknown; displayName?: string; email?: string }>) {
      ownerNameMap.set(String(owner._id), (owner.displayName || owner.email || "").trim());
    }
  }

  return {
    agents: ownRows.map((row) => toPublicAgent(row)),
    sharedAgents: sharedRows.map((row: any) =>
      toPublicAgent(row, {
        isSharedWithMe: true,
        ownerNameOverride: ownerNameMap.get(String(row.userId || "")) || row.ownerName || "Đồng nghiệp",
      }),
    ),
  };
}

export async function listCompanyAgentShareTargets(req: AuthenticatedRequest) {
  const scope = agentScope(req);
  const users = await UserModel.find({
    companyCode: scope.companyCode,
    isActive: { $ne: false },
    disabledAt: null,
    lockedAt: null,
  })
    .select("displayName email role photoURL")
    .sort({ displayName: 1, email: 1 })
    .limit(500)
    .lean();

  return {
    users: (users as Array<{ _id: unknown; displayName?: string; email?: string; role?: string; photoURL?: string }>)
      .filter((u) => String(u._id) !== scope.userId)
      .map((u) => ({
        id: String(u._id),
        displayName: (u.displayName || u.email || "Thành viên").trim(),
        email: (u.email || "").trim(),
        role: u.role || "",
        photoURL: u.photoURL || "",
      })),
  };
}

export async function createUserAssistantAgent(req: AuthenticatedRequest, id: string, fields: AssistantAgentFields) {
  const scope = agentScope(req);
  await ensureAssistantIndexes();
  const existing = await UserAssistantAgentModel.exists({ ...scope, agentId: id });
  if (!existing && await UserAssistantAgentModel.countDocuments(scope) >= 50) {
    throw new AssistantError("Mỗi tài khoản có thể lưu tối đa 50 trợ lý.", 409);
  }
  const ownerName = actorDisplayName(req);
  const row = await UserAssistantAgentModel.findOneAndUpdate(
    { ...scope, agentId: id },
    { $set: { ...fields, ...(ownerName ? { ownerName } : {}) }, $setOnInsert: { ...scope, agentId: id } },
    { upsert: true, returnDocument: "after", runValidators: true, setDefaultsOnInsert: true },
  ).lean();
  return toPublicAgent(row);
}

export async function updateUserAssistantAgent(req: AuthenticatedRequest, id: string, fields: AssistantAgentFields) {
  const scope = agentScope(req);
  await ensureAssistantIndexes();
  const row = await UserAssistantAgentModel.findOneAndUpdate(
    { ...scope, agentId: id }, { $set: fields }, { returnDocument: "after", runValidators: true },
  ).lean();
  if (!row) throw new AssistantError("Không tìm thấy trợ lý hoặc bạn không có quyền truy cập.", 404);
  return toPublicAgent(row);
}

export async function setUserAssistantAgentFavorite(req: AuthenticatedRequest, id: string, favorite: boolean) {
  const scope = agentScope(req);
  await ensureAssistantIndexes();
  const row = await UserAssistantAgentModel.findOneAndUpdate(
    { ...scope, agentId: id }, { $set: { favorite } }, { returnDocument: "after", runValidators: true },
  ).lean();
  if (!row) throw new AssistantError("Không tìm thấy trợ lý hoặc bạn không có quyền truy cập.", 404);
  return toPublicAgent(row);
}

export async function updateUserAssistantAgentSharing(
  req: AuthenticatedRequest,
  id: string,
  payload: { shareScope: AssistantAgentShareScope; sharedWithUserIds: string[] },
) {
  const scope = agentScope(req);
  await ensureAssistantIndexes();

  let validatedUserIds: string[] = [];
  if (payload.shareScope === "users") {
    const candidateIds = Array.from(
      new Set(
        payload.sharedWithUserIds
          .map((item) => item.trim())
          .filter((item) => item && item !== scope.userId && mongoose.Types.ObjectId.isValid(item)),
      ),
    );
    if (candidateIds.length > 0) {
      const validUsers = await UserModel.find({
        _id: { $in: candidateIds },
        companyCode: scope.companyCode,
        isActive: { $ne: false },
      }).select("_id").lean();
      validatedUserIds = validUsers.map((u: { _id: unknown }) => String(u._id));
    }
    if (validatedUserIds.length === 0) {
      throw new AssistantError("Vui lòng chọn ít nhất một thành viên trong công ty để chia sẻ.", 400);
    }
  }

  const ownerName = actorDisplayName(req);
  const row = await UserAssistantAgentModel.findOneAndUpdate(
    { ...scope, agentId: id },
    {
      $set: {
        shareScope: payload.shareScope,
        sharedWithUserIds: payload.shareScope === "users" ? validatedUserIds : [],
        ...(ownerName ? { ownerName } : {}),
      },
    },
    { returnDocument: "after", runValidators: true },
  ).lean();
  if (!row) throw new AssistantError("Không tìm thấy trợ lý hoặc bạn không có quyền chia sẻ.", 404);
  return toPublicAgent(row);
}

export async function deleteUserAssistantAgent(req: AuthenticatedRequest, id: string) {
  const scope = agentScope(req);
  await ensureAssistantIndexes();
  const result = await UserAssistantAgentModel.deleteOne({ ...scope, agentId: id });
  if (!result.deletedCount) throw new AssistantError("Không tìm thấy trợ lý hoặc bạn không có quyền truy cập.", 404);
  return { id };
}
