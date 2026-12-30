import type { AssistantReply } from "../../src/shared/assistant-workflow";

// The reverse proxy closes idle requests at 60s. Only hand off turns that
// the authenticated status endpoint can already see. Never replay the work.
export async function legalTurnResponse(
  work: Promise<AssistantReply>,
  readStatus: () => Promise<AssistantReply>,
): Promise<AssistantReply> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const checkpoint = new Promise<AssistantReply>(resolve => {
    timer = setTimeout(() => {
      void readStatus().then(status => {
        if (status.status === "processing") resolve(status);
        else resolve(work);
      }, () => resolve(work));
    }, 20_000);
  });
  try {
    return await Promise.race([work, checkpoint]);
  } finally {
    clearTimeout(timer);
  }
}
