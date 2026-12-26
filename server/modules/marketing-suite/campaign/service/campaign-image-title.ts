import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";
import type { CampaignFont } from "../../knowledge/service/company-font";

// Outline the glyphs from this specific file so two companies may use different
// versions of the same font without installing either on the worker.
export async function drawCampaignTitle(source: Buffer, title: string, selected: CampaignFont) {
  const font = fontkit.create(selected.data);
  const text = Array.from(title.normalize()).filter(char => font.hasGlyphForCodePoint(char.codePointAt(0)!))
    .join("").trim().replace(/\s+/g, " ");
  if (!text) return source;
  const base = sharp(source, { limitInputPixels: 40000000 });
  const { width, height } = await base.metadata();
  const em = font.unitsPerEm;
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const index = lines.length - 1;
    const next = index < 0 ? word : lines[index] + " " + word;
    if (index < 0 || font.layout(next).advanceWidth > 17 * em) lines.push(word);
    else lines[index] = next;
  }
  const runs = lines.map(line => font.layout(line));
  const leading = Math.max(em * 1.3, font.ascent - font.descent);
  const scale = Math.min(width * 0.05 / em, width * 0.88 / Math.max(...runs.map(run => run.advanceWidth)),
    height * 0.29 / (leading * runs.length));
  const panel = Math.ceil(leading * scale * runs.length + height * 0.06);
  const paths = runs.map((run, index) => {
    let x = (width / scale - run.advanceWidth) / 2;
    const y = height * 0.03 / scale + font.ascent + leading * index;
    return run.glyphs.map((glyph, i) => {
      const pos = run.positions[i];
      const transform = "translate(" + (x + pos.xOffset) + " " + (y - pos.yOffset) + ") scale(1 -1)";
      x += pos.xAdvance;
      return '<path transform="' + transform + '" d="' + glyph.path.toSVG() + '"/>';
    }).join("");
  }).join("");
  const overlay = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + panel + '">'
    + '<rect width="100%" height="100%" fill="black" opacity=".65"/>'
    + '<g fill="white" transform="scale(' + scale + ')">' + paths + '</g></svg>';
  return base.composite([{ input: Buffer.from(overlay), gravity: "south" }]).png().toBuffer();
}
