import "dotenv/config";
import { randomBytes } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { copyFile, lstat, mkdir, mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const tsxCli = require.resolve("tsx/cli");
const repositoryRoot = resolve(process.cwd());
const serverEnv = {
  ...process.env,
  NODE_ENV: "development",
  QUOTATION_WORKERS_ENABLED: "true",
  QUOTATION_QUEUE_MODE: "local",
  QUOTATION_QUEUE_PREFIX: process.env.QUOTATION_QUEUE_PREFIX?.trim() || "igen-local-quotation",
};
const commands = [
  ["ERP server", ["watch", "--exclude", "**/tmp/**", "--exclude", "**/dist/**", "--exclude", "**/dist-server/**", "server.ts"]],
];

let stopping = false;
let exitCode = 0;
let sourceDirectory;
const children = [];

function stop(signal) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  for (const child of children) if (child.exitCode === null && !child.killed) child.kill(signal);
  if (sourceDirectory) void rm(sourceDirectory, { recursive: true, force: true });
}

function supervise(name, child) {
  children.push(child);
  child.on("error", error => {
    console.error(`[${name}] ${error.message}`);
    exitCode = 1;
    stop("SIGTERM");
  });
  child.on("exit", code => {
    if (!stopping) {
      exitCode = code ?? 1;
      stop("SIGTERM");
    }
  });
}

const sourceExtensions = new Set([
  ".cjs", ".css", ".html", ".js", ".jsx", ".json", ".md", ".mjs", ".ps1", ".scss", ".sh", ".sql", ".ts", ".tsx", ".yaml", ".yml",
]);
const excludedDirectories = new Set([
  ".agent", ".agents", ".codex", ".git", ".worktrees", "cache", "coverage", "dist", "dist-server", "logs", "node_modules", "temp", "tmp", "uploads",
]);

function isAllowedSourcePath(filePath) {
  const normalized = filePath.replaceAll("\\", "/");
  const segments = normalized.split("/");
  if (segments.some(segment => excludedDirectories.has(segment.toLowerCase()))) return false;
  if (/(^|\/)\.env(?:\..*)?$/i.test(normalized)) return false;
  if (/\.(?:pem|key|p12|pfx|sqlite3?|db|dump|bak)$/i.test(normalized)) return false;
  if (/(^|\/)(?:credentials?[^/]*|service[-_]?account[^/]*)\.json$/i.test(normalized)) return false;
  return sourceExtensions.has(extname(normalized).toLowerCase());
}

async function createSanitizedSourceCheckout() {
  const listedFiles = execFileSync("git", ["ls-files", "-z"], {
    cwd: repositoryRoot,
    maxBuffer: 32 * 1024 * 1024,
  }).toString("utf8").split("\0").filter(Boolean);
  const sourceFiles = listedFiles.filter(isAllowedSourcePath);
  if (!sourceFiles.length) throw new Error("No tracked source files were found for the local Codex runner.");

  const sourceRoot = await mkdtemp(join(tmpdir(), "igen-codex-source-"));
  const rootPrefix = `${repositoryRoot}${process.platform === "win32" ? "\\" : "/"}`;
  let copiedCount = 0;

  await Promise.all(sourceFiles.map(async filePath => {
    const sourcePath = resolve(repositoryRoot, ...filePath.split(/[\\/]/));
    const sourceRelative = relative(repositoryRoot, sourcePath);
    if (isAbsolute(sourceRelative) || sourceRelative === ".." || sourceRelative.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`)) return;
    if (process.platform === "win32" && !sourcePath.toLowerCase().startsWith(rootPrefix.toLowerCase())) return;
    const sourceStat = await lstat(sourcePath).catch(() => null);
    if (!sourceStat?.isFile()) return;
    const destinationPath = resolve(sourceRoot, ...filePath.split(/[\\/]/));
    await mkdir(dirname(destinationPath), { recursive: true });
    await copyFile(sourcePath, destinationPath);
    copiedCount += 1;
  }));

  if (!copiedCount) {
    await rm(sourceRoot, { recursive: true, force: true });
    throw new Error("The local Codex runner source checkout is empty.");
  }
  return sourceRoot;
}

function resolveCodexBinary(configuredBinary) {
  const binary = configuredBinary?.trim() || "codex";
  if (process.platform !== "win32" || isAbsolute(binary) || binary.includes("\\") || binary.includes("/")) return binary;
  try {
    return execFileSync("where.exe", [binary], { encoding: "utf8", windowsHide: true })
      .split(/\r?\n/).map(value => value.trim()).find(Boolean) || binary;
  } catch {
    return binary;
  }
}

function makeRunnerEnvironment(token, cwd, port) {
  const pathValue = process.env.PATH || process.env.Path || "";
  const windowsRoot = process.env.SystemRoot || process.env.WINDIR || "";
  const userProfile = process.env.USERPROFILE || homedir();
  const runnerEnv = {
    HOME: process.env.HOME || userProfile,
    USERPROFILE: userProfile,
    TEMP: process.env.TEMP || tmpdir(),
    TMP: process.env.TMP || tmpdir(),
    CODEX_HOME: process.env.CODEX_HOME?.trim() || join(userProfile, ".codex"),
    CODEX_RUNNER_HOST: "127.0.0.1",
    CODEX_RUNNER_PORT: String(port),
    CODEX_RUNNER_TOKEN: token,
    CODEX_RUNNER_BIN: resolveCodexBinary(process.env.ASSISTANT_CODEX_CLI_BIN),
    CODEX_RUNNER_CWD: cwd,
    CODEX_RUNNER_MODEL: process.env.ASSISTANT_CODEX_CLI_MODEL?.trim() || "",
    CODEX_RUNNER_TIMEOUT_MS: process.env.ASSISTANT_CODEX_CLI_TIMEOUT_MS?.trim() || "90000",
    CODEX_RUNNER_MAX_CONCURRENCY: process.env.ASSISTANT_CODEX_CLI_MAX_CONCURRENCY?.trim() || "2",
  };
  if (pathValue) {
    runnerEnv.PATH = pathValue;
    runnerEnv.Path = pathValue;
  }
  if (windowsRoot) {
    runnerEnv.SystemRoot = windowsRoot;
    runnerEnv.WINDIR = windowsRoot;
  }
  return runnerEnv;
}

async function waitForRunner(child, url) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (stopping || child.exitCode !== null) throw new Error("The local Codex runner stopped before becoming ready.");
    try {
      const response = await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(500) });
      if (response.ok) return;
    } catch { /* Retry briefly while the local HTTP server starts. */ }
    await delay(100);
  }
  throw new Error("The local Codex runner did not become ready on Windows loopback.");
}

async function start() {
  if (process.platform === "win32" && serverEnv.ASSISTANT_PLANNER_PROVIDER?.trim().toLowerCase() === "codex-cli") {
    const port = Number(serverEnv.ASSISTANT_CODEX_LOCAL_RUNNER_PORT || 18787);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("ASSISTANT_CODEX_LOCAL_RUNNER_PORT is invalid.");
    sourceDirectory = await createSanitizedSourceCheckout();
    const token = randomBytes(32).toString("hex");
    const runnerUrl = `http://127.0.0.1:${port}`;
    serverEnv.ASSISTANT_CODEX_CLI_RUNNER_URL = runnerUrl;
    serverEnv.ASSISTANT_CODEX_CLI_RUNNER_TOKEN = token;
    serverEnv.ASSISTANT_CODEX_CLI_CWD = "";

    const runnerScript = join(repositoryRoot, "server", "assistant", "codex-cli-runner.mjs");
    const runner = spawn(process.execPath, [runnerScript], {
      cwd: repositoryRoot,
      env: makeRunnerEnvironment(token, sourceDirectory, port),
      stdio: "inherit",
      windowsHide: true,
    });
    supervise("Codex local runner", runner);
    await waitForRunner(runner, runnerUrl);
    console.info(`[Codex local] Windows Codex CLI is available at ${runnerUrl}.`);
  }

  for (const [name, args] of commands) {
    const child = spawn(process.execPath, [tsxCli, ...args], { cwd: repositoryRoot, env: serverEnv, stdio: "inherit", windowsHide: true });
    supervise(name, child);
  }
}

start().catch(error => {
  console.error(`[dev] ${error.message}`);
  exitCode = 1;
  stop("SIGTERM");
});

process.once("SIGINT", () => stop("SIGINT"));
process.once("SIGTERM", () => stop("SIGTERM"));
