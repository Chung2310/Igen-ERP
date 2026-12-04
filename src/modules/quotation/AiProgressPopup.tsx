import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { aiProgress } from "./ai-progress";
import { cn } from "../student-management/lib/utils";
import "./ai-progress.css";

export default function AiProgressPopup() {
  const tasks = useSyncExternalStore(aiProgress.subscribe, aiProgress.getSnapshot, aiProgress.getSnapshot);
  const minimized = useSyncExternalStore(aiProgress.subscribe, aiProgress.isMinimized, aiProgress.isMinimized);
  const [trayOpen, setTrayOpen] = useState(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const visible = tasks.length > 0;
  const dialogVisible = visible && !minimized;
  const runningTasks = tasks.filter((task) => task.status === "running");
  const running = runningTasks.length > 0;
  const hasFailed = tasks.some((task) => task.status === "failed");
  const hasFinished = tasks.some((task) => task.status !== "running");

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (dialogVisible && !element.open) {
      previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (typeof element.showModal === "function") element.showModal();
      else element.setAttribute("open", "");
      element.focus();
    } else if (!dialogVisible && element.open) {
      if (typeof element.close === "function") element.close();
      else element.removeAttribute("open");
      if (previousFocus.current?.isConnected) previousFocus.current.focus();
    }
  }, [dialogVisible]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(aiProgress.tick, 1_000);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => () => { if (dialog.current?.open) dialog.current.close?.(); }, []);

  const dismissAll = () => tasks.forEach((task) => aiProgress.dismiss(task.id));
  const primaryRunningTask = runningTasks[0];

  const handleMinimize = () => {
    setTrayOpen(true);
    aiProgress.minimize();
  };

  return createPortal(
    <>
      <dialog
        ref={dialog}
        className="quotation-module ai-progress-dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const clickedOutside =
            rect.width === 0 && rect.height === 0
              ? true
              : event.clientX < rect.left ||
                event.clientX > rect.right ||
                event.clientY < rect.top ||
                event.clientY > rect.bottom;
          if (!clickedOutside) return;
          if (running) handleMinimize();
          else dismissAll();
        }}
        onCancel={(event) => {
          event.preventDefault();
          if (running) handleMinimize();
          else dismissAll();
        }}
      >
        <div className="ai-progress-popup-heading">
          <span className={cn("ai-progress-popup-icon", running && "is-running")} aria-hidden="true">
            {running ? "" : hasFailed ? "!" : "✓"}
          </span>
          <div className="ai-progress-popup-heading-copy">
            <h2 id={titleId} className="text-balance">
              {running ? "Đang xử lý yêu cầu" : hasFailed ? "Chưa hoàn tất yêu cầu" : "Đã hoàn tất"}
            </h2>
            {!running && (
              <p className="text-pretty">
                {hasFailed ? "Đóng thông báo để kiểm tra và thử lại." : "Kết quả đã sẵn sàng."}
              </p>
            )}
          </div>
          <button
            type="button"
            className="ai-progress-popup-icon-close"
            aria-label={running ? "Thu nhỏ vào danh sách chờ" : "Đóng"}
            title={running ? "Thu nhỏ vào danh sách chờ" : "Đóng"}
            onClick={() => (running ? handleMinimize() : dismissAll())}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="ai-progress-popup-tasks" aria-busy={running}>
          {tasks.map((task) => (
            <section key={task.id} className={cn("ai-progress-popup-task", `is-${task.status}`)}>
              <div className="ai-progress-popup-label">
                <strong>{task.label}</strong>
                <span>{task.progress}%</span>
              </div>
              <div
                className="ai-progress-popup-track"
                role="progressbar"
                aria-label={task.label}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={task.progress}
                aria-valuetext={`${task.progress}%${task.estimated ? " — tiến độ ước tính" : ""}`}
              >
                <span style={{ transform: `scaleX(${task.progress / 100})` }} />
              </div>
              <p className="text-pretty" role={task.status === "failed" ? "alert" : "status"}>
                {task.detail}
              </p>
            </section>
          ))}
        </div>

        {!running && hasFailed && (
          <button type="button" className="button button-primary ai-progress-popup-close" onClick={dismissAll}>
            Đóng
          </button>
        )}
      </dialog>

      {/* Floating non-blocking waiting list when minimized */}
      {visible && minimized && (
        <aside
          className="quotation-module ai-progress-tray"
          aria-label="Danh sách chờ xử lý AI"
        >
          {trayOpen && (
            <div className="ai-progress-tray-panel" role="region" aria-label="Chi tiết danh sách chờ">
              <div className="ai-progress-tray-header">
                <div className="ai-progress-tray-title">
                  <strong>Danh sách chờ</strong>
                  <span className="ai-progress-tray-count">{tasks.length}</span>
                </div>
                <div className="ai-progress-tray-actions">
                  {hasFinished && (
                    <button
                      type="button"
                      className="ai-progress-tray-link"
                      onClick={aiProgress.clearFinished}
                    >
                      Xóa đã xong
                    </button>
                  )}
                  <button
                    type="button"
                    className="ai-progress-tray-icon-btn"
                    aria-label="Thu gọn danh sách chờ"
                    title="Thu gọn"
                    onClick={() => setTrayOpen(false)}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                </div>
              </div>

              <ul className="ai-progress-tray-list">
                {tasks.map((task) => (
                  <li key={task.id} className={cn("ai-progress-tray-item", `is-${task.status}`)}>
                    <div className="ai-progress-tray-item-top">
                      <span className="ai-progress-tray-item-label">{task.label}</span>
                      <div className="ai-progress-tray-item-meta">
                        <span className="ai-progress-tray-item-pct">
                          {task.status === "failed" ? "Lỗi" : task.status === "completed" ? "Xong" : `${task.progress}%`}
                        </span>
                        {task.status !== "running" && (
                          <button
                            type="button"
                            className="ai-progress-tray-dismiss"
                            aria-label={`Xóa ${task.label} khỏi danh sách chờ`}
                            onClick={() => aiProgress.dismiss(task.id)}
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M18 6 6 18M6 6l12 12" />
                            </svg>
                          </button>
                        )}
                      </div>
                    </div>
                    <div
                      className="ai-progress-popup-track ai-progress-tray-track"
                      role="progressbar"
                      aria-label={task.label}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={task.progress}
                    >
                      <span style={{ transform: `scaleX(${task.progress / 100})` }} />
                    </div>
                    <p className="ai-progress-tray-item-detail text-pretty" role={task.status === "failed" ? "alert" : "status"}>
                      {task.detail}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button
            type="button"
            className={cn("ai-progress-tray-pill", running && "is-running", !running && hasFailed && "is-failed")}
            aria-expanded={trayOpen}
            onClick={() => setTrayOpen((open) => !open)}
          >
            <span className={cn("ai-progress-tray-dot", running && "is-running")} aria-hidden="true">
              {running ? "" : hasFailed ? "!" : "✓"}
            </span>
            <span className="ai-progress-tray-pill-text">
              {running
                ? `Đang xử lý (${runningTasks.length}) · ${primaryRunningTask?.progress ?? 0}%`
                : hasFailed
                  ? `Danh sách chờ (${tasks.length} lỗi)`
                  : `Hoàn tất (${tasks.length})`}
            </span>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              style={{ transform: trayOpen ? "rotate(180deg)" : undefined }}
            >
              <path d="m18 15-6-6-6 6" />
            </svg>
          </button>
        </aside>
      )}
    </>,
    document.body,
  );
}
