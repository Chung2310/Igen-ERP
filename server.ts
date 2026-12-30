import "./server/config/timezone"; // PHẢI đứng đầu — cố định TZ trước mọi phép tính ngày giờ
import "dotenv/config";
import "./server/config/load-local-env";
import { assertSecurityEnv } from "./server/config/env";
import express from "express";
import { startMarketingEventRelay } from "./server/modules/marketing-suite/shared/event-relay";
import helmet from "helmet";
import path from "path";
import fs from "fs";
import cookieParser from "cookie-parser";
import { createServer } from "http";
import { connectDB } from "./server/config/database";
import { facebookCommentService } from "./server/modules/marketing-suite/message/service/facebook-comment.service";
import { startMessengerBackgroundWorkers } from "./server/modules/marketing-suite/message/service/messenger-background-jobs";
import { startCelebrationScheduler } from "./server/service/celebration-scheduler.service";
import { startMarketingScheduler } from "./server/modules/marketing/services/marketing-scan.service";
import { startBroadcastQueue } from "./server/modules/marketing/services/marketing-broadcast.service";
import { startResourceRetentionScheduler } from "./server/service/resource-retention.service";
import { startRetailDebtReminderScheduler } from "./server/modules/retail/services/retail-debt-reminder.service";
import { startRetailReminderRetryScheduler } from "./server/modules/retail/services/retail-reminder-retry.service";
import { startRetailCustomerTierScheduler } from "./server/modules/retail/services/retail-customer-tier.service";
import { startRetailCouponAutomationScheduler } from "./server/modules/retail/services/retail-coupon-automation.service";
import { startRetailPosSessionScheduler } from "./server/modules/retail/services/retail-pos-session-scheduler.service";
import { startMonthlyKpiScheduler } from "./server/service/kanban-monthly-kpi-scheduler.service";
import { startPayrollPublicationScheduler } from "./server/service/payroll-publication-scheduler.service";
import { startDomainEventWorker } from "./server/integrations/shared/domain-event-worker";
import { startHealthcareImportWorker } from "./server/modules/healthcare/import-worker";
import { shareExistingApiBoxChunks } from "./server/modules/legal-reference/services/legal-document.service";
import { watchBackfill } from "./server/modules/legal-reference/services/apibox-backfill.service";
import { startApiBoxSyncScheduler } from "./server/modules/legal-reference/services/legal-daily";
import { startQuotationWorker } from "./server/modules/quotation/jobs";
import { startMeetingWorker } from "./server/assistant/meeting-recordings";
import { startZbsWorker } from "./server/modules/marketing-suite/message/zbs/worker";
import { startCampaignRuntime } from "./server/modules/marketing-suite/campaign/runtime";
import { apiRouter } from "./server/router";
import { igenCutCloudApi } from "./server/modules/igencut/cloud-api";
import { swaggerRouter } from "./server/swagger";
import { initSocketServer } from "./server/socket";
import { buildDocumentTitle, getSeoForPath, resolveSeoUrl } from "./src/seo/seo-config";
import { BRAND_NAME, BRAND_TAGLINE, BRAND_LOGO_URL, SERVICE_WEBSITE_URL } from "./src/config/brand";
import { selectiveBodyParser } from "./server/middleware/body-limit";
import { authRateLimiter, igenCutLoginAccountRateLimiter, globalApiRateLimiter } from "./server/middleware/rate-limit";
import { flushUserActivityQueue, userActivityMiddleware } from "./server/middleware/user-activity";
import { requestContextMiddleware } from "./server/middleware/request-context";
import { apiNotFound } from "./server/middleware/api-not-found";
import { apiErrorHandler } from "./server/middleware/api-error-handler";

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

/** Che các tham số nhạy cảm trên URL để chúng không nằm lại trong log. */
const SENSITIVE_QUERY_KEYS = ["secret", "token", "apikey", "api_key", "password"];
function redactSensitiveQuery(url: string): string {
  if (!url.includes("?")) return url;
  const [path, rawQuery] = url.split("?");
  const normalizedPath = path.toLowerCase().replace(/\/$/, "");
  if (normalizedPath === "/api/v1/zalo/oauth-callback" || normalizedPath === "/api/v1/facebook/webhook") return path;
  const redacted = rawQuery
    .split("&")
    .map((pair) => {
      const key = pair.split("=")[0];
      return SENSITIVE_QUERY_KEYS.includes(key.toLowerCase()) ? `${key}=***` : pair;
    })
    .join("&");
  return `${path}?${redacted}`;
}

function shouldSkipRoutineApiLog(method: string, url: string) {
  const normalizedMethod = String(method || "").toUpperCase();
  const normalizedUrl = String(url || "");

  if (normalizedMethod !== "GET" && normalizedMethod !== "POST") {
    return false;
  }

  const noisyPrefixes = [
    "/api/v1/crud/products",
    "/api/v1/wallet/balance",
  ];

  return noisyPrefixes.some((prefix) => normalizedUrl.startsWith(prefix));
}

function injectSeoMeta(html: string, requestPath: string): string {
  try {
    const seo = getSeoForPath(requestPath);
    const canonicalUrl = resolveSeoUrl(seo.path);
    const imageUrl = seo.image || BRAND_LOGO_URL;

    let output = html;

    // Robots
    if (seo.robots) {
      output = output.replace(
        /<meta\s+name="robots"\s+content="[\s\S]*?"\s*\/?>/i,
        `<meta name="robots" content="${seo.robots}" />`
      );
    }

    // Title
    output = output.replace(/<title>[\s\S]*?<\/title>/i, `<title>${buildDocumentTitle(seo.title)}</title>`);

    // Description
    output = output.replace(
      /<meta\s+name="description"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta name="description" content="${seo.description}" />`
    );

    // Keywords
    output = output.replace(
      /<meta\s+name="keywords"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta name="keywords" content="${seo.keywords}" />`
    );

    // Canonical link
    output = output.replace(
      /<link\s+rel="canonical"\s+href="[\s\S]*?"\s*\/?>/i,
      `<link rel="canonical" href="${canonicalUrl}" />`
    );
    output = output.replace(
      /<link\s+rel="alternate"\s+hreflang="vi-VN"\s+href="[\s\S]*?"\s*\/?>/i,
      `<link rel="alternate" hreflang="vi-VN" href="${canonicalUrl}" />`
    );
    output = output.replace(
      /<link\s+rel="alternate"\s+hreflang="x-default"\s+href="[\s\S]*?"\s*\/?>/i,
      `<link rel="alternate" hreflang="x-default" href="${canonicalUrl}" />`
    );

    // OpenGraph Tags
    output = output.replace(
      /<meta\s+property="og:title"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta property="og:title" content="${seo.title}" />`
    );
    output = output.replace(
      /<meta\s+property="og:description"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta property="og:description" content="${seo.description}" />`
    );
    output = output.replace(
      /<meta\s+property="og:url"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta property="og:url" content="${canonicalUrl}" />`
    );
    output = output.replace(
      /<meta\s+property="og:image"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta property="og:image" content="${imageUrl}" />`
    );
    output = output.replace(
      /<meta\s+property="og:image:secure_url"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta property="og:image:secure_url" content="${imageUrl}" />`
    );
    output = output.replace(
      /<meta\s+property="og:image:alt"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta property="og:image:alt" content="${seo.title}" />`
    );

    // Twitter Tags
    output = output.replace(
      /<meta\s+name="twitter:title"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta name="twitter:title" content="${seo.title}" />`
    );
    output = output.replace(
      /<meta\s+name="twitter:description"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta name="twitter:description" content="${seo.description}" />`
    );
    output = output.replace(
      /<meta\s+name="twitter:image"\s+content="[\s\S]*?"\s*\/?>/i,
      `<meta name="twitter:image" content="${imageUrl}" />`
    );

    // Schema.org JSON-LD structured data
    const jsonLdData = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "Organization",
          "@id": `${SERVICE_WEBSITE_URL}/#organization`,
          "name": BRAND_NAME,
          "url": SERVICE_WEBSITE_URL,
          "logo": {
            "@type": "ImageObject",
            "url": BRAND_LOGO_URL
          }
        },
        {
          "@type": "WebSite",
          "@id": `${SERVICE_WEBSITE_URL}/#website`,
          "name": BRAND_NAME,
          "url": SERVICE_WEBSITE_URL,
          "inLanguage": "vi-VN",
          "description": BRAND_TAGLINE,
          "publisher": {
            "@id": `${SERVICE_WEBSITE_URL}/#organization`
          }
        },
        {
          "@type": "WebApplication",
          "@id": `${canonicalUrl}/#webapplication`,
          "name": BRAND_NAME,
          "url": canonicalUrl,
          "applicationCategory": "BusinessApplication",
          "operatingSystem": "Web",
          "description": seo.description,
          "image": imageUrl,
          "inLanguage": "vi-VN"
        },
        {
          "@type": "WebPage",
          "@id": `${canonicalUrl}/#webpage`,
          "name": seo.title,
          "url": canonicalUrl,
          "description": seo.description,
          "inLanguage": "vi-VN",
          "isPartOf": {
            "@id": `${SERVICE_WEBSITE_URL}/#website`
          },
          "primaryImageOfPage": {
            "@type": "ImageObject",
            "url": imageUrl
          }
        }
      ]
    };

    const jsonLdScript = `
    <script type="application/ld+json" id="igen-seo-jsonld">
      ${JSON.stringify(jsonLdData)}
    </script>
  </head>`;

    output = output.replace(/<\/head>/i, jsonLdScript);
    return output;
  } catch (err) {
    console.error("Lỗi injectSeoMeta:", err);
    return html;
  }
}

async function startServer() {
  // Fail-fast: từ chối khởi động nếu thiếu các secret bắt buộc (JWT...)
  try {
    assertSecurityEnv();
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }

  // Kết nối cơ sở dữ liệu MongoDB
  await connectDB();
  const stopMeetingWorker = startMeetingWorker();
  const zbsWorkerEnabled = process.env.MARKETING_WORKERS_ENABLED === "true"
    && process.env.MARKETING_WORKER_ROLE === "zbs";
  if (zbsWorkerEnabled && process.env.ZBS_WORKER_HEARTBEAT_FILE) {
    await fs.promises.rm(process.env.ZBS_WORKER_HEARTBEAT_FILE, { force: true });
  }
  const stopZbsWorker = zbsWorkerEnabled ? startZbsWorker() : undefined;
  const quotationWorker = process.env.QUOTATION_WORKERS_ENABLED === "true"
    ? await startQuotationWorker()
    : undefined;
  facebookCommentService.startWorker();
  startDomainEventWorker();
  const stopHealthcareImportWorker = startHealthcareImportWorker();
  void shareExistingApiBoxChunks().catch(() => console.error("[LegalReference] APIBox index verification failed"));
  const stopBackfillWatcher = watchBackfill();
  const stopApiBoxSyncScheduler = startApiBoxSyncScheduler();
  startCelebrationScheduler();
  startMarketingScheduler();
  startBroadcastQueue();
  startResourceRetentionScheduler();
  startRetailDebtReminderScheduler();
  startRetailReminderRetryScheduler();
  startRetailCustomerTierScheduler();
  startRetailCouponAutomationScheduler();
  startRetailPosSessionScheduler();
  startMonthlyKpiScheduler();
  startPayrollPublicationScheduler();

  const app = express();
  // Chỉ tin 1 hop proxy (nginx) — dùng số thay vì true để X-Forwarded-For không thể bị client giả mạo
  app.set("trust proxy", 1);

  // Security headers. CSP tắt vì SPA nạp tài nguyên từ nhiều nguồn (Cloudinary, CDN...);
  // CORP/COOP tắt vì middleware CORS bên dưới đã tự quản lý hai header này cho media cross-origin.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: false,
      crossOriginOpenerPolicy: false,
    })
  );
  app.use(cookieParser());
  app.use("/api/v1", requestContextMiddleware);
  app.post("/api/v1/igencut-cloud/api/auth/erp/login", authRateLimiter, express.json({limit:"128kb"}), igenCutLoginAccountRateLimiter);
  app.use("/api/v1/igencut-cloud", (req,res,next) => { void igenCutCloudApi(req,res).catch(next); });
  app.use(selectiveBodyParser);

  // 1. Cấu hình CORS bảo mật sử dụng allowedOrigins từ biến môi trường LINK_COR
  const allowedOrigins = process.env.LINK_COR
    ? process.env.LINK_COR.split(",")
    : ["http://localhost:5173", "http://localhost:3000"];

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
    }
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, PATCH, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Range");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges");
    // Safari requires Cross-Origin-Resource-Policy to allow cross-origin media requests
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    // Do NOT set COEP to require-corp — it blocks cross-origin media in Safari
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    if (req.method === "OPTIONS") {
      return res.sendStatus(200);
    }
    next();
  });

  // 2. Tài liệu API Swagger tại đường dẫn /api-docs — chỉ bật ở non-production
  // để tránh lộ toàn bộ cấu trúc API (endpoint, params, response shape) ra công khai.
  if (process.env.NODE_ENV !== "production") {
    app.use("/api-docs", swaggerRouter);
  }

  // Đảm bảo thư mục uploads tồn tại
  const uploadsDir = path.join(process.cwd(), "uploads");
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  // Phục vụ tĩnh thư mục uploads
  app.use("/uploads", express.static(uploadsDir));

  // Global Request Logger - Log tất cả API requests để dễ debug
  app.use("/api/v1", (req, res, next) => {
    if (req.path === "/health") return next();
    return globalApiRateLimiter(req, res, next);
  });

  app.use("/api", (req, res, next) => {
    if (shouldSkipRoutineApiLog(req.method, req.originalUrl)) {
      return next();
    }
    const timestamp = new Date().toLocaleTimeString("vi-VN");
    console.log(`[Server ${timestamp}] ${req.method} ${redactSensitiveQuery(req.originalUrl)} - IP: ${req.ip}`);
    next();
  });

  // 3. Đăng ký Versioned API Router với tiền tố /api/v1/
  app.use("/api/v1", userActivityMiddleware());
  app.use("/api/v1", apiRouter);

  // Bộ xử lý lỗi dung lượng yêu cầu quá lớn (Payload Too Large)
  app.use("/api/v1", apiNotFound);
  app.use(apiErrorHandler);

  // 4. Cấu hình phục vụ tệp tĩnh (Vite Dev Server hoặc Static production files)
  if (process.env.NODE_ENV !== "production") {
    // Dynamic import để tránh require vite trong production bundle
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);

    app.use("*", async (req, res, next) => {
      if (req.method !== "GET") {
        return next();
      }

      const requestPath = req.path.toLowerCase();
      if (requestPath.startsWith("/api") || requestPath.startsWith("/uploads")) {
        return next();
      }

      try {
        const indexHtmlPath = path.join(process.cwd(), "index.html");
        const template = await fs.promises.readFile(indexHtmlPath, "utf-8");
        const transformedTemplate = await vite.transformIndexHtml(req.originalUrl, template);
        const personalizedHtml = injectSeoMeta(transformedTemplate, req.path);

        res.status(200).set({ "Content-Type": "text/html" }).end(personalizedHtml);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), "dist");
    // Chặn phòng thủ chiều sâu: không bao giờ phục vụ sourcemap/bundle server hay
    // dotfile công khai, kể cả khi lỡ bị copy nhầm vào thư mục dist tĩnh.
    app.use((req, res, next) => {
      if (/\.map$/i.test(req.path) || /\.cjs$/i.test(req.path) || /(^|\/)\.[^/]+$/.test(req.path)) {
        return res.status(404).end();
      }
      next();
    });
    app.use(express.static(distPath, {
      index: false,
      setHeaders: (res, filePath) => {
        // Cache hashed assets from the assets directory forever (immutable)
        if (/[\\/]assets[\\/]/.test(filePath)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else {
          // Other static assets (e.g. site.webmanifest, favicons) cache for 1 hour
          res.setHeader("Cache-Control", "public, max-age=3600");
        }
      }
    }));
    
    let indexHtmlCached: string | null = null;

    app.get("*", (req, res) => {
      try {
        const indexHtmlPath = path.join(distPath, "index.html");
        if (!indexHtmlCached) {
          indexHtmlCached = fs.readFileSync(indexHtmlPath, "utf-8");
        }

        const personalizedHtml = injectSeoMeta(indexHtmlCached, req.path);
        res.setHeader("Content-Type", "text/html");
        res.send(personalizedHtml);
      } catch (err) {
        console.error("Lỗi khi xử lý server SEO fallback:", err);
        res.sendFile(path.join(distPath, "index.html"));
      }
    });
  }

  // Tạo HTTP Server bọc Express để hỗ trợ cả HTTP & Socket.IO
  const httpServer = createServer(app);
  // Node cuts every request at 5 minutes by default, which aborts large iGenCut installer uploads.
  // Match the 3600s body timeout nginx allows for that route; headersTimeout still guards slow headers.
  httpServer.requestTimeout = 60 * 60 * 1000;
  await initSocketServer(httpServer);
  const stopCampaign = process.env.MARKETING_WORKERS_ENABLED === "true"
    && process.env.MARKETING_CAMPAIGN_IN_API === "true"
    ? await startCampaignRuntime()
    : undefined;
  const stopMessengerBackgroundWorkers = startMessengerBackgroundWorkers();
  void startMarketingEventRelay().catch((error: unknown) => console.warn("[Marketing events] Subscriber unavailable", error instanceof Error ? error.message : "unknown"));

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Express and Socket.IO server running on http://localhost:${PORT}`);
    if (process.env.NODE_ENV !== "production") {
      console.log(`Swagger documentation available at http://localhost:${PORT}/api-docs`);
    }
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    stopMessengerBackgroundWorkers();
    stopMeetingWorker();
    stopBackfillWatcher();
    stopApiBoxSyncScheduler();
    const stopZbsWorkerPromise = stopZbsWorker?.() ?? Promise.resolve();
    const stopCampaignPromise = stopCampaign?.();
    httpServer.close(async () => {
      await Promise.all([
        flushUserActivityQueue(),
        stopHealthcareImportWorker(),
        stopZbsWorkerPromise,
        stopCampaignPromise,
        quotationWorker?.close() ?? Promise.resolve(),
      ]);
      process.exit(0);
    });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

startServer();

