import React from "react";
import { PackageCheck, RefreshCw, Upload } from "lucide-react";
import { ErpCard, ErpInput, ErpPageHeader, ErpSelect, erpInputClass } from "../../../modules/student-management/components/Erp/ErpUI";
import { cn } from "../../../modules/student-management/lib/utils";
import {
  superAdminIgenCutReleaseService,
  type IgenCutArchitecture,
  type IgenCutPlatform,
  type SuperAdminIgenCutRelease,
} from "../../../services/superAdminIgenCutReleaseService";

const MAX_UPLOAD_BYTES = 1024 ** 3;
const VERSION_PATTERN = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
const targets: Array<{ platform: IgenCutPlatform; arch: IgenCutArchitecture; label: string }> = [
  { platform: "win32", arch: "x64", label: "Windows · x64" },
  { platform: "darwin", arch: "x64", label: "macOS · Intel (x64)" },
  { platform: "darwin", arch: "arm64", label: "macOS · Apple Silicon (arm64)" },
];

const primaryButtonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-outline-variant bg-surface-container-low px-3 py-1.5 text-sm font-medium text-on-surface hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";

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

function latestForTarget(releases: SuperAdminIgenCutRelease[], platform: IgenCutPlatform, arch: IgenCutArchitecture) {
  return releases.find(release => release.platform === platform && release.arch === arch);
}

export function SuperAdminIgenCutUpdatesPage() {
  const [version, setVersion] = React.useState("");
  const [platform, setPlatform] = React.useState<IgenCutPlatform>("win32");
  const [arch, setArch] = React.useState<IgenCutArchitecture>("x64");
  const [releaseNotes, setReleaseNotes] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = React.useState(0);
  const [releases, setReleases] = React.useState<SuperAdminIgenCutRelease[]>([]);
  const [loadingReleases, setLoadingReleases] = React.useState(true);
  const [loadingError, setLoadingError] = React.useState("");
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState("");
  const [uploadStatus, setUploadStatus] = React.useState("");
  const [versionError, setVersionError] = React.useState("");
  const [fileError, setFileError] = React.useState("");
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

  const onPlatformChange = (value: IgenCutPlatform) => {
    setPlatform(value);
    setArch(value === "win32" ? "x64" : "arm64");
  };

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setUploadError("");
    setUploadStatus("");
    const validVersion = VERSION_PATTERN.test(version.trim());
    const validFile = Boolean(file) && file!.size > 0 && file!.size <= MAX_UPLOAD_BYTES && file!.name.toLowerCase().endsWith(".zip");
    setVersionError(validVersion ? "" : "Nhập phiên bản theo dạng X.Y.Z, ví dụ 1.2.3.");
    setFileError(!file
      ? "Chọn tệp ZIP cần phát hành."
      : file.size > MAX_UPLOAD_BYTES
        ? "Tệp ZIP không được lớn hơn 1 GB."
        : file.size === 0
          ? "Tệp ZIP đang trống."
          : !file.name.toLowerCase().endsWith(".zip")
            ? "Chỉ chấp nhận tệp có đuôi .zip."
            : "");
    if (!validVersion || !validFile || !file) {
      const invalidInputId = !validVersion ? "igencut-release-version" : "igencut-release-file";
      window.requestAnimationFrame(() => document.getElementById(invalidInputId)?.focus());
      return;
    }

    setUploading(true);
    setUploadStatus("Đang tải ZIP lên và tạo metadata cập nhật…");
    try {
      const published = await superAdminIgenCutReleaseService.upload({
        platform,
        arch,
        version: version.trim(),
        releaseNotes: releaseNotes.trim(),
        file,
      });
      setUploadStatus(`Đã phát hành iGenCut ${published.version} cho ${platform === "win32" ? "Windows" : "macOS"} / ${arch}.`);
      setFile(null);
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
      <ErpPageHeader title="Bản cập nhật iGenCut" subtitle="Tải gói ZIP lên để phát hành phiên bản cho ứng dụng desktop." />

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
                  : <p id="igencut-version-help" className="text-xs text-on-surface-variant">Dạng X.Y.Z, ví dụ 1.2.3.</p>}
              </div>

              <div className="space-y-1">
                <label htmlFor="igencut-release-platform" className="text-xs font-medium text-on-surface">Nền tảng</label>
                <ErpSelect id="igencut-release-platform" name="platform" value={platform} onChange={event => onPlatformChange(event.target.value as IgenCutPlatform)}>
                  <option value="win32">Windows</option>
                  <option value="darwin">macOS</option>
                </ErpSelect>
              </div>

              <div className="space-y-1">
                <label htmlFor="igencut-release-architecture" className="text-xs font-medium text-on-surface">Kiến trúc</label>
                <ErpSelect id="igencut-release-architecture" name="arch" value={arch} onChange={event => setArch(event.target.value as IgenCutArchitecture)}>
                  {platform === "win32"
                    ? <option value="x64">x64</option>
                    : <><option value="arm64">Apple Silicon (arm64)</option><option value="x64">Intel (x64)</option></>}
                </ErpSelect>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="igencut-release-file" className="text-xs font-medium text-on-surface">Gói ZIP</label>
                <input
                  key={fileInputKey}
                  id="igencut-release-file"
                  name="file"
                  type="file"
                  accept=".zip,application/zip"
                  required
                  aria-invalid={Boolean(fileError)}
                  aria-describedby={fileError ? "igencut-file-error" : "igencut-file-help"}
                  onChange={event => { setFile(event.target.files?.[0] || null); setFileError(""); }}
                  className={cn(erpInputClass(false), "h-auto min-h-10 cursor-pointer py-1.5 file:mr-3 file:rounded-sm file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-on-primary")}
                />
                {fileError
                  ? <p id="igencut-file-error" className="text-xs text-error">{fileError}</p>
                  : <p id="igencut-file-help" className="text-xs text-on-surface-variant">Chỉ nhận tệp .zip, tối đa 1 GB.</p>}
                {file && <p className="truncate text-xs text-on-surface-variant">{file.name} · {formatSize(file.size)}</p>}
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
              <p className="max-w-sm text-pretty text-xs text-on-surface-variant">Tải lên sẽ cập nhật phiên bản mới nhất cho đúng nền tảng và kiến trúc đã chọn.</p>
              <button type="submit" disabled={uploading} className={primaryButtonClass}>
                <Upload aria-hidden="true" className="size-4" />
                {uploading ? "Đang phát hành…" : "Tải lên và phát hành"}
              </button>
            </div>
          </form>
        </ErpCard>

        <section aria-label="Các phiên bản đang phát hành" aria-busy={loadingReleases} className="min-w-0 space-y-3">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <h3 data-typography="section-title" className="text-balance text-lg font-semibold text-on-surface">Đang phát hành</h3>
            <button type="button" onClick={() => setRefreshKey(value => value + 1)} disabled={loadingReleases} className={secondaryButtonClass}>
              <RefreshCw aria-hidden="true" className="size-4" />
              Tải lại
            </button>
          </header>

          {loadingReleases ? (
            <div role="status" className="space-y-2">
              <p className="text-sm text-on-surface-variant">Đang tải danh sách phiên bản…</p>
              <div aria-hidden="true" className="space-y-2">{targets.map(target => <div key={target.label} className="space-y-2 rounded-md border border-outline-variant bg-surface-container-lowest p-4"><div className="h-3 w-1/3 rounded-sm bg-surface-container-low" /><div className="h-3 w-1/2 rounded-sm bg-surface-container-low" /></div>)}</div>
            </div>
          ) : loadingError ? (
            <ErpCard className="space-y-3 p-4 shadow-none">
              <p role="alert" className="text-pretty text-sm text-error">{loadingError}</p>
              <button type="button" onClick={() => setRefreshKey(value => value + 1)} className={secondaryButtonClass}>Thử tải lại</button>
            </ErpCard>
          ) : (
            <div className="space-y-2">
              {targets.map(target => {
                const release = latestForTarget(releases, target.platform, target.arch);
                return (
                  <ErpCard key={target.label} className="min-w-0 space-y-2 p-4 shadow-none">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-on-surface">{target.label}</p>
                      {release && <PackageCheck aria-hidden="true" className="size-4 shrink-0 text-primary" />}
                    </div>
                    {release ? (
                      <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
                        <div><dt className="text-on-surface-variant">Phiên bản</dt><dd className="mt-0.5 font-semibold tabular-nums text-on-surface">{release.version}</dd></div>
                        <div><dt className="text-on-surface-variant">Dung lượng</dt><dd className="mt-0.5 tabular-nums text-on-surface">{formatSize(release.size)}</dd></div>
                        <div className="sm:col-span-2"><dt className="text-on-surface-variant">Đã phát hành</dt><dd className="mt-0.5 tabular-nums text-on-surface">{formatDate(release.releaseDate)}</dd></div>
                        {release.releaseNotes && <div className="sm:col-span-2"><dt className="text-on-surface-variant">Ghi chú</dt><dd className="mt-0.5 whitespace-pre-wrap break-words text-pretty text-on-surface">{release.releaseNotes}</dd></div>}
                      </dl>
                    ) : <p className="text-pretty text-xs text-on-surface-variant">Chưa có phiên bản cho nền tảng này.</p>}
                  </ErpCard>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
