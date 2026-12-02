import type { AiUsageHistoryData, AiUsageHistoryEvent } from '../../../../../shared/marketing-suite/subscription';
import { AiUsageModel } from '../model/ai-subscription.model';

const usagePerPage = 20;

type Usage = {
  _id: { toString(): string };
  kind: string;
  model?: string;
  units: number;
  creditCost?: number;
  billingScope?: 'company' | 'user' | 'credit';
  status: 'reserved' | 'succeeded' | 'released';
  createdAt: Date;
  completedAt?: Date;
};

export function buildAiUsageHistoryFilter(companyCode: string, userId?: string) {
  return {
    companyCode: companyCode.trim().toUpperCase(),
    $or: [
      { billingScope: { $ne: 'user' as const } },
      ...(userId ? [{ billingScope: 'user' as const, userId }] : []),
    ],
  };
}

function toEvent(usage: Usage): AiUsageHistoryEvent {
  return {
    id: usage._id.toString(),
    kind: usage.kind,
    model: usage.model || null,
    units: usage.units,
    creditCost: usage.billingScope === 'credit' ? usage.creditCost ?? usage.units : null,
    billingScope: usage.billingScope || 'company',
    status: usage.status,
    createdAt: usage.createdAt.toISOString(),
    completedAt: usage.completedAt?.toISOString() || null,
  };
}

export async function getAiUsageHistory(companyCode: string, userId: string | undefined, requestedPage = 1): Promise<AiUsageHistoryData> {
  const filter = buildAiUsageHistoryFilter(companyCode, userId);
  const total = await AiUsageModel.countDocuments(filter);
  const totalPages = Math.max(1, Math.ceil(total / usagePerPage));
  const page = Math.min(Math.max(1, requestedPage), totalPages);
  const records = await AiUsageModel.find(filter)
    .select('_id kind model units creditCost billingScope status createdAt completedAt')
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * usagePerPage)
    .limit(usagePerPage)
    .lean() as Usage[];

  return { items: records.map(toEvent), page, totalPages, total };
}
