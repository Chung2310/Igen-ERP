/** Read an upload without continuing after the user cancels it. */
export function readUploadFile(file: File, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const cleanup = () => signal?.removeEventListener("abort", abort);
    const abort = () => {
      reader.abort();
      cleanup();
      reject(signal?.reason ?? new DOMException("Đã hủy tải lên.", "AbortError"));
    };
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener("abort", abort, { once: true });
    reader.onload = () => { cleanup(); resolve(reader.result as string); };
    reader.onerror = () => { cleanup(); reject(reader.error ?? new Error("Không đọc được tệp.")); };
    reader.readAsDataURL(file);
  });
}
