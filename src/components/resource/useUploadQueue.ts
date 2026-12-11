import { useCallback, useRef, useState } from "react";
import type { UploadQueueItem } from "./UploadProgressPanel";

interface QueuedUploadTask {
  id: string;
  file: File;
  upload: (file: File) => Promise<void>;
  onSuccess?: () => void;
}

export interface UseUploadQueueOptions {
  /** Số tệp tải lên song song tối đa tại cùng thời điểm. */
  concurrency?: number;
  /** Gọi khi toàn bộ hàng đợi hiện tại đã xử lý xong. */
  onBatchComplete?: (summary: { succeeded: number; failed: number; total: number }) => void;
}

export interface EnqueueUploadOptions {
  /** Hàm tải 1 tệp; ném lỗi nếu thất bại. */
  upload: (file: File) => Promise<void>;
  /** Gọi ngay sau khi từng tệp tải thành công. */
  onSuccess?: () => void;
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
  const batchStatsRef = useRef({ succeeded: 0, failed: 0, total: 0 });
  const nextIdRef = useRef(0);
  const onBatchCompleteRef = useRef(options.onBatchComplete);
  onBatchCompleteRef.current = options.onBatchComplete;

  const pumpQueue = useCallback(() => {
    while (activeCountRef.current < concurrency && pendingTasksRef.current.length > 0) {
      const task = pendingTasksRef.current.shift()!;
      activeCountRef.current += 1;

      setUploadQueue((prev) =>
        prev.map((item) => (item.id === task.id ? { ...item, status: "uploading" } : item))
      );

      void (async () => {
        try {
          await task.upload(task.file);
          batchStatsRef.current.succeeded += 1;
          setUploadQueue((prev) =>
            prev.map((item) => (item.id === task.id ? { ...item, status: "done" } : item))
          );
          task.onSuccess?.();
        } catch (err: unknown) {
          batchStatsRef.current.failed += 1;
          const message = err instanceof Error ? err.message : "Tải lên thất bại.";
          setUploadQueue((prev) =>
            prev.map((item) =>
              item.id === task.id
                ? { ...item, status: "error", error: message || "Tải lên thất bại." }
                : item
            )
          );
        } finally {
          activeCountRef.current -= 1;
          if (pendingTasksRef.current.length > 0) {
            pumpQueue();
          } else if (activeCountRef.current === 0) {
            const summary = { ...batchStatsRef.current };
            batchStatsRef.current = { succeeded: 0, failed: 0, total: 0 };
            onBatchCompleteRef.current?.(summary);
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
          upload: enqueueOptions.upload,
          onSuccess: enqueueOptions.onSuccess,
        };
      });

      const newItems: UploadQueueItem[] = newTasks.map((task) => ({
        id: task.id,
        name: task.file.name,
        status: "pending",
      }));

      if (isBatchIdle) {
        batchStatsRef.current = { succeeded: 0, failed: 0, total: newTasks.length };
        setUploadQueue(newItems);
      } else {
        batchStatsRef.current.total += newTasks.length;
        setUploadQueue((prev) => [...prev, ...newItems]);
      }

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
    pendingTasksRef.current = [];
    batchStatsRef.current = { succeeded: 0, failed: 0, total: 0 };
    setUploadQueue([]);
  }, []);

  const isUploading = uploadQueue.some(
    (item) => item.status === "pending" || item.status === "uploading"
  );

  return {
    uploadQueue,
    isUploading,
    enqueueFiles,
    clearUploadQueue,
    cancelUploadQueue,
  };
}
