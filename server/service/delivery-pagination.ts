import { Types } from "mongoose";

// Both delivery collections use ObjectId as a stable tie-breaker for equal timestamps.
export function deliveryPage(query: Record<string, unknown>, defaultLimit: number) {
  const limit = Math.min(200, Math.max(1, Math.floor(Number(query.limit) || defaultLimit)));
  const before = typeof query.before === "string" ? query.before : "";
  const [timestamp, id] = before.split("|");
  const date = new Date(timestamp);
  const filter = id && /^[a-f0-9]{24}$/i.test(id) && Number.isFinite(date.getTime())
    ? { $or: [{ createdAt: { $lt: date } }, { createdAt: date, _id: { $lt: new Types.ObjectId(id) } }] }
    : {};
  return { filter, limit };
}
