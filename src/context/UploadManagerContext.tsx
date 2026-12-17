import React, { createContext, useContext, useEffect, useMemo } from "react";
import UploadProgressPanel from "../components/resource/UploadProgressPanel";
import { useUploadQueue } from "../components/resource/useUploadQueue";
import { registerGlobalUploadRunner } from "../utils/globalUploadBridge";

export type UploadManagerContextValue = ReturnType<typeof useUploadQueue>;

const UploadManagerContext = createContext<UploadManagerContextValue | null>(null);

export function UploadManagerProvider({ children }: { children: React.ReactNode }) {
  const queue = useUploadQueue({ concurrency: 3 });

  useEffect(() => {
    registerGlobalUploadRunner(queue.runUploadTask);
    return () => registerGlobalUploadRunner(null);
  }, [queue.runUploadTask]);

  const value = useMemo(() => queue, [queue]);

  return (
    <UploadManagerContext.Provider value={value}>
      {children}
      <UploadProgressPanel
        queue={queue.uploadQueue}
        onClose={queue.clearUploadQueue}
        onCancel={queue.cancelUploadQueue}
        onCancelItem={queue.cancelUploadItem}
      />
    </UploadManagerContext.Provider>
  );
}

/**
 * Lấy trình quản lý upload toàn cục kiểu iGen Drive nếu đang nằm trong UploadManagerProvider.
 * Trả về null khi render độc lập (ví dụ trong unit test).
 */
export function useUploadManager(): UploadManagerContextValue | null {
  return useContext(UploadManagerContext);
}
