import { basicRoles, effectiveRole, hasFixedRoles, rolePlanError } from "./erp-roles";
import { topUpBalance } from "./erp-top-up";
import { ErpUpload } from "../model/erp-upload.model";
import { PendingUploadModel } from "../model/pending-upload.model";
import mongoose, { type ClientSession, type Collection } from "mongoose";
import { creditPeriod, metrics, quotaLabels, type Contract, type Limits, type Metric } from "../../src/shared/erpLimits";

type Source = "RolePermission" | "User" | "Branch" | "ResourceItem";
const fields = {
  RolePermission: ["companyCode", "role", "permissions", "level", "displayName"],
  User: ["companyCode", "isActive", "role", "permissions", "disabledAt"],
  Branch: ["companyCode", "isActive"],
  ResourceItem: ["companyCode", "size", "type", "fileUrl", "section"],
};
export function seatOf(user: { role?: string; permissions?: string[] }) {
  const role = user.role?.trim().toLowerCase() || "user";
  if (["admin", "manager", "branch_owner"].includes(role)) return "operators";
  if (["sales", "sale", "cskh", "sales_agent", "customer_service", "pos_cashier"].includes(role)
    || user.permissions?.some(p => /^(sales|customer|crm|omni-inbox)[:.]/.test(p))) return "sales";
  if (role === "user" && !user.permissions?.length) return "employees";
  return "operators";
}

type RoleSnapshot = Map<string, { role: string; permissions: string }>;
export async function sourceUsage(source: Source, companyCode: string, session?: ClientSession,
  fixed?: boolean, snapshot?: RoleSnapshot, previous?: RoleSnapshot): Promise<Partial<Limits>> {
  const collection = mongoose.model(source).collection;
  if (source === "Branch") return { branches: await collection.countDocuments({ companyCode, isActive: { $ne: false } }, { session }) };
  if (source === "ResourceItem") {
    const rows = await collection.aggregate([
      { $match: { companyCode, type: "file", size: { $gt: 0 } } },
      { $group: { _id: { $cond: [{ $in: [{ $ifNull: ["$fileUrl", ""] }, [""]] }, "$_id", "$fileUrl"] }, bytes: { $max: "$size" } } },

    ], { session }).toArray();
    const files = new Map<string, number>(rows.map(row => [String(row._id), row.bytes]));
    const pending = await PendingUploadModel.collection.find({ companyCode, status: "pending" },
      { session, projection: { fileUrl: 1, size: 1 } }).toArray();
    for (const p of pending) files.set(p.fileUrl, Math.max(files.get(p.fileUrl) || 0, p.size || 0));
    const uploads = await ErpUpload.collection.find({ companyCode, $or: [{ expiresAt: { $gt: new Date() } }, { expiresAt: null }] }, { session }).toArray();
    for (const u of uploads) {
      const key = u.url || String(u._id);
      files.set(key, Math.max(files.get(key) || 0, u.size));
    }
    let storage = 0;
    for (const size of files.values()) storage += size;
    return { storage };
  }
  fixed ??= await hasFixedRoles(companyCode);
  const roles = !fixed && mongoose.models.RolePermission ? await mongoose.model("RolePermission").collection.find({ companyCode },
    { projection: { role: 1, permissions: 1 }, session }).toArray() : [];
  const permissions = new Map(roles.map(row => [row.role, row.permissions]));
  const users = await mongoose.model("User").collection.find({ companyCode },
    { projection: { isActive: 1, role: 1, permissions: 1, disabledAt: 1 }, session }).toArray();
  const counts = { employees: 0, operators: 0, sales: 0 };
  for (const user of users) {
    if (fixed) {
      // Compare the persisted result, including bulk writes and inactive accounts.
      // Leave dormant overrides untouched during unrelated account edits.
      const id = String(user._id);
      const stored = JSON.stringify(user.permissions || []);
      if (previous) {
        const old = previous.get(id);
        if ((!basicRoles.includes(user.role) && old?.role !== user.role)
          || (user.permissions?.length && old?.permissions !== stored)) throw rolePlanError();
      }
      snapshot?.set(id, { role: user.role, permissions: stored });
    }
    if (user.isActive === false || user.role === "superadmin") continue;
    counts.employees++;
    const configured = permissions.get(user.role) || [];
    const seat = fixed ? seatOf({ role: effectiveRole(user.role, true) }) : seatOf({ role: user.role, permissions: [...(user.permissions || []), ...configured] });
    if (!user.disabledAt && seat !== "employees") counts[seat]++;
  }
  return counts;
}

async function storageContract(companyCode: string, contract: Contract, session: ClientSession) {
  const extra = await topUpBalance(companyCode, session);
  return { ...contract, limits: { ...contract.limits, storage: contract.limits.storage + extra.storage * 1e9 } };
}

export function checkIncrease(before: Partial<Limits>, after: Partial<Limits>, contract: Contract) {
  for (const key of metrics) {
    const used = before[key] ?? 0;
    const next = after[key] ?? 0;
    const limit = contract.limits[key];
    if (next <= used || next <= limit || contract.monitor.includes(key)) continue;
    const unit = key === "storage" ? 1e9 : 1;
    throw Object.assign(new Error("Vượt hạn mức " + quotaLabels[key] + ". Đã dùng " + used/unit + "/" + limit/unit +
      ", cần thêm " + (next-used)/unit + ". Vui lòng nâng cấp gói."), {
      statusCode: 409, code: "ERP_LIMIT", metric: key, used, limit, increase: next - used,
    });
  }
}

// Serialize all quota-changing writes for one tenant, including bulk imports.
// Recount inside the same transaction so failed writes never leave stale reservations.
export async function lockContract(code: string, session: ClientSession) {
  return mongoose.model("Company").collection.findOneAndUpdate(
    { code, "serviceSubscription.contract.revision": { $exists: true } },
    { $inc: { quotaWriteVersion: 1 } },
    { session, returnDocument: "after", projection: { serviceSubscription: 1 } });
}

type Write = { [field: string]: any };
function affectsQuota(source: Source, update: Write) {
  if (Array.isArray(update)) return true;
  return Object.entries(update).some(([key, value]) => key.startsWith("$")
    ? Object.keys(value || {}).some(path => fields[source].includes(path.split(".")[0])) || key === "$rename"
    : fields[source].includes(key));
}

async function affectedCodes(collection: Collection, source: Source, method: string, args: Write[], session?: ClientSession) {
  const codes = new Set<string>();
  const add = (code: unknown) => { if (typeof code === "string" && code) codes.add(code); };
  const filters: Write[] = [];
  function inspect(op: string, data: Write) {
    if (op === "insertOne") { add(data.document.companyCode); return; }
    const update = data.update ?? data.replacement;
    if (!update || (!data.replacement && !affectsQuota(source, update))) return;
    if (Array.isArray(update) && update.some(stage => JSON.stringify(stage).includes("companyCode")) || update.$rename && Object.values(update.$rename).includes("companyCode"))
      throw new Error("Không thể đổi doanh nghiệp bằng cập nhật động.");
    add(update.companyCode);
    add(update.$set?.companyCode);
    add(update.$setOnInsert?.companyCode);
    if (typeof data.filter?.companyCode === "string") add(data.filter.companyCode);
    else filters.push(data.filter ?? {});
  }
  if (method === "bulkWrite") {
    for (const op of args[0] as Write[]) for (const [name, data] of Object.entries(op)) inspect(name, data);
  } else if (method === "insertMany") {
    for (const doc of args[0] as Write[]) add(doc.companyCode);
  } else inspect(method, { document: args[0], filter: args[0], update: args[1], replacement: /replace/i.test(method) ? args[1] : undefined });
  if (filters.length) {
    const values = await collection.distinct("companyCode", { $or: filters }, { session });
    values.forEach(add);
  }
  return [...codes].sort();
}

// At the model collection boundary Mongoose has already cast filters and updates.
// This covers save, findOneAndUpdate, insertMany and bulkWrite with the same rule.
export function guardWrites(collection: Collection, source: Source) {
  const target = collection as unknown as Record<string, (...args: any[]) => Promise<unknown>>;
  for (const method of ["insertOne", "insertMany", "bulkWrite", "updateOne", "updateMany", "replaceOne", "findOneAndUpdate", "findOneAndReplace"]) {
    const raw = target[method].bind(collection);
    target[method] = async (...args: Write[]) => {
      const index = ["insertOne", "insertMany", "bulkWrite"].includes(method) ? 1 : 2;
      const options = args[index] ?? {};
      const existing = options.session as ClientSession | undefined;
      const codes = await affectedCodes(collection, source, method, args, existing);
      if (!codes.length || !mongoose.models.Company) return raw(...args);
      const company = mongoose.model("Company").collection;
      if (!await company.findOne({ code: { $in: codes }, "serviceSubscription.contract.revision": { $exists: true } },
        { projection: { _id: 1 }, session: existing })) return raw(...args);
      async function write(session: ClientSession) {
        const checks = [];
        for (const code of codes) {
          const row = await lockContract(code, session);
          if (!row) continue;
          const contract = source === "ResourceItem" ? await storageContract(code, row.serviceSubscription.contract, session) : row.serviceSubscription.contract;
          const fixed = contract.pricing?.plan === "basic";
          if (fixed && source === "RolePermission") throw rolePlanError();
          const roles: RoleSnapshot | undefined = fixed && source === "User" ? new Map() : undefined;
          checks.push({ code, contract, fixed, roles, before: await sourceUsage(source, code, session, fixed, roles) });
        }
        const call = args.slice();
        call[index] = { ...options, session };
        delete call[index].writeConcern;
        const result = await raw(...call);
        for (const item of checks) checkIncrease(item.before, await sourceUsage(source, item.code, session, item.fixed, undefined, item.roles), item.contract);
        return result;
      }
      if (existing?.inTransaction()) return write(existing);
      if (existing) return existing.withTransaction(() => write(existing));
      return mongoose.connection.transaction(write);
    };
  }
}

export async function withUploadQuota<T>(companyCode: string, size: number, upload: () => Promise<T>,
  identify: (value: T) => { url?: string; driveId?: string } | null) {
  if (!companyCode || mongoose.connection.readyState !== 1 || !mongoose.models.Company) return upload();
  const guard = await mongoose.model("Company").collection.findOne({ code: companyCode,
    "serviceSubscription.contract.revision": { $exists: true } }, { projection: { _id: 1 } });
  if (!guard) return upload();
  if (!Number.isSafeInteger(size) || size <= 0) throw Object.assign(new Error("Không xác định được dung lượng tệp."), { code: "ERP_LIMIT", statusCode: 400 });
  const hold = await mongoose.connection.transaction(async session => {
    const row = await lockContract(companyCode, session);
    if (!row) return null;
    const before = await sourceUsage("ResourceItem", companyCode, session);
    checkIncrease(before, { storage: before.storage! + size }, await storageContract(companyCode, row.serviceSubscription.contract, session));
    const [record] = await ErpUpload.create([{ companyCode, size, expiresAt: new Date(Date.now() + 3600000) }], { session });
    return record._id;
  });
  let value: T;
  try { value = await upload(); }
  catch (error) {
    if (hold) await ErpUpload.deleteOne({ _id: hold });
    throw error;
  }
  if (hold) {
    const location = identify(value);
    // Managed uploads are now counted by PendingUpload, until finalized as ResourceItem.
    if (!location) await ErpUpload.deleteOne({ _id: hold });
    else await ErpUpload.updateOne({ _id: hold }, { $set: location, $unset: { expiresAt: 1 } });
  }
  return value;
}

export async function availableErpCredit(code: string, now = new Date()) {
  if (mongoose.connection.readyState !== 1 || !mongoose.models.Company) return 0;
  const row = await mongoose.model("Company").collection.findOne({ code, "serviceSubscription.contract.revision": { $exists: true } },
    { projection: { serviceSubscription: 1 } });
  const sub = row?.serviceSubscription;
  if (!sub || sub.status !== "active" || sub.expiresAt <= now || sub.startsAt > now) return 0;
  const { used } = await aiUsage(code, sub.startsAt, now);
  return Math.max(0, sub.contract.limits.chat - used.chat, sub.contract.limits.creative - used.creative);
}

export async function aiUsage(code: string, anchor: Date, now: Date, session?: ClientSession) {
  const period = creditPeriod(anchor, now);
  const rows = await mongoose.model("AiUsage").collection.aggregate([
    { $match: { companyCode: code, createdAt: { $gte: period.start, $lt: period.end },
      billingScope: { $in: ["chat", "creative"] }, status: { $in: ["reserved", "succeeded"] } } },
    { $group: { _id: { key: "$billingScope", status: "$status" }, amount: { $sum: "$creditCost" } } },
  ], { session }).toArray();
  const used = { chat: 0, creative: 0 };
  const reserved = { chat: 0, creative: 0 };
  for (const row of rows) {
    const key = row._id.key as keyof typeof used;
    used[key] = Math.round((used[key] + row.amount + Number.EPSILON) * 100) / 100;
    if (row._id.status === "reserved") reserved[key] = Math.round((row.amount + Number.EPSILON) * 100) / 100;
  }
  const videoRows = await mongoose.model("AiUsage").collection.aggregate([
    { $match: { companyCode: code, createdAt: { $gte: period.start, $lt: period.end }, billingScope: "creative",
      kind: "video", status: { $in: ["reserved", "succeeded"] } } },
    { $group: { _id: "$status", amount: { $sum: "$creditCost" } } },
  ], { session }).toArray();
  const video = { used: 0, reserved: 0 };
  for (const row of videoRows) {
    const amount = Math.round((row.amount + Number.EPSILON) * 100) / 100;
    video.used = Math.round((video.used + amount) * 100) / 100;
    if (row._id === "reserved") video.reserved = amount;
  }
  return { used, reserved, video, resetsAt: period.end };
}

export async function reserveErpCredit(code: string, kind: string, cost: number, now: Date, session?: ClientSession) {
  if (!session || !mongoose.models.Company || mongoose.connection.readyState !== 1) return;
  const row = await lockContract(code, session);
  const sub = row?.serviceSubscription;
  if (!sub || sub.status !== "active" || sub.expiresAt <= now || sub.startsAt > now) return;
  const metric = /image|video|audio|speech|music|voice|creative|tts/i.test(kind) ? "creative" : "chat";
  const usage = await aiUsage(code, sub.startsAt, now, session);
  if (usage.used[metric] + cost <= sub.contract.limits[metric] + 1e-8) {
    if (metric === "creative" && kind.toLowerCase() === "video"
      && usage.video.used + cost > sub.contract.limits.creative * 0.2 + 1e-8) return;
    return metric;
  }
}
