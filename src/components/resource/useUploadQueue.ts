import { useCallback, useRef, useState } from "react";
import type { UploadQueueItem } from "./UploadProgressPanel";

interface QueuedUploadTask {
  id: string;
  file: File;
  upload: (file: File, signal: AbortSignal) => Promise<unknown>;
  controller: AbortController;
  onSuccess?: (result?: unknown) => void;
  createLocateHandler?: (file: File, result: unknown) => (() => void) | undefined;
  resolveResult?: (value: unknown) => void;
  rejectResult?: (reason?: unknown) => void;
  cleanupExternalSignal?: () => void;
}

function createUploadAbortError(reason?: unknown) {
  if (reason !== undefined) return reason;
  try {
    return new DOMException("Đã hủy tải tệp lên.", "AbortError");
  } catch {
    const err = new Error("Đã hủy tải tệp lên.");
    err.name = "AbortError";
    return err;
  }
}

export interface UseUploadQueueOptions {
  /** Số tệp tải lên song song tối đa tại cùng thời điểm. */
  concurrency?: number;
  /** Gọi khi toàn bộ hàng đợi hiện tại đã xử lý xong. */
  onBatchComplete?: (summary: { succeeded: number; failed: number; total: number }) => void;
}

export interface EnqueueUploadOptions {
  /** Hàm tải 1 tệp; ném lỗi nếu thất bại. */
  upload: (file: File, signal: AbortSignal) => Promise<unknown>;
  /** Gọi ngay sau khi từng tệp tải thành công. */
  onSuccess?: (result?: unknown) => void;
  /** Tạo callback định vị tệp sau khi tải lên thành công (giống icon thư mục trên Google Drive). */
  createLocateHandler?: (file: File, result: unknown) => (() => void) | undefined;
}

/**
 * Quản lý hàng đợi tải nhiều tệp lên, cho phép thêm tệp mới ngay cả khi
 * các tệp trước đó vẫn đang tải lên.
 */
export function useUploadQueue(options: UseUploadQueueOptions = {}) {
  const concurrency = Math.max(1, options.concurrency ?? 3);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);

  const pendingTasksRef = useRef<QueuedUploadTask[]>([]);
  const activeCountRef = useRef(0);
  const activeTasksRef = useRef(new Set<QueuedUploadTask>());
  const batchIdRef = useRef(0);
  const batchStatsRef = useRef({ succeeded: 0, failed: 0, total: 0 });
  const nextIdRef = useRef(0);
  const onBatchCompleteRef = useRef(options.onBatchComplete);
  onBatchCompleteRef.current = options.onBatchComplete;

  const pumpQueue = useCallback(() => {
    while (activeCountRef.current < concurrency && pendingTasksRef.current.length > 0) {
      const task = pendingTasksRef.current.shift()!;
      const batchId = batchIdRef.current;
      activeTasksRef.current.add(task);
      activeCountRef.current += 1;

      setUploadQueue((prev) =>
        prev.map((item) => (item.id === task.id ? { ...item, status: "uploading" } : item))
      );

      void (async () => {
        try {
          const result = await task.upload(task.file, task.controller.signal);
          if (task.controller.signal.aborted || batchId !== batchIdRef.current) return;
          batchStatsRef.current.succeeded += 1;
          const onLocate = task.createLocateHandler?.(task.file, result);
          setUploadQueue((prev) =>
            prev.map((item) =>
              item.id === task.id
                ? { ...item, status: "done", ...(onLocate ? { onLocate } : {}) }
                : item
            )
          );
          task.cleanupExternalSignal?.();
          task.resolveResult?.(result);
          task.onSuccess?.(result);
        } catch (err: unknown) {
          if (task.controller.signal.aborted || batchId !== batchIdRef.current) return;
          batchStatsRef.current.failed += 1;
          const message = err instanceof Error ? err.message : "Tải lên thất bại.";
          setUploadQueue((prev) =>
            prev.map((item) =>
              item.id === task.id
                ? { ...item, status: "error", error: message || "Tải lên thất bại." }
                : item
            )
          );
          task.cleanupExternalSignal?.();
          task.rejectResult?.(err);
        } finally {
          const wasActive = activeTasksRef.current.delete(task);
          if (!wasActive || batchId !== batchIdRef.current) return;
          activeCountRef.current -= 1;
          if (pendingTasksRef.current.length > 0) {
            pumpQueue();
          } else if (activeCountRef.current === 0) {
            const summary = { ...batchStatsRef.current };
            batchStatsRef.current = { succeeded: 0, failed: 0, total: 0 };
            if (summary.total > 0) onBatchCompleteRef.current?.(summary);
          }
        }
      })();
    }
  }, [concurrency]);

  const enqueueFiles = useCallback(
    (files: File[], enqueueOptions: EnqueueUploadOptions) => {
      if (files.length === 0) return;

      const isBatchIdle = activeCountRef.current === 0 && pendingTasksRef.current.length === 0;
      const newTasks: QueuedUploadTask[] = files.map((file) => {
        nextIdRef.current += 1;
        return {
          id: `upload-${nextIdRef.current}`,
          file,
          controller: new AbortController(),
          upload: enqueueOptions.upload,
          onSuccess: enqueueOptions.onSuccess,
          createLocateHandler: enqueueOptions.createLocateHandler,
        };
      });

      const newItems: UploadQueueItem[] = newTasks.map((task) => ({
        id: task.id,
        name: task.file.name,
        status: "pending",
      }));

      if (isBatchIdle) {
        batchStatsRef.current = { succeeded: 0, failed: 0, total: newTasks.length };
      } else {
        batchStatsRef.current.total += newTasks.length;
      }
      setUploadQueue((prev) => [...prev, ...newItems]);

      pendingTasksRef.current.push(...newTasks);
      pumpQueue();
    },
    [pumpQueue]
  );

  const clearUploadQueue = useCallback(() => {
    if (activeCountRef.current > 0 || pendingTasksRef.current.length > 0) return;
    setUploadQueue([]);
  }, []);

  const cancelUploadQueue = useCallback(() => {
    batchIdRef.current += 1;
    const pending = pendingTasksRef.current;
    pendingTasksRef.current = [];
    for (const task of pending) {
      task.cleanupExternalSignal?.();
      task.controller.abort();
      task.rejectResult?.(createUploadAbortError());
    }
    for (const task of activeTasksRef.current) {
      task.cleanupExternalSignal?.();
      task.controller.abort();
      task.rejectResult?.(createUploadAbortError());
    }
    activeTasksRef.current.clear();
    activeCountRef.current = 0;
    batchStatsRef.current = { succeeded: 0, failed: 0, total: 0 };
    setUploadQueue((prev) =>
      prev.map((item) =>
        item.status === "pending" || item.status === "uploading"
          ? { ...item, status: "canceled" }
          : item
      )
    );
  }, []);

  const cancelUploadItem = useCallback(
    (id: string) => {
      const pendingIndex = pendingTasksRef.current.findIndex((task) => task.id === id);
      if (pendingIndex !== -1) {
        const [removed] = pendingTasksRef.current.splice(pendingIndex, 1);
        removed.cleanupExternalSignal?.();
        removed.controller.abort();
        removed.rejectResult?.(createUploadAbortError());
        batchStatsRef.current.total = Math.max(0, batchStatsRef.current.total - 1);
        setUploadQueue((prev) =>
          prev.map((item) => (item.id === id ? { ...item, status: "canceled" } : item))
        );
        return;
      }

      const activeTask = Array.from(activeTasksRef.current).find((task) => task.id === id);
      if (!activeTask) {
        setUploadQueue((prev) => prev.filter((item) => item.id !== id));
        return;
      }

      activeTasksRef.current.delete(activeTask);
      activeTask.cleanupExternalSignal?.();
      activeTask.controller.abort();
      activeTask.rejectResult?.(createUploadAbortError());
      activeCountRef.current = Math.max(0, activeCountRef.current - 1);
      batchStatsRef.current.total = Math.max(0, batchStatsRef.current.total - 1);
      setUploadQueue((prev) =>
        prev.map((item) => (item.id === id ? { ...item, status: "canceled" } : item))
      );

      if (pendingTasksRef.current.length > 0) {
        pumpQueue();
      } else if (activeCountRef.current === 0) {
        const summary = { ...batchStatsRef.current };
        batchStatsRef.current = { succeeded: 0, failed: 0, total: 0 };
        if (summary.total > 0) onBatchCompleteRef.current?.(summary);
      }
    },
    [pumpQueue]
  );

  const runUploadTask = useCallback(
    <T,>(
      file: File,
      upload: (file: File, signal: AbortSignal) => Promise<T>,
      externalSignal?: AbortSignal
    ): Promise<T> => {
      if (externalSignal?.aborted) {
        return Promise.reject(createUploadAbortError(externalSignal.reason));
      }

      return new Promise<T>((resolve, reject) => {
        nextIdRef.current += 1;
        const id = `upload-${nextIdRef.current}`;
        const controller = new AbortController();
        const isBatchIdle = activeCountRef.current === 0 && pendingTasksRef.current.length === 0;

        let cleanupExternalSignal: (() => void) | undefined;
        if (externalSignal) {
          const onExternalAbort = () => cancelUploadItem(id);
          externalSignal.addEventListener("abort", onExternalAbort, { once: true });
          cleanupExternalSignal = () => externalSignal.removeEventListener("abort", onExternalAbort);
        }

        const task: QueuedUploadTask = {
          id,
          file,
          controller,
          upload: (targetFile, signal) => upload(targetFile, signal),
          resolveResult: (value) => resolve(value as T),
          rejectResult: (reason) => reject(reason),
          cleanupExternalSignal,
        };

        const item: UploadQueueItem = {
          id,
          name: file.name,
          status: "pending",
        };

        if (isBatchIdle) {
          batchStatsRef.current = { succeeded: 0, failed: 0, total: 1 };
        } else {
          batchStatsRef.current.total += 1;
        }
        setUploadQueue((prev) => [...prev, item]);

        pendingTasksRef.current.push(task);
        pumpQueue();
      });
    },
    [cancelUploadItem, pumpQueue]
  );

  const isUploading = uploadQueue.some(
    (item) => item.status === "pending" || item.status === "uploading"
  );

  return {
    uploadQueue,
    isUploading,
    enqueueFiles,
    runUploadTask,
    clearUploadQueue,
    cancelUploadQueue,
    cancelUploadItem,
  };
}
