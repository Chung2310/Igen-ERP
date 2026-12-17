export type GlobalUploadRunner = <T>(
  file: File,
  task: (file: File, signal: AbortSignal) => Promise<T>,
  externalSignal?: AbortSignal
) => Promise<T>;

let registeredRunner: GlobalUploadRunner | null = null;

/** Đăng ký runner hàng đợi upload toàn cục khi UploadManagerProvider được mount. */
export function registerGlobalUploadRunner(runner: GlobalUploadRunner | null): void {
  registeredRunner = runner;
}

/**
 * Thực thi tác vụ tải tệp lên qua hàng đợi giao diện iGen Drive toàn cục nếu sẵn sàng,
 * hoặc chạy trực tiếp khi gọi trong môi trường kiểm thử độc lập.
 */
export function runGlobalUploadTask<T>(
  file: File,
  task: (file: File, signal: AbortSignal) => Promise<T>,
  externalSignal?: AbortSignal
): Promise<T> {
  if (registeredRunner) {
    return registeredRunner(file, task, externalSignal);
  }
  const controller = new AbortController();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", () => controller.abort(externalSignal.reason), { once: true });
    }
  }
  return task(file, controller.signal);
}
