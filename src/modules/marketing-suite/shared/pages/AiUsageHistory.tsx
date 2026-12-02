import { useEffect, useRef, useState } from 'react';
import { Activity, AlertCircle, CheckCircle2, Clock3, RefreshCw, RotateCcw } from 'lucide-react';
import { Pagination } from '../../../../components/common/Pagination';
import { getAiUsageHistory, type AiUsageHistoryData } from '../../../../services/aiSubscriptionService';

const date = (value: string) => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const number = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
const kindName: Record<string, string> = {
  text: 'Chat AI', image: 'Tạo ảnh', video: 'Tạo video', speech: 'Nhận diện giọng nói',
  voice: 'Tạo giọng nói', voice_preview: 'Nghe thử giọng nói', assistant_operation: 'Thao tác trợ lý',
};
const scopeName = { company: 'Gói doanh nghiệp', user: 'Gói cá nhân', credit: 'Credit đã nạp' } as const;

function statusName(item: AiUsageHistoryData['items'][number]) {
  if (item.status === 'succeeded') return 'Thành công';
  if (item.status === 'reserved') return 'Đang xử lý';
  return item.billingScope === 'credit' ? 'Đã hoàn Credit' : 'Đã hoàn lượt';
}

function UsageCost({ item }: { item: AiUsageHistoryData['items'][number] }) {
  if (item.billingScope === 'credit') {
    const cost = item.creditCost ?? item.units;
    return <span className="font-semibold tabular-nums">{item.status === 'released' ? '+' : '−'}{number(cost)} Credit</span>;
  }
  return <span className="tabular-nums">{number(item.units)} lượt</span>;
}

export default function AiUsageHistory({ enabled, refreshKey }: { enabled: boolean; refreshKey: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const requestKey = JSON.stringify([refreshKey, page, retry]);
  const [result, setResult] = useState<{ key: string; data?: AiUsageHistoryData; error?: string } | null>(null);
  const loading = !enabled || result?.key !== requestKey;
  const data = result?.key === requestKey ? result.data : undefined;
  const error = result?.key === requestKey ? result.error : '';

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void getAiUsageHistory(page, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResult({ key: requestKey, data }); })
      .catch(cause => { if (!controller.signal.aborted) setResult({ key: requestKey, error: cause instanceof Error ? cause.message : 'Không thể tải lịch sử sử dụng AI.' }); });
    return () => controller.abort();
  }, [enabled, requestKey, page]);

  return <section className="ai-subscription-panel overflow-hidden" aria-labelledby="ai_usage_history_title" aria-busy={loading}>
    <header className="border-b border-outline-variant px-4 py-4 sm:px-5">
      <h2 ref={heading} tabIndex={-1} id="ai_usage_history_title" className="flex items-center gap-2 text-balance text-base font-semibold focus-visible:outline-2 focus-visible:outline-primary">
        <Activity className="size-4 text-primary" aria-hidden="true" />Lịch sử sử dụng AI
      </h2>
      <p className="mt-1 text-pretty text-xs text-on-surface-variant">Hiển thị lượt gói đã dùng và Credit được giữ, trừ hoặc hoàn.</p>
    </header>
    {loading ? <div role="status" className="space-y-3 p-4"><p className="sr-only">Đang tải lịch sử sử dụng AI…</p>{[0, 1, 2].map(row => <div key={row} aria-hidden="true" className="ai-subscription-skeleton h-12 rounded-lg" />)}</div>
      : error ? <div role="alert" className="flex items-start gap-3 p-5 text-sm"><AlertCircle className="mt-0.5 size-4 shrink-0 text-error" aria-hidden="true" /><div><p className="text-pretty text-error">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)} className="ai-subscription-back mt-1"><RefreshCw className="size-4" aria-hidden="true" />Tải lại lịch sử</button></div></div>
          : !data?.items.length ? <div className="px-5 py-10 text-center"><Activity className="mx-auto size-7 text-on-surface-variant" aria-hidden="true" /><h3 className="mt-3 text-balance text-sm font-semibold">Chưa có lượt sử dụng AI</h3><p className="mt-2 text-pretty text-sm text-on-surface-variant">Thực hiện một lượt chat hoặc tác vụ AI để bắt đầu ghi nhận.</p></div>
          : <>
            <div className="hidden overflow-x-auto lg:block"><table className="w-full min-w-[780px] text-left text-sm">
              <caption className="sr-only">Lịch sử chat, tạo nội dung và thao tác bằng AI</caption>
              <thead className="bg-surface text-xs text-on-surface-variant"><tr>
                <th scope="col" className="whitespace-nowrap px-5 py-3 font-medium">Thời gian</th><th scope="col" className="px-4 py-3 font-medium">Chức năng / model</th><th scope="col" className="px-4 py-3 font-medium">Nguồn</th><th scope="col" className="px-4 py-3 text-right font-medium">Chi phí</th><th scope="col" className="px-5 py-3 font-medium">Trạng thái</th>
              </tr></thead>
              <tbody className="divide-y divide-outline-variant">{data.items.map(item => <tr key={item.id} className="hover:bg-surface">
                <td className="whitespace-nowrap px-5 py-3 text-xs tabular-nums text-on-surface-variant"><time dateTime={item.createdAt}>{date(item.createdAt)}</time></td>
                <td className="max-w-80 break-words px-4 py-3"><p className="font-medium">{kindName[item.kind] || item.kind}</p>{item.model && <p className="mt-1 break-all text-xs text-on-surface-variant">{item.model}</p>}</td>
                <td className="whitespace-nowrap px-4 py-3 text-xs">{scopeName[item.billingScope]}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right text-xs"><UsageCost item={item} /></td>
                <td className="whitespace-nowrap px-5 py-3"><span className="inline-flex items-center gap-1.5 text-xs"><StatusIcon status={item.status} />{statusName(item)}</span></td>
              </tr>)}</tbody>
            </table></div>
            <ul aria-label="Các lượt sử dụng AI" className="divide-y divide-outline-variant lg:hidden">{data.items.map(item => <li key={item.id} className="space-y-2 px-4 py-4 sm:px-5">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words text-sm font-medium">{kindName[item.kind] || item.kind}</p>{item.model && <p className="mt-1 break-all text-xs text-on-surface-variant">{item.model}</p>}</div><span className="inline-flex shrink-0 items-center gap-1 text-xs"><StatusIcon status={item.status} />{statusName(item)}</span></div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant"><time dateTime={item.createdAt} className="tabular-nums">{date(item.createdAt)}</time><span>{scopeName[item.billingScope]} · <UsageCost item={item} /></span></div>
            </li>)}</ul>
            {data.totalPages > 1 && <nav aria-label="Phân trang lịch sử sử dụng AI" className="border-t border-outline-variant px-3 py-2"><Pagination key={data.page} currentPage={data.page} totalPages={data.totalPages} onPageChange={value => { setPage(value); heading.current?.focus(); }} /></nav>}
          </>}
  </section>;
}

function StatusIcon({ status }: { status: AiUsageHistoryData['items'][number]['status'] }) {
  if (status === 'succeeded') return <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />;
  if (status === 'released') return <RotateCcw className="size-4 text-on-surface-variant" aria-hidden="true" />;
  return <Clock3 className="size-4 text-on-surface-variant" aria-hidden="true" />;
}
