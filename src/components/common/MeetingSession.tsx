import { recordingSizeLabel, meetingAudioLimit, recordingStopReason, recordingStopBytes, recordingWarningBytes } from "../../shared/meeting-audio-limits";
import { createMeetingMinutes } from "../../shared/meeting-minutes";
import { stripMeetingPromotion, unclearMeetingSpeech } from "../../shared/meeting-transcript";
import { formatAssistantTemporalValue } from "../../shared/assistant-date";
import { MeetingRelay, pendingMeeting, type LiveMeeting, type MeetingResult } from "../../services/meetingRecording";
import { meetingAudioBackup } from "../../services/meetingAudioBackup";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Mic, Pause, Play, Square, X } from "lucide-react";
import { cn } from "../../modules/student-management/lib/utils";
import { tabToPath } from "../../seo/seo-config";

export type Meeting = { id: string; title: string; notes: string; transcript: string; summary?: string; fileName: string; createdAt: string; segments?: string[]; expires?: string; failed?: boolean };

export const limit = meetingAudioLimit;
const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";
export const readHistory = (storageKey: string): Meeting[] => {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (!Array.isArray(data)) return [];
    return data.filter((item): item is Meeting => Boolean(item && typeof item.id === "string" && typeof item.title === "string" && typeof item.notes === "string" && typeof item.transcript === "string" && typeof item.fileName === "string" && typeof item.createdAt === "string" && !Number.isNaN(Date.parse(item.createdAt))))
      .map(item => ({ ...item, transcript: stripMeetingPromotion(item.transcript), summary: item.summary && stripMeetingPromotion(item.summary) }));
  } catch { return []; }
};
export const clock = (seconds: number) => [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60].map(value => String(value).padStart(2, "0")).join(":");
function recordingExtension(mimeType: string): string {
  const type = mimeType.toLowerCase();
  if (type.includes("webm")) return "webm";
  if (type.includes("mp4") || type.includes("m4a")) return "m4a";
  if (type.includes("ogg")) return "ogg";
  if (type.includes("mpeg") || type.includes("mp3")) return "mp3";
  if (type.includes("wav")) return "wav";
  throw new Error("Trình duyệt không tạo được định dạng âm thanh được hỗ trợ.");
}
const historyKey = (scope: string) => "igen_erp_meeting_minutes:" + scope;
const resultKey = (scope: string) => historyKey(scope) + ":current";

export function restoredMeeting(scope: string) {
  try {
    const id = localStorage.getItem(resultKey(scope)) || sessionStorage.getItem(resultKey(scope));
    return id ? readHistory(historyKey(scope)).find(entry => entry.id === id) : undefined;
  } catch { return undefined; }
}

type Capture = {
  local?: { account: string; id: string; segment: string };
  device: MediaRecorder;
  started: number;
  elapsed: number;
  timer: number;
  bytes: number;
  segmentStart: number;
  rotating: boolean;
};

export function meetingFromResult(result: MeetingResult): Meeting {
  const segments = [...result.segments].sort();
  return {
    id: result.id, title: result.title || "Cuộc họp " + (formatAssistantTemporalValue(result.createdAt) ?? ""),
    notes: result.notes, transcript: stripMeetingPromotion(result.transcript || ""), summary: result.summary && stripMeetingPromotion(result.summary),
    createdAt: result.createdAt, fileName: "cuoc-hop-" + (segments[0] || result.id),
    segments, expires: result.expires, failed: result.status === "failed",
  };
}

function useSession(account?: string) {
  const relay = useRef<MeetingRelay | null>(null);
  const [remote, setRemote] = useState(false);
  const [scope, setScope] = useState(() => account ? pendingMeeting(account)?.scope || "" : "");
  const [recording, setRecording] = useState<MediaStream | null>(null);
  const [paused, setPaused] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [error, setError] = useState("");
  const [pendingUploads, setPendingUploads] = useState(0);
  const [visibleControls, setVisibleControls] = useState(0);
  const recordingControlsRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    let visible = false;
    let disposed = false;
    const update = (next: boolean) => {
      if (disposed || next === visible) return;
      visible = next;
      setVisibleControls(count => count + (next ? 1 : -1));
    };
    // The assistant keeps inactive views mounted, including the recorder.
    const observer = typeof IntersectionObserver === "undefined" ? null :
      new IntersectionObserver(([entry]) => update(entry.intersectionRatio >= 0.9), { threshold: 0.9 });
    if (observer) observer.observe(node);
    else update(!node.closest("[hidden]"));
    return () => {
      observer?.disconnect();
      update(false);
      disposed = true;
    };
  }, []);
  const [selected, setSelected] = useState<Meeting | null>(null);
  const [processing, setProcessing] = useState<{ id: string; entry?: Meeting } | null>(null);
  const [notice, setNotice] = useState(false);
  const [bytes, setBytes] = useState(0);
  const stopReason = recordingStopReason(bytes);
  const [failedAudio, setFailedAudio] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const draft = useRef({ title: "", notes: "" });
  const capture = useRef<Capture | null>(null);
  const alive = useRef(true);
  const pending = useRef(false);
  const generation = useRef(0);
  const active = Boolean(starting || recording || remote || busy || summarizing || failedAudio);

  function applyState(state: LiveMeeting) {
    generation.current++;
    setSummarizing(false);
    setProcessing(null);
    setPendingUploads(state.pendingUploads ?? 0);
    setScope(state.scope);
    setSeconds(state.seconds);
    setPaused(state.paused);
    setTitle(state.title);
    setNotes(state.notes);
    draft.current = { title: state.title, notes: state.notes };
    setBusy(false);
    setSelected(null);
    setBytes(state.bytes ?? 0);
    setStarting(false);
  }

  useEffect(() => {
    alive.current = true;
    if (account) relay.current = new MeetingRelay(account, {
      pendingUploads: setPendingUploads,
      take: async state => {
        applyState(state);
        setRemote(false);
        await captureAudio(state.scope, state);
      },
      remote: state => { applyState(state); setRemote(true); },
      command: (action, edit) => {
        if (action === "pause") togglePause();
        else if (action === "edit") {
          Object.assign(draft.current, edit);
          setTitle(draft.current.title);
          setNotes(draft.current.notes);
          relay.current?.broadcast(draft.current);
        } else finish(action === "cancel");
      },
      cancel: () => { setProcessing(null); setPendingUploads(0); setRemote(false); setStarting(false); setBusy(false); setNotice(false); setError(""); },
      waiting: (owner, id) => {
        setProcessing({ id });
        setPendingUploads(0);
        setRemote(false);
        setStarting(false);
        setBusy(true);
        setScope(owner);
        setSelected(null);
        setNotice(true);
        setError("");
      },
      progress: result => setProcessing({ id: result.id, entry: meetingFromResult(result) }),
      result: (owner, result) => {
        setProcessing(null);
        setScope(owner);
        setBusy(false);
        setNotice(true);
        setError(result.error || "");
        save(owner, meetingFromResult(result));
      },
      warning: message => { setError(message); if (message) { setStarting(false); setNotice(true); } },
    });
    return () => {
      alive.current = false;
      relay.current?.dispose();
      relay.current = null;
      const current = capture.current;
      capture.current = null;
      if (!current) return;
      clearInterval(current.timer);
      if (current.device.state !== "inactive") current.device.stop();
      current.device.stream.getTracks().forEach(track => track.stop());
    };
  }, [account]);

  useEffect(() => {
    if (active || !notice) return;
    const dismiss = () => {
      setNotice(false);
      setError("");
      setBytes(0);
    };
    const timer = window.setTimeout(dismiss, 6000);
    window.addEventListener("popstate", dismiss);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("popstate", dismiss);
    };
  }, [active, notice, error]);

  useEffect(() => {
    if (recording || remote || !stopReason) return;
    const timer = window.setTimeout(() => setBytes(0), 6000);
    return () => window.clearTimeout(timer);
  }, [recording, remote, stopReason]);

  useEffect(() => {
    if (!active || remote || (relay.current && (recording || busy) && !failedAudio)) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
      const device = capture.current?.device;
      if (device && device.state !== "inactive") device.requestData?.();
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active, remote, recording, busy, failedAudio]);

  function save(owner: string, entry: Meeting, foreground = true) {
    if (foreground) setSelected(entry);
    const key = historyKey(owner);
    try {
      const next = [entry, ...readHistory(key).filter(item => item.id !== entry.id)].slice(0, 30);
      localStorage.setItem(key, JSON.stringify(next));
      if (foreground) localStorage.setItem(resultKey(owner), entry.id);
    } catch { /* Keep the current result in memory when storage is unavailable. */ }
  }

  async function summarize(owner: string, entry: Meeting, job = generation.current) {
    if (job === generation.current) {
      setScope(owner);
      setSummarizing(true);
      setError("");
    }
    try {
      const { assistantAgentService } = await import("../../services/assistantAgentService");
      const summary = await createMeetingMinutes(entry.transcript, entry.notes, assistantAgentService.chat);
      if (alive.current) save(owner, { ...entry, summary }, job === generation.current);
    } catch (cause) {
      if (job !== generation.current) return;
      setError(cause instanceof Error && cause.message === unclearMeetingSpeech
        ? unclearMeetingSpeech : "Chưa tạo được biên bản tự động. Bạn có thể thử lại từ bản chép lời.");
    } finally {
      if (job === generation.current) {
        setSummarizing(false);
        setNotice(true);
      }
    }
  }

  async function transcribe(owner: string, audio: File, meetingTitle = "", meetingNotes = "") {
    const job = ++generation.current;
    setScope(owner);
    setBusy(true);
    setNotice(true);
    setError("");
    setFailedAudio(null);
    setSelected(null);
    try {
      const { assistantService } = await import("../../services/assistantService");
      const result = await assistantService.transcribeStudioAudio(audio, "meeting");
      if (!alive.current) return;
      const transcript = stripMeetingPromotion(result.text);
      if (!transcript.trim()) throw new Error(unclearMeetingSpeech);
      const entry = { id: result.id, title: meetingTitle.trim() || audio.name.replace(/\.[^.]+$/, ""), notes: meetingNotes, transcript, fileName: audio.name, createdAt: result.createdAt };
      save(owner, entry, job === generation.current);
      void summarize(owner, entry, job);
    } catch (cause) {
      if (job !== generation.current) return;
      setFailedAudio(audio);
      setError(cause instanceof Error ? cause.message : "Không thể tạo ghi chép cuộc họp.");
      setNotice(true);
    } finally { if (job === generation.current) setBusy(false); }
  }

  function reset(owner: string) {
    generation.current++;
    setSummarizing(false);
    try {
      localStorage.removeItem(resultKey(owner));
      sessionStorage.removeItem(resultKey(owner));
    } catch { /* Optional storage. */ }
    setScope(owner);
    setSelected(null);
    setFailedAudio(null);
    setNotice(false);
    setSeconds(0);
    setBytes(0);
    setError("");
    setTitle("");
    setNotes("");
    draft.current = { title: "", notes: "" };
  }

  function finish(discard = false) {
    const current = capture.current;
    if (!current && relay.current?.state) return relay.current.command(discard ? "cancel" : "finish");
    if (!current || current.device.state === "inactive") return;
    clearInterval(current.timer);
    if (discard) capture.current = null;
    current.device.stop();
    if (discard) {
      if (current.local) void meetingAudioBackup.clear(current.local.account, current.local.id).catch(() => {});
      void relay.current?.finish(true);
      setRecording(null);
      setPaused(false);
      current.device.stream.getTracks().forEach(track => track.stop());
    }
  }

  function tick(current: Capture) {
    if (capture.current !== current) return;
    if (current.device.state === "paused") { relay.current?.broadcast({ paused: true, bytes: current.bytes }); return; }
    if (current.device.state !== "recording") return;
    const elapsed = current.elapsed + performance.now() - current.started;
    const seconds = Math.floor(elapsed / 1000);
    setSeconds(seconds);
    relay.current?.broadcast({ seconds, bytes: current.bytes, paused: false, ...draft.current });
    if (current.bytes >= recordingStopBytes) {
      finish();
    } else if (relay.current && elapsed - current.segmentStart >= 30 * 60_000) {
      // Each part must have its own container header and fit the STT service's
      // compressed audio limit. Keep the same microphone and elapsed time.
      current.rotating = true;
      current.segmentStart = elapsed;
      current.device.stop();
    }
  }

  function togglePause() {
    const current = capture.current;
    if (!current) return relay.current?.command("pause");
    if (!current || current.device.state === "inactive") return;
    if (current.device.state === "paused") {
      current.started = performance.now();
      current.device.resume();
      setPaused(false);
    } else {
      tick(current);
      if (current.device.state !== "recording") return;
      current.elapsed += performance.now() - current.started;
      current.device.pause();
      setPaused(true);
    }
    relay.current?.broadcast({ paused: current.device.state === "paused" });
  }

  function continueInBackground() {
    if (recording || remote || starting || failedAudio || (!busy && !summarizing)) return false;
    try {
      if (processing && !relay.current?.background(processing.id)) {
        setError("Chưa chuyển được bản ghi sang xử lý nền. Vui lòng thử lại.");
        return false;
      }
    } catch {
      setError("Chưa thể lưu phiên hiện tại để xử lý ngầm. Vui lòng thử lại.");
      return false;
    }
    generation.current++;
    setProcessing(null);
    setPendingUploads(0);
    setBusy(false);
    setSummarizing(false);
    return true;
  }

  async function start(owner: string) {
    if (pending.current || capture.current || (active && !continueInBackground())) return;
    reset(owner);
    if (relay.current) {
      setStarting(true);
      relay.current.start(owner);
      return;
    }
    await captureAudio(owner);
  }

  async function captureAudio(owner: string, inherited?: LiveMeeting) {
    setSeconds(0);
    setPaused(false);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Trình duyệt không hỗ trợ ghi âm bằng micro.");
      void relay.current?.finish(!inherited?.seconds && !inherited?.bytes);
      return;
    }
    pending.current = true;
    setStarting(true);
    let microphone: MediaStream | undefined;
    try {
      microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) {
        microphone.getTracks().forEach(track => track.stop());
        return;
      }
      const preferredType = ["audio/webm;codecs=opus", "audio/mp4;codecs=mp4a.40.2", "audio/ogg;codecs=opus"].find(type => MediaRecorder.isTypeSupported(type));
      const device = new MediaRecorder(microphone, { ...(preferredType ? { mimeType: preferredType } : {}), audioBitsPerSecond: 48_000 });
      const chunks: Blob[] = [];
      const elapsed = (inherited?.seconds || 0) * 1000;
      const local = !relay.current && owner && owner !== "browser" && typeof indexedDB !== "undefined"
        ? { account: "scope:" + owner, id: crypto.randomUUID(), segment: Date.now() + "." + recordingExtension(device.mimeType || preferredType || "audio/webm") }
        : undefined;
      const current = { device, local, started: performance.now(), elapsed, bytes: inherited?.bytes ?? 0, timer: 0, segmentStart: elapsed, rotating: false };
      const startPart = () => {
        device.start(500);
        relay.current?.beginSegment(recordingExtension(device.mimeType || preferredType || "audio/webm"));
      };
      device.ondataavailable = event => {
        if (capture.current !== current) return;
        const chunk = event.data.size > limit - current.bytes ? event.data.slice(0, limit - current.bytes) : event.data;
        if (chunk.size) {
          current.bytes += chunk.size;
          setBytes(current.bytes);
          if (relay.current) relay.current.audio(chunk);
          else {
            if (local) void meetingAudioBackup.put({ ...local, seq: chunks.length, blob: chunk })
              .catch(() => setError("Không lưu được bản sao trên máy. Hãy giữ tab mở đến khi tải xong."));
            chunks.push(chunk);
          }
        }
        if (current.bytes >= recordingStopBytes) {
          current.rotating = false;
          relay.current?.broadcast({ bytes: current.bytes });
          if (device.state !== "inactive") finish();
          return;
        }
        tick(current);
      };
      device.onstop = () => {
        if (capture.current !== current) return;
        if (current.rotating && device.stream.active) {
          current.rotating = false;
          try { startPart(); return; }
          catch { setError("Không tiếp tục được ghi âm. Đang lưu phần đã thu."); }
        }
        clearInterval(current.timer);
        capture.current = null;
        device.stream.getTracks().forEach(track => track.stop());
        setRecording(null);
        setPaused(false);
        setNotice(true);
        if (relay.current) {
          if (relay.current.state) setProcessing({ id: relay.current.state.id });
          setBusy(true);
          relay.current.broadcast(draft.current);
          void relay.current.finish();
          return;
        }
        const audio = new Blob(chunks, { type: device.mimeType || chunks[0]?.type });
        if (!audio.size) return setError("Bản ghi không có âm thanh.");
        if (audio.size > limit) return setError("Bản ghi vượt quá 50 MB. Hãy ghi âm trong thời lượng ngắn hơn.");
        try {
          const file = new File([audio], "cuoc-hop-" + Date.now() + "." + recordingExtension(audio.type), { type: audio.type });
          void transcribe(owner, file, draft.current.title, draft.current.notes);
        } catch (cause) { setError(cause instanceof Error ? cause.message : "Không đọc được bản ghi âm."); }
      };
      startPart();
      if (inherited?.paused) { device.pause(); setPaused(true); }
      setSeconds(inherited?.seconds || 0);
      capture.current = current;
      current.timer = window.setInterval(() => tick(current), 1000);
      setRecording(microphone);
    } catch {
      microphone?.getTracks().forEach(track => track.stop());
      void relay.current?.finish(!inherited?.seconds && !inherited?.bytes);
      setError("Không truy cập được micro. Hãy cấp quyền ghi âm rồi thử lại.");
    } finally {
      pending.current = false;
      setStarting(false);
    }
  }

  return {
    account, serverBacked: Boolean(account), active, scope, recording, remote, starting, paused, seconds, bytes, stopReason, busy, summarizing, error, notice, selected, failedAudio, pendingUploads,
    start, finish, togglePause, transcribe, summarize, reset, setNotice, setError, setSelected, processing,
    dismissNotice() { setNotice(false); setError(""); setBytes(0); setFailedAudio(null); },
    continueInBackground,
    recordingControlsRef, hasVisibleControls: visibleControls > 0,
    title, notes,
    setTitle(value: string) { draft.current.title = value; setTitle(value); if (remote) relay.current?.command("edit", { title: value }); else relay.current?.broadcast({ title: value }); },
    setNotes(value: string) { draft.current.notes = value; setNotes(value); if (remote) relay.current?.command("edit", { notes: value }); else relay.current?.broadcast({ notes: value }); },
    retryMeeting(id: string, scope: string) { relay.current?.retry({ id, scope }); },
    retry() { if (failedAudio) void transcribe(scope, failedAudio, title, notes); },
  };
}

const Session = createContext<ReturnType<typeof useSession> | null>(null);
const ResumeScope = createContext("");
export const useMeetingSession = () => useContext(Session);
export const useMeetingResumeScope = () => useContext(ResumeScope);

export function MeetingProvider({ children, account }: { children: ReactNode; account?: string }) {
  const session = useSession(account);
  return <Session.Provider value={session}>
    <ResumeScope.Provider value={session.active || session.notice ? session.scope : ""}>
      {children}
    </ResumeScope.Provider>
  </Session.Provider>;
}

// Keep the document (and its microphone stream) alive through the ERP launcher.
export function navigateDuringMeeting(path: string) {
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function followMeetingLink(event: MouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigateDuringMeeting(event.currentTarget.href);
}

export function MeetingBar() {
  const session = useMeetingSession();
  if (!session || (!session.active && !session.notice)) return null;
  const { recording, seconds, bytes, paused, stopReason, starting, busy, summarizing, error } = session;
  const warning = bytes >= recordingWarningBytes;
  const processing = busy || summarizing;
  if (processing && !recording && !session.remote && !stopReason) return null;
  const message = starting ? "Đang chờ quyền micro" : processing ? "" : error || "Biên bản cuộc họp đã sẵn sàng.";
  const button = cn("inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low", focus);
  const pauseLabel = paused ? "Tiếp tục ghi âm" : "Tạm dừng ghi âm";
  const assistantPath = tabToPath("TRỢ LÝ AI");
  return <section aria-label="Điều khiển cuộc họp" className={cn(
    "flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-sm text-on-surface",
    !session.active && !error ? "justify-end" : "justify-center",
  )}>
    {recording || session.remote ? <>
      <span className="inline-flex items-center gap-2">
        <Mic aria-hidden="true" className={cn("size-4", paused ? "text-on-surface-variant" : "text-error")} />
        <span role="status">{paused ? "Đã tạm dừng" : "Đang ghi âm"}</span>
        <span role="timer" className="font-medium tabular-nums">{clock(seconds)}</span>
      </span>
      {!session.hasVisibleControls && <div className="flex items-center gap-2">
        <button type="button" className={button} aria-label={pauseLabel} title={pauseLabel} onClick={session.togglePause}>
          {paused ? <Play className="size-4" aria-hidden="true" /> : <Pause className="size-4" aria-hidden="true" />}
        </button>
        <button type="button" className={button} aria-label="Hoàn tất ghi âm" title="Hoàn tất ghi âm" onClick={() => session.finish()}>
          <Square className="size-4 fill-current text-error" aria-hidden="true" />
        </button>
      </div>}
      {warning && <p role="alert" className="text-pretty text-center font-medium text-error">Sắp đến giới hạn dung lượng ghi âm. Hệ thống sẽ tự dừng và tóm tắt khi bản ghi đạt {recordingSizeLabel}.</p>}
      {session.pendingUploads > 0 && <p role="status" className="text-pretty text-center text-on-surface-variant">
        Còn <span className="tabular-nums">{session.pendingUploads}</span> đoạn âm thanh chờ đồng bộ. Hệ thống sẽ tự thử lại.
      </p>}
      {error && <p role="alert" className="text-pretty text-error">{error}</p>}
    </> : <>
      <p role={error && !processing ? "alert" : "status"} className={cn("min-w-0 text-pretty break-words", error && !processing && "text-error")}>
        {stopReason && stopReason + " "}{message}
      </p>
      {session.failedAudio && <button type="button" onClick={session.retry} className={cn("min-h-9 rounded-lg px-3 font-medium no-underline hover:bg-surface-container-low", focus)}>Thử lại</button>}
      {session.selected && !session.active && !session.scope.includes(":quotation:") && window.location.pathname !== assistantPath &&
        <a href={assistantPath} onClick={followMeetingLink} className={cn("inline-flex min-h-9 items-center rounded-lg px-3 font-medium no-underline hover:bg-surface-container-low", focus)}>Xem biên bản</a>}
      {(!session.active || session.failedAudio) && <button type="button" aria-label="Đóng thông báo cuộc họp" className={button} onClick={session.dismissNotice}><X className="size-4" aria-hidden="true" /></button>}
    </>}
  </section>;
}
