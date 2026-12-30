import { useId, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import { TimeInput24 } from '../../../../../components/common/TimeInput24';
import { ErpModal } from '../../../../../components/common/ErpModal';
import { MarketingDialog } from '../../../shared/components/common/MarketingDialog';
import { cn } from '../../../../student-management/lib/utils';

type Schedule = Record<string, string[]>;
type Props = {
  dates: string[];
  defaults: string[];
  value: Schedule;
  onClose: () => void;
  onApply: (schedule: Schedule) => void;
};

const weekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', timeZone: 'UTC' });
const displayDate = (date: string) => date.split('-').reverse().join('/');
const secondary = 'inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-sm font-medium hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-50';

function nextTime(times: string[]) {
  const hour = Number(times[times.length - 1].slice(0, 2));
  const first = Math.min(hour + 2, 23);
  let candidate = first;
  while (times.includes(String(candidate).padStart(2, '0') + ':00')) candidate = (candidate + 1) % 24;
  return String(candidate).padStart(2, '0') + ':00';
}

export function CampaignDailyScheduleDialog({ dates, defaults, value, onClose, onApply }: Props) {
  const titleId = useId();
  const [draft, setDraft] = useState(value);
  const [page, setPage] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const start = page * 7;
  const visible = dates.slice(start, start + 7);
  const count = Object.keys(draft).length;
  const total = dates.reduce((sum, date) => sum + (draft[date] || defaults).length, 0);
  const duplicate = dates.find(date => draft[date] && new Set(draft[date]).size !== draft[date].length);

  function update(date: string, times?: string[]) {
    setDraft(current => {
      const next = { ...current };
      if (times) next[date] = times;
      else delete next[date];
      return next;
    });
  }

  return <MarketingDialog open labelledBy={titleId} onClose={onClose} className="p-2 sm:p-4">
    <section className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest text-sm text-on-surface shadow-xl [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-primary">
      <header className="shrink-0 border-b border-outline-variant p-4 sm:px-6">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id={titleId} className="text-balance text-lg font-semibold">Tùy chỉnh lịch từng ngày</h2>
            <p className="mt-1 text-pretty text-xs text-on-surface-variant">Mỗi ngày tối đa 5 bài</p>
          </div>
          <button type="button" aria-label="Đóng lịch từng ngày" onClick={onClose} className="rounded-lg p-2 hover:bg-surface-container"><X size={18} aria-hidden="true" /></button>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <p aria-live="polite" className="font-medium tabular-nums">{displayDate(visible[0])}{visible.length > 1 && ' – ' + displayDate(visible[visible.length - 1])}</p>
          {dates.length > 7 && <div className="flex gap-1">
            <button type="button" disabled={!page} aria-label="Tuần trước" className={secondary} onClick={() => setPage(page - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
            <button type="button" disabled={start + 7 >= dates.length} aria-label="Tuần sau" className={secondary} onClick={() => setPage(page + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
          </div>}
        </div>
      </header>
      <ul key={page} className="min-h-0 divide-y divide-outline-variant overflow-y-auto overscroll-contain">
        {visible.map(date => {
          const custom = !!draft[date];
          const times = draft[date] || defaults;
          const label = displayDate(date);
          return <li key={date} className={cn('grid grid-cols-2 items-center gap-2 px-4 py-3 sm:grid-cols-6 sm:gap-3 sm:px-6', custom && 'bg-primary/5')}>
            <div>
              <p className="font-semibold capitalize">{weekday.format(new Date(date))}</p>
              <p className="text-xs tabular-nums text-on-surface-variant">{label}</p>
            </div>
            <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-2 sm:col-span-4 sm:row-start-auto">
              {times.map((time, index) => custom ? <div key={index} className="flex items-center gap-1">
                <TimeInput24 variant="compact" className="w-24" ariaLabel={'Giờ đăng bài ' + (index + 1) + ' ngày ' + label} value={time}
                  onChange={next => update(date, times.map((item, i) => i === index ? next : item))} />
                {times.length > 1 && <button type="button" aria-label={'Gỡ giờ ' + time + ' ngày ' + label}
                  className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container hover:text-error"
                  onClick={() => update(date, times.filter((_, i) => i !== index))}><X size={15} aria-hidden="true" /></button>}
              </div> : <span key={index} className="rounded-lg bg-surface-container-low px-3 py-1.5 font-medium tabular-nums">{time}</span>)}
              {custom && times.length < 5 && <button type="button" className={secondary} aria-label={'Thêm khung giờ ngày ' + label}
                onClick={() => update(date, [...times, nextTime(times)])}><Plus size={15} aria-hidden="true" />Thêm giờ</button>}
            </div>
            <button type="button" aria-label={(custom ? 'Dùng giờ mặc định ngày ' : 'Tùy chỉnh ngày ') + label}
              className="cursor-pointer rounded-lg py-2 text-right text-xs font-medium no-underline transition-colors hover:text-primary"
              onClick={() => update(date, custom ? undefined : defaults)}>{custom ? 'Dùng giờ mặc định' : 'Tùy chỉnh'}</button>
          </li>;
        })}
      </ul>
      <footer className="shrink-0 space-y-3 border-t border-outline-variant p-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <p role="status" className="tabular-nums">{total} bài · {count}/{dates.length} ngày đã tùy chỉnh</p>
          {!!count && <button type="button" className="cursor-pointer rounded-lg py-1 text-error no-underline transition-opacity hover:opacity-80" onClick={() => setConfirmReset(true)}>Xóa tất cả tùy chỉnh</button>}
        </div>
        {duplicate && <p role="alert" className="text-pretty text-error">Giờ đăng ngày {displayDate(duplicate)} bị trùng. Hãy chọn giờ khác.</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondary}>Hủy</button>
          <button type="button" disabled={!!duplicate} onClick={() => onApply(draft)}
            className="rounded-lg bg-primary px-4 py-2 font-semibold text-on-primary enabled:hover:bg-primary/90 disabled:opacity-50">Áp dụng</button>
        </div>
      </footer>
    </section>
    {confirmReset && <ErpModal native title="Xóa tất cả tùy chỉnh?" onClose={() => setConfirmReset(false)}>
      <p className="text-pretty text-sm">Tất cả các ngày sẽ dùng lại giờ đăng mặc định.</p>
      <div className="flex justify-end gap-2">
        <button type="button" className={secondary} onClick={() => setConfirmReset(false)}>Giữ lại</button>
        <button type="button" className="rounded-lg bg-error px-4 py-2 text-sm font-medium text-on-error" onClick={() => { setDraft({}); setConfirmReset(false); }}>Xóa tùy chỉnh</button>
      </div>
    </ErpModal>}
  </MarketingDialog>;
}
