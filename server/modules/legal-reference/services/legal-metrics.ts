import mongoose from "mongoose";
import type { RequestHandler } from "express";
import { modelUsage, type ModelUsage } from "../../../service/model-usage";

type Operation = "search" | "answer";
type Result = "ok" | "empty" | "ambiguous" | "unverified" | "failed";
const bins = [100, 250, 500, 750, 1000, 1500, 2000, 3000, 5000, 7500, 10000, 15000, 20000, 30000, 60000];
const dayOf = (date: Date) => new Date(+date + 7 * 3600000).toISOString().slice(0, 10);
type Daily = ModelUsage & {
  _id: string;
  day: string;
  operation: Operation;
  requests: number;
  elapsed: number;
  outcomes: Partial<Record<Result, number>>;
  latency: Record<string, number>;
};
const collection = () => mongoose.connection.db!.collection<Daily>("legal_daily_metrics");

export async function recordLegalMetric(
  operation: Operation,
  result: Result,
  ms: number,
  usage: ModelUsage,
  date: Date,
) {
  const day = dayOf(date);
  const bucket = bins.find((limit) => ms <= limit) ?? "slow";
  await collection().updateOne(
    { _id: day + ":" + operation },
    {
      $setOnInsert: { day, operation },
      $inc: {
        requests: 1,
        elapsed: ms,
        calls: usage.calls,
        priced: usage.priced,
        cost: usage.cost,
        ["outcomes." + result]: 1,
        ["latency." + bucket]: 1,
      },
    },
    { upsert: true },
  );
}

// Persist aggregate counters only. Failure of the monitor never blocks an answer.
export function measureLegal(operation: Operation): RequestHandler {
  return (_req, res, next) => {
    const started = Date.now();
    const usage = { calls: 0, priced: 0, cost: 0 };
    res.once("finish", () => {
      if (!mongoose.connection.db || [400, 401, 403].includes(res.statusCode)) return;
      const outcome = res.statusCode >= 400 ? "failed" : (res.locals.legalOutcome ?? "ok");
      void recordLegalMetric(operation, outcome, Date.now() - started, usage, new Date(started)).catch(() => {
        console.warn("[LegalReference] Could not update aggregate metrics");
      });
    });
    modelUsage.run(usage, next);
  };
}

export function summarizeMetrics(rows: Daily[], operation: Operation) {
  const subset = rows.filter((row) => row.operation === operation);
  const sum = (select: (row: Daily) => number) => subset.reduce((acc, row) => acc + (select(row) || 0), 0);
  const requests = sum((r) => r.requests);
  let remaining = Math.ceil(requests * 0.95);
  const p95 = requests ? (bins.find((limit) => (remaining -= sum((r) => r.latency[String(limit)])) <= 0) ?? -1) : null;
  return {
    requests,
    average: requests ? Math.round(sum((r) => r.elapsed) / requests) : null,
    p95,
    empty: sum((r) => r.outcomes.empty ?? 0),
    ambiguous: sum((r) => r.outcomes.ambiguous ?? 0),
    unverified: sum((r) => r.outcomes.unverified ?? 0),
    failed: sum((r) => r.outcomes.failed ?? 0),
    calls: sum((r) => r.calls),
    priced: sum((r) => r.priced),
    cost: sum((r) => r.cost),
  };
}

export async function legalMetrics(now = new Date()) {
  const day = dayOf(now);
  const rows = await collection()
    .find({ _id: { $gte: day.slice(0, 7) + "-01:", $lt: day + ";" } })
    .maxTimeMS(1500)
    .toArray();
  const today = rows.filter((r) => r.day === day);
  return {
    day,
    search: summarizeMetrics(today, "search"),
    answer: summarizeMetrics(today, "answer"),
    month: summarizeMetrics(rows, "answer"),
  };
}
