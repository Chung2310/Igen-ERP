// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MeetingRelay, type LiveMeeting } from "./meetingRecording";
import { meetingAudioBackup } from "./meetingAudioBackup";

const id = "fe23b51a-e71b-4fc6-aac0-70d2d5fc2210";
const scope = "QA:user:branch";
const account = "QA:user";
const tabs: MeetingRelay[] = [];
let status: string;
const calls: string[] = [];
const events = () => ({
  take: vi.fn(async (_state: LiveMeeting) => {}),
  remote: vi.fn(), command: vi.fn(), waiting: vi.fn(), result: vi.fn(), cancel: vi.fn(), warning: vi.fn(), pendingUploads: vi.fn(),
});
function open() {
  const callbacks = events();
  const relay = new MeetingRelay(account, callbacks);
  tabs.push(relay);
  return { callbacks, relay };
}

beforeEach(() => {
  status = "recording";
  calls.length = 0;
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  let lock = Promise.resolve();
  vi.stubGlobal("navigator", { locks: { request: (_key: string, option: unknown, callback?: () => Promise<void>) => {
    const run = (callback ?? option) as (lock: object) => Promise<void>;
    const request = lock.then(() => run({}));
    // A rejected callback releases the lock for the next request.
    lock = request.catch(() => {});
    return request;
  } } });
  const channels = new Set<TestChannel>();
  class TestChannel {
    onmessage?: (event: { data: unknown }) => void;
    constructor() { channels.add(this); }
    postMessage(data: unknown) {
      for (const target of channels) if (target !== this) queueMicrotask(() => target.onmessage?.({ data: structuredClone(data) }));
    }
    close() { channels.delete(this); }
  }
  vi.stubGlobal("BroadcastChannel", TestChannel);
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const action = typeof init.body === "string" ? JSON.parse(init.body).action : "";
    if (action) calls.push(action);
    if (action === "finish") status = "completed";
    return Response.json({ success: true, data: { id, status } });
  }));
});
afterEach(() => {
  tabs.splice(0).forEach(tab => tab.dispose());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ["failed", 5, false],
  ["completed", 3, false],
  ["completed", 5, true],
] as const)("retains audio until a verified result (%s, %i bytes)", async (resultStatus, bytes, remove) => {
  const segment = "1798604770221.webm";
  const part = { account, id, segment, seq: 0, blob: new Blob(["audio"]), synced: true };
  vi.spyOn(meetingAudioBackup, "parts").mockResolvedValue([part]);
  const clear = vi.spyOn(meetingAudioBackup, "clear").mockResolvedValue(undefined);
  localStorage.setItem("igen:meeting:" + account, JSON.stringify({ id, scope }));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true, data: { id, status: resultStatus, bytes, segments: [segment] } })));
  const { callbacks } = open();
  await vi.waitFor(() => expect(callbacks.result).toHaveBeenCalledOnce());
  expect(clear).toHaveBeenCalledTimes(remove ? 1 : 0);
  expect(fetch).toHaveBeenCalledOnce();
});

it("resumes a pending upload after Retry-After before closing the recovered session", async () => {
  vi.useFakeTimers();
  try {
    const part = { account, id, segment: "1798604770221.webm", seq: 0, blob: new Blob(["audio"]) };
    vi.spyOn(meetingAudioBackup, "parts").mockResolvedValue([part]);
    const saved = vi.spyOn(meetingAudioBackup, "put").mockResolvedValue([]);
    localStorage.setItem("igen:meeting:" + account, JSON.stringify({ id, scope }));
    const response = (data: object) => Response.json({ success: true, data });
    const network = vi.fn()
      .mockResolvedValueOnce(response({ id, status }))
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "10" } }))
      .mockResolvedValueOnce(response({ id, status }))
      .mockResolvedValueOnce(response({ saved: true, added: true }))
      .mockResolvedValueOnce(response({ id, status }));
    vi.stubGlobal("fetch", network);
    const { callbacks } = open();
    await vi.advanceTimersByTimeAsync(9999);
    expect(network).toHaveBeenCalledTimes(2);
    expect(saved).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(saved).toHaveBeenCalledWith({ ...part, synced: true });
    expect(JSON.parse(network.mock.calls[4][1].body).action).toBe("leave");
    expect(callbacks.take).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it("releases the recorder while the previous finish request is in flight", async () => {
  const next = "fe23b51a-e71b-4fc6-aac0-70d2d5fc2211";
  let complete!: (response: Response) => void;
  const finishing = new Promise<Response>(resolve => { complete = resolve; });
  let started = false;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith(id) && init.method === "POST") return finishing;
    if (url.endsWith(id)) return Response.json({ success: true, data: { id, status: "completed" } });
    const current = started ? next : id;
    started = true;
    return Response.json({ success: true, data: { id: current } });
  }));
  const { relay, callbacks } = open();
  relay.start(scope);
  await vi.waitFor(() => expect(callbacks.take).toHaveBeenCalledOnce());
  const done = relay.finish();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(relay.background(id)).toBe(true);
  relay.start(scope);
  await vi.waitFor(() => expect(relay.state?.id).toBe(next));
  complete(Response.json({ success: true, data: { id, status: "queued" } }));
  await done;
  expect(relay.state?.id).toBe(next);
  expect(relay.leader).toBe(true);
  expect(callbacks.waiting).not.toHaveBeenCalled();
  expect(callbacks.result).not.toHaveBeenCalled();
});

it("restores pending background uploads after reload without blocking a new meeting", async () => {
  const key = "igen:meeting:" + account;
  localStorage.setItem(key, JSON.stringify({ id, scope }));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true, data: { id, status: "processing" } })));
  const first = open();
  expect(first.relay.background(id)).toBe(true);
  first.relay.dispose();
  expect(localStorage.getItem(key)).toBeNull();
  const part = { account, id, segment: "1798604770221.webm", seq: 0, blob: new Blob(["audio"]) };
  vi.spyOn(meetingAudioBackup, "parts").mockResolvedValue([part]);
  const saved = vi.spyOn(meetingAudioBackup, "put").mockResolvedValue([]);
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ success: true, data: { id, status: "failed" } }))
    .mockResolvedValueOnce(Response.json({ success: true, data: { saved: true, added: true } })));
  const second = open();
  await vi.waitFor(() => expect(saved).toHaveBeenCalledWith({ ...part, synced: true }));
  expect(second.callbacks.waiting).not.toHaveBeenCalled();
  expect(second.callbacks.result).not.toHaveBeenCalled();
});

it("keeps the local audio when the server cannot find the session", async () => {
  localStorage.setItem("igen:meeting:" + account, JSON.stringify({ id, scope }));
  const clear = vi.spyOn(meetingAudioBackup, "clear").mockResolvedValue(undefined);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
  const { callbacks } = open();
  await vi.waitFor(() => expect(callbacks.warning).toHaveBeenCalledWith(expect.stringContaining("Lịch sử")));
  expect(clear).not.toHaveBeenCalled();
});

it("syncs background audio on reconnect without stopping the microphone after an idle timeout", async () => {
  const saved = vi.spyOn(meetingAudioBackup, "put").mockResolvedValue([]);
  const { callbacks, relay } = open();
  relay.start(scope);
  await vi.waitFor(() => expect(callbacks.take).toHaveBeenCalledOnce());
  relay.beginSegment("webm");
  Object.assign(navigator, { onLine: false });
  relay.audio(new Blob(["offline audio"]));
  expect(saved).toHaveBeenCalledWith(expect.objectContaining({ id, seq: 0 }));
  expect(fetch).toHaveBeenCalledOnce();
  let uploads = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (init.body instanceof FormData) {
      uploads++;
      return Response.json({ success: true, data: { saved: true } });
    }
    const { action } = JSON.parse(String(init.body));
    calls.push(action);
    return Response.json({ success: true, data: { id, status: action === "heartbeat" ? "completed" : "recording" } });
  }));
  Object.assign(navigator, { onLine: true });
  window.dispatchEvent(new Event("online"));
  await vi.waitFor(() => expect(uploads).toBe(1));
  expect(calls).toEqual(["heartbeat", "resume"]);
  expect(callbacks.command).not.toHaveBeenCalled();
  expect(callbacks.take).toHaveBeenCalledOnce();
  expect(saved).toHaveBeenCalledWith(expect.objectContaining({ seq: 0, synced: true }));
  expect(callbacks.pendingUploads).toHaveBeenLastCalledWith(0);
});

it("honors Retry-After even if the browser reports online and more audio arrives", async () => {
  const saved = vi.spyOn(meetingAudioBackup, "put").mockResolvedValue([]);
  const { relay, callbacks } = open();
  relay.start(scope);
  await vi.waitFor(() => expect(callbacks.take).toHaveBeenCalledOnce());
  relay.beginSegment("webm");
  const network = vi.fn().mockResolvedValueOnce(new Response("busy", { status: 429, headers: { "Retry-After": "60" } }))
    .mockResolvedValueOnce(Response.json({ success: true, data: { id, status: "recording" } }))
    .mockResolvedValueOnce(Response.json({ success: true, data: { saved: true } }));
  vi.stubGlobal("fetch", network);
  relay.audio(new Blob(["first"]));
  await vi.waitFor(() => expect(callbacks.pendingUploads).toHaveBeenCalledWith(1));
  const start = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(start + 45000);
  window.dispatchEvent(new Event("online"));
  relay.audio(new Blob([new Uint8Array(48000)]));
  relay.broadcast({ seconds: 45 });
  expect(network).toHaveBeenCalledOnce();
  expect(saved).toHaveBeenCalledWith(expect.objectContaining({ seq: 1 }));
  clock.mockReturnValue(start + 61000);
  relay.broadcast({ seconds: 61 });
  await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(3));
  expect(network.mock.calls[2][1].body.get("seq")).toBe("0");
});

it("retries a transient failure on the next recording tick without a tab switch", async () => {
  vi.spyOn(meetingAudioBackup, "put").mockResolvedValue([]);
  const { relay, callbacks } = open();
  relay.start(scope);
  await vi.waitFor(() => expect(callbacks.take).toHaveBeenCalledOnce());
  relay.beginSegment("webm");
  const network = vi.fn().mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json({ success: true, data: { saved: true } }));
  vi.stubGlobal("fetch", network);
  relay.audio(new Blob(["recording"]));
  await vi.waitFor(() => expect(callbacks.pendingUploads).toHaveBeenCalledWith(1));
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3000);
  relay.broadcast({ seconds: 3 });
  await vi.waitFor(() => expect(callbacks.pendingUploads).toHaveBeenLastCalledWith(0));
  expect(network).toHaveBeenCalledTimes(2);
  expect(network.mock.calls.map(call => call[1].body.get("seq"))).toEqual(["0", "0"]);
});

it("updates both tabs on each acknowledgement and clears the counter while still recording", async () => {
  vi.spyOn(meetingAudioBackup, "put").mockResolvedValue([]);
  const a = open(), b = open();
  a.relay.start(scope);
  await vi.waitFor(() => expect(a.callbacks.take).toHaveBeenCalledOnce());
  a.relay.beginSegment("webm");
  Object.assign(navigator, { onLine: false });
  a.relay.audio(new Blob([new Uint8Array(96000)]));
  await vi.waitFor(() => expect(b.relay.state?.pendingUploads).toBe(2));
  const acknowledge: (() => void)[] = [];
  vi.stubGlobal("fetch", vi.fn(() => new Promise(resolve => {
    acknowledge.push(() => resolve(Response.json({ success: true, data: { saved: true } })));
  })));
  Object.assign(navigator, { onLine: true });
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  a.relay.broadcast({ seconds: 1 });
  clock.mockReturnValue(now + 1000);
  a.relay.broadcast({ seconds: 2 });
  expect(acknowledge).toHaveLength(2);
  expect(a.callbacks.pendingUploads).toHaveBeenLastCalledWith(2);
  acknowledge[1]();
  acknowledge[0]();
  await vi.waitFor(() => expect(b.relay.state?.pendingUploads).toBe(0));
  expect(a.callbacks.pendingUploads.mock.calls.flat()).toEqual([1, 2, 1, 0]);
  expect(a.relay.leader).toBe(true);
  expect(a.callbacks.command).not.toHaveBeenCalled();
});

it("hands off one microphone lock, including elapsed time, paused state and notes, then finishes once", async () => {
  const a = open(), b = open(), c = open();
  a.relay.start(scope);
  await vi.waitFor(() => expect(a.callbacks.take).toHaveBeenCalledOnce());
  a.relay.beginSegment("webm");
  a.relay.broadcast({ seconds: 230, bytes: 123456, paused: true, notes: "Hẹn thứ hai" });
  await vi.waitFor(() => expect(b.relay.state?.seconds).toBe(230));
  expect(b.callbacks.take).not.toHaveBeenCalled();
  b.relay.command("pause");
  await vi.waitFor(() => expect(a.callbacks.command).toHaveBeenCalledWith("pause", undefined));
  a.relay.dispose();
  await vi.waitFor(() => expect(b.callbacks.take).toHaveBeenCalledOnce());
  expect(b.callbacks.take.mock.calls[0][0]).toMatchObject({ id, scope, seconds: 230, bytes: 123456, paused: true, notes: "Hẹn thứ hai" });
  expect(c.callbacks.take).not.toHaveBeenCalled();
  await b.relay.finish();
  await vi.waitFor(() => expect(c.callbacks.result).toHaveBeenCalledOnce());
  expect(c.callbacks.take).not.toHaveBeenCalled();
  expect(calls.filter(action => action === "finish")).toHaveLength(1);
});

it("recovers a server result after every tab closed without restarting the microphone", async () => {
  const a = open();
  a.relay.start(scope);
  await vi.waitFor(() => expect(a.relay.state?.id).toBe(id));
  a.relay.beginSegment("webm");
  a.relay.dispose();
  expect(calls).toContain("leave");
  status = "completed";
  const b = open();
  await vi.waitFor(() => expect(b.callbacks.result).toHaveBeenCalledWith(scope, { id, status: "completed" }));
  expect(b.callbacks.take).not.toHaveBeenCalled();
});
