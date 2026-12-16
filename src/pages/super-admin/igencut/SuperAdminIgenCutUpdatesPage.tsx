import React from "react";
import { CheckCircle2, PackageCheck, RefreshCw, RotateCcw, Upload } from "lucide-react";
import { ErpCard, ErpInput, ErpPageHeader, erpInputClass } from "../../../modules/student-management/components/Erp/ErpUI";
import { cn } from "../../../modules/student-management/lib/utils";
import {
  superAdminIgenCutReleaseService,
  type IgenCutPublishJob,
  type IgenCutUploadKind,
  type SuperAdminIgenCutRelease,
} from "../../../services/superAdminIgenCutReleaseService";

const MAX_UPLOAD_BYTES = 1024 ** 3;
const VERSION_PATTERN = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
const JOB_POLL_MS = 2000;

const primaryButtonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-outline-variant bg-surface-container-low px-3 py-1.5 text-sm font-medium text-on-surface hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const fileInputClass = cn(erpInputClass(false), "h-auto min-h-10 cursor-pointer py-1.5 file:mr-3 file:rounded-sm file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-on-primary disabled:cursor-not-allowed disabled:opacity-50");

function formatSize(size: number) {
  return size >= 1024 ** 3
    ? `${(size / 1024 ** 3).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} GB`
    : `${(size / 1024 ** 2).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} MB`;
}

function formatDate(value: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

function installerError(file: File) {
  if (!file.name.toLowerCase().endsWith(".exe")) return "Chỉ chấp nhận bộ cài Windows có đuôi .exe.";
  if (file.size === 0) return "Tệp bộ cài đang trống.";
  if (file.size > MAX_UPLOAD_BYTES) return "Bộ cài không được lớn hơn 1 GB.";
  return "";
}

function blockmapError(file: File, installer: File | null) {
  if (!file.name.toLowerCase().endsWith(".blockmap")) return "Tệp blockmap phải có đuôi .blockmap.";
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) return "Tệp blockmap không hợp lệ.";
  if (installer && file.name !== `${installer.name}.blockmap`) return `Chọn tệp ${installer.name}.blockmap đi kèm bộ cài.`;
  return "";
}

function uploadErrorMessage(error: unknown) {
  const status = (error as { status?: number }).status;
  if (status === 413) return "Máy chủ từ chối phần tải lên vì quá lớn. Kiểm tra cấu hình nginx cho /api/v1/super-admin/igencut-updates/.";
  if (status === 401 || status === 403) return "Phiên đăng nhập Super Admin đã hết hạn. Đăng nhập lại rồi bấm Tiếp tục tải lên.";
  if (status === undefined) return "Mất kết nối khi tải lên. Bấm Tiếp tục tải lên để gửi tiếp phần còn thiếu.";
  return error instanceof Error && error.message !== "Yêu cầu thất bại" ? error.message : "Không thể tải tệp lên.";
}

type UploadSlot = {
  file: File | null;
  status: "idle" | "uploading" | "ready" | "error";
  uploadedBytes: number;
  uploadId?: string;
  error: string;
  /** False for local validation errors, which need a different file rather than a retry. */
  canResume: boolean;
};

const emptySlot: UploadSlot = { file: null, status: "idle", uploadedBytes: 0, error: "", canResume: false };

function useChunkedUpload(kind: IgenCutUploadKind) {
  const [slot, setSlot] = React.useState<UploadSlot>(emptySlot);
  const controller = React.useRef<AbortController | null>(null);
  const slotRef = React.useRef(slot);
  slotRef.current = slot;

  React.useEffect(() => () => controller.current?.abort(), []);

  const start = React.useCallback(async (file: File, resumeId?: string) => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setSlot({ file, status: "uploading", uploadedBytes: 0, uploadId: resumeId, error: "", canResume: false });
    try {
      const upload = await superAdminIgenCutReleaseService.upload(
        kind,
        file,
        uploadedBytes => { if (!current.signal.aborted) setSlot(value => ({ ...value, uploadedBytes })); },
        current.signal,
        resumeId,
      );
      if (!current.signal.aborted) setSlot({ file, status: "ready", uploadedBytes: file.size, uploadId: upload.id, error: "", canResume: false });
    } catch (error) {
      if (current.signal.aborted) return;
      const uploadId = (error as { uploadId?: string }).uploadId || resumeId;
      const status = (error as { status?: number }).status;
      // A rejected file (4xx other than auth/timeouts) cannot succeed on retry; everything else can resume.
      const canResume = status === undefined || status >= 500 || [401, 403, 408, 429].includes(status);
      setSlot(value => ({ ...value, status: "error", uploadId, error: uploadErrorMessage(error), canResume }));
    }
  }, [kind]);

  const discard = React.useCallback(() => {
    controller.current?.abort();
    const previous = slotRef.current.uploadId;
    if (previous) void superAdminIgenCutReleaseService.discardUpload(previous);
    setSlot(emptySlot);
  }, []);

  const select = React.useCallback((file: File | null, validationError: string) => {
    discard();
    if (!file) return;
    if (validationError) {
      setSlot({ ...emptySlot, file, status: "error", error: validationError, canResume: false });
      return;
    }
    void start(file);
  }, [discard, start]);

  const resume = React.useCallback(() => {
    const { file, uploadId } = slotRef.current;
    if (file) void start(file, uploadId);
  }, [start]);

  // After a successful publish the server already removed the uploads, so only local state is cleared.
  const reset = React.useCallback(() => {
    controller.current?.abort();
    setSlot(emptySlot);
  }, []);

  return { slot, select, resume, discard, reset };
}

function UploadProgress({ id, slot, onResume }: { id: string; slot: UploadSlot; onResume: () => void }) {
  if (!slot.file || slot.status === "idle") return null;
  const percent = slot.file.size ? Math.min(100, Math.floor((slot.uploadedBytes / slot.file.size) * 100)) : 0;
  if (slot.status === "error" && !slot.canResume) {
    return <p id={id} role="alert" className="text-pretty text-xs text-error">{slot.error}</p>;
  }
  return (
    <div id={id} className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="min-w-0 truncate text-on-surface-variant">{slot.file.name}</span>
        <span className="shrink-0 tabular-nums text-on-surface-variant">{formatSize(slot.uploadedBytes)} / {formatSize(slot.file.size)}</span>
      </div>
      <div
        role="progressbar"
        aria-label={`Tiến độ tải ${slot.file.name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 overflow-hidden rounded-full bg-surface-container-high"
      >
        <div className={cn("h-full rounded-full transition-[width]", slot.status === "error" ? "bg-error" : "bg-primary")} style={{ width: `${percent}%` }} />
      </div>
      {slot.status === "uploading" && <p className="text-xs text-on-surface-variant" aria-live="polite">Đang tải lên · {percent}%</p>}
      {slot.status === "ready" && <p className="flex items-center gap-1 text-xs text-primary"><CheckCircle2 aria-hidden="true" className="size-3.5" />Đã tải lên xong</p>}
      {slot.status === "error" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="alert" className="text-pretty text-xs text-error">{slot.error}</p>
          {slot.canResume && <button type="button" onClick={onResume} className={secondaryButtonClass}><RotateCcw aria-hidden="true" className="size-4" />Tiếp tục tải lên</button>}
        </div>
      )}
    </div>
  );
}

export function SuperAdminIgenCutUpdatesPage() {
  const [version, setVersion] = React.useState("");
  const [releaseNotes, setReleaseNotes] = React.useState("");
  const [fileInputKey, setFileInputKey] = React.useState(0);
  const [releases, setReleases] = React.useState<SuperAdminIgenCutRelease[]>([]);
  const [loadingReleases, setLoadingReleases] = React.useState(true);
  const [loadingError, setLoadingError] = React.useState("");
  const [versionError, setVersionError] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState("");
  const [job, setJob] = React.useState<IgenCutPublishJob | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const installer = useChunkedUpload("installer");
  const blockmap = useChunkedUpload("blockmap");
  const { reset: resetInstaller } = installer;
  const { reset: resetBlockmap } = blockmap;

  const jobActive = job?.status === "queued" || job?.status === "processing";
  const uploading = installer.slot.status === "uploading" || blockmap.slot.status === "uploading";
  const blockmapReady = !blockmap.slot.file || blockmap.slot.status === "ready";
  const canPublish = installer.slot.status === "ready" && blockmapReady && !submitting && !jobActive;

  React.useEffect(() => {
    let active = true;
    setLoadingReleases(true);
    setLoadingError("");
    superAdminIgenCutReleaseService.list()
      .then(result => {
        if (!active) return;
        setReleases(result.releases);
        // Resume tracking a publish that is still running, e.g. after reloading the page.
        setJob(current => current ?? (result.job && (result.job.status === "queued" || result.job.status === "processing") ? result.job : null));
      })
      .catch(error => { if (active) setLoadingError(error instanceof Error ? error.message : "Không thể tải danh sách phiên bản."); })
      .finally(() => { if (active) setLoadingReleases(false); });
    return () => { active = false; };
  }, [refreshKey]);

  React.useEffect(() => {
    if (!job || !jobActive) return;
    let active = true;
    const timer = window.setTimeout(() => {
      superAdminIgenCutReleaseService.getJob(job.id)
        .then(next => {
          if (!active) return;
          setJob(next);
          if (next.status === "succeeded") {
            setVersion("");
            setReleaseNotes("");
            resetInstaller();
            resetBlockmap();
            setFileInputKey(value => value + 1);
            setRefreshKey(value => value + 1);
          }
        })
        // A transient polling failure is retried on the next tick by re-arming the same job.
        .catch(() => { if (active) setJob(value => value && { ...value }); });
    }, JOB_POLL_MS);
    return () => { active = false; window.clearTimeout(timer); };
  }, [job, jobActive, resetInstaller, resetBlockmap]);

  const onInstallerChange = (file: File | null) => {
    installer.select(file, file ? installerError(file) : "");
    if (blockmap.slot.file && file && blockmap.slot.file.name !== `${file.name}.blockmap`) {
      blockmap.discard();
      setFileInputKey(value => value + 1);
    }
  };

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError("");
    if (!VERSION_PATTERN.test(version.trim())) {
      setVersionError("Nhập phiên bản theo dạng X.Y.Z, ví dụ 1.2.3.");
      window.requestAnimationFrame(() => document.getElementById("igencut-release-version")?.focus());
      return;
    }
    if (!canPublish || !installer.slot.uploadId) return;
    setSubmitting(true);
    try {
      setJob(await superAdminIgenCutReleaseService.publish({
        version: version.trim(),
        releaseNotes: releaseNotes.trim(),
        installerUploadId: installer.slot.uploadId,
        blockmapUploadId: blockmap.slot.uploadId,
      }));
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Không thể bắt đầu phát hành.");
    } finally {
      setSubmitting(false);
    }
  };

  const publishHint = jobActive
    ? "Đang phát hành ở máy chủ. Bạn có thể rời trang, tiến trình vẫn tiếp tục."
    : uploading
      ? "Đợi tải tệp lên xong rồi mới phát hành được."
      : installer.slot.status !== "ready"
        ? "Chọn và tải bộ cài lên trước khi phát hành."
        : !blockmapReady
          ? "Tệp blockmap chưa tải lên xong. Bỏ chọn blockmap nếu không dùng."
          : "Phiên bản mới phải lớn hơn phiên bản đang phát hành. Máy người dùng tự tải về trong vòng 15 phút.";

  return (
    <section aria-label="Quản lý bản cập nhật iGenCut" className="mx-auto w-full max-w-7xl space-y-5 rounded-md bg-surface p-4 text-on-surface sm:p-6">
      <ErpPageHeader title="Bản cập nhật iGenCut" subtitle="Tải bộ cài Windows lên, sau đó phát hành phiên bản mới cho ứng dụng desktop." />

      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <ErpCard className="min-w-0 p-4 shadow-none sm:p-5">
          <form noValidate aria-busy={submitting || jobActive} onSubmit={onSubmit} className="space-y-4">
            <h3 data-typography="section-title" className="text-balance text-lg font-semibold text-on-surface">Phát hành phiên bản mới</h3>

            <fieldset disabled={jobActive} className="grid gap-4 sm:grid-cols-2">
              <legend className="sr-only">Thông tin phiên bản</legend>
              <div className="space-y-1">
                <label htmlFor="igencut-release-version" className="text-xs font-medium text-on-surface">Phiên bản</label>
                <ErpInput
                  id="igencut-release-version"
                  name="version"
                  value={version}
                  onChange={event => { setVersion(event.target.value); setVersionError(""); }}
                  placeholder="1.2.3"
                  autoComplete="off"
                  required
                  pattern="(0|[1-9][0-9]{0,7})\.(0|[1-9][0-9]{0,7})\.(0|[1-9][0-9]{0,7})"
                  aria-invalid={Boolean(versionError)}
                  aria-describedby={versionError ? "igencut-version-error" : "igencut-version-help"}
                />
                {versionError
                  ? <p id="igencut-version-error" className="text-xs text-error">{versionError}</p>
                  : <p id="igencut-version-help" className="text-xs text-on-surface-variant">Trùng với version trong package.json của iGenCut, ví dụ 0.3.16.</p>}
              </div>

              <div className="space-y-1">
                <p className="text-xs font-medium text-on-surface">Nền tảng</p>
                <p className="flex min-h-10 items-center text-sm text-on-surface-variant">Windows · x64</p>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="igencut-release-file" className="text-xs font-medium text-on-surface">Bộ cài Windows (.exe)</label>
                <input
                  key={`installer-${fileInputKey}`}
                  id="igencut-release-file"
                  name="file"
                  type="file"
                  accept=".exe,application/vnd.microsoft.portable-executable"
                  required
                  aria-invalid={installer.slot.status === "error"}
                  aria-describedby={installer.slot.file ? "igencut-file-status" : "igencut-file-help"}
                  onChange={event => onInstallerChange(event.target.files?.[0] || null)}
                  className={fileInputClass}
                />
                {installer.slot.file
                  ? <UploadProgress id="igencut-file-status" slot={installer.slot} onResume={installer.resume} />
                  : <p id="igencut-file-help" className="text-xs text-on-surface-variant">Tệp AI-Editor-Studio-Setup-x.y.z.exe trong thư mục release, tối đa 1 GB. Tệp sẽ tự tải lên ngay khi chọn.</p>}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="igencut-release-blockmap" className="text-xs font-medium text-on-surface">Tệp blockmap <span className="font-normal text-on-surface-variant">(không bắt buộc)</span></label>
                <input
                  key={`blockmap-${fileInputKey}`}
                  id="igencut-release-blockmap"
                  name="blockmap"
                  type="file"
                  accept=".blockmap"
                  aria-invalid={blockmap.slot.status === "error"}
                  aria-describedby={blockmap.slot.file ? "igencut-blockmap-status" : "igencut-blockmap-help"}
                  onChange={event => {
                    const file = event.target.files?.[0] || null;
                    blockmap.select(file, file ? blockmapError(file, installer.slot.file) : "");
                  }}
                  className={fileInputClass}
                />
                {blockmap.slot.file
                  ? <UploadProgress id="igencut-blockmap-status" slot={blockmap.slot} onResume={blockmap.resume} />
                  : <p id="igencut-blockmap-help" className="text-xs text-on-surface-variant">Tệp .exe.blockmap đi kèm giúp máy người dùng chỉ tải phần thay đổi.</p>}
                {blockmap.slot.file && (
                  <button type="button" onClick={() => { blockmap.discard(); setFileInputKey(value => value + 1); }} className="text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                    Bỏ chọn blockmap
                  </button>
                )}
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="igencut-release-notes" className="text-xs font-medium text-on-surface">Ghi chú phát hành <span className="font-normal text-on-surface-variant">(không bắt buộc)</span></label>
                <textarea
                  id="igencut-release-notes"
                  name="releaseNotes"
                  value={releaseNotes}
                  onChange={event => setReleaseNotes(event.target.value)}
                  maxLength={20_000}
                  rows={4}
                  className={cn(erpInputClass(false), "h-auto min-h-24 resize-y py-2")}
                />
              </div>
            </fieldset>

            {submitError && <p role="alert" className="rounded-md border border-error/30 bg-error-container p-3 text-pretty text-sm text-error">{submitError}</p>}
            {job && (
              <p
                role={job.status === "failed" ? "alert" : "status"}
                aria-live="polite"
                className={cn(
                  "rounded-md border p-3 text-pretty text-sm",
                  job.status === "failed" ? "border-error/30 bg-error-container text-error" : "border-outline-variant bg-surface-container-low text-on-surface",
                )}
              >
                {jobActive && <RefreshCw aria-hidden="true" className="mr-2 inline size-4 animate-spin motion-reduce:animate-none" />}
                {job.status === "failed" ? `Phát hành ${job.version} thất bại: ${job.message}` : job.message}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-4">
              <p id="igencut-publish-hint" className="max-w-sm text-pretty text-xs text-on-surface-variant">{publishHint}</p>
              <button type="submit" disabled={!canPublish} aria-describedby="igencut-publish-hint" className={primaryButtonClass}>
                <Upload aria-hidden="true" className="size-4" />
                {jobActive || submitting ? "Đang phát hành…" : "Phát hành"}
              </button>
            </div>
          </form>
        </ErpCard>

        <section aria-label="Phiên bản đang phát hành" aria-busy={loadingReleases} className="min-w-0 space-y-3">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <h3 data-typography="section-title" className="text-balance text-lg font-semibold text-on-surface">Đang phát hành</h3>
            <button type="button" onClick={() => setRefreshKey(value => value + 1)} disabled={loadingReleases} className={secondaryButtonClass}>
              <RefreshCw aria-hidden="true" className="size-4" />
              Tải lại
            </button>
          </header>

          {loadingReleases ? (
            <div role="status" className="space-y-2">
              <p className="text-sm text-on-surface-variant">Đang tải phiên bản đang phát hành…</p>
              <div aria-hidden="true" className="space-y-2 rounded-md border border-outline-variant bg-surface-container-lowest p-4"><div className="h-3 w-1/3 rounded-sm bg-surface-container-low" /><div className="h-3 w-1/2 rounded-sm bg-surface-container-low" /></div>
            </div>
          ) : loadingError ? (
            <ErpCard className="space-y-3 p-4 shadow-none">
              <p role="alert" className="text-pretty text-sm text-error">{loadingError}</p>
              <button type="button" onClick={() => setRefreshKey(value => value + 1)} className={secondaryButtonClass}>Thử tải lại</button>
            </ErpCard>
          ) : <ReleaseCard release={releases[0]} />}
        </section>
      </div>
    </section>
  );
}

function ReleaseCard({ release }: { release?: SuperAdminIgenCutRelease }) {
  return (
    <ErpCard className="min-w-0 space-y-2 p-4 shadow-none">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-on-surface">Windows · x64</p>
        {release && <PackageCheck aria-hidden="true" className="size-4 shrink-0 text-primary" />}
      </div>
      {release ? (
        <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
          <div><dt className="text-on-surface-variant">Phiên bản</dt><dd className="mt-0.5 font-semibold tabular-nums text-on-surface">{release.version}</dd></div>
          <div><dt className="text-on-surface-variant">Dung lượng</dt><dd className="mt-0.5 tabular-nums text-on-surface">{formatSize(release.size)}</dd></div>
          <div><dt className="text-on-surface-variant">Đã phát hành</dt><dd className="mt-0.5 tabular-nums text-on-surface">{formatDate(release.releaseDate)}</dd></div>
          <div><dt className="text-on-surface-variant">Tải phần thay đổi</dt><dd className="mt-0.5 text-on-surface">{release.hasBlockmap ? "Có blockmap" : "Không, tải toàn bộ"}</dd></div>
          {release.releaseNotes && <div className="sm:col-span-2"><dt className="text-on-surface-variant">Ghi chú</dt><dd className="mt-0.5 whitespace-pre-wrap break-words text-pretty text-on-surface">{release.releaseNotes}</dd></div>}
        </dl>
      ) : <p className="text-pretty text-xs text-on-surface-variant">Chưa có phiên bản nào được phát hành.</p>}
    </ErpCard>
  );
}
