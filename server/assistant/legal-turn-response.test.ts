import { afterEach, expect, it, vi } from "vitest";
import { legalTurnResponse } from "./legal-turn-response";
import type { AssistantReply } from "../../src/shared/assistant-workflow";

afterEach(()=>vi.useRealTimers());
const done:AssistantReply={status:"completed",reply:"Kết quả"};
it("keeps short replies and errors on the original request",async()=>{
  vi.useFakeTimers();
  const read=vi.fn();
  expect(await legalTurnResponse(Promise.resolve(done),read)).toEqual(done);
  await expect(legalTurnResponse(Promise.reject(Error("permission")),read)).rejects.toThrow("permission");
  expect(vi.getTimerCount()).toBe(0);
  expect(read).not.toHaveBeenCalled();
});
it("returns persisted progress before the gateway timeout without cancelling the turn",async()=>{
  vi.useFakeTimers();
  let finish!:(value:AssistantReply)=>void;
  const work=new Promise<AssistantReply>(resolve=>{finish=resolve});
  const read=vi.fn().mockResolvedValue({status:"processing",legalStage:"verifying",reply:"Đang kiểm tra"});
  const response=legalTurnResponse(work,read);
  await vi.advanceTimersByTimeAsync(20000);
  expect(await response).toMatchObject({status:"processing",legalStage:"verifying"});
  finish(done);
  expect(await work).toBe(done);
  expect(read).toHaveBeenCalledOnce();
});
it("does not advertise a turn when status is unavailable",async()=>{
  vi.useFakeTimers();
  const response=legalTurnResponse(new Promise<AssistantReply>(resolve=>setTimeout(()=>resolve(done),25000)),vi.fn().mockRejectedValue(Error("missing")));
  await vi.advanceTimersByTimeAsync(25000);
  expect(await response).toBe(done);
});
