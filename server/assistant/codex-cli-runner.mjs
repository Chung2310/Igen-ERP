#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { timingSafeEqual } from "node:crypto";

const HOST = process.env.CODEX_RUNNER_HOST?.trim() || "127.0.0.1";
const PORT = Number(process.env.CODEX_RUNNER_PORT || 8787);
const TOKEN = process.env.CODEX_RUNNER_TOKEN || "";
const CODEX_BIN = process.env.CODEX_RUNNER_BIN?.trim() || "codex";
const CODEX_CWD = process.env.CODEX_RUNNER_CWD?.trim() || "";
const CODEX_MODEL = process.env.CODEX_RUNNER_MODEL?.trim() || "";
const CODEX_HOME = process.env.CODEX_HOME?.trim() || "";
const TIMEOUT_MS = Math.min(Math.max(Number(process.env.CODEX_RUNNER_TIMEOUT_MS) || 90_000, 5_000), 180_000);
const MAX_CONCURRENCY = Math.min(Math.max(Number(process.env.CODEX_RUNNER_MAX_CONCURRENCY) || 2, 1), 8);
const MAX_BODY_BYTES = 2_000_000;
const MAX_STDOUT_BYTES = 1_000_000;
let active = 0;

if (!TOKEN || Buffer.byteLength(TOKEN) < 32) throw new Error("CODEX_RUNNER_TOKEN must contain at least 32 bytes.");
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error("CODEX_RUNNER_PORT is invalid.");
if (!CODEX_CWD) throw new Error("CODEX_RUNNER_CWD must point to the sanitized, read-only source checkout.");

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

function authorized(request) {
  const header = request.headers.authorization || "";
  const supplied = Buffer.from(header.startsWith("Bearer ") ? header.slice(7) : "");
  const expected = Buffer.from(TOKEN);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error("body_too_large"), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("invalid_json"), { status: 400 }); }
}

function validateJob(job) {
  if (!job || typeof job !== "object" || Array.isArray(job)) throw Object.assign(new Error("invalid_job"), { status: 400 });
  if (!["planner", "analysis"].includes(job.task)) throw Object.assign(new Error("invalid_task"), { status: 400 });
  if (typeof job.prompt !== "string" || !job.prompt.trim() || Buffer.byteLength(job.prompt) > 1_500_000) {
    throw Object.assign(new Error("invalid_prompt"), { status: 400 });
  }
  if (job.task === "analysis" && (!job.responseSchema || typeof job.responseSchema !== "object" || Array.isArray(job.responseSchema))) {
    throw Object.assign(new Error("invalid_schema"), { status: 400 });
  }
  const model = typeof job.model === "string" ? job.model.trim() : CODEX_MODEL;
  if (model && !/^[A-Za-z0-9._:/-]{1,120}$/.test(model)) throw Object.assign(new Error("invalid_model"), { status: 400 });
  return { task: job.task, prompt: job.prompt, responseSchema: job.responseSchema, model };
}

function buildArgs(task, schemaPath, model) {
  return [
    "exec", "--ephemeral", "--sandbox", "read-only", "--skip-git-repo-check", "--ignore-user-config",
    "-c", 'approval_policy="never"',
    "-c", 'shell_environment_policy.inherit="core"',
    "--color", "never",
    ...(task === "analysis" && schemaPath ? ["--output-schema", schemaPath] : []),
    ...(model ? ["--model", model] : []),
    "-",
  ];
}

function codexEnvironment() {
  const allowed = ["PATH", "Path", "HOME", "CODEX_HOME", "TEMP", "TMP", "TMPDIR", "SystemRoot", "WINDIR"];
  const environment = {};
  for (const key of allowed) {
    const value = key === "CODEX_HOME" && CODEX_HOME ? CODEX_HOME : process.env[key];
    if (value) environment[key] = value;
  }
  return environment;
}

async function runCodex(job, signal) {
  let temporaryDirectory;
  try {
    let schemaPath;
    if (job.task === "analysis") {
      temporaryDirectory = await mkdtemp(join(tmpdir(), "igen-codex-runner-"));
      schemaPath = join(temporaryDirectory, "response-schema.json");
      await writeFile(schemaPath, JSON.stringify(job.responseSchema), { encoding: "utf8", mode: 0o600 });
    }
    const args = buildArgs(job.task, schemaPath, job.model);
    const output = await new Promise((resolveOutput, rejectOutput) => {
      const child = spawn(CODEX_BIN, args, {
        cwd: resolve(CODEX_CWD),
        env: codexEnvironment(),
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stdout = "";
      let stdoutBytes = 0;
      let timedOut = false;
      let tooLarge = false;
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        if (error) rejectOutput(error); else resolveOutput(value);
      };
      const onAbort = () => { child.kill("SIGTERM"); };
      const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, TIMEOUT_MS);
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) onAbort();
      child.stdout.setEncoding("utf8");
      child.stderr.resume();
      child.stdout.on("data", chunk => {
        stdoutBytes += Buffer.byteLength(chunk);
        if (stdoutBytes > MAX_STDOUT_BYTES) { tooLarge = true; child.kill("SIGTERM"); return; }
        stdout += chunk;
      });
      child.once("error", error => {
        console.error(`[codex-runner] spawn_error code=${String(error?.code || "unknown")}`);
        finish(Object.assign(new Error("spawn_failed"), { status: 503 }));
      });
      child.once("close", code => {
        if (signal.aborted) return finish(Object.assign(new Error("cancelled"), { status: 499 }));
        if (timedOut) return finish(Object.assign(new Error("timeout"), { status: 504 }));
        if (tooLarge) return finish(Object.assign(new Error("output_too_large"), { status: 502 }));
        if (code !== 0) {
          console.error(`[codex-runner] process_failed code=${String(code)}`);
          return finish(Object.assign(new Error("codex_failed"), { status: 502 }));
        }
        finish(null, stdout);
      });
      child.stdin.on("error", () => undefined);
      child.stdin.end(job.prompt);
    });
    return output;
  } finally {
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

const server = createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/healthz") return sendJson(response, 200, { ok: true });
  if (request.method !== "POST" || request.url !== "/v1/execute") return sendJson(response, 404, { error: "not_found" });
  if (!authorized(request)) return sendJson(response, 401, { error: "unauthorized" });
  if (active >= MAX_CONCURRENCY) return sendJson(response, 503, { error: "busy" });
  active += 1;
  const controller = new AbortController();
  response.once("close", () => { if (!response.writableEnded) controller.abort(); });
  try {
    const job = validateJob(await readJson(request));
    const text = await runCodex(job, controller.signal);
    if (!controller.signal.aborted) sendJson(response, 200, { text });
  } catch (error) {
    if (!controller.signal.aborted) sendJson(response, Number(error?.status) || 500, { error: String(error?.message || "runner_error") });
  } finally {
    active -= 1;
  }
});

server.listen(PORT, HOST, () => console.info(`[codex-runner] listening host=${HOST} port=${PORT}`));
server.on("error", error => { console.error(`[codex-runner] server_error code=${String(error?.code || "unknown")}`); process.exitCode = 1; });
