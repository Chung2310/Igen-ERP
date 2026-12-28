import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../../../../../components/common/ConfirmDialog';
import { cn } from '../../../../student-management/lib/utils';
import { AssistantStudioBreadcrumb } from '../../../../../components/common/AssistantStudioBreadcrumb';
import { AssistantStudioHistoryAction, AssistantStudioHistoryDrawer } from '../../../../../components/common/AssistantStudioHistoryDrawer';
import { IGENCUT_RENDER_STYLE_LIBRARY } from '../../../../../../shared/marketing-suite/igencut-render-styles';
import { marketingCampaignService as api, type StudioRenderTask } from '../../services/marketingCampaignService';
import { draftStyle, prepareStudioVideo, RenderForm, type VideoDraft } from './CampaignRenderVideos';

const action = 'min-h-10 rounded-lg px-3 text-sm font-medium hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50';
function emptyVideo(): VideoDraft {
  return { key: crypto.randomUUID(), targets: '', style: 'amber-talk', notes: '' };
}

export function StudioVideoEditor({ onBack, onSelect, selecting }: { onBack: () => void; onSelect?: (url: string) => void; selecting?: boolean }) {
  const [draft, setDraft] = useState(emptyVideo);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [tasks, setTasks] = useState<StudioRenderTask[]>();
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [validationAlert, setValidationAlert] = useState<{ title: string; description: string } | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [notice, setNotice] = useState('');
  const [cancelTarget, setCancelTarget] = useState<StudioRenderTask>();
  const [updating, setUpdating] = useState(false);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (!historyOpen || updating) return;
    const controller = new AbortController();
    let timer: number | undefined;
    async function load() {
      try {
        const rows = await api.studioVideos(controller.signal);
        if (controller.signal.aborted) return;
        setTasks(rows);
        setHistoryError('');
        if (!rows.some(row => row.status === 'waiting' || row.status === 'running')) return;
      } catch {
        if (controller.signal.aborted) return;
        setHistoryError('Không tải được lịch sử dựng video.');
      }
      timer = window.setTimeout(load, 5000);
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [historyOpen, refresh, updating]);

  async function submit() {
    if (draft.style === 'dao-ly' && draft.notes.trim().length < 6) {
      setValidationAlert({
        title: 'Thiếu lời thoại AI',
        description: 'Mẫu Đạo lý cần có lời thoại AI (ít nhất 6 ký tự) trước khi dựng video. Vui lòng nhập lời thoại rồi thử lại.',
      });
      return;
    }
    if (draftStyle(draft)?.fromText && (draft.prompt?.trim().length || 0) < 4) {
      setValidationAlert({
        title: 'Thiếu nội dung slide',
        description: 'Vui lòng nhập nội dung slide (ít nhất 4 ký tự) trước khi dựng video.',
      });
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.submitStudioVideo(await prepareStudioVideo(draft));
      setDraft(emptyVideo());
      setNotice('Đã gửi video vào hàng đợi iGenCut.');
      if (onSelect) setHistoryOpen(true);
      setRefresh(n => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được video.');
    } finally { setBusy(false); }
  }

  async function updateTask(task: StudioRenderTask, mode: 'cancel' | 'retry') {
    setUpdating(true);
    setActionError('');
    try {
      if (mode === 'cancel') await api.cancelStudioVideo(task._id, task.generation);
      else await api.retryStudioVideo(task._id);
      setNotice('');
      setTasks(rows => rows?.map(row => row._id !== task._id ? row : {
        ...row, progress:0, status:mode === 'cancel' ? 'cancelled' : 'waiting',
        generation:mode === 'cancel' ? task.generation : task.generation + 1,
      }));
    } catch {
      setActionError(mode === 'cancel' ? 'Không thể hủy. Hãy kiểm tra trạng thái mới nhất của video.' : 'Không thể gửi lại video. Hãy làm mới lịch sử.');
    } finally {
      setCancelTarget(undefined);
      setUpdating(false);
      setRefresh(n => n + 1);
    }
  }

  return <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
    <div className="flex items-center justify-between gap-2">
      <AssistantStudioBreadcrumb title="Dựng video với iGenCut" onBack={onBack} />
      <AssistantStudioHistoryAction open={historyOpen} onClick={() => setHistoryOpen(true)} />
    </div>
    <section aria-label="Thiết lập video iGenCut" aria-busy={busy} className="mt-5 w-full min-w-0 space-y-4">
      <RenderForm standalone videoSourceOnly={!!onSelect} key={draft.key} rows={[draft]} labels={[]} count={1} busy={busy}
        change={rows => { setDraft(rows[0] ?? emptyVideo()); setError(''); setNotice(''); }} />
      {error && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}
      {notice && <p role="status" className="text-pretty text-sm">{notice}</p>}
      <button type="button" disabled={busy || draft.machine?.online === false || draft.unavailable} onClick={() => void submit()}
        className="min-h-11 w-full rounded-lg bg-primary px-4 text-sm font-medium text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50">
        {busy ? 'Đang gửi video…' : 'Dựng video'}
      </button>
    </section>
    <AssistantStudioHistoryDrawer open={historyOpen} title="Lịch sử dựng video" onClose={() => setHistoryOpen(false)}
      contentClassName="space-y-3 pt-3 text-sm"
      headerAction={<button type="button" className={action} disabled={updating} onClick={() => { setActionError(''); setRefresh(n => n + 1); }}>Làm mới</button>}>
        {actionError && <p role="alert" className="text-pretty text-error">{actionError}</p>}
        {historyError ? <p role="alert" className="text-pretty text-error">{historyError}</p>
          : !tasks ? <p role="status" className="text-pretty">Đang tải lịch sử…</p>
          : !tasks.length && <p className="text-pretty text-on-surface-variant">Chưa có video nào được gửi dựng.</p>}
        {tasks?.map(task => {
          const canCancel = (task.status === 'waiting' || task.status === 'running') && !task.finalizing;
          const canRetry = task.status === 'failed' || task.status === 'cancelled';
          return <article key={task._id} className="space-y-2 rounded-xl border border-outline-variant p-3">
          <h3 className="text-balance font-medium">{task.styleName || IGENCUT_RENDER_STYLE_LIBRARY.find(style => style.id === task.style)?.name || 'Video iGenCut'}</h3>
          <p className="text-pretty text-xs tabular-nums text-on-surface-variant">{new Date(task.createdAt).toLocaleString('vi-VN')} · {task.workerDeviceName || task.targetDeviceName || 'iGenCut'}</p>
          <span role="status" className="block tabular-nums">{task.status === 'done' ? 'Đã dựng xong' : task.status === 'cancelled' ? 'Đã hủy' : task.status === 'failed' ? 'Dựng thất bại' : task.finalizing ? 'Đang lưu video' : task.status === 'running' ? 'Đang dựng · ' + task.progress + '%' : 'Đang chờ máy dựng'}</span>
          {(canCancel || canRetry) && <button type="button" className={cn(action, canCancel && 'text-error')} disabled={updating}
            onClick={() => canCancel ? setCancelTarget(task) : void updateTask(task, 'retry')}>
            {canCancel ? 'Hủy dựng' : 'Dựng lại'}
          </button>}
          {task.status === 'done' && task.result && <>
            <video controls playsInline preload="none" className="max-h-80 w-full rounded-lg" src={task.result} aria-label="Video đã dựng" />
            {onSelect && <button type="button" className={action} disabled={selecting} aria-haspopup="dialog"
              onClick={() => { setHistoryOpen(false); onSelect(task.result!); }}>Dùng video này</button>}
            <a href={task.result} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center underline focus-visible:outline-2 focus-visible:outline-primary">Mở video trong thẻ mới</a>
          </>}
        </article>;
        })}
    </AssistantStudioHistoryDrawer>
    <ConfirmDialog native appearance="erp" isOpen={!!cancelTarget} title="Hủy dựng video?"
      description="Tiến độ hiện tại sẽ mất. Bạn có thể dựng lại từ đầu trong Lịch sử."
      cancelLabel="Tiếp tục dựng" confirmLabel="Hủy dựng" isSubmitting={updating}
      onClose={() => setCancelTarget(undefined)} onConfirm={() => cancelTarget && updateTask(cancelTarget, 'cancel')} />
    <ConfirmDialog
      native
      appearance="erp"
      tone="primary"
      isOpen={Boolean(validationAlert)}
      title={validationAlert?.title || ''}
      description={validationAlert?.description || ''}
      showCancel={false}
      confirmLabel="Đã hiểu"
      onClose={() => setValidationAlert(null)}
      onConfirm={() => setValidationAlert(null)}
    />
  </div>;
}
