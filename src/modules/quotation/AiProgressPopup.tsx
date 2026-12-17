import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import UploadProgressPanel, { type UploadQueueItem } from "../../components/resource/UploadProgressPanel";
import { aiProgress } from "./ai-progress";

export default function AiProgressPopup() {
  const tasks = useSyncExternalStore(aiProgress.subscribe, aiProgress.getSnapshot, aiProgress.getSnapshot);
  const running = tasks.some((task) => task.status === "running");

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(aiProgress.tick, 1_000);
    return () => window.clearInterval(timer);
  }, [running]);

  const queue: UploadQueueItem[] = tasks.map((task) => ({
    id: String(task.id),
    name: task.label,
    detail: task.status === "running" ? `${task.progress}% · ${task.detail}` : task.detail,
    status:
      task.status === "completed"
        ? "done"
        : task.status === "failed"
          ? "error"
          : "uploading",
    error: task.status === "failed" ? task.detail : undefined,
  }));

  return createPortal(
    <UploadProgressPanel
      variant="task"
      queue={queue}
      onClose={() => tasks.forEach((task) => aiProgress.dismiss(task.id))}
      onCancel={() => aiProgress.cancelAll()}
      onCancelItem={(id) => {
        const numericId = Number(id);
        const target = tasks.find((task) => task.id === numericId);
        if (!target) return;
        if (target.status === "running") aiProgress.cancel(numericId);
        else aiProgress.dismiss(numericId);
      }}
    />,
    document.body,
  );
}
