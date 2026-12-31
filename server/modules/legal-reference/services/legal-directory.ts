import { reviewById } from "./legal-snapshot-reviews";
import { relations, snapshotId } from "./legal-relations";
import { approvedParts } from "./legal-approved";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { LegalChunkModel, LegalDocumentModel, LegalVersionModel } from "../models/legal-reference.model";
import { normalizeLegal, researchIndex } from "./legal-research";
import { sharedCatalog, loadReviewed, blockedSourceIds } from "./legal-seed";
import { expandLegal } from "./legal-research";
import { eligible } from "./legal-natural";
import { parseReference, resolveReference } from "./legal-target";

type Catalog = Awaited<ReturnType<typeof sharedCatalog>>;
type Row = Catalog["rows"][number];
type Part = { article?: string; clause?: string; point?: string; text: string };
type Change = {
  targetId: string;
  targetArticle: string;
  targetClause?: string;
  targetPoint?: string;
  article: string;
  clause?: string;
  point?: string;
  action: "amends" | "repeals" | "replaces";
};
type Entry = {
  _id: string;
  version: string;
  keys: string[];
  headings: { article: string; title: string }[];
  changes: Change[];
  question: string;
  passed: boolean;
};
type State = {
  _id: string;
  status: "running" | "completed" | "failed" | "paused";
  owner?: string;
  until?: Date;
  after: string;
  processed: number;
  total: number;
  indexed: number;
  articles: number;
  links: number;
  passed: number;
  updated: Date;
};
const index = () => mongoose.connection.db!.collection<Entry>("legal_article_directory");
const jobs = () => mongoose.connection.db!.collection<State>("legal_directory_jobs");
const key = { _id: "shared-v1" };
const titleKey = (title: string) => normalizeLegal(title).replace(/ (?:so )?\d+ \d{4} qh\d+$/, "");
const active = (catalog: Catalog, id: string) => catalog.versions.get(id) ?? "seed-20260723";
const symbolsByCatalog = new WeakMap<Catalog["rows"], Map<string, string[]>>();
function linkedBySymbol(rows: Catalog["rows"]) {
  let map = symbolsByCatalog.get(rows);
  if (!map) {
    map = new Map<string, string[]>();
    for (const row of rows) {
      const group = map.get(row.symbol) ?? [];
      group.push(row.id);
      map.set(row.symbol, group);
    }
    symbolsByCatalog.set(rows, map);
  }
  return map;
}
const lookup = new WeakMap<Catalog["rows"], Map<string, Row>>();
function byId(rows: Catalog["rows"]) {
  let map = lookup.get(rows);
  if (!map) {
    map = new Map(rows.map((r) => [r.id, r]));
    lookup.set(rows, map);
  }
  return map;
}

function keysOf(text: string) {
  const words = normalizeLegal(text).split(" ");
  return words.slice(1).flatMap((w, i) => {
    const pair = words[i] + " " + w;
    return pair.length > 4 &&
      pair.length <= 65 &&
      !/^\d|^(?:quy dinh|dieu nay|cua luat|theo quy|dinh tai|tai dieu|doi voi|ve viec|co quan|nha nuoc)$/.test(pair)
      ? [pair]
      : [];
  });
}

// Only extract explicit cross-document instructions, never infer a repeal from
// a citation. These are review candidates, not independent validity verdicts.
export function changeCandidates(parts: Part[], linked: { id: string; title: string; symbol: string }[]) {
  const result: Change[] = [];
  // One law may have two independently approved sets of passages. Group
  // aliases for identification only, keeping both titles and symbols.
  const laws = new Map<string,{name:string;symbol:string}[]>();
  for (const row of linked) {
    const id=snapshotId(row.id);
    const names=laws.get(id) ?? [];
    names.push({name:titleKey(row.title),symbol:normalizeLegal(row.symbol)});
    laws.set(id,names);
  }
  let header = "",
    subject = "",
    parent = "",
    group = "";
  for (const part of parts) {
    if (!part.article) continue;
    if (part.article !== header) {
      header = part.article;
      subject = parent = group = "";
    }
    if ((part.clause ?? "") !== group) {
      group = part.clause ?? "";
      parent = "";
    }
    // A replacement may itself cite a different law or article. Parse only the instruction.
    const instruction = part.text
      .slice(0, 450)
      .normalize("NFC")
      .split(/như sau\s*[:：]|[“"]/iu, 1)[0]
      .trim();
    const text = normalizeLegal(instruction).replace(/^dieu \d+[a-z]? /, "");
    const action = /^(sua doi(?: bo sung)?|bo sung|bai bo|thay the) /.exec(text)?.[1];
    if (!action) continue;
    const candidates = [...laws].filter(([,names])=>names.some(
      n =>
        (n.name.length >= 7 && text.endsWith(" cua " + n.name)) ||
        (n.symbol.length >= 7 && (" " + text + " ").includes(" " + n.symbol + " ")),
    ));
    if (!group || candidates.length || /\bcua (?:bo luat|luat|nghi dinh|nghi quyet|thong tu|quyet dinh)\b/.test(text))
      subject = candidates.length === 1 ? candidates[0][0] : "";
    if (!subject) continue;
    const article = instruction
      .replace(/^Điều\s+\d+[a-zđ]?[.:]?\s*/iu, "")
      .match(/điều\s+(\d+[a-zđ]?)(?![\p{L}\d])/iu)?.[1]
      .toLowerCase();
    if (article && !part.point) parent = article;
    const target = article ?? (part.point ? parent : "");
    if (!target) continue;
    const targetClause = instruction.match(/khoản\s+(\d+[a-zđ]?)(?![\p{L}\d])/iu)?.[1].toLowerCase();
    if (!article && !targetClause) continue;
    result.push({
      targetId: subject,
      targetArticle: "Điều " + target,
      targetClause,
      targetPoint: instruction.match(/điểm\s+([a-zđ])(?![\p{L}\d])/iu)?.[1].toLowerCase(),
      article: header,
      clause: part.clause,
      point: part.point,
      action: action === "bai bo" ? "repeals" : action === "thay the" ? "replaces" : "amends",
    });
  }
  return result;
}

export async function buildEntry(row: Row, parts: Part[], catalog: Catalog) {
  const headings: Entry["headings"] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    if (!p.article || !p.text.trim() || seen.has(p.article)) continue;
    seen.add(p.article);
    const title = p.text
      .slice(0, 180)
      .replace(/^Điều \d+[a-z]?[.:]?\s*/iu, "")
      .split(/[.\n]/)[0]
      .trim();
    headings.push({ article: p.article, title });
  }
  const ids = new Set(((await researchIndex()).links[row.id] ?? []).map(([id]) => id));
  const graph=await relations();
  for(const [target] of graph.links[snapshotId(row.id)] ?? []) {
    if (graph.related.get(target)?.has(snapshotId(row.id))) {
      ids.add(target);
      if (catalog.approved?.has("partial:"+target)) ids.add("partial:"+target);
    }
  }
  if (catalog.versions.has(row.id) || catalog.approved?.has(row.id)) {
    const citations = new Set(
      (
        row.title +
        " " +
        parts
          .slice(0, 30)
          .map((p) => p.text.slice(0, 300))
          .join(" ")
      ).match(/\b\d+\/\d{4}\/[\p{L}0-9-]+/gu) ?? [],
    );
    const symbols = linkedBySymbol(catalog.rows);
    for (const symbol of citations) for (const id of symbols.get(symbol) ?? []) ids.add(id);
  }
  ids.delete(row.id);
  const docs = byId(catalog.rows);
  const linked = Array.from(ids).flatMap((id) => docs.get(id) ?? []);
  const changes = changeCandidates(parts, linked);
  const first = headings[0]?.article;
  const question = (first ?? "Nội dung") + " của văn bản tại " + row.sourceUrl + " quy định gì?";
  const target =
    row.sourceUrl && question.length <= 500 ? resolveReference(parseReference(question), catalog.rows) : undefined;
  const passed = !!first && target?.ids?.length === 1 && target.ids[0] === row.id && !!target.articles?.includes(first);
  return {
    _id: row.id,
    version: active(catalog, row.id),
    headings,
    changes,
    question,
    passed,
    keys: Array.from(new Set(headings.flatMap((h) => keysOf(h.title)))).slice(0, 12000),
  };
}

async function loadParts(row: Row, catalog: Catalog): Promise<Part[]> {
  const id = row.id;
  const version = catalog.versions.get(id);
  const projection = { _id: 0, article: 1, clause: 1, point: 1, text: 1 };
  if (!version) {
    if (/^(legacy|partial):/.test(id)) return approvedParts(id);
    if (reviewById.has(id)) return loadReviewed(id);
    const parts = await mongoose.connection
      .db!.collection<Part & { id: string; _id: string; status: string }>("legal_seed_20260723")
      .find(
        { id, _id: { $gte: id + ":", $lt: id + ";" }, status: "effective" },
        { projection: { ...projection, _id: 1 }, maxTimeMS: 5000 },
      )
      .limit(5001)
      .toArray();
    return parts.sort((a, b) => Number(a._id.split(":")[1]) - Number(b._id.split(":")[1]));
  }
  const companyCode = "@APIBOX:" + id;
  const live = await LegalDocumentModel.findOne({
    companyCode,
    sourceSystem: "apibox",
    sourceDocumentId: id,
    currentVersionId: version,
  })
    .select("_id")
    .lean();
  if (
    !live ||
    !(await LegalVersionModel.exists({
      companyCode,
      documentId: live._id,
      _id: version,
      lifecycleStatus: "current",
      extractionStatus: "indexed",
    }))
  )
    return [];
  return LegalChunkModel.find({ companyCode, documentId: live._id, versionId: version, publicApiBoxId: id })
    .select(projection)
    .sort({ chunkIndex: 1 })
    .limit(5001)
    .maxTimeMS(5000)
    .lean();
}

async function ensureIndexes() {
  await index().createIndex({ keys: 1 });
  await index().createIndex({ "changes.targetId": 1 });
}

async function indexRow(row: Row, catalog: Catalog) {
  const parts = await loadParts(row, catalog);
  if (!parts.length || parts.length > 5000) return;
  const entry = await buildEntry(row, parts, catalog);
  await index().replaceOne({ _id: row.id }, entry, { upsert: true });
  return entry;
}

export async function updatePublishedIndex(id: string) {
  const catalog = await sharedCatalog();
  const row = byId(catalog.rows).get(id);
  if (!row) return index().deleteOne({ _id: id });
  await ensureIndexes();
  return indexRow(row, catalog);
}

export async function updateDailyIndex(ids: string[]) {
  if (!ids.length) return;
  const catalog = await sharedCatalog();
  const docs = byId(catalog.rows);
  await ensureIndexes();
  for (const id of ids) {
    const row = docs.get(id);
    if (row && catalog.versions.has(id)) await indexRow(row, catalog);
  }
}

export async function directoryStatus() {
  const state = await jobs().findOne(key);
  if (!state) return;
  const { status, processed, total, indexed, articles, links, passed, updated } = state;
  return { status, processed, total, indexed, articles, links, passed, updated };
}

export async function pauseDirectory() {
  await jobs().updateOne(
    { ...key, status: "running" },
    { $set: { status: "paused" }, $unset: { owner: "", until: "" } },
  );
}

export function directoryPacing(importing: boolean, elapsedMs: number) {
  return {
    parallel: importing ? 1 : 2,
    waitMs: Math.min(2000, Math.max(importing ? 500 : 100, elapsedMs)),
  };
}

async function runBuild(state: State) {
  const lock = { ...key, owner: state.owner };
  try {
    await ensureIndexes();
    const catalog = await sharedCatalog();
    const work = catalog.rows
      .filter((r) => r.id > state.after)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    let importing = false;
    for (let at = 0; at < work.length;) {
      // Read the import state periodically, not once per document. Bound
      // concurrent reads and give interactive requests time between batches.
      if (at % 16 === 0) {
        importing = !!await mongoose.connection.db!.collection<{_id:string;status:string}>("legal_review_jobs")
          .findOne({_id:"supplement",status:"running"}, {projection:{_id:1}});
      }
      const started = Date.now();
      const batch = work.slice(at, at + directoryPacing(importing, 0).parallel);
      at += batch.length;
      const results = await Promise.all(batch.map((row) => indexRow(row, catalog)));
      const saved = await jobs().updateOne(lock, {
        $set: { after: batch[batch.length - 1].id, updated: new Date(), until: new Date(Date.now() + 180000) },
        $inc: {
          processed: batch.length,
          indexed: results.filter(Boolean).length,
          articles: results.reduce((n, r) => n + (r?.headings.length ?? 0), 0),
          links: results.reduce((n, r) => n + (r?.changes.length ?? 0), 0),
          passed: results.filter((r) => r?.passed).length,
        },
      });
      if (!saved.matchedCount) return;
      await delay(directoryPacing(importing, Date.now() - started).waitMs);
    }
    await jobs().updateOne(lock, {
      $set: { status: "completed", updated: new Date() },
      $unset: { owner: "", until: "" },
    });
  } catch {
    await jobs().updateOne(lock, { $set: { status: "failed", updated: new Date() }, $unset: { owner: "", until: "" } });
  }
}

export async function startDirectory(manual = false) {
  const owner = randomUUID();
  const previous = await jobs().findOne(key);
  if (!manual && (previous?.status !== "running" || !previous.until || previous.until > new Date())) return false;
  const fresh = !previous || previous.status === "completed";
  const initial = fresh
    ? {
        after: "",
        processed: 0,
        total: (await sharedCatalog()).rows.length,
        indexed: 0,
        articles: 0,
        links: 0,
        passed: 0,
      }
    : {};
  if (fresh && !initial.total) return false;
  if (!previous) await jobs().updateOne(key, { $setOnInsert: { status: "paused" } }, { upsert: true });
  const state = await jobs().findOneAndUpdate(
    {
      ...key,
      $or: [
        { status: previous?.status ?? "paused", owner: { $exists: false } },
        { status: "running", until: { $lt: new Date() } },
      ],
    },
    { $set: { ...initial, status: "running", owner, updated: new Date(), until: new Date(Date.now() + 180000) } },
    { returnDocument: "after" },
  );
  if (!state) return false;
  void runBuild(state).catch(() => console.warn("[LegalReference] Directory build interrupted"));
  return true;
}

export async function directoryChanges(id: string, article?: string) {
  if (!id || id.length > 64 || article !== undefined && !/^Điều \d{1,5}[a-zđ]?$/iu.test(article)) return [];
  const catalog = await sharedCatalog();
  const docs = byId(catalog.rows);
  if (!docs.has(id)) return [];
  // Read both forms so previously indexed partial-only entries still work.
  const canonical=snapshotId(id);
  const targets=[canonical,"partial:"+canonical];
  const entries = await index()
    .find(
      { changes: { $elemMatch: { targetId: { $in: targets }, ...(article !== undefined && {targetArticle:article}) } } },
      { projection: { changes: 1, version: 1 }, maxTimeMS: 800 },
    )
    .limit(80)
    .toArray();
  const hidden = await blockedSourceIds([id, ...entries.map((e) => e._id)]);
  if (hidden.has(id)) return [];
  return entries
    .flatMap((e) => {
      const doc = docs.get(e._id);
      if (!doc || hidden.has(doc.id) || e.version !== active(catalog, doc.id)) return [];
      return e.changes
        .filter((c) => targets.includes(c.targetId) && (article === undefined || c.targetArticle === article))
        .map(({ action, article, clause, point, targetClause, targetPoint }) => ({
          id: doc.id,
          symbol: doc.symbol,
          title: doc.title,
          effectiveDate: doc.effectiveDate,
          action,
          article,
          clause,
          point,
          targetClause,
          targetPoint,
        }));
    })
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))
    .slice(0, 50);
}

export async function directoryTarget(
  query: string,
  day: string,
  filters: Parameters<typeof eligible>[2],
  preferred?: string[],
) {
  const catalog = await sharedCatalog();
  const docs = byId(catalog.rows);
  const text = expandLegal(normalizeLegal(query));
  const keys = [...new Set(keysOf(text))].slice(0, 12);
  if (keys.length < 2 || preferred?.length === 0) return;
  const kind = text.match(/\b(nghi dinh|thong tu|quyet dinh|nghi quyet)\b/)?.[1];
  const matches = await index()
    .find(
      {
        keys: { $in: keys },
        ...(preferred && { _id: { $in: preferred } }),
        $expr: { $gte: [{ $size: { $setIntersection: ["$keys", keys] } }, 2] },
      },
      { projection: { headings: 1, version: 1 }, maxTimeMS: 450 },
    )
    .limit(101)
    .toArray();
  if (matches.length > 100) return;
  const scores = matches
    .flatMap((e) => {
      const row = docs.get(e._id);
      if (
        !row ||
        active(catalog, row.id) !== e.version ||
        row.status !== "effective" ||
        !row.effectiveDate ||
        !eligible(row, day, filters) ||
        (row.jurisdiction === "local" && !filters.jurisdiction && !filters.authority) ||
        (kind && !normalizeLegal(row.title).startsWith(kind + " "))
      )
        return [];
      return e.headings.flatMap((h) => {
        const title = normalizeLegal(h.title);
        const pairs = keysOf(title);
        const count = keys.filter((k) => pairs.includes(k)).length;
        if (count < 2 || (count < Math.ceil(keys.length * 0.65) && !(" " + text + " ").includes(" " + title + " ")))
          return [];
        const score = (2 * count) / (pairs.length + keys.length);
        return [{ id: e._id, article: h.article, score }];
      });
    })
    .sort((a, b) => b.score - a.score);
  const first = scores[0];
  if (!first || first.score < 0.55 || (scores[1] && first.score - scores[1].score < 0.1)) return;
  return { ids: [first.id], articles: [first.article], listArticle: true };
}
