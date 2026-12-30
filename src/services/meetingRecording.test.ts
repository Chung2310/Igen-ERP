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
  remote: vi.fn(), command: vi.fn(), waiting: vi.fn(), result: vi.fn(), cancel: vi.fn(), warning: vi.fn(),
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
    lock = lock.then(() => run({}));
    return lock;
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

it("keeps the local audio when the server cannot find the session", async () => {
  localStorage.setItem("igen:meeting:" + account, JSON.stringify({ id, scope }));
  const clear = vi.spyOn(meetingAudioBackup, "clear").mockResolvedValue(undefined);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
  const { callbacks } = open();
  await vi.waitFor(() => expect(callbacks.warning).toHaveBeenCalledWith(expect.stringContaining("Lịch sử")));
  expect(clear).not.toHaveBeenCalled();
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
