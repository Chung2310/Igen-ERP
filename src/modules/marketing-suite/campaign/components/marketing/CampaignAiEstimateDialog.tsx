import { AlertTriangle, Info, Sparkles } from 'lucide-react';
import { ErpModal } from '../../../../../components/common/ErpModal';
import type { CampaignAiEstimate } from '../../../../../../shared/marketing-suite/subscription';

const format = new Intl.NumberFormat('vi-VN').format;

export function CampaignAiEstimateDialog({ estimate, mediaCount, onClose, onConfirm }: {
  estimate: CampaignAiEstimate;
  mediaCount: number;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { estimatedCalls, maximumCalls, remaining, totalSlots } = estimate;
  const balance = remaining - estimatedCalls;
  const breakdown = [
    ['Lập kế hoạch', estimate.planningCalls],
    ['Nghiên cứu', estimate.researchCalls],
    ['Tạo và chấm phương án', estimate.candidateCalls],
    ['Kiểm duyệt', estimate.verificationCalls],
    ['Tạo ảnh', estimate.imageCalls],
    ['Tạo video', estimate.videoCalls ?? 0],
    ['Tạo phụ đề', estimate.captionCalls],
  ] as const;

  return <ErpModal native title="Xác nhận lượt AI dự kiến" maxWidth="max-w-xl" onClose={onClose}
    className="flex flex-col overflow-hidden rounded-2xl [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-primary">
    <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-0.5 text-sm tabular-nums">
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-2 font-medium"><Sparkles size={18} aria-hidden="true" className="text-primary" />Dự kiến cho {format(totalSlots)} bài</p>
          <p className="font-semibold"><strong className="text-3xl">{format(estimatedCalls)}</strong> lượt AI</p>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-outline-variant pt-3">
          <div><dt className="text-xs text-on-surface-variant">Hiện có</dt><dd className="mt-1 font-semibold">{format(remaining)} lượt</dd></div>
          <div className="text-right"><dt className="text-xs text-on-surface-variant">{balance < 0 ? 'Còn thiếu' : 'Dự kiến còn lại'}</dt>
            <dd className="mt-1 font-semibold">{format(Math.abs(balance))} lượt</dd></div>
        </dl>
      </div>
      <section aria-label="Phân bổ lượt AI">
        <h4 className="mb-2 font-semibold">Phân bổ lượt AI</h4>
        <dl className="space-y-2">
          {breakdown.map(([label, count]) => <div key={label} className="grid grid-cols-12 items-center gap-2">
            <dt className="col-span-7 text-pretty text-on-surface-variant sm:col-span-5">{label}</dt>
            <dd className="col-span-5 flex items-center gap-2 sm:col-span-7">
              <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-container">
                <span className="block h-full rounded-full bg-primary" style={{ width: (count / Math.max(1, estimatedCalls)) * 100 + '%' }} />
              </span>
              <span className="min-w-10 text-right font-medium">{format(count)}<span className="sr-only"> lượt</span></span>
            </dd>
          </div>)}
        </dl>
      </section>
      <div className="space-y-2 rounded-xl bg-surface-container-low p-3 text-pretty text-sm">
        <p className="flex items-start gap-2"><Info size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
          <span>Nếu cần thêm một vòng tạo và chấm phương án, tổng dự kiến là <strong>{format(maximumCalls)} lượt</strong>.</span>
        </p>
        {remaining < maximumCalls && <p role="alert" className="flex items-start gap-2 font-medium text-error">
          <AlertTriangle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          {balance < 0 ? 'Chưa đủ lượt cho kế hoạch này.' : 'Nếu chạy thêm vòng này, bạn sẽ thiếu ' + format(maximumCalls - remaining) + ' lượt.'}
        </p>}
        <p className="text-xs leading-relaxed text-on-surface-variant">Mỗi lần AI xử lý thành công trừ 1 lượt. Lần lỗi không tính phí. Hệ thống không giữ trước lượt cho chiến dịch.</p>
      </div>
      {mediaCount > 0 && <p className="text-pretty">Hệ thống sẽ sao chép {format(mediaCount)} tệp vào các bài đã chọn.</p>}
      <details className="text-xs leading-relaxed text-on-surface-variant">
        <summary className="cursor-pointer rounded-md py-1 font-medium text-on-surface focus-visible:outline-2 focus-visible:outline-primary">Điều kiện chạy theo lịch</summary>
        <p className="mt-1 text-pretty">Khi đến lịch, bạn cần có đủ lượt từ gói còn hiệu lực hoặc Credit. Ước tính chưa bao gồm các lần chỉnh sửa hoặc bổ sung ảnh, video sau này.</p>
      </details>
    </div>
    <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-outline-variant pt-3 text-sm font-medium">
      <button type="button" onClick={onClose} className="rounded-lg border border-outline-variant px-3 py-2 hover:bg-surface-container-low">Quay lại</button>
      <button type="button" disabled={balance < 0} onClick={onConfirm} className="rounded-lg bg-primary px-3 py-2 text-on-primary enabled:hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">Xác nhận tạo chiến dịch</button>
    </footer>
  </ErpModal>;
}
