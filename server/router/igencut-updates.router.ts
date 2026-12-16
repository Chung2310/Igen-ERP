import express from "express";
import { readFile, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parse } from "yaml";

const stableVersion = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;

export function createIgenCutUpdateRouter(root = resolve(process.env.IGENCUT_RELEASE_DIR || "igencut-releases")) {
  const router = express.Router();
  router.get("/policy", async (req,res) => {
    res.set("Cache-Control","no-store");
    const {platform,arch,version} = req.query;
    if ((platform !== "win32" && platform !== "darwin") || (arch !== "x64" && arch !== "arm64") || typeof version !== "string" || !stableVersion.test(version)) {
      return res.status(400).json({message:"Thông tin phiên bản iGenCut không hợp lệ."});
    }
    const directory = join(root,platform,arch);
    let metadata: string;
    try {
      metadata = await readFile(join(directory,platform === "win32" ? "latest.yml" : "latest-mac.yml"),"utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return res.json({enabled:false,updateAvailable:false,required:false});
      return res.sendStatus(503);
    }
    try {
      const release = parse(metadata);
      if (typeof release?.version !== "string" || !stableVersion.test(release.version) || !Array.isArray(release.files) || !release.files.length) return res.sendStatus(503);
      for (const file of release.files) {
        const name = decodeURIComponent(file.url);
        if (!name || basename(name) !== name || /[\\/:]/.test(name) || !file.sha512) return res.sendStatus(503);
        const artifact = await stat(join(directory,name));
        if (!artifact.isFile() || !artifact.size || (file.size !== undefined && artifact.size !== file.size)) return res.sendStatus(503);
      }
      const current = version.split(".").map(Number);
      const latest = release.version.split(".").map(Number) as number[];
      const difference = latest.findIndex((part,index) => part !== current[index]);
      return res.json({enabled:true,updateAvailable:difference >= 0 && latest[difference] > current[difference],required:false,latestVersion:release.version,
        notes:typeof release.releaseNotes === "string" ? release.releaseNotes : "",feedUrl:`/api/v1/igencut-updates/files/${platform}/${arch}/`});
    } catch { return res.sendStatus(503); }
  });
  // Keep update files out of Cloudflare's cache: Cloudflare answers cached multi-range requests
  // (electron-updater's differential download) with a multipart body that stalls mid-transfer,
  // leaving clients stuck at 0%. The origin answers multi-range with a full 200, which makes
  // electron-updater fall back to a normal download immediately.
  router.use("/files",express.static(root,{index:false,redirect:false,fallthrough:false,cacheControl:false,
    setHeaders:res=>res.setHeader("Cache-Control","private, no-store")}));
  return router;
}
