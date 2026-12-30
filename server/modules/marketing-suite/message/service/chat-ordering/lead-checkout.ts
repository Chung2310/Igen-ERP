import { isTransactionConfirmationRequest, isSimpleAcknowledgement } from "../chat-context";
import { messengerOrderService } from "../messenger-order.service";
import type { ChatOrderFlowInput, ChatOrderFlowReply, LeadIntakeContext } from "./core/types";

// A completed Lead is not consent to an order. Only accept a direct answer to
// the shop's final order summary, never a pickup acknowledgement or a retry.
export async function confirmLeadOrder(input: ChatOrderFlowInput, lead?: LeadIntakeContext): Promise<ChatOrderFlowReply | undefined> {
  if (input.platform !== "facebook" || input.simulationMode || input.retryIntake || input.imageUrls.length
    || lead?.status !== "complete" || lead.collectionMode || lead.missingRequiredFields.length) return;
  const summary = input.history?.at(-1)?.text || "";
  if (!isTransactionConfirmationRequest(input.history) || !/(?:^|\s)(?:chốt|nhận|đặt)\s+đơn(?:\s|[.!?,]|$)/iu.test(summary)) return;
  const answer = input.message.trim();
  if (!isSimpleAcknowledgement(answer)
    && !/^(?:đúng rồi|xác nhận|chốt|ok chốt|oke chốt)(?: đơn)?(?: nhé| em| ạ| giúp anh| giúp chị)*[.!]*$/iu.test(answer)) return;
  const order = await messengerOrderService.captureConfirmedOrder(input.pageId, input.conversationId,
    input.messageId, answer, "", { companyCode: input.companyCode, summary });
  if (!order || order.status === "draft" || order.isSimulation || order.companyCode !== input.companyCode) return;
  const base = { draftId: order.orderId, revision: 1, isMock: false };
  const payment = await messengerOrderService.getDepositRequest(order.orderId);
  if (!payment) return { ...base, text: "Đơn hàng của mình đã được ghi nhận ạ." };
  const qr = await messengerOrderService.getDepositPaymentQr(order.orderId);
  return { ...base, text: payment, qrUrl: qr?.imageUrl, depositOrderId: order.orderId };
}
