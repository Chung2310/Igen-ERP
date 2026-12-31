import { meetingAudioBackup, type AudioPart } from "./meetingAudioBackup";

const base = "/api/v1/chatbot/assistant/meetings";
type Reference = { id: string; scope: string };
export function pendingMeeting(account: string): Reference | undefined {
  try {
    const value = JSON.parse(localStorage.getItem("igen:meeting:" + account) || "null");
    if (typeof value?.id === "string" && /^[a-f0-9-]{36}$/i.test(value.id) && typeof value.scope === "string") return value;
  } catch { /* Storage can be disabled. */ }
}
class MissingMeeting extends Error {}
export class MeetingRateLimit extends Error {
  readonly until: number;
  constructor(value: string | null) {
    super("Máy chủ đang giới hạn đồng bộ. Hệ thống sẽ tự thử lại.");
    const now = Date.now();
    const until = !value ? NaN : /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
    this.until = Number.isFinite(until) && until > now ? until : now + 30_000;
  }
}
export type LiveMeeting = Reference & { title: string; notes: string; seconds: number; bytes: number; paused: boolean; pendingUploads?: number };
export type MeetingResult = {
  id: string; status: "recording" | "processing" | "queued" | "completed" | "failed";
  title: string; notes: string; transcript?: string; summary?: string; error?: string;
  createdAt: string; segments: string[]; bytes?: number; expires: string;
};
type Command = "pause" | "finish" | "cancel" | "edit";
type Message =
  | { kind: "hello" }
  | { kind: "live"; state: LiveMeeting }
  | { kind: "command"; id: string; command: Command; edit?: Partial<Pick<LiveMeeting, "notes" | "title">> }
  | { kind: "closed"; ref: Reference; cancelled: boolean };

function headers() {
  return { Authorization: "Bearer " + localStorage.getItem("accessToken") };
}
async function api<T>(suffix: string, body?: object, keepalive = false): Promise<T> {
  const form = body instanceof FormData;
  const response = await fetch(base + suffix, {
    method: body ? "POST" : "GET", headers: { ...headers(), ...(form ? {} : { "Content-Type": "application/json" }) },
    body: form ? body : JSON.stringify(body), keepalive, signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 404) throw new MissingMeeting("Không còn bản ghi cuộc họp này.");
  if (response.status === 429) throw new MeetingRateLimit(response.headers.get("Retry-After"));
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.message || "Không lưu được bản ghi cuộc họp.");
  return result.data;
}

export type MeetingHistoryItem = Pick<MeetingResult, "id" | "title" | "createdAt" | "status"> & { bytes: number };
export const listRecordedMeetings = () => api<MeetingHistoryItem[]>("");
export const getRecordedMeeting = (id: string) => api<MeetingResult>("/" + encodeURIComponent(id));

export async function meetingAudio(id: string, segment: string) {
  const response = await fetch(base + "/" + encodeURIComponent(id) + "/audio/" + encodeURIComponent(segment), { headers: headers() });
  if (!response.ok) throw new Error("Không tải được bản ghi cuộc họp.");
  return response.blob();
}

function sendPart(part: AudioPart, keepalive: boolean, recovery = false) {
  const body = new FormData();
  body.append("segment", part.segment);
  body.append("seq", String(part.seq));
  body.append("audio", part.blob, "audio");
  return api<{ saved: boolean; added: boolean }>("/" + part.id + "/chunks" + (recovery ? "?recover=1" : ""), body, keepalive);
}

type Events = {
  take: (state: LiveMeeting) => Promise<void>;
  remote: (state: LiveMeeting) => void;
  command: (command: Command, edit?: Partial<Pick<LiveMeeting, "notes" | "title">>) => void;
  waiting: (scope: string, id: string) => void;
  progress?: (result: MeetingResult) => void;
  result: (scope: string, result: MeetingResult) => void;
  cancel: () => void;
  warning: (message: string) => void;
  pendingUploads: (count: number) => void;
};

// Only a live tab that heard the recorder can inherit the microphone. A saved
// reference alone lets a reopened browser fetch the result, never start capture.
export class MeetingRelay {
  private readonly key: string;
  private readonly account: string;
  private readonly channel?: BroadcastChannel;
  private readonly events: Events;
  private held?: () => void;
  private waitingFor = "";
  private polling = "";
  private watchers = new Map<string, { timer: number }>();
  private closed = false;
  private lastBeat = 0;
  private segment = "";
  private sequence = 0;
  private buffer = new Blob();
  private bufferedSince = 0;
  private backupUnavailable = false;
  private finishing = false;
  private nextRetry = 0;
  private limitedUntil = 0;
  private nextUpload = 0;
  private retryDelay = 2000;
  private syncing = false;
  private sending = new Set<Promise<void>>();
  private unconfirmed = new Set<string>();
  private failed = new Map<string, { part: AudioPart; saved: Promise<void> }>();
  state?: LiveMeeting;
  get leader() { return Boolean(this.held); }

  constructor(account: string, events: Events) {
    this.events = events;
    this.account = account;
    this.key = "igen:meeting:" + account;
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(this.key);
      this.channel.onmessage = event => this.receive(event.data);
      this.send({ kind: "hello" });
    }
    const ref = this.read();
    if (ref) this.watch(ref);
    for (const id of this.backgroundIds()) {
      if (id !== ref?.id) this.watch({ id, scope: "" }, true);
    }
    window.addEventListener("pagehide", this.leave);
    window.addEventListener("pageshow", this.show);
    window.addEventListener("online", this.online);
  }

  private read(): Reference | undefined {
    return pendingMeeting(this.account);
  }
  private send(message: Message) {
    if (!this.closed) this.channel?.postMessage(message);
  }
  private receive(message: Message) {
    if (message.kind === "hello" && this.leader && this.state) this.send({ kind: "live", state: this.state });
    if (message.kind === "command" && this.leader && message.id === this.state?.id) this.events.command(message.command, message.edit);
    if (message.kind === "closed" && this.state?.id === message.ref.id) {
      this.state = undefined;
      if (message.cancelled) this.events.cancel();
      else this.watch(message.ref);
    }
    if (message.kind !== "live" || this.leader || this.read()?.id !== message.state.id) return;
    this.stopWatching();
    this.state = message.state;
    this.events.remote(this.state);
    if (!navigator.locks || this.waitingFor === this.state.id) return;
    const id = this.waitingFor = this.state.id;
    void navigator.locks.request(this.key, async () => {
      this.waitingFor = "";
      if (this.closed || this.state?.id !== id || this.read()?.id !== id) return;
      await this.hold(async () => {
        const state = this.state!;
        // Another tab can finish normally just before the lock passes to us.
        const row = await this.update("heartbeat").catch(error => {
          if (navigator.onLine !== false) throw error;
          return { status: "recording" };
        });
        if (this.closed || this.state?.id !== id) { this.release(); return; }
        if (row.status !== "recording") { this.watch(state); this.release(); return; }
        // No other tab holds the recorder lock. Snapshot the previous tab's
        // pending parts before the new recorder starts writing its own segment.
        void this.restoreQueue(id);
        if (!this.closed) await this.events.take(state);
      });
    });
  }

  private async hold(run: () => Promise<void>) {
    const released = new Promise<void>(resolve => { this.held = resolve; });
    try { await run(); await released; }
    catch (error) {
      const ref = this.state;
      this.release();
      if (!this.closed) {
        if (ref) this.watch(ref);
        this.events.warning(error instanceof Error ? error.message : "Không thể tiếp tục ghi âm.");
      }
    }
  }
  private release() {
    this.unconfirmed.clear();
    this.finishing = false;
    this.syncing = false;
    this.nextRetry = 0;
    this.nextUpload = 0;
    this.retryDelay = 2000;
    this.held?.();
    this.held = undefined;
    this.state = undefined;
  }

  start(scope: string) {
    const start = () => this.hold(async () => {
      const { id } = await api<{ id: string }>("", {});
      if (this.closed) return;
      this.stopWatching();
      this.state = { id, scope, title: "", notes: "", seconds: 0, bytes: 0, paused: false };
      localStorage.setItem(this.key, JSON.stringify({ id, scope }));
      await this.events.take(this.state);
    });
    if (!navigator.locks) { void start(); return; }
    void navigator.locks.request(this.key, { ifAvailable: true }, lock => {
      if (lock) return start();
      this.send({ kind: "hello" });
      this.events.warning("Một tab ERP khác đang ghi âm.");
    });
  }

  beginSegment(extension: string) {
    this.flush();
    this.segment = Date.now() + "." + extension;
    this.sequence = 0;
    this.lastBeat = Date.now();
    if (this.state) this.send({ kind: "live", state: this.state });
  }
  broadcast(values: Partial<LiveMeeting>) {
    if (!this.leader || !this.state) return;
    Object.assign(this.state, values);
    this.send({ kind: "live", state: this.state });
    // MediaRecorder also calls this from dataavailable when background timers
    // are throttled. Switching tabs never pauses recording or retries.
    if (Date.now() - this.lastBeat >= 20_000) void this.sync();
    else this.retryChunks();
  }
  private online = () => {
    if (this.leader && this.state) void this.sync();
  };
  private async sync() {
    if (!this.state || this.finishing || this.syncing || navigator.onLine === false || this.limitedUntil > Date.now()) return;
    const state = this.state;
    this.syncing = true;
    this.lastBeat = Date.now();
    try {
      let result = await this.update("heartbeat");
      if (this.state !== state || this.finishing) return;
      if (result.status !== "recording") {
        // The server may have timed out while this tab kept recording offline.
        result = await this.update("resume");
        if (this.state !== state || this.finishing) return;
        if (result.status !== "recording") return;
      }
      this.nextRetry = 0;
      this.retryChunks();
    } catch (error) {
      this.noteLimit(error);
    } finally {
      if (this.state === state) this.syncing = false;
    }
  }
  private noteLimit(error: unknown) {
    if (error instanceof MeetingRateLimit) this.limitedUntil = Math.max(this.limitedUntil, error.until);
  }
  private markPending(key: string, pending: boolean) {
    if (!this.state || this.closed) return;
    if (pending) this.unconfirmed.add(key);
    else this.unconfirmed.delete(key);
    this.publishPending();
  }
  private publishPending() {
    if (!this.state || this.closed) return;
    const count = this.unconfirmed.size;
    if ((this.state.pendingUploads ?? 0) === count) return;
    this.state.pendingUploads = count;
    this.events.pendingUploads(count);
    this.send({ kind: "live", state: this.state });
  }
  command(command: Command, edit?: Partial<Pick<LiveMeeting, "notes" | "title">>) {
    if (this.state) this.send({ kind: "command", id: this.state.id, command, edit });
  }
  private update(action: string, state = this.state!) {
    const { id, title, notes } = state;
    return api<MeetingResult>("/" + id, { action, signalAt: Date.now(), title: title.slice(0, 300), notes: notes.slice(0, 10000) }, action === "leave");
  }
  audio(blob: Blob) {
    if (!this.leader || !this.state) return;
    if (!this.buffer.size) this.bufferedSince = Date.now();
    const data = new Blob([this.buffer, blob]);
    let offset = 0;
    while (offset + 48_000 <= data.size) {
      this.upload(this.sequence++, data.slice(offset, offset + 48_000));
      offset += 48_000;
    }
    this.buffer = data.slice(offset);
    if (!this.buffer.size) return;
    if (!this.sequence || Date.now() - this.bufferedSince >= 7000) this.flush();
    else void this.backup({ account: this.account, id: this.state.id, segment: this.segment, seq: this.sequence, blob: this.buffer });
  }
  private async backup(part: AudioPart) {
    try {
      await meetingAudioBackup.put(part);
      this.backupUnavailable = false;
    } catch {
      if (!this.backupUnavailable && !this.closed) this.events.warning("Không lưu được bản sao trên máy. Hãy giữ tab mở đến khi tải xong.");
      this.backupUnavailable = true;
    }
  }
  private flush() {
    if (!this.buffer.size || !this.state) return;
    this.upload(this.sequence++, this.buffer);
    this.buffer = new Blob();
  }
  private upload(seq: number, blob: Blob, segment = this.segment) {
    const id = this.state!.id;
    const part = { account: this.account, id, segment, seq, blob };
    // Start the durable write and the keepalive request together. Waiting for
    // IndexedDB first would prevent pagehide from sending the final buffer.
    const saved = this.backup(part);
    if (navigator.onLine === false || this.sending.size >= 3 || Math.max(this.limitedUntil, this.nextRetry) > Date.now()) {
      const key = segment + ":" + seq;
      this.failed.set(key, { part, saved });
      this.markPending(key, true);
      return;
    }
    this.sendAudio(part, saved);
  }
  private sendAudio(part: AudioPart, saved: Promise<void>) {
    const { id, segment, seq } = part;
    const uploads = this.sending;
    const key = segment + ":" + seq;
    const task = sendPart(part, this.sending.size === 0).then(async result => {
      if (!result.saved) throw new Error("Chưa lưu được âm thanh.");
      // A retry leaves the queue before the server acknowledges it. Count
      // the segment until its own acknowledgement, even with concurrent sends.
      if (this.state?.id === id) {
        this.markPending(key, false);
        if (!this.unconfirmed.size) this.retryDelay = 2000;
      }
      await saved;
      await meetingAudioBackup.put({ ...part, synced: true }).catch(() => {});
    }).catch((error) => {
      if (this.state?.id !== id) return saved;
      this.noteLimit(error);
      this.failed.set(key, { part, saved });
      this.nextRetry = Date.now() + this.retryDelay;
      this.retryDelay = Math.min(20_000, this.retryDelay * 2);
      this.markPending(key, true);
    }).finally(() => {
      uploads.delete(task);
      if (this.state?.id === id && !this.finishing) this.retryChunks();
    });
    uploads.add(task);
  }
  private async restoreQueue(id: string) {
    try {
      const parts = await meetingAudioBackup.parts(this.account, id);
      if (this.closed || this.finishing || this.state?.id !== id || !this.leader) return;
      for (const part of parts) {
        if (part.synced || part.segment === this.segment) continue;
        const key = part.segment + ":" + part.seq;
        this.failed.set(key, { part, saved: Promise.resolve() });
        this.unconfirmed.add(key);
      }
      this.publishPending();
      this.retryChunks();
    } catch {
      if (!this.closed && this.state?.id === id) this.events.warning("Chưa đọc được bản lưu trên máy. Hệ thống sẽ kiểm tra lại khi kết thúc.");
    }
  }
  private async recover(id: string, sealed = true) {
    const pending = await meetingAudioBackup.parts(this.account, id).catch(() => {
      if (this.polling === id) this.events.warning("Chưa đọc được bản lưu trên máy. Đang sử dụng bản trên máy chủ.");
      return [];
    });
    let added = false;
    for (const part of pending) {
      if (this.closed) break;
      if (part.synced) continue;
      await this.waitForUpload();
      if (this.closed) break;
      const result = await sendPart(part, false, sealed);
      if (!result.saved) throw new Error("Chưa lưu được âm thanh.");
      if (result.added) added = true;
      await meetingAudioBackup.put({ ...part, synced: true }).catch(() => {});
    }
    return added;
  }
  private async waitForUpload() {
    const delay = this.nextUpload - Date.now();
    if (delay > 0) await new Promise(resolve => window.setTimeout(resolve, delay));
    this.nextUpload = Date.now() + 500;
  }
  private retryChunks() {
    if (!this.leader || this.closed || navigator.onLine === false || Math.max(this.limitedUntil, this.nextRetry, this.nextUpload) > Date.now()) return;
    for (const [key, { part, saved }] of this.failed) {
      if (this.sending.size >= 3) break;
      this.failed.delete(key);
      this.nextUpload = Date.now() + 500;
      this.sendAudio(part, saved);
      break;
    }
  }
  private leave = () => {
    if (this.leader && this.state) {
      this.flush();
      if (Date.now() >= this.limitedUntil) void this.update("leave").catch(() => {});
    }
  };
  private show = (event: PageTransitionEvent) => {
    if (event.persisted) this.send({ kind: "hello" });
  };
  async finish(cancelled = false) {
    if (!this.state || !this.leader || this.finishing) return;
    this.finishing = true;
    const state = this.state;
    const { id, scope } = state;
    if (cancelled) this.buffer = new Blob();
    if (!cancelled) {
      this.flush();
      const uploads = this.sending;
      const queued = this.failed;
      await Promise.all(uploads);
      if (this.state === state) this.nextRetry = 0;
      while (this.state === state && !this.closed && queued.size && navigator.onLine !== false && !this.nextRetry && Date.now() >= this.limitedUntil) {
        const delay = this.nextUpload - Date.now();
        if (delay > 0) await new Promise(resolve => window.setTimeout(resolve, delay));
        if (this.state !== state) break;
        this.retryChunks();
        await Promise.all(uploads);
      }
      await Promise.all([...queued.values()].map(item => item.saved));
    }
    if (this.closed) return;
    try {
      if (cancelled || Date.now() >= this.limitedUntil) await this.update(cancelled ? "cancel" : "finish", state);
    } catch (error) {
      this.noteLimit(error);
      if (!this.closed && this.state === state) this.events.warning("Không kết nối được máy chủ. Đang kiểm tra bản ghi đã lưu.");
    }
    if (this.closed) return;
    const ref = { id, scope };
    if (this.state !== state) {
      this.watch(ref, true);
      return;
    }
    this.failed.clear();
    this.buffer = new Blob();
    if (cancelled) {
      await Promise.all(this.sending);
      await meetingAudioBackup.clear(this.account, id).catch(() => {});
    }
    if (cancelled && this.read()?.id === id) localStorage.removeItem(this.key);
    this.send({ kind: "closed", ref, cancelled });
    this.release();
    if (!cancelled) this.watch(ref);
  }
  retry(ref: Reference) {
    void api("/" + ref.id, { action: "retry" }).then(() => {
      localStorage.setItem(this.key, JSON.stringify(ref));
      this.watch(ref);
    })
      .catch(() => this.events.warning("Không thể thử lại lúc này."));
  }
  private backgroundIds(): string[] {
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(this.key + ":background") ?? "[]");
      return Array.isArray(ids) ? ids.filter(id => typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id)) : [];
    } catch { return []; }
  }

  background(id: string) {
    const finalizing = this.finishing && this.state?.id === id;
    if (!finalizing && (this.polling !== id || !this.watchers.has(id))) return false;
    // Keep the existing poll and recovery work, but release the foreground slot.
    localStorage.setItem(this.key + ":background", JSON.stringify([...new Set([...this.backgroundIds(), id])]));
    if (this.read()?.id === id) localStorage.removeItem(this.key);
    if (finalizing) {
      // finish() owns the old queues. Its watcher recovers unsynced parts by id.
      this.send({ kind: "closed", ref: { id, scope: this.state!.scope }, cancelled: false });
      this.sending = new Set();
      this.failed = new Map();
      this.release();
    }
    this.polling = "";
    return true;
  }

  private stopWatching(id = this.polling) {
    const watch = this.watchers.get(id);
    if (watch) window.clearTimeout(watch.timer);
    this.watchers.delete(id);
    if (this.polling === id) this.polling = "";
  }

  private watch(ref: Reference, background = false) {
    if (!background) this.stopWatching();
    this.stopWatching(ref.id);
    const watch = { timer: 0 };
    this.watchers.set(ref.id, watch);
    const current = () => !this.closed && this.watchers.get(ref.id) === watch;
    const foreground = () => this.polling === ref.id;
    const finishWatch = () => {
      this.stopWatching(ref.id);
      if (this.read()?.id === ref.id) localStorage.removeItem(this.key);
      const ids = this.backgroundIds();
      if (ids.includes(ref.id)) localStorage.setItem(this.key + ":background", JSON.stringify(ids.filter(id => id !== ref.id)));
    };
    if (!background) {
      this.polling = ref.id;
      this.events.waiting(ref.scope, ref.id);
    }
    let checkedBackup = false;
    let retrying = false;
    const poll = async () => {
      if (!current()) return;
      if (Date.now() < this.limitedUntil) {
        watch.timer = window.setTimeout(poll, this.limitedUntil - Date.now());
        return;
      }
      try {
        const result = await api<MeetingResult>("/" + ref.id);
        if (!current()) return;
        if (retrying && foreground()) {
          this.events.warning("");
          retrying = false;
        }
        if (foreground() && (result.status === "processing" || result.status === "queued")) this.events.progress?.(result);
        if (!checkedBackup && result.status === "recording" && navigator.locks) {
          await navigator.locks.request(this.key, { ifAvailable: true }, async lock => {
            if (!lock || !current()) return;
            // The browser was reopened before the server's idle deadline.
            // Restore pending audio without reopening the microphone.
            await this.recover(ref.id, false);
            if (!current()) return;
            await api("/" + ref.id, { action: "leave", signalAt: Date.now(), title: result.title, notes: result.notes });
            // A busy recorder lock or a rejected upload must leave recovery pending.
            checkedBackup = true;
          });
        }
        if (result.status === "completed" || result.status === "failed") {
          // Recover missing parts even if the worker finished while offline.
          if (await this.recover(ref.id)) {
            if (!current()) return;
            watch.timer = window.setTimeout(poll, 2000);
            return;
          }
          if (!current()) return;
          if (result.status === "completed" && result.bytes) {
            const parts: AudioPart[] = await meetingAudioBackup.parts(this.account, ref.id).catch(() => []);
            if (parts.length && parts.every(part => part.synced && result.segments.includes(part.segment))
              && parts.reduce((sum, part) => sum + part.blob.size, 0) === result.bytes) {
              await meetingAudioBackup.clear(this.account, ref.id).catch(() => {});
            }
          }
          if (!current()) return;
          const visible = foreground();
          finishWatch();
          if (visible) this.events.result(ref.scope, result);
          return;
        }
      } catch (error) {
        if (!current()) return;
        if (error instanceof MissingMeeting) {
          const visible = foreground();
          finishWatch();
          if (!visible) return;
          this.events.cancel();
          this.events.warning("Không tìm thấy bản ghi trên máy chủ. Mở Lịch sử để kiểm tra biên bản đã lưu.");
          return;
        }
        this.noteLimit(error);
        retrying = true;
        if (foreground()) this.events.warning(error instanceof MeetingRateLimit
          ? "Máy chủ đang giới hạn yêu cầu. Hệ thống sẽ tự thử lại."
          : "Chưa tải được kết quả cuộc họp. Đang thử lại.");
      }
      if (current()) watch.timer = window.setTimeout(poll, foreground() ? 4000 : 15000);
    };
    void poll();
  }
  dispose() {
    this.leave();
    this.closed = true;
    for (const id of this.watchers.keys()) this.stopWatching(id);
    this.release();
    this.channel?.close();
    window.removeEventListener("pagehide", this.leave);
    window.removeEventListener("pageshow", this.show);
    window.removeEventListener("online", this.online);
  }
}
