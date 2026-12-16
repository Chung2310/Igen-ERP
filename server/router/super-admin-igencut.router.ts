import express, { type Request, type Response } from "express";
import {
  getIgenCutReleaseRoot,
  IgenCutReleaseError,
  listIgenCutReleases,
} from "../service/igencut-release.service";
import {
  completeIgenCutUpload,
  createIgenCutUpload,
  deleteIgenCutUpload,
  getIgenCutUpload,
  writeIgenCutUploadChunk,
} from "../service/igencut-release-upload.service";
import {
  getIgenCutPublishJob,
  getLatestIgenCutPublishJob,
  startIgenCutPublishJob,
} from "../service/igencut-release-job.service";

function sendError(res: Response, error: unknown, fallback: string) {
  const status = error instanceof IgenCutReleaseError ? error.statusCode : 500;
  if (status >= 500) console.error("[iGenCut release]", error);
  const message = error instanceof IgenCutReleaseError && status < 500 ? error.message : fallback;
  if (!res.headersSent) res.status(status).json({ message });
}

/**
 * Release flow: create an upload, PUT its chunks (each below Cloudflare's body limit),
 * complete it, then start a publish job that runs in the background and is polled.
 */
export function createSuperAdminIgenCutUpdateRouter(root = getIgenCutReleaseRoot()) {
  const router = express.Router();

  router.get("/releases", async (_req, res) => {
    try {
      const [releases, job] = await Promise.all([listIgenCutReleases(root), getLatestIgenCutPublishJob(root)]);
      return res.json({ releases, job });
    } catch (error) {
      return sendError(res, error, "Không thể đọc danh sách bản phát hành iGenCut.");
    }
  });

  router.post("/uploads", async (req, res) => {
    try {
      const body = req.body || {};
      return res.status(201).json({ upload: await createIgenCutUpload(root, { kind: body.kind, fileName: body.fileName, size: body.size }) });
    } catch (error) {
      return sendError(res, error, "Không thể bắt đầu tải tệp lên.");
    }
  });

  router.get("/uploads/:id", async (req, res) => {
    try {
      return res.json({ upload: await getIgenCutUpload(root, req.params.id) });
    } catch (error) {
      return sendError(res, error, "Không thể đọc trạng thái tải lên.");
    }
  });

  router.put("/uploads/:id/chunks/:index", async (req: Request, res: Response) => {
    if (!String(req.headers["content-type"] || "").startsWith("application/octet-stream")) {
      return res.status(415).json({ message: "Phần tải lên phải gửi dạng application/octet-stream." });
    }
    try {
      const upload = await writeIgenCutUploadChunk(root, req.params.id, req.params.index, req, req.headers["content-length"]);
      return res.json({ upload });
    } catch (error) {
      // Drain an unread body so the connection can be reused for the client's retry.
      if (!req.readableEnded) req.resume();
      return sendError(res, error, "Không thể lưu phần tải lên.");
    }
  });

  router.post("/uploads/:id/complete", async (req, res) => {
    try {
      return res.json({ upload: await completeIgenCutUpload(root, req.params.id) });
    } catch (error) {
      return sendError(res, error, "Không thể hoàn tất tệp tải lên.");
    }
  });

  router.delete("/uploads/:id", async (req, res) => {
    try {
      await deleteIgenCutUpload(root, req.params.id);
      return res.status(204).end();
    } catch (error) {
      return sendError(res, error, "Không thể huỷ tệp tải lên.");
    }
  });

  router.post("/releases", async (req, res) => {
    try {
      const body = req.body || {};
      const job = await startIgenCutPublishJob(root, {
        version: body.version,
        releaseNotes: body.releaseNotes,
        installerUploadId: body.installerUploadId,
        blockmapUploadId: body.blockmapUploadId,
      });
      return res.status(202).json({ job });
    } catch (error) {
      return sendError(res, error, "Không thể bắt đầu phát hành iGenCut.");
    }
  });

  router.get("/releases/jobs/:id", async (req, res) => {
    try {
      return res.json({ job: await getIgenCutPublishJob(root, req.params.id) });
    } catch (error) {
      return sendError(res, error, "Không thể đọc trạng thái phát hành.");
    }
  });

  return router;
}
