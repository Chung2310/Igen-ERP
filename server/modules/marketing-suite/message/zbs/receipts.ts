import { ZbsBatchModel, ZbsReceiptModel } from "./model";
import { zbsProviderRequest } from "./provider";

export async function applyZbsReceipts(batchId: string) {
  const batch = await ZbsBatchModel.findById(batchId).lean();
  if (!batch) return;
  for (const row of batch.rows.filter(r => ["sending", "unknown", "accepted", "delivered"].includes(r.status))) {
    const keys: object[] = [{ trackingId: row.trackingId }];
    if (row.messageId) keys.push({ messageId: row.messageId });
    const receipts = await ZbsReceiptModel.find({ appId: batch.appId, oaId: batch.oaId, method: row.method, recipient: row.recipient, $or: keys }).sort({ status: 1 }).lean();
    for (const receipt of receipts) {
      const read = receipt.status === "read";
      await ZbsBatchModel.updateOne({ _id: batchId, rows: { $elemMatch: { id: row.id, status: { $in: read ? ["sending", "unknown", "accepted", "delivered"] : ["sending", "unknown", "accepted"] } } } }, {
        $set: { "rows.$.status": read ? "read" : "delivered", "rows.$.reason": "", "rows.$.messageId": receipt.messageId, statusSyncError: "",
          [read ? "rows.$.readAt" : "rows.$.deliveredAt"]: receipt.at?.toISOString() },
      });
    }
  }
}

const pendingStatus = { $elemMatch: { method: "phone", messageId: { $type: "string", $ne: "" }, status: { $in: ["accepted", "unknown"] } } };
export async function reconcileZbsBatch(companyCode: string, id: string) {
  // A shared cooldown also prevents UI retries and multiple workers from flooding Zalo.
  const now = new Date();
  const batch = await ZbsBatchModel.findOneAndUpdate({ _id: id, companyCode,
    $or: [{ nextStatusCheckAt: { $exists: false } }, { nextStatusCheckAt: { $lte: now } }],
  }, { $set: { nextStatusCheckAt: new Date(+now + 30000), lastReconciledAt: now } }, { returnDocument: "after" }).lean();
  if (!batch) return;
  let syncError = "";
  const rows = batch.rows.filter(row => row.method === "phone" && row.messageId && ["accepted", "unknown"].includes(row.status))
    .sort((a, b) => (a.statusCheckedAt || "").localeCompare(b.statusCheckedAt || "")).slice(0, 5);
  for (const row of rows) {
    const scope = { _id: batch._id, companyCode, rows: { $elemMatch: { id: row.id, status: { $in: ["accepted", "unknown"] } } } };
    try {
      const response = await zbsProviderRequest(companyCode, batch.oaId, `/message/status?${new URLSearchParams({ message_id: row.messageId!, phone: row.recipient })}`, undefined, false, batch.appId);
      const status = response.data?.status;
      const changes: Record<string, string> = { "rows.$.statusCheckedAt": new Date().toISOString() };
      if (status === 1) {
        changes["rows.$.status"] = "delivered"; changes["rows.$.reason"] = "";
        const at = new Date(Number(response.data?.delivery_time));
        if (Number.isFinite(+at) && +at > 0) changes["rows.$.deliveredAt"] = at.toISOString();
      } else if (status === 0) {
        changes["rows.$.status"] = "accepted"; changes["rows.$.reason"] = "";
      } else if (status === -1) {
        changes["rows.$.status"] = "unknown";
        changes["rows.$.reason"] = "Zalo chưa tìm thấy mã tin khi đối soát. Kiểm tra lại trước khi tạo lần gửi mới.";
      } else throw new Error("Zalo trả về trạng thái giao tin chưa xác định.");
      await ZbsBatchModel.updateOne(scope, { $set: changes });
    } catch (error) {
      syncError = error instanceof Error ? error.message.slice(0, 500) : "Chưa cập nhật được trạng thái từ Zalo.";
      await ZbsBatchModel.updateOne(scope, { $set: { "rows.$.statusCheckedAt": new Date().toISOString() } });
      break; // Permission/token errors apply to the whole OA, not just one recipient.
    }
  }
  await ZbsBatchModel.updateOne({ _id: batch._id, companyCode }, { $set: { statusSyncError: syncError } });
  await applyZbsReceipts(String(batch._id));
}

export async function reconcileNextZbsBatch() {
  const batch = await ZbsBatchModel.findOne({ rows: pendingStatus,
    $or: [{ nextStatusCheckAt: { $exists: false } }, { nextStatusCheckAt: { $lte: new Date() } }],
  }).sort({ lastReconciledAt: 1, updatedAt: 1 }).select("_id companyCode").lean();
  if (batch) await reconcileZbsBatch(batch.companyCode, String(batch._id));
}
