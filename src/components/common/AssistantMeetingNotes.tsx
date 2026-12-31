import { createPortal } from "react-dom";
import { HistoryEmpty, HistoryRow, type RecentRef, type HistoryPanel } from "./AssistantHistoryList";
import { useImperativeHandle, useEffect, useMemo, useRef, useState } from "react";
import { reviewMeetingTranscript, unclearMeetingSpeech } from "../../shared/meeting-transcript";
import { AudioLines, Download, History, Loader2, Mic, Pause, Play, Square, Upload, X } from "lucide-react";
import { cn } from "../../modules/student-management/lib/utils";
import { recordingSizeLabel } from "../../shared/meeting-audio-limits";
import { MeetingProvider, meetingFromResult, useMeetingSession, restoredMeeting, readHistory, clock, limit, type Meeting } from "./MeetingSession";
import { ConfirmDialog } from "./ConfirmDialog";
import { downloadGeneratedBlob, downloadSavedBlob } from "../../services/generatedFileExport";
import { assistantService } from "../../services/assistantService";
import { ngocHuyenVoice } from "../../shared/assistant-speech-voices";
import { stripMarkdownForPreview } from "./assistant-message-format";
import { StyledSelect } from "./StyledSelect";
import { listRecordedMeetings, getRecordedMeeting, MeetingRateLimit, type MeetingHistoryItem } from "../../services/meetingRecording";
import { meetingAudioBackup } from "../../services/meetingAudioBackup";
import { formatAssistantTemporalValue } from "../../shared/assistant-date";
import { AssistantMessageContent } from "./AssistantMessageContent";

const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";
const formattedNotes = (value: string) => value.split(/(\*\*[^*]+\*\*|\*[^*]+\*|__[^_]+__|~~[^~]+~~)/g).map((part, index) => {
  if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
  if (part.startsWith("__") && part.endsWith("__")) return <u key={index}>{part.slice(2, -2)}</u>;
  if (part.startsWith("~~") && part.endsWith("~~")) return <s key={index}>{part.slice(2, -2)}</s>;
  if (part.startsWith("*") && part.endsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>;
  return part;
});

function meetingFileBase(entry: Meeting) {
  return (entry.title || entry.fileName.replace(/\.[^.]+$/, ""))
    .replace(/[<>:"\/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 100) || "ban-chep-loi-cuoc-hop";
}

function MeetingTextDownload({ entry, summary = false }: { entry: Meeting; summary?: boolean }) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const label = summary ? "bản tóm tắt" : "bản chép lời";
  async function download() {
    setSaving(true);
    setFailed(false);
    try {
      const text = summary ? entry.summary?.split(/\r?\n/).map(stripMarkdownForPreview).join("\n") : entry.transcript;
      const createdAt = formatAssistantTemporalValue(entry.createdAt);
      const contents = [
        summary ? "BẢN TÓM TẮT CUỘC HỌP" : "BẢN CHÉP LỜI CUỘC HỌP",
        entry.title, ...(createdAt ? [`Thời gian: ${createdAt}`] : []), "", text,
      ].join("\n");
      const name = `${meetingFileBase(entry)}-${summary ? "tom-tat" : "ban-chep-loi"}.txt`;
      await downloadGeneratedBlob(new Blob(["\uFEFF", contents], { type: "text/plain;charset=utf-8" }), name, "AI Studio");
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return <>
    <button type="button" onClick={download} disabled={saving} aria-busy={saving}
      className={cn("inline-flex min-h-9 items-center gap-1 rounded-lg border border-outline-variant px-2 text-xs font-medium text-on-surface hover:bg-surface-container-low disabled:opacity-50 sm:gap-1.5 sm:px-3", focus)}>
      <Download className="size-3.5 text-primary" aria-hidden="true" />
      {saving ? "Đang lưu" : "Tải"} {label} (.txt)
    </button>
    {failed && <p role="alert" className="text-pretty text-sm text-error">Không tải được {label}. Vui lòng thử lại.</p>}
  </>;
}

function MeetingAudioDownload({ entry }: { entry: Meeting }) {
  const [voices, setVoices] = useState<{ id: string; name: string }[]>([ngocHuyenVoice]);
  const [choice, setChoice] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    async function loadVoices() {
      try {
        const result = await assistantService.speechVoices();
        if (!active || result.provider !== "vbee") return;
        const available = result.voices.filter(voice => voice.provider !== "openrouter");
        const preferred = available.find(voice => voice.id === ngocHuyenVoice.id)
          ?? available.find(voice => voice.name.trim().normalize().toLowerCase() === "ngọc huyền");
        setVoices([
          { id: preferred?.id ?? ngocHuyenVoice.id, name: ngocHuyenVoice.name },
          ...available.filter(voice => voice !== preferred),
        ]);
      } catch { /* The default Vbee voice is available without the catalogue. */ }
      finally { if (active) setLoading(false); }
    }
    void loadVoices();
    return () => { active = false; request.current?.abort(); };
  }, []);

  const voice = choice || voices[0].id;
  async function download() {
    if (request.current) return;
    const text = entry.summary?.split(/\r?\n/).map(stripMarkdownForPreview).filter(Boolean).join("\n");
    if (!text) return setError("Chưa có nội dung tóm tắt để đọc.");
    if (text.length > 12000) return setError("Bản tóm tắt vượt giới hạn 12.000 ký tự của dịch vụ giọng đọc.");
    const controller = new AbortController();
    request.current = controller;
    setCreating(true);
    setError("");
    try {
      const audio = await assistantService.speech(text, controller.signal, voice, undefined, "vbee");
      if (!controller.signal.aborted) downloadSavedBlob(audio, `${meetingFileBase(entry)}-tom-tat.mp3`);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Không tạo được tệp MP3. Vui lòng thử lại.");
    } finally {
      request.current = null;
      setCreating(false);
    }
  }

  return <div className="mt-4 border-t border-outline-variant pt-4">
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-sm font-medium">Giọng đọc</span>
      <div className="min-w-0 grow basis-48 sm:max-w-64">
        <StyledSelect appearance="erp" ariaLabel="Giọng đọc" value={voice} disabled={loading || creating}
          searchable={voices.length > 10} searchPlaceholder="Tìm giọng đọc" emptyMessage="Không tìm thấy giọng đọc."
          options={voices.map(item => ({ value: item.id, label: item.name }))}
          onChange={id => { setChoice(id); setError(""); }} />
      </div>
      <button type="button" onClick={download} disabled={creating} aria-busy={creating}
        className={cn("inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-outline-variant px-4 text-sm font-medium hover:bg-surface-container-low disabled:cursor-wait disabled:opacity-60", focus)}>
        <Download aria-hidden="true" className="size-4 text-primary" />
        {creating ? "Đang tạo MP3…" : "Tải tóm tắt (MP3)"}
      </button>
      <span role="status" className="sr-only">{creating ? "Đang tạo bản tóm tắt bằng giọng nói." : ""}</span>
    </div>
    {!loading && voices.length === 1 && <p role="status" className="mt-2 text-pretty text-xs text-on-surface-variant">Hiện chỉ có giọng Ngọc Huyền.</p>}
    {error && <p role="alert" className="mt-2 text-pretty text-sm text-error">{error}</p>}
  </div>;
}

const waveBarCount = 28;

function MeetingWaveform({ stream, paused, seconds }: { stream: MediaStream; paused: boolean; seconds: number }) {
  const waveform = useRef<HTMLDivElement>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (typeof AudioContext === "undefined") return;
    let context: AudioContext | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    try {
      context = new AudioContext();
      source = context.createMediaStreamSource(stream);
      const nextAnalyser = context.createAnalyser();
      nextAnalyser.fftSize = 512;
      source.connect(nextAnalyser);
      setAnalyser(nextAnalyser);
      void context.resume().catch(() => { });
    } catch {
      source?.disconnect();
      if (context) void context.close();
    }
    return () => {
      source?.disconnect();
      if (context) void context.close();
    };
  }, [stream]);

  useEffect(() => {
    if (!waveform.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => setVisible(entries[0]?.isIntersecting ?? false));
    observer.observe(waveform.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const bars = waveform.current?.querySelectorAll<HTMLElement>("[data-wave-bar]");
    if (!bars) return;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (!analyser || paused || !visible || reducedMotion || typeof requestAnimationFrame !== "function") {
      bars.forEach(bar => { bar.style.transform = "scaleY(0.12)"; });
      return;
    }
    const samples = new Uint8Array(analyser.fftSize);
    const levels = Array<number>(waveBarCount).fill(0.12);
    let frame = 0;
    let previous = 0;
    const update = (time: number) => {
      frame = requestAnimationFrame(update);
      if (time - previous < 32) return;
      previous = time;
      analyser.getByteTimeDomainData(samples);
      let energy = 0;
      for (const sample of samples) energy += ((sample - 128) / 128) ** 2;
      const volume = Math.min(1, Math.max(0.12, Math.sqrt(energy / samples.length) * 9));
      levels.pop();
      levels.unshift(volume);
      bars.forEach((bar, index) => {
        const level = index < waveBarCount ? levels[waveBarCount - index - 1] : levels[index - waveBarCount];
        bar.style.transform = `scaleY(${level.toFixed(2)})`;
      });
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [analyser, paused, visible]);

  const bars = Array.from({ length: waveBarCount }, (_, index) => <span key={index} data-wave-bar className={cn("h-12 w-1 flex-none origin-center rounded-full bg-primary", index % 2 === 1 && "hidden sm:block")} style={{ transform: "scaleY(0.12)" }} />);
  return <div ref={waveform} className="mb-14 flex w-full max-w-2xl items-center justify-center gap-3 sm:gap-5">
    <div aria-hidden="true" className="flex h-12 min-w-0 flex-1 items-center justify-end gap-0.5 overflow-hidden">{bars}</div>
    <p role="timer" className="shrink-0 text-center text-lg tabular-nums text-on-surface sm:text-xl">{clock(seconds)}</p>
    <div aria-hidden="true" className="flex h-12 min-w-0 flex-1 items-center justify-start gap-0.5 overflow-hidden">{bars}</div>
  </div>;
}

function MeetingAudioFileIcon() {
  return <svg viewBox="0 0 72 72" className="size-14" fill="none" aria-hidden="true">
    <path d="M12 17a5 5 0 0 1 5-5h25l12 12v34a5 5 0 0 1-5 5H17a5 5 0 0 1-5-5V17Z" fill="var(--color-primary-container)" stroke="var(--color-primary)" strokeWidth="2" />
    <path d="M27 10a5 5 0 0 1 5-5h21l9 10v34a5 5 0 0 1-5 5H32a5 5 0 0 1-5-5V10Z" fill="var(--color-primary)" />
    <path d="M53 5v8a3 3 0 0 0 3 3h6" fill="var(--color-primary-container)" />
    <path d="M37 30v9m5-14v19m5-14v9m5-12v15" stroke="var(--color-on-primary)" strokeWidth="3" strokeLinecap="round" />
    <path d="M19 30h5m-5 7h5m-5 7h5" stroke="var(--color-primary)" strokeWidth="2" strokeLinecap="round" />
  </svg>;
}

function MeetingProcessingMascot() {
  return <img src="/assistant-meeting-mascot.jpg" alt="" aria-hidden="true" width={176} height={176}
    className="size-44 rounded-3xl object-contain select-none" />;
}

export function AssistantMeetingNotes({ standalone = true, storageScope = "browser", historyPanel, recent }: { recent?: RecentRef; standalone?: boolean; storageScope?: string; historyPanel?: HistoryPanel }) {
  const session = useMeetingSession();
  const content = <MeetingView recent={recent} historyPanel={historyPanel} standalone={standalone} storageScope={storageScope} />;
  return session ? content : <MeetingProvider>{content}</MeetingProvider>;
}

function MeetingResultPreview({ id, cached, serverBacked, recording }: {
  id: string; cached?: Meeting; serverBacked: boolean; recording: boolean;
}) {
  const session = useMeetingSession()!;
  const watching = session.processing?.id === id;
  const selected = session.selected?.id === id ? session.selected : undefined;
  const [result, setResult] = useState<Meeting>();
  const [message, setMessage] = useState("");
  const entry = watching ? session.processing?.entry : result ?? selected ?? cached;
  // Reuse the current recording's poll, including its Retry-After handling.
  // Only look up a different meeting when its result isn't available locally.
  const lookup = serverBacked && !watching && !recording && !selected?.summary && !cached?.summary;
  useEffect(() => {
    if (!lookup) return;
    let active = true;
    let timer: number | undefined;
    async function load() {
      try {
        const next = await getRecordedMeeting(id);
        if (!active) return;
        setResult(meetingFromResult(next));
        setMessage(next.error || "");
        if (next.status !== "completed" && next.status !== "failed") timer = window.setTimeout(load, 5000);
      } catch (error) {
        if (!active) return;
        if (error instanceof MeetingRateLimit) {
          setMessage("Đang chờ máy chủ cho phép tải kết quả.");
          timer = window.setTimeout(load, Math.max(1000, error.until - Date.now()));
        } else {
          setMessage("Tóm tắt AI đang được cập nhật. Bạn vui lòng kiểm tra lại sau ít phút.");
        }
      }
    }
    void load();
    return () => { active = false; window.clearTimeout(timer); };
  }, [id, lookup]);
  const waiting = recording ? "Kết quả sẽ có sau khi kết thúc ghi âm."
    : watching ? "Đang chờ bản chép lời và tóm tắt AI."
      : lookup ? "Đang tải kết quả cuộc họp…" : "Chưa có kết quả phân tích cho bản ghi này.";
  return <div className="space-y-4 px-1 pb-4 text-sm">
    <h3 className="font-semibold">Tóm tắt AI</h3>
    {entry?.summary ? <AssistantMessageContent content={entry.summary} />
      : <p role="status" className="text-pretty text-on-surface-variant">
        {message || (entry?.failed ? "Chưa tạo được bản tóm tắt." : entry?.transcript ? "Đang chờ bản tóm tắt AI." : waiting)}
      </p>}
    <h3 className="font-semibold">Bản chép lời</h3>
    <p className="whitespace-pre-wrap break-words leading-6">{entry?.transcript || "Chưa có bản chép lời."}</p>
    {entry?.notes && <p className="whitespace-pre-wrap break-words">{entry.notes}</p>}
    {entry && <div className="flex flex-wrap gap-2">
      {entry.transcript && <MeetingTextDownload entry={entry} />}
      {entry.summary && <MeetingTextDownload entry={entry} summary />}
    </div>}
  </div>;
}

type MeetingDetail = { item: Meeting | MeetingHistoryItem; cached?: Meeting };

function MeetingHistory({ storageScope, serverBacked, open, showDetail, locked }: {
  storageScope: string; serverBacked: boolean; open: (entry: Meeting) => void; locked?: boolean;
  showDetail: (detail: MeetingDetail) => void;
}) {
  const [rows, setRows] = useState<MeetingHistoryItem[]>([]);
  const session = useMeetingSession()!;
  const processingId = session.processing?.id;
  const [started, setStarted] = useState<{ id: string; createdAt: string } | null>(null);
  const [loading, setLoading] = useState(serverBacked);
  const [retryAt, setRetryAt] = useState(0);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [opening, setOpening] = useState("");
  const mounted = useRef(true);
  const local = readHistory("igen_erp_meeting_minutes:" + storageScope);
  const pending = (row: MeetingHistoryItem) => row.status !== "completed" && row.status !== "failed";
  useEffect(() => {
    if (!session.account || !processingId) return;
    let active = true;
    void meetingAudioBackup.list(session.account).then(items => {
      const current = items.find(item => item.id === processingId);
      if (active && current) setStarted({ id: processingId, createdAt: current.createdAt });
    }).catch(() => { /* Server history and cached minutes remain available. */ });
    return () => { active = false; };
  }, [session.account, processingId]);
  useEffect(() => {
    mounted.current = true;
    let active = true;
    let timer: number | undefined;
    let inFlight = false;
    async function load() {
      if (!active || inFlight || retryAt) return;
      window.clearTimeout(timer);
      inFlight = true;
      try {
        const next = await listRecordedMeetings();
        if (!active) return;
        setRows(next);
        setError("");
        if (next.some(pending)) timer = window.setTimeout(load, 5000);
      } catch (cause) {
        if (!active) return;
        if (cause instanceof MeetingRateLimit) {
          setRetryAt(cause.until);
          setError("Đang chờ máy chủ cho phép cập nhật lịch sử. Hệ thống sẽ tự thử lại.");
        } else setError("Chưa tải được lịch sử từ máy chủ. Bạn vẫn có thể xem biên bản đã lưu.");
      } finally {
        inFlight = false;
        if (active) setLoading(false);
      }
    }
    if (serverBacked) {
      if (retryAt) timer = window.setTimeout(() => setRetryAt(0), Math.max(1000, retryAt - Date.now()));
      else void load();
      window.addEventListener("online", load);
    }
    return () => { mounted.current = false; active = false; window.clearTimeout(timer); window.removeEventListener("online", load); };
  }, [refresh, serverBacked, locked, retryAt]);
  const entries = new Map<string, Meeting | MeetingHistoryItem>(local.map(item => [item.id, item]));
  for (const row of rows) entries.set(row.id, row);
  const processingDate = session.processing?.entry?.createdAt ?? (started?.id === processingId ? started?.createdAt : undefined);
  if (processingId && processingDate && !entries.has(processingId)) {
    entries.set(processingId, {
      id: processingId, title: session.processing?.entry?.title || "Cuộc họp", createdAt: processingDate, status: "processing", bytes: 0,
    });
  }
  const sorted = [...entries.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  async function select(item: Meeting | MeetingHistoryItem) {
    const cached = local.find(row => row.id === item.id);
    if (locked || ("status" in item && (pending(item) || !item.bytes))) return showDetail({ item, cached });
    if ("transcript" in item) return open(item);
    setOpening(item.id);
    try {
      const result = await getRecordedMeeting(item.id);
      if (mounted.current) open(meetingFromResult(result));
    } catch {
      if (!mounted.current) return;
      if (cached) open(cached);
      else setError("Chưa mở được bản ghi trên máy chủ. Vui lòng thử lại.");
    } finally {
      if (mounted.current) setOpening("");
    }
  }
  if (opening) return <p role="status" className="mt-4 text-sm">Đang mở bản ghi…</p>;
  return <div className="flex w-full flex-1 flex-col">
    {loading && <p role="status" className="mt-4 text-sm">Đang tìm bản ghi trên máy chủ…</p>}
    {error && <div className="mt-4 flex flex-wrap items-center gap-2">
      <p role="status" className="text-pretty text-sm text-on-surface-variant">{error}</p>
      {!retryAt && <button type="button" className={cn("min-h-9 rounded-lg px-3 text-sm font-medium text-primary no-underline hover:bg-surface-container-low", focus)}
        onClick={() => { setLoading(true); setError(""); setRefresh(value => value + 1); }}>Thử lại</button>}
    </div>}
    {sorted.length ? <ul aria-label="Lịch sử ghi chép" className="divide-y divide-outline-variant">{sorted.map(entry => {
      const remote = "status" in entry ? entry : null;
      const status = remote?.status === "recording" ? "Đang ghi âm" : remote?.status === "failed"
        ? remote.bytes ? "Chưa tạo được biên bản" : "Máy chủ chưa nhận được âm thanh"
        : remote && pending(remote) ? "Đang xử lý" : "Đã có biên bản";
      const detail = "fileName" in entry
        ? stripMarkdownForPreview(entry.summary || entry.transcript) || status
        : session.processing?.id === entry.id ? "Đang xử lý · Xem kết quả" : status;
      return <HistoryRow key={entry.id} title={entry.title || "Cuộc họp"} date={entry.createdAt}
        detail={detail} onOpen={() => void select(entry)} />;
    })}</ul> : !loading && !error && <HistoryEmpty />}
  </div>;
}

function MeetingView({ standalone, storageScope, historyPanel, recent }: { recent?: RecentRef; standalone: boolean; storageScope: string; historyPanel?: HistoryPanel }) {
  const session = useMeetingSession()!;
  const { recording, paused, seconds, busy, starting, summarizing, error, setError, title, setTitle, notes, setNotes } = session;
  const [mode, setMode] = useState<"record" | "upload">("record");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [detail, setDetail] = useState<MeetingDetail | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [restored, setRestored] = useState(() => restoredMeeting(storageScope));
  const [past, setPast] = useState<Meeting | null>(null);
  const owner = session.scope === storageScope;
  const selected = recording || session.remote || busy || starting ? null : past ?? (owner ? session.selected : restored);
  const flagged = useMemo(() => selected?.transcript ? reviewMeetingTranscript(selected.transcript).flagged : [], [selected?.transcript]);

  const input = useRef<HTMLInputElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);

  function newMeeting() {
    if ((busy || summarizing) && !session.continueInBackground()) return;
    setMode("record");
    setRestored(undefined);
    setPast(null);
    setFile(null);
    session.reset(storageScope);
  }

  function chooseFile(next?: File) {
    if (!next) return;
    if (!/\.(mp3|wav|m4a|ogg|flac|webm)$/i.test(next.name)) { setError("Chỉ hỗ trợ MP3, WAV, M4A, OGG, FLAC và WEBM."); return; }
    if (next.size > limit) { setError("Tệp âm thanh không được vượt quá 50 MB."); return; }
    setFile(next); setPast(null); setError("");
  }

  function formatNote(kind: "bold" | "italic" | "underline" | "strike" | "bullet" | "number") {
    const field = noteInput.current;
    if (!field) return;
    const [open, close] = { bold: ["**", "**"], italic: ["*", "*"], underline: ["__", "__"], strike: ["~~", "~~"], bullet: ["• ", ""], number: ["1. ", ""] }[kind];
    const { selectionStart: start, selectionEnd: end } = field;
    const next = notes.slice(0, start) + open + notes.slice(start, end) + close + notes.slice(end);
    setNotes(next);
    requestAnimationFrame(() => { field.focus(); field.setSelectionRange(start + open.length, end + open.length); });
  }

  function selectMeeting(entry: Meeting) {
    setDetail(null);
    setPast(entry);
    setHistoryOpen(false);
  }
  useImperativeHandle(recent, () => async () => {
    if (session.active) return [];
    const local = readHistory("igen_erp_meeting_minutes:" + storageScope);
    const records = new Map<string, Meeting | MeetingHistoryItem>(local.map(entry => [entry.id, entry]));
    if (session.serverBacked) {
      const remote = await listRecordedMeetings().catch(() => []);
      for (const row of remote) {
        if (row.bytes && (row.status === "completed" || row.status === "failed")) records.set(row.id, row);
      }
    }
    return [...records.values()].map(entry => ({
      id: entry.id, title: entry.title || "Cuộc họp " + formatAssistantTemporalValue(entry.createdAt), date: entry.createdAt,
      open: async () => selectMeeting("transcript" in entry ? entry : meetingFromResult(await getRecordedMeeting(entry.id))),
    }));
  });

  if (!owner && session.active && !historyPanel && !historyOpen) {
    return <p role="status" className="p-4 text-pretty text-on-surface">Đang có phiên ghi âm ở nơi khác. Hãy quay lại nơi bắt đầu ghi âm để xem ghi chú.</p>;
  }

  const action = cn("grid size-16 place-items-center rounded-full border border-outline-variant bg-surface-container-lowest shadow-md hover:bg-surface-container-low sm:size-20", focus);
  const historyList = (sidebar: boolean) => <MeetingHistory key={storageScope} storageScope={storageScope} serverBacked={session.serverBacked}
    showDetail={entry => { setDetail(entry); setHistoryOpen(true); if (sidebar) historyPanel?.open(); }}
    locked={session.active} open={entry => { selectMeeting(entry); if (sidebar) historyPanel?.open(); }} />;
  if (detail && !historyPanel) {
    const { item, cached } = detail;
    return <section aria-label="Chi tiết cuộc họp" className="min-h-0 flex-1 overflow-y-auto bg-surface-container-lowest px-4 py-4 text-on-surface sm:px-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-balance text-xl font-semibold">{item.title || "Cuộc họp"}</h2>
          <time dateTime={item.createdAt} className="text-xs tabular-nums text-on-surface-variant">{formatAssistantTemporalValue(item.createdAt)}</time>
        </div>
        <button type="button" autoFocus onClick={() => setDetail(null)}
          className={cn("inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg border border-outline-variant px-3.5 text-sm font-medium hover:bg-surface-container-low", focus)}>
          <History className="size-4" aria-hidden="true" />Quay lại
        </button>
      </div>
      <MeetingResultPreview key={item.id} id={item.id} cached={cached} serverBacked={session.serverBacked && "status" in item}
        recording={"status" in item && item.status === "recording" && !session.processing && !!(session.recording || session.remote)} />
    </section>;
  }
  return <section aria-label="Ghi chép cuộc họp" data-standalone={standalone} className="min-h-0 flex-1 overflow-y-auto bg-surface-container-lowest px-4 py-4 text-on-surface sm:px-6">
    <ConfirmDialog native appearance="erp" isOpen={confirmCancel && Boolean(recording || session.remote || session.failedAudio)}
      title="Hủy ghi âm?" description="Bản ghi và ghi chú của cuộc họp này sẽ bị xóa."
      confirmLabel="Hủy ghi âm" cancelLabel="Giữ bản ghi" onClose={() => setConfirmCancel(false)}
      onConfirm={() => { setConfirmCancel(false); if (recording || session.remote) session.finish(true); newMeeting(); }} />
    <div className={cn("flex min-h-full w-full flex-col", !selected && !historyOpen && "mx-auto max-w-6xl")}>
      <div className="flex items-center justify-between gap-2">
        {historyPanel && createPortal(historyList(true), historyPanel.target)}
        {historyOpen ? <h2 className="text-balance text-base font-semibold">Lịch sử ghi chép</h2> : selected || (busy && owner) ? <button type="button" onClick={newMeeting} className={cn("min-h-9 text-sm font-medium text-primary no-underline hover:text-on-surface", focus)}>← Ghi chép mới</button> : <span />}
        <button type="button" onClick={() => setHistoryOpen(value => !value)} className={cn("inline-flex min-h-9 items-center gap-2 rounded-lg border border-outline-variant px-3.5 text-sm font-medium hover:bg-surface-container-low", focus)}><History className="size-4" aria-hidden="true" />{historyOpen || (past && selected) ? "Quay lại" : "Lịch sử"}</button>
      </div>
      {!session.active && !selected && !historyOpen && <div role="group" aria-label="Nguồn âm thanh cuộc họp" className="mx-auto mt-3 flex w-full max-w-md rounded-lg bg-surface-container-low p-1"><button type="button" aria-pressed={mode === "record"} onClick={() => setMode("record")} className={cn("min-h-10 flex-1 rounded-md text-sm font-medium", mode === "record" ? "bg-surface-container-lowest text-primary shadow-sm" : "hover:bg-surface-container-high", focus)}>Ghi âm</button><button type="button" aria-pressed={mode === "upload"} onClick={() => setMode("upload")} className={cn("min-h-10 flex-1 rounded-md text-sm font-medium", mode === "upload" ? "bg-surface-container-lowest text-primary shadow-sm" : "hover:bg-surface-container-high", focus)}>Tải âm thanh</button></div>}
      {owner && session.stopReason && <p role="status" className="mt-3 text-center text-sm text-on-surface-variant">{session.stopReason}</p>}
      {historyOpen && !historyPanel && historyList(false)}
      {historyOpen && !historyPanel ? null
        : starting || busy || session.failedAudio ? null
          : selected ? <div className="mt-4 w-full">
            <div className="mb-4">
              <h2 className="text-balance text-xl font-semibold text-on-surface">{selected.title}</h2>
              <p className="mt-1 text-xs text-on-surface-variant">{formatAssistantTemporalValue(selected.createdAt)}</p>
            </div>
            {flagged.length > 0 && <div role="status" className="mb-4 space-y-1 text-sm text-on-surface-variant">
              <p className="font-medium text-on-surface">Cần kiểm tra lại lời nhận dạng</p>
              <p className="text-pretty">Có câu giống quảng cáo hoặc lời lặp bất thường. Bản chép lời gốc vẫn được giữ để đối chiếu.</p>
              <p className="line-clamp-2 break-words">“{flagged[0]}”</p>
            </div>}
            <section aria-labelledby="meeting-analysis-title" className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant pb-3.5">
                <h3 id="meeting-analysis-title" className="text-balance text-base font-semibold text-on-surface">Phân tích và biên bản cuộc họp</h3>
                <div className="flex flex-wrap items-center gap-2">
                  {selected.transcript.trim() && <MeetingTextDownload key={selected.id} entry={selected} />}
                  {selected.summary?.trim() && !summarizing && <MeetingTextDownload key={selected.id + "-summary"} entry={selected} summary />}
                  {(selected.failed || selected.transcript.trim()) && <button type="button" disabled={summarizing} onClick={() => { setPast(null); if (selected.failed) return session.retryMeeting(selected.id, storageScope); session.setSelected(selected); void session.summarize(storageScope, selected); }} className={cn("min-h-9 rounded-lg border border-primary/30 bg-primary/5 px-3 text-xs font-medium text-primary hover:bg-primary/10 disabled:opacity-50", focus)}>{selected.summary ? "Tạo lại phân tích" : "Phân tích cuộc họp"}</button>}
                </div>
              </div>
              {selected.failed ? <p className="mt-4 text-pretty text-sm text-on-surface-variant">Chưa tạo được biên bản từ bản ghi.</p> : summarizing ? <p role="status" className="mt-4 inline-flex flex-wrap items-center gap-2 text-sm text-on-surface-variant"><Loader2 className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" /><span>AI đang phân tích nội dung cuộc họp</span><span className="assistant-thinking-dots text-primary" aria-hidden="true"><span /><span /><span /></span></p> : selected.summary ? <div className="mt-4 text-sm leading-relaxed text-on-surface"><AssistantMessageContent content={selected.summary} /></div> : !selected.transcript.trim() ? <p role="status" className="mt-4 text-pretty text-sm text-on-surface-variant">{unclearMeetingSpeech}</p> : <p className="mt-4 text-pretty text-sm text-on-surface-variant">Chưa có phân tích. Hãy chọn “Phân tích cuộc họp” để tạo biên bản.</p>}
              {selected.summary && !summarizing && <MeetingAudioDownload key={selected.id} entry={selected} />}
            </section>
            <details open className="mt-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
              <summary className={cn("cursor-pointer text-sm font-medium text-on-surface", focus)}>Xem bản chép lời và ghi chú đầu vào</summary>
              {selected.notes && <div className="mt-4 border-t border-outline-variant pt-4"><h3 className="text-balance text-sm font-semibold">Ghi chú đầu vào</h3><p className="mt-2 whitespace-pre-wrap text-pretty text-sm text-on-surface-variant">{formattedNotes(selected.notes)}</p></div>}
              <div className="mt-4 border-t border-outline-variant pt-4"><h3 className="text-balance text-sm font-semibold">Bản chép lời</h3><p className="mt-2 whitespace-pre-wrap text-pretty text-sm leading-6">{selected.transcript || "Chưa có lời nói đủ rõ để hiển thị."}</p></div>
            </details>
          </div>
            : recording || session.remote ? <div className="mt-4 grid min-h-96 flex-1 gap-4 lg:grid-cols-3"><div className="flex flex-col items-center justify-center rounded-2xl border border-outline-variant p-6 lg:col-span-2">{recording ? <MeetingWaveform stream={recording} paused={paused} seconds={seconds} /> : <p role="timer" className="mb-10 text-xl tabular-nums">{clock(seconds)}</p>}<div ref={session.recordingControlsRef} className="flex gap-5 sm:gap-10"><div className="text-center"><button type="button" aria-label="Hủy ghi âm" onClick={() => setConfirmCancel(true)} className={action}><X className="size-7" aria-hidden="true" /></button><span className="mt-3 block text-sm">Hủy</span></div><div className="text-center"><button type="button" aria-label={paused ? "Tiếp tục ghi âm" : "Tạm dừng ghi âm"} onClick={session.togglePause} className={action}>{paused ? <Play className="size-7" aria-hidden="true" /> : <Pause className="size-7" aria-hidden="true" />}</button><span className="mt-3 block text-sm">{paused ? "Tiếp tục" : "Tạm dừng"}</span></div><div className="text-center"><button type="button" aria-label="Hoàn tất ghi âm" onClick={() => session.finish()} className={action}><Square className="size-7 fill-primary text-primary" aria-hidden="true" /></button><span className="mt-3 block text-sm">Hoàn tất</span></div></div></div><div className="flex min-h-80 flex-col rounded-2xl border border-outline-variant p-4"><h3 className="font-medium">Ghi chú</h3><div role="toolbar" aria-label="Định dạng ghi chú" className="mt-3 flex flex-wrap gap-1 border-b border-outline-variant pb-2">{([["bold", "B"], ["italic", "I"], ["underline", "U"], ["strike", "S"], ["bullet", "•"], ["number", "1."]] as const).map(([kind, label]) => <button key={kind} type="button" aria-label={"Định dạng " + kind} onClick={() => formatNote(kind)} className={cn("grid size-9 place-items-center rounded-md text-sm text-on-surface-variant hover:bg-surface-container-low", focus)}>{label}</button>)}</div><input aria-label="Tiêu đề ghi chú" value={title} onChange={event => { setTitle(event.target.value); }} placeholder="Nội dung tiêu đề" className="mt-5 w-full border-0 bg-transparent text-lg outline-none placeholder:text-on-surface-variant focus-visible:ring-2 focus-visible:ring-primary" /><textarea ref={noteInput} aria-label="Ghi chú cuộc họp" value={notes} onChange={event => { setNotes(event.target.value); }} placeholder="Nhập các ghi chú của bạn" className="mt-3 min-h-48 w-full flex-1 resize-none border-0 bg-transparent text-sm outline-none placeholder:text-on-surface-variant focus-visible:ring-2 focus-visible:ring-primary" /></div></div>
              : <div className={cn("flex flex-1 flex-col items-center", mode === "upload" ? "pt-6 sm:pt-8" : "pt-10 sm:pt-14")}><h2 className="text-balance text-2xl font-semibold text-on-surface sm:text-3xl">Phân tích <span className="text-primary">cuộc họp</span></h2><p className="mt-4 max-w-2xl text-center text-pretty text-sm text-on-surface-variant sm:text-base">{mode === "record" ? "Ghi âm để AI phân tích cuộc họp, tổng hợp quyết định và việc cần làm." : "Tải lên tệp âm thanh để AI phân tích và tạo biên bản cuộc họp."}</p>{mode === "record" && <p className="text-sm text-on-surface-variant">Bản ghi và tệp tải lên tối đa {recordingSizeLabel}</p>}{mode === "record" ? <><div className="mt-12 w-full max-w-lg rounded-xl border border-primary bg-primary/5 p-5"><span className="flex size-11 items-center justify-center rounded-lg bg-primary/10 text-primary"><AudioLines className="size-5" aria-hidden="true" /></span><h3 className="mt-3 text-balance font-medium text-primary">Ghi âm trực tiếp</h3><p className="mt-2 text-pretty text-sm text-on-surface-variant">Ghi âm qua micro và lưu từng phần trên máy chủ trong 7 ngày. Đóng tab ERP cuối cùng sẽ kết thúc ghi âm và tạo biên bản.</p></div><button type="button" disabled={busy} onClick={() => void session.start(storageScope)} className={cn("mt-12 inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-5 font-semibold text-on-primary hover:bg-primary/90 disabled:opacity-50", focus)}><Mic className="size-5" aria-hidden="true" />Bắt đầu ghi âm</button></> : <div onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); chooseFile(event.dataTransfer.files[0]); }} className="mt-6 flex min-h-64 w-full max-w-4xl flex-col items-center justify-center rounded-2xl border border-dashed border-primary/50 p-6 text-center sm:min-h-72"><MeetingAudioFileIcon /><button type="button" onClick={() => input.current?.click()} className={cn("mt-5 text-lg font-semibold text-on-surface hover:opacity-80", focus)}>Chọn âm thanh <span className="text-primary">để phân tích</span></button><input ref={input} type="file" accept=".mp3,.wav,.m4a,.ogg,.flac,.webm" aria-label="Tệp âm thanh cuộc họp" className="sr-only" onChange={event => chooseFile(event.target.files?.[0])} /><p className="mt-6 text-sm text-on-surface-variant">Giới hạn tải lên: 50 MB</p><p className="mt-2 text-sm text-on-surface-variant">Định dạng hỗ trợ: .mp3, .wav, .m4a, .ogg, .flac, .webm</p>{file && <><p className="mt-5 text-sm font-medium">{file.name}</p><button type="button" disabled={busy} onClick={() => { void session.transcribe(storageScope, file); setFile(null); }} className={cn("mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-on-primary disabled:opacity-50", focus)}><Upload className="size-4" aria-hidden="true" />Phân tích cuộc họp</button></>}</div>}</div>}

      {starting && <p role="status" className="mt-5 text-center text-sm">Đang chờ quyền micro…</p>}
      {busy && owner && !historyOpen && !historyPanel && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 py-10 text-center">
          <MeetingProcessingMascot />
          {!error && <p role="status" className="inline-flex max-w-md flex-wrap items-baseline justify-center gap-1.5 text-pretty text-base font-medium text-on-surface">
            <span>Hệ thống đang tổng hợp nội dung cuộc họp, vui lòng chờ một lát</span>
            <span className="assistant-thinking-dots text-primary" aria-hidden="true"><span /><span /><span /></span>
          </p>}
        </div>
      )}
      {session.failedAudio && !historyOpen && <div className="mt-4 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={session.retry} className={cn("min-h-10 rounded-lg bg-primary px-4 text-on-primary hover:bg-primary/90", focus)}>Thử chép lời lại</button>
        <button type="button" onClick={() => setConfirmCancel(true)} className={cn("min-h-10 rounded-lg border border-outline-variant px-4 hover:bg-surface-container-low", focus)}>Hủy bản ghi</button>
      </div>}
      {error && !historyOpen && !historyPanel && (!session.scope || owner) && <p role={busy ? "status" : "alert"} className={cn("mx-auto mt-5 max-w-xl text-center text-pretty text-sm", busy ? "text-on-surface-variant" : "text-error")}>{error}</p>}
      {!session.active && !selected && !historyOpen && <p className="mt-auto pt-8 text-center text-xs text-on-surface-variant">Xử lý âm thanh qua dịch vụ AI của iGen</p>}
    </div>
  </section>;
}
