import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { LegalChunkModel, LegalDocumentModel, LegalVersionModel } from "../models/legal-reference.model";
import { sharedCatalog, loadReviewed } from "./legal-seed";
import { researchIndex } from "./legal-research";

type Fragment = { article?: string; chapter?: string; clause?: string; point?: string; text: string };
export async function readPublished(id: string, version?: number) {
  const { rows } = await sharedCatalog();
  const document = rows.find((r) => r.id === id);
  if (!document) return;
  const companyCode = "@APIBOX:" + id;
  const db = mongoose.connection.db!;
  const blocked = await db
    .collection<{ _id: string; pending: boolean; excluded: boolean }>("legal_daily_queue")
    .findOne({ _id: id, $or: [{ pending: true }, { excluded: true }] });
  if (blocked) return;
  const live = await LegalDocumentModel.findOne({ companyCode, sourceSystem: "apibox", sourceDocumentId: id }).lean();
  let parts: Fragment[] = [];
  let versions: { number: number; from?: Date; to?: Date; current: boolean }[] = [];
  let current = 1;
  const projection = { article: 1, chapter: 1, clause: 1, point: 1, text: 1, _id: 0 };
  if (live) {
    if (!live.currentVersionId) return;
    const history = await LegalVersionModel.find({
      companyCode,
      documentId: live._id,
      extractionStatus: "indexed",
      $or: [
        { _id: live.currentVersionId, lifecycleStatus: "current" },
        { lifecycleStatus: "superseded", effectiveTo: { $ne: null } },
      ],
    })
      .select("_id versionNumber effectiveFrom effectiveTo lifecycleStatus")
      .sort({ versionNumber: -1 })
      .lean();
    const selected = history.find((v) =>
      version === undefined ? String(v._id) === String(live.currentVersionId) : v.versionNumber === version,
    );
    if (!selected || !history.some((v) => String(v._id) === String(live.currentVersionId))) return;
    versions = history.map((v) => ({
      number: v.versionNumber,
      from: v.effectiveFrom,
      to: v.effectiveTo,
      current: v.lifecycleStatus === "current",
    }));
    current = selected.versionNumber;
    parts = await LegalChunkModel.find({
      companyCode,
      documentId: live._id,
      versionId: selected._id,
      publicApiBoxId: id,
    })
      .select(projection)
      .sort({ chunkIndex: 1 })
      .limit(5001)
      .lean();
  } else if (id === "139264") {
    parts = await loadReviewed();
  } else {
    if (version !== undefined && version !== 1) return;
    const docs = await db
      .collection<Fragment & { _id: string; id: string; status: string }>("legal_seed_20260723")
      .find(
        { id, _id: { $gte: id + ":", $lt: id + ";" }, status: "effective" },
        { projection: { ...projection, _id: 1 }, maxTimeMS: 4000 },
      )
      .limit(5001)
      .toArray();
    parts = docs.sort((a, b) => Number(a._id.split(":")[1]) - Number(b._id.split(":")[1]));
  }
  if (parts.length > 5000) throw Object.assign(Error("Văn bản quá dài. Vui lòng mở nguồn gốc."), { status: 413 });
  const links = (await researchIndex()).links[id] ?? [];
  const related = links.slice(0, 100).flatMap(([other, relation]) => {
    const row = rows.find((r) => r.id === other);
    return row ? [{ id: other, relation, title: row.title, symbol: row.symbol }] : [];
  });
  return {
    document,
    versions,
    current,
    related,
    revision: fingerprint(document, live?.currentVersionId?.toString()),
    snapshot: !live,
    parts: parts.map(({ chapter, article, clause, point, text }) => ({ chapter, article, clause, point, text })),
  };
}

type Owner = { companyCode: string; userId: string };
type Note = Owner & {
  _id: string;
  documentId: string;
  note: string;
  following: boolean;
  revision: string;
  updatedAt: Date;
};
const notes = () => mongoose.connection.db!.collection<Note>("legal_personal_notes");
export async function savedDocuments(owner: Owner) {
  if (!owner.userId) throw Error("Không xác định được tài khoản.");
  const list = await notes().find(owner).sort({ updatedAt: -1 }).limit(500).toArray();
  if (!list.length) return [];
  const { rows } = await sharedCatalog();
  const versions = await versionIds(list.map((entry) => entry.documentId));
  const catalog = new Map(rows.map((r) => [r.id, r]));
  return list.map(({ documentId, note, following, revision, updatedAt }) => {
    const doc = catalog.get(documentId);
    return {
      documentId,
      document: doc,
      note,
      following,
      updatedAt,
      changed: following && (!doc || revision !== fingerprint(doc, versions.get(documentId)) && revision !== legacyFingerprint(doc)),
    };
  });
}
async function versionIds(ids: string[]) {
  const records = await LegalDocumentModel.find({
    companyCode: { $in: ids.map((id) => "@APIBOX:" + id) },
    sourceSystem: "apibox",
    sourceDocumentId: { $in: ids },
  }).select("companyCode sourceDocumentId currentVersionId").lean();
  const versions = new Map<string, string>();
  for (const record of records) {
    if (record.sourceDocumentId && record.companyCode === "@APIBOX:" + record.sourceDocumentId)
      versions.set(record.sourceDocumentId, record.currentVersionId?.toString() || "pending");
  }
  return versions;
}
function fingerprint(doc: Parameters<typeof legacyFingerprint>[0], version?: string) {
  return createHash("sha256").update(legacyFingerprint(doc) + (version || "snapshot")).digest("hex");
}
function legacyFingerprint(doc: { title: string; effectiveDate: string; status: string; sourceUrl: string }) {
  return JSON.stringify([doc.title, doc.effectiveDate, doc.status, doc.sourceUrl]);
}
export async function saveDocument(owner: Owner, documentId: string, note: string, following: boolean, seen?: string) {
  const doc = (await sharedCatalog()).rows.find((r) => r.id === documentId);
  if (!doc || !owner.userId || note.length > 5000) return false;
  const revision = fingerprint(doc, (await versionIds([documentId])).get(documentId));
  if (seen !== undefined && seen !== revision) return false;
  const _id = JSON.stringify([owner.companyCode, owner.userId, documentId]);
  await notes().updateOne(
    { _id, ...owner },
    { $set: { documentId, note, following, revision, updatedAt: new Date() } },
    { upsert: true },
  );
  return true;
}
