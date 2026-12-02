export function captureStudioVideoLastFrame(videoUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    video.playsInline = true;
    let settled = false;
    const timeout = window.setTimeout(() => finish(new Error("Không đọc được khung hình cuối của video. Vui lòng thử lại.")), 20_000);

    function finish(value: string | Error) {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      video.removeAttribute("src");
      if (value instanceof Error) reject(value);
      else resolve(value);
    }

    function capture() {
      try {
        const width = video.videoWidth;
        const height = video.videoHeight;
        if (!width || !height) throw new Error("Không đọc được khung hình cuối của video.");
        const scale = Math.min(1, 1280 / width, 1280 / height);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Trình duyệt không thể trích khung hình từ video.");
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(canvas.toDataURL("image/jpeg", 0.82));
      } catch (error) {
        finish(error instanceof Error ? error : new Error("Không đọc được khung hình cuối của video."));
      }
    }

    video.addEventListener("loadeddata", () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0.12) {
        capture();
        return;
      }
      video.currentTime = Math.max(0, video.duration - 0.08);
    }, { once: true });
    video.addEventListener("seeked", capture, { once: true });
    video.addEventListener("error", () => finish(new Error("Không đọc được video để mở rộng.")), { once: true });
    video.src = videoUrl;
  });
}
