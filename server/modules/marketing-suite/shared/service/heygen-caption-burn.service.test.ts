import { describe, expect, it } from "vitest";
import { buildHeyGenAssSubtitles, parseSrtContent } from "./heygen-caption-burn.service";

describe("heygen-caption-burn.service", () => {
  it("parses standard SRT cues with millisecond timestamps", () => {
    const srt = `1
00:00:00,500 --> 00:00:03,250
Xin chào mọi người

2
00:00:03,500 --> 00:00:06,000
Chào mừng đến với iGen ERP`;

    const cues = parseSrtContent(srt);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({ startMs: 500, endMs: 3250, text: "Xin chào mọi người" });
    expect(cues[1]).toEqual({ startMs: 3500, endMs: 6000, text: "Chào mừng đến với iGen ERP" });
  });

  it("builds valid ASS subtitles with custom style, uppercase, accent word color, and portrait PlayRes", () => {
    const cues = [{ startMs: 1000, endMs: 4000, text: "Bring your story to life" }];
    const ass = buildHeyGenAssSubtitles(
      cues,
      {
        presetId: "wiggle-karaoke",
        fontFamily: '"Be Vietnam Pro", Inter, sans-serif',
        fontSize: 30,
        primaryColor: "#FFFFFF",
        secondaryColor: "#4ADE80",
        outlineColor: "#0F172A",
        outlineWidth: 3,
        uppercase: true,
        bold: true,
        borderStyle: 1,
        positionY: 86,
      },
      "9:16",
    );

    expect(ass).toContain("PlayResX: 1080");
    expect(ass).toContain("PlayResY: 1920");
    expect(ass).toContain("Dialogue: 0,0:00:01.00,0:00:04.00,Default,,0,0,0,,BRING YOUR STORY TO {\\c&H0080DE4A}LIFE{\\c&H00FFFFFF}");
  });
});
