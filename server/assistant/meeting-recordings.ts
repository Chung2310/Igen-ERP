import { meetingAudioLimit } from "../../src/shared/meeting-audio-limits";
import { randomUUID } from "node:crypto";
import { model, Schema } from "mongoose";
import { createMeetingMinutes } from "../../src/shared/meeting-minutes";
import { stripMeetingPromotion, unclearMeetingSpeech } from "../../src/shared/meeting-transcript";
import { DEFAULT_ASSISTANT_CHAT_MODEL } from "../../src/shared/assistant-chat-models";
import { withAiUsage } from "../modules/marketing-suite/shared/service/ai-subscription.service";
import { openrouterChat } from "../service/openrouter.service";
import { AssistantError } from "./policy";
import { saveMeetingTranscript, transcribeAudioToText } from "./studio-transcription";

type Owner = { companyCode: string; userId: string };

const maxChunk = 512 * 1024;
const idleMs = 100_000;
// Allow the final keepalive upload and a live sibling tab's lock handoff.
const closeDelayMs = 3000;
const retention = 7 * 86400_000;
const schema = new Schema({
  _id: { type: String, required: true },
  companyCode: { type: String, required: true },
  userId: { type: String, required: true },
  title: { type: String, default: "" }, notes: { type: String, default: "" },
  status: { type: String, default: "recording" },
  bytes: { type: Number, default: 0 },
  due: { type: Date, required: true },
  signalAt: Number,
  finished: Boolean,
  lease: String,
  transcript: String, summary: String, error: String,
  segments: [String],
  createdAt: { type: Date, default: Date.now },
  expires: { type: Date, required: true },
});
schema.index({ status: 1, due: 1 });
schema.index({ companyCode: 1, userId: 1, createdAt: -1 });
schema.index({ expires: 1 }, { expireAfterSeconds: 0 });
const Recording = model("AssistantMeetingRecording", schema);
const chunkSchema = new Schema({
  _id: { type: String, required: true },
  recording: { type: String, required: true },
  segment: { type: String, required: true },
  seq: { type: Number, required: true },
  audio: { type: Buffer, required: true },
  expires: { type: Date, required: true },
});
chunkSchema.index({ recording: 1, segment: 1, seq: 1 });
chunkSchema.index({ expires: 1 }, { expireAfterSeconds: 0 });
const Chunk = model("AssistantMeetingChunk", chunkSchema);

export async function beginMeeting(owner: Owner) {
  const id = randomUUID();
  await Recording.create({ _id: id, ...owner, due: new Date(Date.now() + idleMs), expires: new Date(Date.now() + retention) });
  return { id };
}

export async function listMeetings(owner: Owner) {
  const rows = await Recording.find({ ...owner, expires: { $gt: new Date() } })
    .sort({ createdAt: -1 }).select("title createdAt status bytes").lean();
  return rows.map(({ _id, title, createdAt, status, bytes }) => ({ id: _id, title, createdAt, status, bytes }));
}

export async function meetingStatus(owner: Owner, id: string) {
  const row = await Recording.findOne({ _id: id, ...owner }).lean();
  if (!row) throw new AssistantError("Không tìm thấy bản ghi cuộc họp.", 404);
  return { id, title: row.title, notes: row.notes, createdAt: row.createdAt, status: row.status, error: row.error,
    transcript: row.transcript && stripMeetingPromotion(row.transcript), summary: row.summary && stripMeetingPromotion(row.summary),
    segments: row.segments, bytes: row.bytes, expires: row.expires };
}

export async function appendMeeting(owner: Owner, id: string, segment: string, seq: number, audio: Buffer, recovery = false) {
  if (!Number.isInteger(seq) || seq < 0 || seq > 4096 || !/^\d{13}\.(webm|ogg|m4a|mp3|wav)$/.test(segment)
    || !audio.length || audio.length > maxChunk) throw new AssistantError("Đoạn ghi âm không hợp lệ.");
  const key = id + ":" + segment + ":" + seq;
  const match = { ...owner, _id: id, status: recovery ? { $in: ["queued", "failed", "completed"] } : "recording" };
  const recording = await Recording.findOne(match).select("expires segments").lean();
  if (!recording) throw new AssistantError("Phiên ghi âm đã kết thúc.", 409);
  if (recording.segments.length >= 64 && !recording.segments.includes(segment)) throw new AssistantError("Đã vượt số phần ghi âm cho phép.", 409);
  const inserted = await Chunk.updateOne({ _id: key }, { $setOnInsert: { recording: id, segment, seq, audio, expires: recording.expires } }, { upsert: true });
  if (inserted.upsertedCount) {
    // An acknowledgement can be lost even though the chunk was saved. Only
    // invalidate an earlier transcript if recovery actually added new audio.
    const updated = await Recording.updateOne({ ...match, bytes: { $lte: meetingAudioLimit - audio.length } }, {
      $inc: { bytes: audio.length },
      // Only heartbeats extend the deadline. A final chunk can arrive after leave.
      ...(recovery ? {
        $set: { due: new Date(Date.now() + closeDelayMs), status: "queued" },
        $unset: { transcript: 1, summary: 1, error: 1 },
      } : {}),
      $addToSet: { segments: segment },
    });
    if (!updated.matchedCount) {
      await Chunk.deleteOne({ _id: key });
      throw new AssistantError("Phiên ghi âm đã kết thúc hoặc vượt giới hạn 50 MB.", 409);
    }
  }
  return { saved: true, added: Boolean(inserted.upsertedCount) };
}

export async function updateMeeting(owner: Owner, id: string, action: string, title: string, notes: string, signalAt?: number) {
  const match = { ...owner, _id: id, status: "recording" };
  if (action === "cancel") {
    if ((await Recording.deleteOne(match)).deletedCount) await Chunk.deleteMany({ recording: id });
    return { cancelled: true };
  }
  if (action === "resume") {
    // Only a still-running recorder can reclaim an idle session. Invalidate
    // the old worker's lease so its partial minutes cannot replace new audio.
    if (!signalAt) throw new AssistantError("Thiếu thời điểm tiếp tục ghi âm.");
    await Recording.updateOne({
      ...owner, _id: id, finished: { $ne: true }, expires: { $gt: new Date() },
      status: { $in: ["processing", "completed", "failed", "queued"] },
      $or: [{ signalAt: { $exists: false } }, { signalAt: { $lt: signalAt } }],
    }, {
      $set: { status: "recording", title, notes, signalAt, due: new Date(Date.now() + idleMs) },
      $unset: { lease: 1, transcript: 1, summary: 1, error: 1 },
    });
  } else if (action === "retry") {
    await Recording.updateOne({ ...owner, _id: id, status: "failed", bytes: { $gt: 0 } }, {
      $set: { status: "queued", due: new Date(), error: "" },
    });
  } else {
    const delay = action === "finish" ? 0 : action === "leave" ? closeDelayMs : idleMs;
    // Compare only signals from this browser, never use its clock for the deadline.
    const order = signalAt && action !== "finish" ? { $or: [{ signalAt: { $exists: false } }, { signalAt: { $lte: signalAt } }] } : {};
    await Recording.updateOne({ ...match, ...order }, { $set: {
      title, notes, ...(signalAt ? { signalAt } : {}), due: new Date(Date.now() + delay), ...(action === "finish" ? { status: "queued", finished: true } : {}),
    } });
  }
  return meetingStatus(owner, id);
}

async function segmentAudio(id: string, segment: string) {
  const chunks = await Chunk.find({ recording: id, segment }).sort({ seq: 1 }).select("audio seq").exec();
  if (!chunks.length) throw new AssistantError("Không tìm thấy tệp ghi âm.", 404);
  return Buffer.concat(chunks.map(chunk => chunk.audio));
}

export async function getMeetingAudio(owner: Owner, id: string, segment: string) {
  const row = await meetingStatus(owner, id);
  if (!row.segments.includes(segment)) throw new AssistantError("Không tìm thấy tệp ghi âm.", 404);
  return segmentAudio(id, segment);
}

// A tab cannot wait for network or AI work in pagehide. A durable deadline also
// handles crashes and a lease lets another API process recover an interrupted job.
export async function processDueMeeting(now = new Date()) {
  const lease = randomUUID();
  const row = await Recording.findOneAndUpdate({
    status: { $in: ["recording", "queued", "processing"] }, due: { $lte: now },
  }, { $set: { status: "processing", lease, due: new Date(now.getTime() + 600_000) } }, { returnDocument: "after", sort: { due: 1 } });
  if (!row) return false;
  const match = { _id: row._id, lease };
  if (!row.bytes) {
    await Recording.updateOne(match, { $set: { status: "failed", error: "Máy chủ chưa nhận được âm thanh trước khi phiên kết thúc." } });
    return true;
  }
  const renew = setInterval(() => {
    void Recording.updateOne(match, { $set: { due: new Date(Date.now() + 600_000) } }).catch(() => {});
  }, 60_000);
  try {
    const owner = { companyCode: row.companyCode, userId: row.userId };
    let transcript = row.transcript;
    if (!transcript) {
      const texts: string[] = [];
      for (const segment of [...row.segments].sort()) {
        const buffer = await segmentAudio(row._id, segment);
        const text = await transcribeAudioToText({ ...owner, fileName: "cuoc-hop-" + segment, buffer, meeting: true });
        if (text.trim()) texts.push(text);
      }
      if (!texts.length) {
        await Recording.updateOne(match, { $set: { status: "failed", error: "Không phát hiện lời nói." } });
        return true;
      }
      transcript = stripMeetingPromotion(texts.join("\n"));
      if (!transcript.trim()) throw new Error(unclearMeetingSpeech);
      const saved = await Recording.updateOne(match, { $set: { transcript } });
      if (!saved.matchedCount) return true;
      await saveMeetingTranscript({ ...owner, id: row._id, createdAt: row.createdAt, text: transcript })
        .catch(() => console.warn("[meeting] Không lưu được bản sao bản chép lời vào iGen Drive."));
    }
    const summary = await withAiUsage({ ...owner, creditOnly: true, assistantModel: DEFAULT_ASSISTANT_CHAT_MODEL }, () =>
      createMeetingMinutes(transcript!, row.notes, async (agent, messages) => {
        const { text } = await openrouterChat({
          model: DEFAULT_ASSISTANT_CHAT_MODEL,
          messages: [{ role: "system", content: [agent.instructions, agent.avoid, agent.tone].join("\n") }, ...messages],
        });
        if (!text.trim()) throw new Error("Empty meeting summary");
        return { reply: text };
      }));
    await Recording.updateOne(match, { $set: { status: "completed", summary, error: "" } });
  } catch (cause) {
    const error = cause instanceof Error && cause.message === unclearMeetingSpeech
      ? unclearMeetingSpeech : "Chưa tạo được biên bản. Vui lòng thử lại.";
    await Recording.updateOne(match, { $set: { status: "failed", error } });
  } finally { clearInterval(renew); }
  return true;
}

export function startMeetingWorker() {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try { await processDueMeeting(); }
    catch { console.error("[meeting] Không xử lý được hàng đợi ghi âm."); }
    finally { running = false; }
  }, 3000);
  timer.unref();
  return () => clearInterval(timer);
}
