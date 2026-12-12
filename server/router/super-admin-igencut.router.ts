import { randomUUID } from "node:crypto";
import { mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import express, { type Request, type Response } from "express";
import multer from "multer";
import {
  getIgenCutReleaseRoot,
  IgenCutReleaseError,
  listIgenCutReleases,
  publishIgenCutRelease,
} from "../service/igencut-release.service";

const MAX_UPLOAD_BYTES = 1024 ** 3;

export function createSuperAdminIgenCutUpdateRouter(root = getIgenCutReleaseRoot()) {
  const router = express.Router();
  const stagingDirectory = join(root, ".incoming");
  const upload = multer({
    storage: multer.diskStorage({
      destination: stagingDirectory,
      filename: (_req, _file, callback) => callback(null, `${randomUUID()}.upload`),
    }),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 4, fieldSize: 80_000, parts: 5 },
    fileFilter: (_req, file, callback) => {
      if (!/\.zip$/i.test(file.originalname)) return callback(new Error("Chỉ chấp nhận tệp .zip."));
      callback(null, true);
    },
  });

  router.get("/releases", async (_req, res) => {
    try {
      return res.json({ releases: await listIgenCutReleases(root) });
    } catch (error) {
      const status = error instanceof IgenCutReleaseError ? error.statusCode : 500;
      const message = status < 500 && error instanceof Error
        ? error.message
        : "Không thể đọc danh sách bản phát hành iGenCut.";
      return res.status(status).json({ message });
    }
  });

  router.post("/releases", async (req: Request, res: Response) => {
    try {
      await mkdir(stagingDirectory, { recursive: true });
      await new Promise<void>((resolve, reject) => {
        upload.single("file")(req, res, error => error ? reject(error) : resolve());
      });

      const file = req.file;
      if (!file) return res.status(400).json({ message: "Vui lòng chọn tệp ZIP." });
      const { platform, arch, version } = req.body;
      const releaseNotes = typeof req.body.releaseNotes === "string" ? req.body.releaseNotes : "";
      if (typeof platform !== "string" || typeof arch !== "string" || typeof version !== "string") {
        return res.status(400).json({ message: "Vui lòng nhập phiên bản, nền tảng và kiến trúc." });
      }

      const release = await publishIgenCutRelease({
        platform: platform as "win32" | "darwin",
        arch: arch as "x64" | "arm64",
        version: version.trim(),
        releaseNotes: releaseNotes.trim(),
        filePath: file.path,
      }, root);
      return res.status(201).json({ release, message: `Đã phát hành iGenCut ${release.version} cho ${release.platform}/${release.arch}.` });
    } catch (error) {
      const status = error instanceof IgenCutReleaseError
        ? error.statusCode
        : error instanceof multer.MulterError
          ? error.code === "LIMIT_FILE_SIZE" ? 413 : 400
          : error instanceof Error && error.message.startsWith("Chỉ chấp nhận")
            ? 400
            : 500;
      const message = error instanceof IgenCutReleaseError
        ? error.message
        : status < 500 && error instanceof Error
          ? error.message
          : "Không thể tải bản phát hành iGenCut lên.";
      return res.status(status).json({ message });
    } finally {
      const uploadPath = req.file?.path;
      if (uploadPath) await unlink(uploadPath).catch(() => undefined);
    }
  });

  return router;
}
