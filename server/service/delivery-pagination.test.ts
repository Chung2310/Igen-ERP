import { expect, test } from "vitest";
import { deliveryPage } from "./delivery-pagination";

test("preserves defaults and bounds delivery page sizes", () => {
  expect(deliveryPage({}, 50)).toEqual({ limit: 50, filter: {} });
  expect(deliveryPage({ before: "bad", limit: "999" }, 200)).toEqual({ limit: 200, filter: {} });
});

test("continues below the previous id at equal creation times", () => {
  const id = "0123456789abcdef01234567";
  const time = "2026-12-21T07:30:00.000Z";
  const { filter } = deliveryPage({ before: time + "|" + id }, 50);
  expect(filter.$or?.[0].createdAt).toEqual({ $lt: new Date(time) });
  expect(filter.$or?.[1].createdAt).toEqual(new Date(time));
  expect(filter.$or?.[1]._id?.$lt.toString()).toBe(id);
});
