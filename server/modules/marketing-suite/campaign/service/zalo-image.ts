import sharp from "sharp";
import { readImageBuffer } from "../../shared/service/gemini/core";
import { cloudinaryService } from "../../shared/service/cloudinary.service";

export async function compressZaloImage(source: Buffer) {
  if (source.length < 1_000_000) return source;
  const image = sharp(source, { limitInputPixels: 80_000_000 }).rotate().flatten({ background: "#fff" });
  const meta = await image.metadata();
  if (meta.pages && meta.pages > 1) {
    // Budget pixels across all frames, preserving timing and transparency.
    const animation = sharp(source, { animated: true, limitInputPixels: 80_000_000 });
    const edge = Math.max(meta.width, meta.height);
    const scale = Math.min(1, Math.sqrt(900_000 / (meta.width * meta.height * meta.pages)));
    for (const factor of [1, 0.75, 0.5, 0.3]) {
      const size = Math.max(1, Math.floor(edge * scale * factor));
      const gif = await animation.clone().resize(size, size, { fit: "inside", withoutEnlargement: true })
        .gif({ effort: 2, colours: 256 }).toBuffer();
      if (gif.length < 1_000_000) return gif;
    }
    throw new Error("Không thể nén ảnh động Zalo OA xuống dưới 1 MB.");
  }
  // Try the original dimensions first. Always encode from the original to keep text and logos sharp.
  for (const [size, quality] of [[0, 92], [0, 83], [2560, 82], [1920, 80], [1440, 78], [1080, 75], [800, 70]]) {
    const copy = image.clone();
    if (size) copy.resize(size, size, { fit: "inside", withoutEnlargement: true });
    const jpeg = await copy.jpeg({ quality, mozjpeg: true }).toBuffer();
    if (jpeg.length < 1_000_000) return jpeg;
  }
  throw new Error("Không thể nén ảnh Zalo OA xuống dưới 1 MB.");
}

export async function prepareZaloImage(url: string) {
  const source = await readImageBuffer(url);
  const result = await compressZaloImage(source);
  if (result === source) return url;
  return cloudinaryService.uploadMediaBuffer(result, "igen_erp/marketing/zalo");
}
