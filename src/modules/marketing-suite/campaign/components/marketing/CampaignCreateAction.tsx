import { useEffect, useId, useState } from 'react';
import { marketingCampaignService, type CreateMarketingCampaignInput } from '../../services/marketingCampaignService';
import type { CampaignAiEstimate } from '../../../../../../shared/marketing-suite/subscription';

const format = new Intl.NumberFormat('vi-VN').format;

export function CampaignCreateAction({ input, onCredits, loading, scheduleInvalid, label, onCreate }: {
  onCredits?: (value: Record<number, number>) => void;
  input: CreateMarketingCampaignInput;
  loading: boolean;
  scheduleInvalid: boolean;
  label: string;
  onCreate: (input: CreateMarketingCampaignInput) => Promise<void>;
}) {
  const id = useId();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; estimate?: CampaignAiEstimate; error?: string }>();
  const tooLong = input.sourceBrief.length > 30000;
  // Serialize only the estimate payload, without file contents or upload state.
  const key = scheduleInvalid || tooLong ? '' : JSON.stringify(input);
  useEffect(() => {
    if (!key) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const estimate = await marketingCampaignService.estimateAi(JSON.parse(key));
        if (active) setResult({ key, estimate });
      } catch (cause) {
        if (active) setResult({ key, error: cause instanceof Error ? cause.message : 'Không tính được Credit dự kiến.' });
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [key, attempt]);

  const current = result?.key === key ? result : undefined;
  const estimate = current?.estimate;
  useEffect(() => onCredits?.(Object.fromEntries((estimate?.studioCredits ?? []).map(item => [item.post, item.credits]))), [estimate, onCredits]);
  const insufficient = estimate && estimate.remaining < (estimate.usesCredits ? estimate.estimatedCredits : estimate.estimatedCalls);
  const error = tooLong ? 'Hãy rút gọn nội dung và tài liệu đính kèm xuống tối đa 30.000 ký tự.' : current?.error;
  return <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-2">
    <div id={id} className="min-w-0 text-right text-sm tabular-nums">
      {error ? <div className="flex flex-wrap items-center justify-end gap-2">
        <p role="alert" className="text-pretty wrap-anywhere text-error">{error}</p>
        {!tooLong && <button type="button" onClick={() => { setResult(undefined); setAttempt(value => value + 1); }}
          className="rounded-lg border border-outline-variant px-3 py-2 font-medium hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary">Thử lại</button>}
      </div> : !scheduleInvalid && <div role="status">
        {estimate ? <>
          <p className="text-pretty text-on-surface-variant">Dự kiến <strong className="text-on-surface">{format(estimate.estimatedCredits)} Credit</strong></p>
          {!!input.studioPlans?.length && <p className="text-xs text-on-surface-variant">
            Trong đó {estimate.imageCalls} ảnh · {estimate.videoCalls} video{estimate.mediaCredits != null && ' · ' + format(estimate.mediaCredits) + ' Credit'}
          </p>}
          {!!estimate.videoExtensionCredits && <p className="max-w-md text-pretty text-xs text-on-surface-variant">Tạm tính 1 đoạn cho mỗi video AI. Nếu kịch bản dài, AI tự nối tối đa 8 đoạn/video. Tổng phí nối thêm tối đa {format(estimate.videoExtensionCredits)} Credit.</p>}
          {insufficient && <p className="text-pretty text-xs text-error">Không đủ {estimate.usesCredits ? 'Credit' : 'lượt AI'} để tạo.</p>}
        </> : <span className="text-on-surface-variant">Đang tính Credit…</span>}
      </div>}
    </div>
    <button type="button" aria-describedby={id} disabled={loading || !estimate || insufficient}
      onClick={() => void onCreate(input)}
      className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary enabled:hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50">
      {label}
    </button>
  </div>;
}
