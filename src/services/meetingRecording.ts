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
export type LiveMeeting = Reference & { title: string; notes: string; seconds: number; bytes: number; paused: boolean };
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
  waiting: (scope: string) => void;
  result: (scope: string, result: MeetingResult) => void;
  cancel: () => void;
  warning: (message: string) => void;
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
  private pollTimer = 0;
  private closed = false;
  private lastBeat = 0;
  private segment = "";
  private sequence = 0;
  private buffer = new Blob();
  private bufferedSince = 0;
  private backupUnavailable = false;
  private sending = new Set<Promise<void>>();
  private failed = new Map<string, { segment: string; seq: number; blob: Blob }>();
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
    window.addEventListener("pagehide", this.leave);
    window.addEventListener("pageshow", this.show);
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
          this.events.warning("Đang ghi trên máy. Âm thanh sẽ được gửi khi có mạng.");
          return { status: "recording" };
        });
        if (this.closed || this.state?.id !== id) { this.release(); return; }
        if (row.status !== "recording") { this.watch(state); this.release(); return; }
        // No other tab holds the recorder lock. Snapshot the previous tab's
        // pending parts before the new recorder starts writing its own segment.
        void this.recover(id, false).catch(() => { /* Recheck once the recording is sealed. */ });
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
    if (Date.now() - this.lastBeat >= 20_000) {
      this.lastBeat = Date.now();
      this.retryChunks();
      void this.update("heartbeat").then(result => {
        if (result.status !== "recording" && result.id === this.state?.id) this.events.command("finish");
      }).catch(() => this.events.warning("Mất kết nối máy chủ. Hãy giữ tab ghi âm mở."));
    }
  }
  command(command: Command, edit?: Partial<Pick<LiveMeeting, "notes" | "title">>) {
    if (this.state) this.send({ kind: "command", id: this.state.id, command, edit });
  }
  private update(action: string) {
    const { id, title, notes } = this.state!;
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
    if (!this.sequence || Date.now() - this.bufferedSince >= 2500) this.flush();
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
    const key = segment + ":" + seq;
    const part = { account: this.account, id, segment, seq, blob };
    // Start the durable write and the keepalive request together. Waiting for
    // IndexedDB first would prevent pagehide from sending the final buffer.
    const saved = this.backup(part);
    const task = sendPart(part, this.sending.size === 0).then(async result => {
      if (!result.saved) throw new Error("Chưa lưu được âm thanh.");
      await saved;
      await meetingAudioBackup.put({ ...part, synced: true }).catch(() => {});
      this.failed.delete(key);
      if (!this.failed.size && !this.backupUnavailable && this.state?.id === id) this.events.warning("");
    }).catch(() => {
      if (this.state?.id !== id) return;
      this.failed.set(key, { segment, seq, blob });
      this.events.warning("Chưa đồng bộ hết âm thanh. Hãy giữ tab ghi âm mở để thử lại.");
    }).finally(() => this.sending.delete(task));
    this.sending.add(task);
  }
  private async recover(id: string, sealed = true) {
    const pending = await meetingAudioBackup.parts(this.account, id).catch(() => {
      this.events.warning("Chưa đọc được bản lưu trên máy. Đang sử dụng bản trên máy chủ.");
      return [];
    });
    let added = false;
    for (const part of pending) {
      if (this.closed) break;
      if (part.synced) continue;
      const result = await sendPart(part, false, sealed);
      if (!result.saved) throw new Error("Chưa lưu được âm thanh.");
      if (result.added) added = true;
      await meetingAudioBackup.put({ ...part, synced: true }).catch(() => {});
    }
    return added;
  }
  private retryChunks() {
    for (const [key, { segment, seq, blob }] of this.failed) {
      this.failed.delete(key);
      this.upload(seq, blob, segment);
    }
  }
  private leave = () => {
    if (this.leader && this.state) {
      this.flush();
      void this.update("leave").catch(() => {});
    }
  };
  private show = (event: PageTransitionEvent) => {
    if (event.persisted) this.send({ kind: "hello" });
  };
  async finish(cancelled = false) {
    if (!this.state || !this.leader) return;
    const { id, scope } = this.state;
    if (cancelled) this.buffer = new Blob();
    if (!cancelled) {
      this.flush();
      await Promise.all(this.sending);
      this.retryChunks();
      await Promise.all(this.sending);
    }
    try {
      await this.update(cancelled ? "cancel" : "finish");
    } catch {
      if (!this.closed) this.events.warning("Không kết nối được máy chủ. Đang kiểm tra bản ghi đã lưu.");
    }
    if (this.closed) return;
    const ref = { id, scope };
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
  private stopWatching() {
    window.clearTimeout(this.pollTimer);
    this.polling = "";
  }
  private watch(ref: Reference) {
    this.stopWatching();
    this.polling = ref.id;
    this.events.waiting(ref.scope);
    let checkedBackup = false;
    const poll = async () => {
      try {
        const result = await api<MeetingResult>("/" + ref.id);
        if (this.closed || this.polling !== ref.id) return;
        if (!checkedBackup && result.status === "recording" && navigator.locks) {
          checkedBackup = true;
          await navigator.locks.request(this.key, { ifAvailable: true }, async lock => {
            if (!lock || this.closed || this.polling !== ref.id) return;
            // The browser was reopened before the server's idle deadline.
            // Restore pending audio without reopening the microphone.
            await this.recover(ref.id, false);
            await api("/" + ref.id, { action: "leave", signalAt: Date.now(), title: result.title, notes: result.notes });
          });
        }
        if (result.status === "completed" || result.status === "failed") {
          // Recover missing parts even if the worker finished while offline.
          if (await this.recover(ref.id)) {
            this.pollTimer = window.setTimeout(poll, 2000);
            return;
          }
          if (this.closed || this.polling !== ref.id) return;
          if (result.status === "completed" && result.bytes) {
            const parts: AudioPart[] = await meetingAudioBackup.parts(this.account, ref.id).catch(() => []);
            if (parts.length && parts.every(part => part.synced && result.segments.includes(part.segment))
              && parts.reduce((sum, part) => sum + part.blob.size, 0) === result.bytes) {
              await meetingAudioBackup.clear(this.account, ref.id).catch(() => {});
            }
          }
          if (this.closed || this.polling !== ref.id) return;
          this.stopWatching();
          this.events.result(ref.scope, result);
          if (this.read()?.id === ref.id) localStorage.removeItem(this.key);
          return;
        }
      } catch (error) {
        if (this.closed || this.polling !== ref.id) return;
        if (error instanceof MissingMeeting) {
          this.stopWatching();
          if (this.read()?.id === ref.id) localStorage.removeItem(this.key);
          this.events.cancel();
          this.events.warning("Không tìm thấy bản ghi trên máy chủ. Mở Lịch sử để kiểm tra bản lưu trên máy.");
          return;
        }
        this.events.warning("Chưa tải được kết quả cuộc họp. Đang thử lại.");
      }
      if (!this.closed && this.polling === ref.id) this.pollTimer = window.setTimeout(poll, 4000);
    };
    void poll();
  }
  dispose() {
    this.leave();
    this.closed = true;
    this.stopWatching();
    this.release();
    this.channel?.close();
    window.removeEventListener("pagehide", this.leave);
    window.removeEventListener("pageshow", this.show);
  }
}
