import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
export const validPublicId =
  /^(?:\d{1,12}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/i;
const key = (value: unknown) =>
  typeof value === "string"
    ? value.normalize("NFC").toUpperCase().replace(/\s/g, "")
    : "";
// Older public catalogues spell Đ with the Icelandic letter eth. Do not
// strip arbitrary punctuation, fold Latin D or simplify document text.
export const symbolKey = (value: unknown) =>
  key(value).replace(/Ð/g, "Đ").replace(/[–‑]/g, "-");

let ids: Promise<Map<string, string>> | undefined;
export function supplementalIds() {
  return (ids ??= readFile("server/assets/legal/vbpl-hints-20260723.json.gz")
    .then((bytes) => {
      const entries = Object.entries<string>(
        JSON.parse(gunzipSync(bytes).toString()),
      );
      if (
        !entries.length ||
        entries.some(
          ([id, ref]) => !/^legacy:\d+$/.test(id) || !validPublicId.test(ref),
        )
      )
        throw new Error("Invalid supplemental VBPL hints");
      return new Map(entries);
    })
    .catch((e) => {
      ids = undefined;
      throw e;
    }));
}
