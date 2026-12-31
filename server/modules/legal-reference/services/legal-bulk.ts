import {
  canDiscover,
  discoverId,
  searchableSymbol,
  supplementalIds,
  validPublicId,
} from "./legal-vbpl-lookup";
import mongoose from "mongoose";
import { createHash, randomUUID } from "node:crypto";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import {
  reviewRecords,
  prepareReview,
  type ReviewRecord,
} from "./legal-approved";
import { date, decideReview, ReviewError } from "./legal-review";
import { updatePublishedIndex } from "./legal-directory";
import {
  invalidateCatalog,
  partialPage,
  readSelection,
  sharedCatalog,
} from "./legal-seed";
import { identity } from "./legal-supplement";

import { central, SourceUnavailable, verifySource } from "./legal-official";
type Mode =
  "continuous" | "official" | "scan" | "verify" | "publish" | "withdraw";
type Item = { id: string; revision: number; [key: string]: unknown };
type Task = {
  _id: string;
  mode: Mode;
  parent?: string;
  actor: string;
  note: string;
  created: Date;
  status: "running" | "failed" | "done" | "paused";
  lookupVersion?: number;
  revisitAfter?: string;
  revisitPosition?: number;
  page?: string;
  offset?: number;
  end?: string;
  previous?: number;
  published?: number;
  retries?: number;
  retryAt?: Date | null;
  pause?: boolean;
  internal?: boolean;
  total: number;
  next: number;
  skipped: number;
  matched?: number;
  verified?: number;
  items: Item[];
  owner?: string;
  until?: Date;
  error?: string;
  cursor: string;
  failures: string[];
};
const tasks = () =>
  mongoose.connection.db!.collection<Task>("legal_review_batches");
function check(value: unknown, msg: string): asserts value {
  if (!value) throw new ReviewError(msg);
}
async function setup() {
  await prepareReview();
  await tasks().createIndex(
    { status: 1 },
    { unique: true, partialFilterExpression: { status: "running" } },
  );
}
const project = { actor: 0, owner: 0, items: 0, until: 0, note: 0, cursor: 0 };
export async function bulkStatus() {
  await prepareReview();
  const recent = await tasks()
    .find({ internal: { $ne: true } }, { projection: project })
    .sort({ created: -1 })
    .limit(10)
    .toArray();
  const paused = await tasks().findOne(
    { mode: "continuous", status: "paused" },
    { projection: project },
  );
  if (paused && !recent.some((r) => r._id === paused._id)) recent.push(paused);
  const groups = await reviewRecords()
    .aggregate(
      [
        { $match: { status: "review" } },
        { $group: { _id: "$group", count: { $sum: 1 } } },
      ],
      { hint: { status: 1, group: 1, _id: 1 }, maxTimeMS: 8000 },
    )
    .toArray();
  const totals = { ready: 0, check: 0, blocked: 0, pending: 0 };
  for (const group of groups)
    totals[(group._id ?? "pending") as keyof typeof totals] += group.count;
  const partial = await reviewRecords().countDocuments({
    status: "review",
    partial: true,
  });
  const batches = await reviewRecords()
    .aggregate(
      [
        {
          $match: {
            batch: { $gt: "" },
            status: { $in: ["review", "published"] },
          },
        },
        {
          $group: {
            _id: { batch: "$batch", status: "$status", group: "$group" },
            count: { $sum: 1 },
          },
        },
      ],
      { hint: { batch: 1, status: 1 }, maxTimeMS: 5000 },
    )
    .toArray();
  const available = batches
    .filter((b) => b._id.status === "published" || b._id.group === "ready")
    .map((b) => ({
      id: b._id.batch,
      mode: b._id.status === "published" ? "withdraw" : "publish",
      count: b.count,
    }));
  return { totals, partial, recent, available };
}
export async function previewBatch(batch: string) {
  check(/^[a-f0-9-]{36}$/.test(batch), "Mã đợt không hợp lệ.");
  return reviewRecords()
    .find(
      {
        batch,
        $or: [{ status: "published" }, { status: "review", group: "ready" }],
      },
      {
        projection: {
          _id: 0,
          symbol: 1,
          title: 1,
          sourceUrl: 1,
          effectiveDate: 1,
        },
      },
    )
    .limit(200)
    .toArray();
}
export async function template(after = "", matched = false) {
  check(!after || /^legacy:\d{1,18}$/.test(after), "Vị trí không hợp lệ.");
  const rows = await reviewRecords()
    .find(
      {
        status: "review",
        group: "check",
        _id: { $gt: after, $lt: "partial:" },
        ...(matched && { "sourceCheck.outcome": "source" }),
      },
      { projection: { history: 0 } },
    )
    .sort({ _id: 1 })
    .limit(201)
    .toArray();
  return {
    next: rows.length > 200 ? rows[199]._id : "",
    items: rows.slice(0, 200).map((r) => ({
      id: r._id,
      symbol: r.symbol,
      title: r.title,
      issueDate: r.issueDate,
      issuingAuthority: r.issuingAuthority,
      textHash: r.textHash,
      revision: r.revision ?? 0,
      sourceUrl: r.sourceCheck?.url ?? "",
      effectiveDate: r.effectiveDate ?? "",
      expiryDate: r.expiryDate ?? null,
      jurisdiction: r.jurisdiction ?? "",
      field: r.field ?? "",
      fullTextVerified: false,
    })),
  };
}
export async function queueBulk(input: Record<string, unknown>, actor: string) {
  check(input && typeof actor === "string" && actor, "Thiếu người thực hiện.");
  await setup();
  const { parent, mode } = input;

  if (mode === "pause") {
    check(
      typeof parent === "string" && input.confirmed === true,
      "Cần xác nhận tạm dừng.",
    );
    const lock = {
      _id: parent,
      status: "running" as const,
      mode: "continuous" as const,
    };
    const saved = await tasks().updateOne(lock, { $set: { pause: true } });
    check(saved.matchedCount, "Tác vụ không còn chạy.");
    await tasks().updateOne(
      { ...lock, owner: { $exists: false }, pause: true },
      { $set: { status: "paused" }, $unset: { pause: 1 } },
    );
    return parent;
  }
  if (mode === "continuous") {
    check(
      input.confirmed === true && input.autoPublish === true,
      "Cần xác nhận rà soát và tự công bố.",
    );
    check(
      !(await tasks().findOne({ mode: "continuous", status: "paused" })),
      "Hãy tiếp tục lượt rà soát đang tạm dừng.",
    );
    const filter = { status: "review" as const, group: "check" as const };
    const last = await reviewRecords().findOne(filter, {
      sort: { _id: -1 },
      projection: { _id: 1 },
    });
    check(last, "Không còn hồ sơ cần xác minh.");
    const total = await reviewRecords().countDocuments({
      ...filter,
      _id: { $lte: last._id },
    });
    const id = randomUUID();
    try {
      await tasks().insertOne({
        _id: id,
        mode,
        actor,
        note: "Đối chiếu liên tục với VBPL, chỉ công bố sau hai lượt xác minh toàn văn và hiệu lực.",
        created: new Date(),
        status: "running",
        total,
        next: 0,
        skipped: 0,
        items: [],
        cursor: "",
        end: last._id,
        lookupVersion: 2,
        failures: [],
      });
    } catch (e) {
      if ((e as { code: number }).code === 11000)
        throw new ReviewError("Đang có một tác vụ chạy nền.");
      throw e;
    }
    return id;
  }
  if (mode === "resume") {
    check(typeof parent === "string", "Thiếu mã tác vụ.");
    const saved = await tasks().updateOne(
      { _id: parent, status: { $in: ["failed", "paused"] } },
      {
        $set: { status: "running", created: new Date() },
        $unset: { error: 1, owner: 1, pause: 1 },
      },
    );
    check(saved.modifiedCount, "Tác vụ đã thay đổi.");
    return parent;
  }
  check(
    mode === "official" ||
      mode === "scan" ||
      mode === "verify" ||
      mode === "publish" ||
      mode === "withdraw",
    "Tác vụ không hợp lệ.",
  );
  const note =
    mode === "official"
      ? "Đối chiếu tự động với nguồn chính thức"
      : typeof input.note === "string"
        ? input.note.trim()
        : "";
  let items: Item[] = [];
  if (mode !== "scan" && mode !== "official")
    check(
      input.confirmed === true && note && note.length <= 1000,
      "Cần xác nhận và ghi căn cứ.",
    );
  if (mode === "official") {
    const scope = input.scope ?? "central";
    check(
      input.confirmed === true &&
        typeof scope === "string" &&
        ["central", "partial", "all"].includes(scope) &&
        typeof input.lookup === "string" &&
        input.lookup.length <= 23000,
      "Phạm vi không hợp lệ.",
    );
    const lookup = new Map<string, string>();
    for (const line of input.lookup.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [symbol, id = "", ...extra] = line.split("|").map((s) => s.trim());
      check(
        symbol &&
          symbol.length <= 100 &&
          !extra.length &&
          (!id || validPublicId.test(id)) &&
          !lookup.has(symbol) &&
          lookup.size < 200,
        "Mỗi dòng ghi một số hiệu khác nhau, có thể kèm | và mã VBPL dạng số hoặc UUID. Tối đa 200 dòng.",
      );
      lookup.set(symbol, id);
    }
    const rows = await reviewRecords()
      .find(
        {
          status: "review",
          group: "check",
          ...(lookup.size
            ? { symbol: { $in: [...lookup.keys()] } }
            : {
                "sourceCheck.outcome": null,
                ...(scope === "partial"
                  ? { partial: true }
                  : {
                      _id: { $lt: "partial:" },
                      ...(scope === "central"
                        ? { issuingAuthority: { $in: central } }
                        : {}),
                    }),
              }),
        },
        {
          projection: { _id: 1, revision: 1, symbol: 1, partial: 1 },
          maxTimeMS: 8000,
        },
      )
      .sort({ _id: 1 })
      .limit(lookup.size ? 201 : 200)
      .toArray();
    check(
      rows.length,
      "Không còn văn bản phù hợp trong nhóm cần xác minh. Hãy chọn phạm vi khác hoặc nhập số hiệu.",
    );
    check(
      rows.length <= 200,
      "Tìm được hơn 200 bản. Hãy thu hẹp danh sách số hiệu.",
    );
    for (const [symbol, id] of lookup) {
      const candidates = rows.filter((r) => r.symbol === symbol);
      check(
        candidates.length,
        "Không tìm thấy trong nhóm cần xác minh · " + symbol,
      );
      check(
        !id ||
          (candidates.length === 1 &&
            (!candidates[0].partial || candidates[0]._id === "partial:" + id)),
        "Số hiệu trùng nhiều bản hoặc sai mã VBPL · " + symbol,
      );
    }
    items = rows.map((r) => ({
      id: r._id,
      revision: r.revision ?? 0,
      officialId: lookup.get(r.symbol) || undefined,
    }));
  } else if (mode === "verify") {
    check(
      Array.isArray(input.items) &&
        input.items.length > 0 &&
        input.items.length <= 200 &&
        Buffer.byteLength(JSON.stringify(input.items)) <= 1000000,
      "Mỗi tệp cần có từ 1 tới 200 văn bản, tối đa 1 MB.",
    );
    items = input.items;
    check(
      items.every(
        (i) =>
          i &&
          typeof i.id === "string" &&
          /^legacy:\d{1,18}$/.test(i.id) &&
          Number.isSafeInteger(i.revision) &&
          i.fullTextVerified === true,
      ) && new Set(items.map((i) => i.id)).size === items.length,
      "Chỉ giữ các dòng đã đối chiếu toàn văn, không trùng mã.",
    );
  } else if (mode !== "scan") {
    check(typeof parent === "string", "Chọn đợt cần xử lý.");
    const prev = await tasks().findOne({
      _id: parent,
      mode:
        mode === "publish"
          ? { $in: ["verify", "official", "continuous"] }
          : "publish",
    });
    check(prev && prev.status !== "running", "Đợt chưa sẵn sàng.");
    const rows = await reviewRecords()
      .find({
        batch: parent,
        ...(mode === "publish"
          ? { status: "review" as const, group: "ready" as const }
          : { status: "published" as const }),
      })
      .toArray();
    check(
      rows.length > 0 && rows.length === input.count && rows.length <= 200,
      "Số lượng đã thay đổi. Hãy tải lại thống kê.",
    );
    items = rows.map((r) => ({ id: r._id, revision: r.revision ?? 0 }));
  }
  const id = randomUUID();
  try {
    await tasks().insertOne({
      _id: id,
      mode,
      actor,
      note,
      created: new Date(),
      status: "running",
      next: 0,
      total: mode === "scan" ? 171 : items.length,
      items,
      skipped: 0,
      cursor: "",
      failures: [],
      ...(typeof parent === "string" && { parent }),
    });
  } catch (e) {
    if ((e as { code: number }).code === 11000)
      throw new ReviewError("Đang có một tác vụ chạy nền.");
    throw e;
  }
  return id;
}

const sha = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");
export async function storePartial(
  rows: Awaited<ReturnType<typeof partialPage>>,
) {
  if (!rows.length) return;
  const entries = rows.map((row) => {
    const id = "partial:" + row.id;
    const chunks = row.chunks.map(
      ({ text, chapter, article, clause, point }) => ({
        text,
        chapter,
        article,
        clause,
        point,
      }),
    );
    const textHash = sha(JSON.stringify(chunks));
    const data = {
      ...row,
      id,
      chunks,
      textHash,
      issueDate: row.issueDate ?? "",
      issuingAuthority: row.issuingAuthority ?? "",
    };
    return data;
  });
  const bytes = await promisify(gzip)(
    entries.map((r) => JSON.stringify(r)).join("\n") + "\n",
  );
  const page = sha(bytes);
  await mongoose.connection
    .db!.collection<{
      _id: string;
      bytes: Buffer;
      added: number;
    }>("legal_partial_pages")
    .updateOne(
      { _id: page },
      { $setOnInsert: { bytes, added: rows.length } },
      { upsert: true },
    );
  const ops = entries.map((r, i) => {
    const row: ReviewRecord = {
      _id: r.id,
      identity: identity(r) || r.id,
      page,
      line: i + 1,
      symbol: r.symbol,
      title: r.title,
      issueDate: r.issueDate,
      issuingAuthority: r.issuingAuthority,
      sourceUrl: r.sourceUrl,
      field: r.field,
      effectiveDate: r.effectiveDate,
      expiryDate: r.expiryDate,
      textHash: r.textHash,
      partial: true,
      status: "review",
      group: "check",
      reason: "Chỉ công bố các điều đã đối chiếu.",
    };
    return {
      updateOne: {
        filter: { _id: r.id },
        update: { $setOnInsert: row },
        upsert: true,
      },
    };
  });
  await reviewRecords().bulkWrite(ops);
}
async function classify(cursor: string, known: Set<string>) {
  const records = reviewRecords();
  const rows = await records
    .find(
      { status: "review", _id: { $gt: cursor, $lt: "partial:" } },
      { projection: { history: 0 } },
    )
    .sort({ _id: 1 })
    .limit(500)
    .toArray();
  if (!rows.length) return "";
  const duplicates = await records
    .aggregate([
      {
        $match: {
          identity: { $in: rows.map((r) => r.identity) },
          status: { $in: ["review", "published"] },
        },
      },
      { $group: { _id: "$identity", n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
    ])
    .toArray();
  const repeated = new Set(duplicates.map((r) => r._id));
  const ops = rows
    .filter((r) => r.group !== "ready")
    .map((r) => {
      const reason = known.has(r.identity)
        ? "Đã có trong kho."
        : repeated.has(r.identity)
          ? "Trùng định danh, cần đối chiếu các phiên bản."
          : !identity(r) || !r.title.trim() || !date(r.issueDate)
            ? "Thiếu thông tin định danh hợp lệ."
            : "";
      const group: ReviewRecord["group"] = reason ? "blocked" : "check";
      return {
        updateOne: {
          filter: {
            _id: r._id,
            status: "review" as const,
            revision: r.revision ?? { $exists: false },
          },
          update: {
            $set: {
              group,
              reason:
                reason ||
                r.sourceCheck?.reason ||
                "Cần nguồn chính thức và xác minh hiệu lực.",
            },
          },
        },
      };
    });
  if (ops.length) await records.bulkWrite(ops);
  return rows.at(-1)!._id;
}

async function processItem(job: Task, item: Item) {
  const row = await reviewRecords().findOne({ _id: item.id });
  if (
    row?.batch === job._id ||
    (row?.sourceCheck?.batch === job._id &&
      (!item.revisit || row.revision !== item.revision))
  )
    return row?.sourceCheck?.outcome;
  check(
    (row && row.revision === item.revision) ||
      (row && row.revision === undefined && item.revision === 0),
    "Phiên bản đã thay đổi.",
  );
  const { mode, parent } = job;
  check(mode !== "continuous", "Chọn bước đối chiếu hoặc công bố.");
  let evidence: Awaited<ReturnType<typeof verifySource>> | undefined;
  let sourceCheck: ReviewRecord["sourceCheck"];
  if (
    mode === "official" ||
    (mode === "publish" &&
      row.sourceCheck?.outcome === "verified" &&
      row.sourceCheck.batch === parent)
  ) {
    check(
      row.status === "review" &&
        row.group === (mode === "official" ? "check" : "ready"),
      "Trạng thái đã thay đổi.",
    );

    const explicit =
      mode === "official" ? (item.officialId as string | undefined) : undefined;
    let officialId = explicit || row.sourceCheck?.officialId;
    const automatic = mode === "official" && !row.partial && !officialId;
    if (automatic) {
      officialId =
        (await supplementalIds()).get(row._id) || (await discoverId(row));
      if (!officialId && item.revisit) return row.sourceCheck?.outcome;
    }
    evidence = await verifySource(row, officialId);
    if (automatic && officialId && evidence.outcome === "unmatched") {
      // A directory hit cannot displace an existing official source.
      if (row.sourceCheck?.url) return row.sourceCheck.outcome;
      officialId = undefined;
      evidence = await verifySource(row);
    }
    const {
      reason,
      outcome,
      sourceUrl,
      effectiveDate,
      expiryDate,
      field,
      jurisdiction,
    } = evidence;
    sourceCheck = {
      reason,
      outcome,
      at: new Date(),
      batch: job._id,
      officialId,
      url: sourceUrl,
    };
    if (
      outcome !== "verified" ||
      (mode === "publish" &&
        (row.sourceUrl !== sourceUrl ||
          row.effectiveDate !== effectiveDate ||
          row.expiryDate !== expiryDate ||
          row.field !== field ||
          row.jurisdiction !== jurisdiction))
    ) {
      if (
        mode === "official" &&
        outcome === "unmatched" &&
        row.sourceCheck?.url
      )
        throw new ReviewError(
          "Nguồn mới không khớp, giữ kết quả cũ để rà soát.",
        );
      const message =
        outcome === "verified"
          ? "Thông tin hiệu lực đã thay đổi. Cần đối chiếu lại."
          : reason;
      if (outcome === "verified") {
        sourceCheck.outcome = "source";
        sourceCheck.reason = message;
      }
      const saved = await reviewRecords().updateOne(
        {
          _id: row._id,
          status: "review",
          revision: row.revision ?? { $exists: false },
        },
        {
          $set: {
            reason: message,
            sourceCheck,
            group: "check",
            batch: "",
            ...(sourceUrl && { sourceUrl }),
            ...(effectiveDate && { effectiveDate }),
            ...(expiryDate !== undefined && { expiryDate }),
            ...(field && { field }),
            ...(jurisdiction && { jurisdiction }),
          },
          $inc: { revision: 1 },
          $push: {
            history: {
              actor: job.actor,
              status: "review",
              at: new Date(),
              note: message,
              sourceUrl,
            },
          },
        },
      );
      check(saved.modifiedCount, "Trạng thái đã thay đổi.");
      check(mode === "official", message);
      return outcome;
    }
  }
  if (mode === "official" || mode === "verify" || mode === "publish") {
    check(
      row.group === (mode === "publish" ? "ready" : "check") && !row.partial,
      "Văn bản chưa được phân loại hoặc bị cách ly.",
    );
    if (mode === "verify")
      check(
        item.issuingAuthority === row.issuingAuthority &&
          item.issueDate === row.issueDate &&
          item.title === row.title,
        "Thông tin văn bản không khớp mẫu.",
      );
    const other = await reviewRecords().findOne({
      identity: row.identity,
      _id: { $ne: row._id },
      status: { $in: ["published", "review"] },
    });
    check(!other, "Trùng định danh.");
  }
  const data =
    mode === "official"
      ? {
          ...evidence,
          symbol: row.symbol,
          textHash: row.textHash,
          fullTextVerified: true,
        }
      : mode === "verify"
        ? item
        : {
            sourceUrl: row.sourceUrl,
            field: row.field,
            jurisdiction: row.jurisdiction,
            effectiveDate: row.effectiveDate,
            expiryDate: row.expiryDate,
            verifiedBy: parent,
          };
  await decideReview(
    item.id,
    {
      ...data,
      revision: item.revision,
      parent,
      status: mode === "withdraw" ? "withdrawn" : "published",
      confirmed: true,
      note: job.note,
    },
    job.actor,
    {
      id: job._id,
      sourceCheck,
      mode: mode === "scan" || mode === "official" ? "verify" : mode,
    },
  );
  return evidence?.outcome;
}

// Keep a bounded page in Mongo so a restart can replay an in-flight decision
// even when that decision already removed the row from the review queue.
async function runContinuous(job: Task, owner: string) {
  const hints = await supplementalIds();
  const lock = { _id: job._id, owner, status: "running" as const };
  const save = async (fields: Partial<Task>) => {
    const result = await tasks().updateOne(lock, {
      $set: { ...fields, until: new Date(Date.now() + 120000) },
    });
    return result.matchedCount > 0;
  };
  for (;;) {
    const state = await tasks().findOne(lock, { projection: { pause: 1 } });
    if (!state) return;
    if (state.pause) {
      await tasks().updateOne(lock, {
        $set: { status: "paused" },
        $unset: { owner: 1, until: 1, pause: 1 },
      });
      return;
    }

    const position = job.revisitPosition ?? job.next - (job.offset ?? 0);
    if (position === job.items.length) {
      // On an explicit resume, finish the saved page first. Revisit only older
      // candidates for which the new resolver can supply a Ministry ID.
      const revisit = job.lookupVersion !== 2 && !!job.cursor;
      const candidates = await reviewRecords()
        .find(
          {
            status: "review",
            group: "check",
            ...(revisit
              ? {
                  _id: { $gt: job.revisitAfter ?? "", $lte: job.cursor },
                  "sourceCheck.officialId": null,
                  "sourceCheck.outcome": { $in: ["source", "unmatched"] },
                  $or: [
                    { _id: { $in: [...hints.keys()] } },
                    ...(process.env.APIBOX_API_KEY?.trim()
                      ? [{ symbol: searchableSymbol }]
                      : []),
                  ],
                }
              : { _id: { $gt: job.cursor, $lte: job.end! } }),
          },
          {
            projection: {
              _id: 1,
              revision: 1,
              symbol: 1,
              issueDate: 1,
              issuingAuthority: 1,
              sourceCheck: 1,
              partial: 1,
            },
          },
        )
        .sort({ _id: 1 })
        .limit(200)
        .toArray();
      if (revisit && !candidates.length) {
        job.lookupVersion = 2;
        job.revisitPosition = undefined;
        job.items = [];
        job.offset = job.next;
        if (
          !(
            await tasks().updateOne(lock, {
              $set: { lookupVersion: 2, items: [], offset: job.offset },
              $unset: { revisitPosition: 1, revisitAfter: 1 },
            })
          ).matchedCount
        )
          return;
        continue;
      }
      const rows = candidates;
      if (!rows.length) {
        await tasks().updateOne(lock, {
          $set: { status: "done", total: job.next, items: [] },
          $unset: { owner: 1, until: 1 },
        });
        return;
      }
      job.offset = job.next;
      job.page = randomUUID();

      if (revisit) job.revisitPosition = 0;
      job.items = rows.map((r) => {
        const prior = !!r.sourceCheck;
        const retry =
          prior &&
          !r.sourceCheck?.officialId &&
          (hints.has(r._id) || canDiscover(r));
        return {
          id: r._id,
          revision: r.revision ?? 0,
          checked: prior && !retry,
          revisit: retry,
          wasMatched:
            r.sourceCheck?.outcome === "source" &&
            r.sourceCheck.batch === job._id,
        };
      });
      if (
        !(await save({
          items: job.items,
          page: job.page,
          offset: job.offset,
          ...(revisit && { revisitPosition: 0 }),
        }))
      )
        return;
    }
    const item = job.items[job.revisitPosition ?? job.next - job.offset!];
    try {
      if (item.checked) job.previous = (job.previous ?? 0) + 1;
      else {
        const outcome = await processItem({ ...job, mode: "official" }, item);
        if (outcome === "verified") {
          const current = await reviewRecords().findOne({ _id: item.id });
          check(
            current?.sourceCheck?.batch === job._id &&
              current.sourceCheck.outcome === "verified",
            "Kết quả đối chiếu đã thay đổi.",
          );
          if (current.status === "review") {
            check(
              current.batch === job._id &&
                current.revision === item.revision + 1,
              "Phiên bản đã thay đổi.",
            );
            // Retain a separate withdrawal handle for each group of at most 200.
            await tasks().updateOne(
              { _id: job.page! },
              {
                $setOnInsert: {
                  _id: job.page!,
                  mode: "publish",
                  parent: job._id,
                  actor: job.actor,
                  note: job.note,
                  created: new Date(),
                  status: "done",
                  internal: true,
                  items: [],
                  next: 0,
                  total: 0,
                  skipped: 0,
                  cursor: "",
                  failures: [],
                },
              },
              { upsert: true },
            );
            if (
              !(await tasks().findOne(
                { ...lock, pause: { $ne: true } },
                { projection: { _id: 1 } },
              ))
            )
              continue;
            await processItem(
              { ...job, _id: job.page!, parent: job._id, mode: "publish" },
              { id: item.id, revision: current.revision },
            );
          } else
            check(
              current.status === "published" && current.batch === job.page,
              "Trạng thái đã thay đổi.",
            );
          invalidateCatalog();
          await updatePublishedIndex(item.id);
          job.published = (job.published ?? 0) + 1;
        }
        if (outcome && outcome !== "unmatched" && !item.wasMatched)
          job.matched = (job.matched ?? 0) + 1;
      }
    } catch (cause) {
      let e = cause;
      if (
        e instanceof SourceUnavailable &&
        (e.retryMs > 0 || (job.retries ?? 0) < 3)
      ) {
        const retries = (job.retries ?? 0) + 1;
        const delay = Math.max(
          e.retryMs,
          Math.min(3600000, 60000 * 2 ** Math.min(6, retries - 1)),
        );
        const retryAt = new Date(Date.now() + delay);
        await tasks().updateOne(lock, {
          $set: { retries, retryAt, until: retryAt },
          $unset: { owner: 1 },
        });
        await tasks().updateOne(
          {
            _id: job._id,
            status: "running",
            pause: true,
            owner: { $exists: false },
          },
          { $set: { status: "paused" }, $unset: { pause: 1 } },
        );
        return;
      }
      if (e instanceof SourceUnavailable) {
        // Keep the record eligible for the next pass if a single endpoint is unreadable.
        e = new ReviewError(
          "Không đọc được nguồn sau 3 lần thử lại. Giữ để rà soát.",
        );
      }
      if (
        !(e instanceof ReviewError) &&
        (e as { code?: number }).code !== 11000
      )
        throw e;
      job.skipped++;
      if (job.failures.length < 10)
        job.failures.push(
          item.id +
            " · " +
            (e instanceof ReviewError
              ? e.message
              : "Trùng nguồn hoặc văn bản."),
        );
    }
    if (job.revisitPosition !== undefined) {
      job.revisitPosition++;
      job.revisitAfter = item.id;
    } else {
      job.next++;
      job.cursor = item.id;
    }
    job.retries = 0;
    if (
      !(await save({
        next: job.next,
        total: Math.max(job.next, job.total),
        cursor: job.cursor,
        ...(job.revisitPosition !== undefined && {
          revisitPosition: job.revisitPosition,
          revisitAfter: job.revisitAfter,
        }),
        skipped: job.skipped,
        failures: job.failures,
        previous: job.previous ?? 0,
        matched: job.matched ?? 0,
        published: job.published ?? 0,
        retries: 0,
        retryAt: null,
      }))
    )
      return;
    if (!item.checked) await sleep(1000);
  }
}

export async function runBulk() {
  const owner = randomUUID();
  const lease = () => new Date(Date.now() + 120000);
  const job = await tasks().findOneAndUpdate(
    {
      status: "running",
      $or: [{ until: { $exists: false } }, { until: { $lt: new Date() } }],
    },
    { $set: { owner, until: lease() } },
    { returnDocument: "after" },
  );
  if (!job) return;
  const lock = { _id: job._id, owner, status: "running" as const };
  try {
    if (job.mode === "continuous") return await runContinuous(job, owner);
    const scan = job.mode === "scan";
    const selection =
      scan && job.next < 171
        ? await readSelection(undefined, "partial")
        : undefined;
    const known = new Set<string>();
    if (scan) {
      const { rows, health } = await sharedCatalog();
      check(health.seedDocuments, "Kho gốc chưa sẵn sàng.");
      for (const row of rows) known.add(identity(row));
      if (!job.next)
        job.total =
          171 +
          Math.ceil(
            (await reviewRecords().countDocuments({
              status: "review",
              _id: { $lt: "partial:" },
            })) / 500,
          );
    }
    // Refresh once per small group. Replaying an interrupted group is safe:
    // live status gates reads and the batch ID prevents a second decision.
    const changes = job.mode === "publish" || job.mode === "withdraw";
    let from = job.next - (job.next % 10);
    for (;;) {
      if (scan) {
        if (job.next < 171)
          await storePartial(await partialPage(job.next, selection!));
        else {
          const cursor = await classify(job.cursor, known);
          if (!cursor) break;
          job.cursor = cursor;
        }
      } else {
        if (job.next >= job.items.length) break;
        const item = job.items[job.next];
        try {
          const outcome = await processItem(job, item);
          if (job.mode === "official" && outcome) {
            if (outcome !== "unmatched") job.matched = (job.matched ?? 0) + 1;
            if (outcome === "verified") job.verified = (job.verified ?? 0) + 1;
          }
        } catch (e) {
          if (
            !(e instanceof ReviewError) &&
            (e as { code: number }).code !== 11000
          )
            throw e;
          job.skipped++;
          if (job.failures.length < 10)
            job.failures.push(
              item.id +
                " · " +
                (e instanceof ReviewError
                  ? e.message
                  : "Trùng nguồn hoặc văn bản."),
            );
        }
      }
      job.next++;
      if (changes && (job.next % 10 === 0 || job.next === job.total)) {
        invalidateCatalog();
        for (const item of job.items.slice(from, job.next))
          await updatePublishedIndex(item.id);
        from = job.next;
      }
      job.total = Math.max(job.next, job.total);
      const saved = await tasks().updateOne(lock, {
        $set: {
          next: job.next,
          total: job.total,
          cursor: job.cursor,
          skipped: job.skipped,
          failures: job.failures,
          matched: job.matched ?? 0,
          verified: job.verified ?? 0,
          until: lease(),
        },
      });
      if (!saved.matchedCount) return;
      await sleep(
        job.mode === "official" || job.mode === "publish" ? 1000 : 150,
      );
    }
    await tasks().updateOne(lock, {
      $set: { status: "done", total: job.next },
      $unset: { owner: 1, until: 1 },
    });
  } catch (e) {
    invalidateCatalog();
    console.error("[LegalBulk]", e instanceof Error ? e.name : "Error");
    await tasks().updateOne(lock, {
      $set: {
        status: "failed",
        error:
          e instanceof ReviewError || e instanceof SourceUnavailable
            ? e.message
            : "Tác vụ gián đoạn. Kiểm tra kho gốc và kết nối rồi tiếp tục.",
      },
      $unset: { owner: 1, until: 1 },
    });
  }
}
let running = false;
export function startBulk() {
  if (running) return;
  running = true;
  void runBulk()
    .catch(() => console.warn("[LegalBulk] Worker unavailable"))
    .finally(() => {
      running = false;
    });
}
