import { WorkerNotificationModel } from "../models/worker-notification.model";
import { WorkerModel } from "../models/worker.model";
import type { WorkerScope } from "../contracts";

const scoped = (scope: WorkerScope) => ({ companyCode: scope.companyCode, ...(scope.branchId ? { branchId: scope.branchId } : {}) });
export async function listWorkerNotifications(scope: WorkerScope) { return (WorkerNotificationModel as any).find(scoped(scope)).sort({ createdAt: -1 }).lean(); }
export async function createWorkerNotification(scope: WorkerScope, input: { title: string; content: string; recipients?: string; channels?: string[] }) {
  const query: Record<string, unknown> = { ...scoped(scope), deletedAt: null };
  const recipientLabel = input.recipients?.trim() || "all";
  if (recipientLabel === "Lao động đang hoạt động") query.status = "active";
  else if (recipientLabel === "Lao động đang giao việc") query.status = "placed";
  else if (recipientLabel === "Lao động chính thức") query.laborType = "official";
  else if (recipientLabel === "Lao động thời vụ") query.laborType = "seasonal";
  else if (recipientLabel === "Lao động nước ngoài") query.laborType = "foreign";

  const recipientCount = await WorkerModel.countDocuments(query);
  return (WorkerNotificationModel as any).create({
    ...scoped(scope),
    title: input.title,
    content: input.content,
    recipients: recipientLabel,
    channels: input.channels?.length ? input.channels : ["in-app"],
    recipientCount,
    status: "sent",
  });
}
