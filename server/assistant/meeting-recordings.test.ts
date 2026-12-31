import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { appendMeeting, beginMeeting, getMeetingAudio, listMeetings, meetingStatus, processDueMeeting, updateMeeting } from "./meeting-recordings";
import { transcribeAudioToText } from "./studio-transcription";
import { openrouterChat } from "../service/openrouter.service";

vi.mock("./studio-transcription", () => ({
  transcribeAudioToText: vi.fn(async ({ buffer }) => buffer.toString()),
  saveMeetingTranscript: vi.fn(async () => {}),
}));
vi.mock("../service/openrouter.service", () => ({ openrouterChat: vi.fn(async () => ({ text: "Biên bản đã tạo" })) }));
vi.mock("../modules/marketing-suite/shared/service/ai-subscription.service", () => ({ withAiUsage: (_owner: unknown, run: () => unknown) => run() }));

describe("server meeting recovery", () => {
  let mongo: MongoMemoryServer;
  const owner = { companyCode: "QA", userId: "alice" };
  const part = "1771000000000.webm";
  const later = "1771000005000.webm";
  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  }, 120000);
  afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); });

  it("recovers ordered audio from two tabs, tolerates retries and only summarizes once after the last tab leaves", async () => {
    const { id } = await beginMeeting(owner);
    await appendMeeting(owner, id, part, 1, Buffer.from("hai"));
    await appendMeeting(owner, id, part, 0, Buffer.from("một "));
    await appendMeeting(owner, id, part, 0, Buffer.from("một "));
    await updateMeeting(owner, id, "leave", "Họp nhóm", "");
    await updateMeeting(owner, id, "heartbeat", "Họp nhóm", "");
    expect(await processDueMeeting(new Date(Date.now() + 20000))).toBe(false);
    await appendMeeting(owner, id, later, 0, Buffer.from("ba"));
    await updateMeeting(owner, id, "leave", "Họp nhóm", "Ghi chú");
    const now = new Date(Date.now() + 20000);
    const processed = await Promise.all([processDueMeeting(now), processDueMeeting(now)]);
    expect(processed.filter(Boolean)).toHaveLength(1);
    expect(openrouterChat).toHaveBeenCalledOnce();
    expect(await meetingStatus(owner, id)).toMatchObject({ status: "completed", summary: "Biên bản đã tạo", transcript: "một hai\nba", notes: "Ghi chú" });
    expect((await getMeetingAudio(owner, id, part)).toString()).toBe("một hai");
    await expect(getMeetingAudio({ ...owner, userId: "bob" }, id, part)).rejects.toMatchObject({ status: 404 });
    await expect(meetingStatus({ ...owner, companyCode: "OTHER" }, id)).rejects.toMatchObject({ status: 404 });
    await expect(appendMeeting(owner, id, later, 1, Buffer.from("late"))).rejects.toMatchObject({ status: 409 });
  });

  it("keeps audio after a crash and allows retry if speech recognition fails", async () => {
    const { id } = await beginMeeting(owner);
    await appendMeeting(owner, id, part, 0, Buffer.from("lịch họp"));
    vi.mocked(transcribeAudioToText).mockRejectedValueOnce(new Error("offline"));
    await processDueMeeting(new Date(Date.now() + 120000));
    expect((await meetingStatus(owner, id)).status).toBe("failed");
    const row = (await listMeetings(owner)).find(item => item.id === id);
    expect(row).toMatchObject({ status: "failed", bytes: Buffer.byteLength("lịch họp") });
    expect(row).not.toHaveProperty("transcript");
    expect(await listMeetings({ ...owner, userId: "bob" })).toEqual([]);
    expect(await listMeetings({ ...owner, companyCode: "OTHER" })).toEqual([]);
    expect((await getMeetingAudio(owner, id, part)).toString()).toBe("lịch họp");
    await updateMeeting(owner, id, "retry", "", "");
    await processDueMeeting();
    expect((await meetingStatus(owner, id)).status).toBe("completed");
  });

  it("keeps silent audio available and skips empty segments in mixed meetings", async () => {
    const { id } = await beginMeeting(owner);
    await appendMeeting(owner, id, part, 0, Buffer.from("silent"));
    vi.mocked(transcribeAudioToText).mockResolvedValueOnce("");
    await updateMeeting(owner, id, "finish", "", "");
    await processDueMeeting();
    expect(await meetingStatus(owner, id)).toMatchObject({ status: "failed", error: expect.stringContaining("Không phát hiện lời nói") });
    expect((await getMeetingAudio(owner, id, part)).toString()).toBe("silent");
    await appendMeeting(owner, id, later, 0, Buffer.from("Họp sáng mai."), true);
    vi.mocked(transcribeAudioToText).mockResolvedValueOnce("");
    await processDueMeeting(new Date(Date.now() + 20000));
    expect(await meetingStatus(owner, id)).toMatchObject({ status: "completed", transcript: "Họp sáng mai." });
    expect(transcribeAudioToText).toHaveBeenLastCalledWith(expect.objectContaining({ meeting: true }));
  });

  it("starts minutes on last-tab close even when the last upload and an old heartbeat arrive later", async () => {
    const { id } = await beginMeeting(owner);
    await updateMeeting(owner, id, "leave", "Chốt lịch", "Đã duyệt", 200);
    await appendMeeting(owner, id, part, 0, Buffer.from("Phần cuối"));
    await updateMeeting(owner, id, "heartbeat", "Cũ", "", 100);
    expect(await processDueMeeting(new Date(Date.now() + 3500))).toBe(true);
    expect(await meetingStatus(owner, id)).toMatchObject({
      status: "completed", title: "Chốt lịch", notes: "Đã duyệt", transcript: "Phần cuối", summary: "Biên bản đã tạo",
    });
  });

  it("continues an idle recording with late audio but never reopens an explicitly finished one", async () => {
    const { id } = await beginMeeting(owner);
    await appendMeeting(owner, id, part, 0, Buffer.from("Đầu "));
    await updateMeeting(owner, id, "heartbeat", "", "", 100);
    await processDueMeeting(new Date(Date.now() + 120000));
    expect((await meetingStatus(owner, id)).status).toBe("completed");
    expect((await updateMeeting(owner, id, "resume", "", "", 99))).toMatchObject({ status: "completed" });
    expect((await updateMeeting(owner, id, "resume", "", "", 200))).toMatchObject({ status: "recording" });
    await appendMeeting(owner, id, part, 1, Buffer.from("cuối"));
    await updateMeeting(owner, id, "finish", "", "", 300);
    await processDueMeeting();
    expect(await updateMeeting(owner, id, "resume", "", "", 400)).toMatchObject({ status: "completed", transcript: "Đầu cuối" });
  });

  it("discards cancelled audio without invoking the worker", async () => {
    const { id } = await beginMeeting(owner);
    await appendMeeting(owner, id, part, 0, Buffer.from("x"));
    await updateMeeting(owner, id, "cancel", "", "");
    expect(await processDueMeeting(new Date(Date.now() + 120000))).toBe(false);
    await expect(getMeetingAudio(owner, id, part)).rejects.toMatchObject({ status: 404 });
  });

  it("restores audio stranded on a closed tab without duplicating acknowledged chunks or rerunning a completed job twice", async () => {
    const { id } = await beginMeeting(owner);
    await appendMeeting(owner, id, part, 0, Buffer.from("Đầu "));
    await updateMeeting(owner, id, "leave", "Họp", "");
    await processDueMeeting(new Date(Date.now() + 20000));
    expect((await meetingStatus(owner, id)).status).toBe("completed");
    const duplicate = await appendMeeting(owner, id, part, 0, Buffer.from("Đầu "), true);
    expect(duplicate.added).toBe(false);
    expect((await meetingStatus(owner, id)).status).toBe("completed");
    await expect(appendMeeting({ ...owner, userId: "bob" }, id, part, 1, Buffer.from("x"), true)).rejects.toMatchObject({ status: 409 });
    await appendMeeting(owner, id, part, 1, Buffer.from("cuối"), true);
    expect((await meetingStatus(owner, id)).status).toBe("queued");
    await processDueMeeting(new Date(Date.now() + 20000));
    expect(await meetingStatus(owner, id)).toMatchObject({ status: "completed", transcript: "Đầu cuối" });
    expect((await getMeetingAudio(owner, id, part)).toString()).toBe("Đầu cuối");
    expect(await processDueMeeting(new Date(Date.now() + 30000))).toBe(false);
  });
});
