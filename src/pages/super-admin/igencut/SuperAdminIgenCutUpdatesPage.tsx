import React from "react";
import { PackageCheck, RefreshCw, Upload } from "lucide-react";
import { ErpCard, ErpInput, ErpPageHeader, erpInputClass } from "../../../modules/student-management/components/Erp/ErpUI";
import { cn } from "../../../modules/student-management/lib/utils";
import {
  superAdminIgenCutReleaseService,
  type SuperAdminIgenCutRelease,
} from "../../../services/superAdminIgenCutReleaseService";

const MAX_UPLOAD_BYTES = 1024 ** 3;
const VERSION_PATTERN = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;

const primaryButtonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-outline-variant bg-surface-container-low px-3 py-1.5 text-sm font-medium text-on-surface hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const fileInputClass = cn(erpInputClass(false), "h-auto min-h-10 cursor-pointer py-1.5 file:mr-3 file:rounded-sm file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-on-primary");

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

function installerError(file: File | null) {
  if (!file) return "Chọn bộ cài .exe cần phát hành.";
  if (!file.name.toLowerCase().endsWith(".exe")) return "Chỉ chấp nhận bộ cài Windows có đuôi .exe.";
  if (file.size === 0) return "Tệp bộ cài đang trống.";
  if (file.size > MAX_UPLOAD_BYTES) return "Bộ cài không được lớn hơn 1 GB.";
  return "";
}

function blockmapError(file: File | null, installer: File | null) {
  if (!file) return "";
  if (!file.name.toLowerCase().endsWith(".blockmap")) return "Tệp blockmap phải có đuôi .blockmap.";
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) return "Tệp blockmap không hợp lệ.";
  if (installer && file.name !== `${installer.name}.blockmap`) return `Chọn tệp ${installer.name}.blockmap đi kèm bộ cài.`;
  return "";
}

export function SuperAdminIgenCutUpdatesPage() {
  const [version, setVersion] = React.useState("");
  const [releaseNotes, setReleaseNotes] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [blockmap, setBlockmap] = React.useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = React.useState(0);
  const [releases, setReleases] = React.useState<SuperAdminIgenCutRelease[]>([]);
  const [loadingReleases, setLoadingReleases] = React.useState(true);
  const [loadingError, setLoadingError] = React.useState("");
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState("");
  const [uploadStatus, setUploadStatus] = React.useState("");
  const [versionError, setVersionError] = React.useState("");
  const [fileError, setFileError] = React.useState("");
  const [blockmapFileError, setBlockmapFileError] = React.useState("");
  const [refreshKey, setRefreshKey] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    setLoadingReleases(true);
    setLoadingError("");
    superAdminIgenCutReleaseService.list()
      .then(result => { if (active) setReleases(result); })
      .catch(error => { if (active) setLoadingError(error instanceof Error ? error.message : "Không thể tải danh sách phiên bản."); })
      .finally(() => { if (active) setLoadingReleases(false); });
    return () => { active = false; };
  }, [refreshKey]);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setUploadError("");
    setUploadStatus("");
    const validVersion = VERSION_PATTERN.test(version.trim());
    const nextFileError = installerError(file);
    const nextBlockmapError = blockmapError(blockmap, file);
    setVersionError(validVersion ? "" : "Nhập phiên bản theo dạng X.Y.Z, ví dụ 1.2.3.");
    setFileError(nextFileError);
    setBlockmapFileError(nextBlockmapError);
    if (!validVersion || nextFileError || nextBlockmapError || !file) {
      const invalidInputId = !validVersion
        ? "igencut-release-version"
        : nextFileError ? "igencut-release-file" : "igencut-release-blockmap";
      window.requestAnimationFrame(() => document.getElementById(invalidInputId)?.focus());
      return;
    }

    setUploading(true);
    setUploadStatus("Đang tải bộ cài lên và tạo metadata cập nhật…");
    try {
      const published = await superAdminIgenCutReleaseService.upload({
        version: version.trim(),
        releaseNotes: releaseNotes.trim(),
        installer: file,
        blockmap,
      });
      setUploadStatus(`Đã phát hành iGenCut ${published.version} cho Windows x64.`);
      setFile(null);
      setBlockmap(null);
      setFileInputKey(value => value + 1);
      setRefreshKey(value => value + 1);
    } catch (error) {
      setUploadStatus("");
      setUploadError(error instanceof Error ? error.message : "Không thể phát hành phiên bản iGenCut.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <section aria-label="Quản lý bản cập nhật iGenCut" className="mx-auto w-full max-w-7xl space-y-5 rounded-md bg-surface p-4 text-on-surface sm:p-6">
      <ErpPageHeader title="Bản cập nhật iGenCut" subtitle="Tải bộ cài Windows lên để phát hành phiên bản mới cho ứng dụng desktop." />

      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <ErpCard className="min-w-0 p-4 shadow-none sm:p-5">
          <form noValidate aria-busy={uploading} onSubmit={onSubmit} className="space-y-4">
            <h3 data-typography="section-title" className="text-balance text-lg font-semibold text-on-surface">Phát hành phiên bản mới</h3>

            <div className="grid gap-4 sm:grid-cols-2">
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

              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="igencut-release-file" className="text-xs font-medium text-on-surface">Bộ cài Windows (.exe)</label>
                <input
                  key={`installer-${fileInputKey}`}
                  id="igencut-release-file"
                  name="file"
                  type="file"
                  accept=".exe,application/vnd.microsoft.portable-executable"
                  required
                  aria-invalid={Boolean(fileError)}
                  aria-describedby={fileError ? "igencut-file-error" : "igencut-file-help"}
                  onChange={event => { setFile(event.target.files?.[0] || null); setFileError(""); }}
                  className={fileInputClass}
                />
                {fileError
                  ? <p id="igencut-file-error" className="text-xs text-error">{fileError}</p>
                  : <p id="igencut-file-help" className="text-xs text-on-surface-variant">Tệp AI-Editor-Studio-Setup-x.y.z.exe trong thư mục release, tối đa 1 GB.</p>}
                {file && <p className="truncate text-xs text-on-surface-variant">{file.name} · {formatSize(file.size)}</p>}
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="igencut-release-blockmap" className="text-xs font-medium text-on-surface">Tệp blockmap <span className="font-normal text-on-surface-variant">(không bắt buộc)</span></label>
                <input
                  key={`blockmap-${fileInputKey}`}
                  id="igencut-release-blockmap"
                  name="blockmap"
                  type="file"
                  accept=".blockmap"
                  aria-invalid={Boolean(blockmapFileError)}
                  aria-describedby={blockmapFileError ? "igencut-blockmap-error" : "igencut-blockmap-help"}
                  onChange={event => { setBlockmap(event.target.files?.[0] || null); setBlockmapFileError(""); }}
                  className={fileInputClass}
                />
                {blockmapFileError
                  ? <p id="igencut-blockmap-error" className="text-xs text-error">{blockmapFileError}</p>
                  : <p id="igencut-blockmap-help" className="text-xs text-on-surface-variant">Tệp .exe.blockmap đi kèm giúp máy người dùng chỉ tải phần thay đổi.</p>}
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
            </div>

            {uploadError && <p role="alert" className="rounded-md border border-error/30 bg-error-container p-3 text-pretty text-sm text-error">{uploadError}</p>}
            {uploadStatus && <p role="status" aria-live="polite" className="rounded-md border border-outline-variant bg-surface-container-low p-3 text-pretty text-sm text-on-surface">{uploadStatus}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-4">
              <p className="max-w-sm text-pretty text-xs text-on-surface-variant">Phiên bản mới phải lớn hơn phiên bản đang phát hành. Máy người dùng sẽ tự kiểm tra và tải về trong vòng 15 phút.</p>
              <button type="submit" disabled={uploading} className={primaryButtonClass}>
                <Upload aria-hidden="true" className="size-4" />
                {uploading ? "Đang phát hành…" : "Tải lên và phát hành"}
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
