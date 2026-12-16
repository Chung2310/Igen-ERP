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
const fileExtensions: Record<string, RegExp> = { file: /\.exe$/i, blockmap: /\.blockmap$/i };
const fileTypeMessages: Record<string, string> = {
  file: "Chỉ chấp nhận bộ cài Windows .exe.",
  blockmap: "Tệp blockmap phải có đuôi .blockmap.",
};

class UploadTypeError extends Error {}

type UploadedFiles = Record<string, Express.Multer.File[] | undefined>;

export function createSuperAdminIgenCutUpdateRouter(root = getIgenCutReleaseRoot()) {
  const router = express.Router();
  const stagingDirectory = join(root, ".incoming");
  const upload = multer({
    storage: multer.diskStorage({
      destination: stagingDirectory,
      filename: (_req, _file, callback) => callback(null, `${randomUUID()}.upload`),
    }),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 2, fields: 4, fieldSize: 80_000, parts: 6 },
    fileFilter: (_req, file, callback) => {
      const pattern = fileExtensions[file.fieldname];
      if (!pattern || !pattern.test(file.originalname)) {
        return callback(new UploadTypeError(fileTypeMessages[file.fieldname] || "Tệp tải lên không hợp lệ."));
      }
      callback(null, true);
    },
  }).fields([{ name: "file", maxCount: 1 }, { name: "blockmap", maxCount: 1 }]);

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
        upload(req, res, error => error ? reject(error) : resolve());
      });

      const files = (req.files || {}) as UploadedFiles;
      const installer = files.file?.[0];
      const blockmap = files.blockmap?.[0];
      if (!installer) return res.status(400).json({ message: "Vui lòng chọn bộ cài .exe." });
      const { version } = req.body;
      const releaseNotes = typeof req.body.releaseNotes === "string" ? req.body.releaseNotes : "";
      if (typeof version !== "string") return res.status(400).json({ message: "Vui lòng nhập phiên bản." });

      const release = await publishIgenCutRelease({
        platform: "win32",
        arch: "x64",
        version: version.trim(),
        releaseNotes: releaseNotes.trim(),
        filePath: installer.path,
        blockmapPath: blockmap?.path,
      }, root);
      return res.status(201).json({ release, message: `Đã phát hành iGenCut ${release.version} cho Windows x64.` });
    } catch (error) {
      const status = error instanceof IgenCutReleaseError
        ? error.statusCode
        : error instanceof multer.MulterError
          ? error.code === "LIMIT_FILE_SIZE" ? 413 : 400
          : error instanceof UploadTypeError
            ? 400
            : 500;
      const message = error instanceof IgenCutReleaseError
        ? error.message
        : error instanceof multer.MulterError
          ? error.code === "LIMIT_FILE_SIZE" ? "Tệp tải lên không được lớn hơn 1 GB." : "Dữ liệu tải lên không hợp lệ."
          : status < 500 && error instanceof Error
          ? error.message
          : "Không thể tải bản phát hành iGenCut lên.";
      return res.status(status).json({ message });
    } finally {
      // Published files were moved out of staging; anything left here is an abandoned upload.
      const files = (req.files || {}) as UploadedFiles;
      for (const file of [...(files.file || []), ...(files.blockmap || [])]) {
        await unlink(file.path).catch(() => undefined);
      }
    }
  });

  return router;
}
