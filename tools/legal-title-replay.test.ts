import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { findLegalMatches } from "../server/modules/legal-reference/router";
import { sharedCatalog } from "../server/modules/legal-reference/services/legal-seed";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
vi.mock("../server/middleware/auth", () => ({
  requirePermission: () => () => {},
}));
vi.mock("../server/service/openrouter.service", () => ({
  openrouterChat: vi.fn(),
}));
import { titleEvidence } from "../server/modules/legal-reference/services/legal-law-title";
const cases: string[][] = [];
const expired = new Set<string>();
describe.runIf(process.env.LEGAL_TEST_ARCHIVE)(
  "lookup from pinned law titles",
  () => {
    let mongo: MongoMemoryServer;
    beforeAll(async () => {
      mongo = await MongoMemoryServer.create();
      await mongoose.connect(mongo.getUri());
      const db = mongoose.connection.db!;
      await db
        .collection<{ _id: string; status: string }>("legal_seed_jobs")
        .insertOne({ _id: "seed-20260723", status: "completed" });
      const { rows } = await sharedCatalog();
      const laws = rows.filter(
        (r) =>
          /\/QH\d+$/i.test(r.symbol) &&
          r.status === "effective" &&
          r.effectiveDate <= "2026-12-29",
      );
      const ids = new Set<string>();
      const names = laws.map((r) =>
        r.title.replace(/ (?:số )?\d+\/\d{4}\/QH\d+$/i, "").trim(),
      );
      laws.forEach((r, i) => {
        const n = names[i];
        if (
          !/^(?:bộ )?luật /iu.test(n) ||
          /sửa đổi|bổ sung/iu.test(n) ||
          names.filter((x) => x.toLowerCase() === n.toLowerCase()).length > 1
        )
          return;
        cases.push([n, r.symbol]);
        ids.add(r.id);
      });
      const dir = process.env.LEGAL_TEST_ARCHIVE + "/";
      let last = -1,
        lines: string[] = [];
      for (const [id, p, i, state] of readFileSync(
        dir + "selection.jsonl",
        "utf8",
      )
        .trim()
        .split("\n")
        .map((x) => JSON.parse(x))) {
        if (!ids.has(id) || state !== "current") continue;
        if (!Number.isInteger(p) || p < 0 || p >= 171)
          throw Error("Invalid shard");
        if (last !== p) {
          last = p;
          lines = gunzipSync(
            readFileSync(
              dir + "rag/" + String(p).padStart(3, "0") + ".jsonl.gz",
            ),
          )
            .toString()
            .split("\n");
        }
        const { chunks, ...row } = JSON.parse(lines[i - 1]);
        expect(row.id).toBe(id);
        if (row.expiryDate && row.expiryDate < "2026-12-29")
          expired.add(row.symbol);
        const picks = chunks.filter(
          (c: any) =>
            c.article === "Điều 1" ||
            /^Sửa đổi, bổ sung một số điều của Luật /iu.test(c.text),
        );
        if (!picks.length) continue;
        await db.collection("legal_seed_20260723").insertMany(
          picks.map(({ embedding, ...part }: any, n: number) => ({
            ...row,
            links: [],
            ...part,
            _id: id + ":" + n,
            jurisdiction: "central",
            vector: Buffer.from(Float32Array.from(embedding).buffer),
          })),
        );
      }
      await db
        .collection("legal_seed_20260723")
        .createIndex({ text: "text" }, { default_language: "none" });
    }, 360000);
    afterAll(async () => {
      await mongoose.disconnect();
      await mongo?.stop();
    });

    it("published titles", async () => {
      for (const style of ["literal", "folded", "latest"]) {
        const failed: string[] = [],
          times: number[] = [];
        for (const [n, symbol] of cases) {
          const query =
            style === "latest"
              ? n + " mới nhất"
              : style === "literal"
                ? n
                : "cho toi hoi " +
                  n
                    .normalize("NFD")
                    .replace(/\p{M}/gu, "")
                    .toLowerCase()
                    .replaceAll("đ", "d");
          const start = performance.now();
          const matches = await findLegalMatches(
            query,
            new Date("2026-12-29"),
            {},
          );
          times.push(performance.now() - start);
          if (expired.has(symbol)) {
            expect(matches).toHaveLength(0);
            continue;
          }
          if (
            !matches
              .slice(0, 5)
              .some((e: any) => e.symbol === symbol && e[titleEvidence])
          )
            failed.push(n);
        }
        expect(cases.length).toBeGreaterThan(80);
        expect(failed).toEqual([]);
        console.log(
          style,
          cases.length,
          expired.size,
          times.sort((a, b) => a - b)[Math.floor(times.length * 0.95)],
          failed.slice(0, 10),
        );
      }
    }, 150000);
  },
);
