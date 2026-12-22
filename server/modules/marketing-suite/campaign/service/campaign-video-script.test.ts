import { it, expect } from "vitest";
import { videoParts } from "./campaign-video-script";

it("preserves narration and respects reference, duration and segment limits", () => {
  for (const multiple of [true, false]) {
    const max = multiple ? 345 : 360;
    for (let n = 1; n <= max; n++) {
      const script = Array.from({ length: n }, (_, i) => i % 7 ? "xin" : "chào.").join(" ");
      const parts = videoParts(script, multiple);
      expect(parts.map(p => p.text).join(" ")).toBe(script);
      expect(parts.length).toBeLessThanOrEqual(8);
      expect(parts.every((p,i) => p.duration >= 3 && p.duration <= (!i && multiple ? 10 : 15))).toBe(true);
    }
    expect(() => videoParts("xin ".repeat(max + 1), multiple)).toThrow(/8 đoạn/);
  }
});
