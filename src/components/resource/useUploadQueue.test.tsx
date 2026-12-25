// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import UploadProgressPanel from "./UploadProgressPanel";
import { useUploadQueue } from "./useUploadQueue";

afterEach(cleanup);

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeFile(name: string) {
  return new File(["content"], name, { type: "application/octet-stream" });
}

describe("useUploadQueue", () => {
  it("aborts active requests, drops waiting files and ignores late success after cancellation", async () => {
    const first = createDeferred();
    const upload = vi.fn((_file: File, _signal: AbortSignal) => first.promise);
    const onSuccess = vi.fn(), onBatchComplete = vi.fn();
    const { result } = renderHook(() => useUploadQueue({ concurrency: 1, onBatchComplete }));
    act(() => result.current.enqueueFiles([makeFile("active.pdf"), makeFile("waiting.pdf")], { upload, onSuccess }));
    const signal = upload.mock.calls[0][1];
    act(() => result.current.cancelUploadQueue());
    expect(signal.aborted).toBe(true);
    expect(result.current.isUploading).toBe(false);
    await act(async () => { first.resolve(); await first.promise; });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(result.current.uploadQueue).toEqual([
      expect.objectContaining({ name: "active.pdf", status: "canceled" }),
      expect.objectContaining({ name: "waiting.pdf", status: "canceled" }),
    ]);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onBatchComplete).not.toHaveBeenCalled();
  });

  it("keeps a new batch intact when a cancelled request rejects late", async () => {
    const oldUpload = createDeferred(), newUpload = createDeferred();
    const onBatchComplete = vi.fn();
    const { result } = renderHook(() => useUploadQueue({ concurrency: 1, onBatchComplete }));
    act(() => result.current.enqueueFiles([makeFile("old.pdf")], { upload: () => oldUpload.promise }));
    act(() => result.current.cancelUploadQueue());
    act(() => result.current.enqueueFiles([makeFile("new.pdf")], { upload: () => newUpload.promise }));
    await act(async () => { oldUpload.reject(new DOMException("Cancelled", "AbortError")); await Promise.resolve(); });
    expect(result.current.uploadQueue).toEqual([
      expect.objectContaining({ name: "old.pdf", status: "canceled" }),
      expect.objectContaining({ name: "new.pdf", status: "uploading" }),
    ]);
    expect(onBatchComplete).not.toHaveBeenCalled();
    await act(async () => { newUpload.resolve(); await newUpload.promise; });
    expect(onBatchComplete).toHaveBeenCalledExactlyOnceWith({ succeeded: 1, failed: 0, total: 1 });
  });

  it("cho phép thêm tệp mới khi tệp trước đang tải lên và tải song song", async () => {
    const first = createDeferred();
    const second = createDeferred();
    const onSuccessFirst = vi.fn();
    const onSuccessSecond = vi.fn();
    const onBatchComplete = vi.fn();

    const { result } = renderHook(() => useUploadQueue({ concurrency: 3, onBatchComplete }));

    act(() => {
      result.current.enqueueFiles([makeFile("slides.pptx")], {
        upload: () => first.promise,
        onSuccess: onSuccessFirst,
      });
    });

    expect(result.current.isUploading).toBe(true);
    expect(result.current.uploadQueue).toHaveLength(1);
    expect(result.current.uploadQueue[0]).toMatchObject({
      name: "slides.pptx",
      status: "uploading",
    });

    // Thêm tệp thứ hai trong lúc tệp đầu tiên vẫn đang tải lên
    act(() => {
      result.current.enqueueFiles([makeFile("hop-dong.pdf")], {
        upload: () => second.promise,
        onSuccess: onSuccessSecond,
      });
    });

    expect(result.current.uploadQueue).toHaveLength(2);
    expect(result.current.uploadQueue.map((item) => [item.name, item.status])).toEqual([
      ["slides.pptx", "uploading"],
      ["hop-dong.pdf", "uploading"],
    ]);

    // Tệp thứ hai hoàn thành trước tệp đầu tiên
    await act(async () => {
      second.resolve();
      await second.promise;
    });

    expect(onSuccessSecond).toHaveBeenCalledTimes(1);
    expect(onBatchComplete).not.toHaveBeenCalled();
    expect(result.current.uploadQueue.map((item) => [item.name, item.status])).toEqual([
      ["slides.pptx", "uploading"],
      ["hop-dong.pdf", "done"],
    ]);

    // Tệp đầu tiên hoàn thành
    await act(async () => {
      first.resolve();
      await first.promise;
    });

    expect(onSuccessFirst).toHaveBeenCalledTimes(1);
    expect(result.current.isUploading).toBe(false);
    expect(onBatchComplete).toHaveBeenCalledWith({ succeeded: 2, failed: 0, total: 2 });
  });

  it("giới hạn số tệp tải song song và tự động chạy tệp đang chờ khi có slot trống", async () => {
    const d1 = createDeferred();
    const d2 = createDeferred();
    const d3 = createDeferred();
    const map = new Map([
      ["a.pdf", d1.promise],
      ["b.pdf", d2.promise],
      ["c.pdf", d3.promise],
    ]);

    const { result } = renderHook(() => useUploadQueue({ concurrency: 2 }));

    act(() => {
      result.current.enqueueFiles([makeFile("a.pdf"), makeFile("b.pdf"), makeFile("c.pdf")], {
        upload: (file) => map.get(file.name)!,
      });
    });

    expect(result.current.uploadQueue.map((item) => [item.name, item.status])).toEqual([
      ["a.pdf", "uploading"],
      ["b.pdf", "uploading"],
      ["c.pdf", "pending"],
    ]);

    await act(async () => {
      d1.resolve();
      await d1.promise;
    });

    expect(result.current.uploadQueue.map((item) => [item.name, item.status])).toEqual([
      ["a.pdf", "done"],
      ["b.pdf", "uploading"],
      ["c.pdf", "uploading"],
    ]);

    await act(async () => {
      d2.resolve();
      d3.resolve();
      await Promise.all([d2.promise, d3.promise]);
    });

    expect(result.current.isUploading).toBe(false);
  });

  it("xử lý lỗi từng tệp độc lập và giữ lại tệp cũ (kể cả tệp lỗi) khi tải thêm đợt mới cho tới khi đóng bảng", async () => {
    const onBatchComplete = vi.fn();
    const { result } = renderHook(() => useUploadQueue({ concurrency: 2, onBatchComplete }));

    await act(async () => {
      result.current.enqueueFiles([makeFile("ok.txt"), makeFile("bad.txt")], {
        upload: async (file) => {
          if (file.name === "bad.txt") throw new Error("Dung lượng vượt giới hạn");
        },
      });
      await Promise.resolve();
    });

    expect(result.current.uploadQueue).toEqual([
      expect.objectContaining({ name: "ok.txt", status: "done" }),
      expect.objectContaining({ name: "bad.txt", status: "error", error: "Dung lượng vượt giới hạn" }),
    ]);
    expect(onBatchComplete).toHaveBeenCalledWith({ succeeded: 1, failed: 1, total: 2 });

    // Đợt tải mới sau khi đợt cũ đã xong sẽ cộng dồn vào danh sách (giữ nguyên tệp lỗi & tệp đã xong)
    const nextDeferred = createDeferred();
    act(() => {
      result.current.enqueueFiles([makeFile("moi.docx")], {
        upload: () => nextDeferred.promise,
      });
    });

    expect(result.current.uploadQueue).toEqual([
      expect.objectContaining({ name: "ok.txt", status: "done" }),
      expect.objectContaining({ name: "bad.txt", status: "error", error: "Dung lượng vượt giới hạn" }),
      expect.objectContaining({ name: "moi.docx", status: "uploading" }),
    ]);

    // Không cho xóa hàng đợi khi vẫn đang tải
    act(() => {
      result.current.clearUploadQueue();
    });
    expect(result.current.uploadQueue).toHaveLength(3);

    await act(async () => {
      nextDeferred.resolve();
      await nextDeferred.promise;
    });

    act(() => {
      result.current.clearUploadQueue();
    });
    expect(result.current.uploadQueue).toHaveLength(0);
  });
  it("cho phép hủy từng tệp đang tải hoặc đang chờ mà không ảnh hưởng các tệp còn lại", async () => {
    const first = createDeferred();
    const second = createDeferred();
    const upload = vi.fn((file: File, _signal: AbortSignal) =>
      file.name === "a.pdf" ? first.promise : second.promise
    );
    const onBatchComplete = vi.fn();

    const { result } = renderHook(() => useUploadQueue({ concurrency: 1, onBatchComplete }));

    act(() => {
      result.current.enqueueFiles(
        [makeFile("a.pdf"), makeFile("b.pdf"), makeFile("c.pdf")],
        { upload }
      );
    });

    const firstId = result.current.uploadQueue[0].id!;
    const thirdId = result.current.uploadQueue[2].id!;
    const firstSignal = upload.mock.calls[0][1];

    // Hủy tệp đang chờ (c.pdf) -> giữ lại trong danh sách với trạng thái canceled
    act(() => {
      result.current.cancelUploadItem(thirdId);
    });
    expect(result.current.uploadQueue.map((item) => [item.name, item.status])).toEqual([
      ["a.pdf", "uploading"],
      ["b.pdf", "pending"],
      ["c.pdf", "canceled"],
    ]);

    // Hủy tệp đang tải (a.pdf) -> abort signal, giữ lại với trạng thái canceled và tự động đẩy b.pdf lên tải
    act(() => {
      result.current.cancelUploadItem(firstId);
    });
    expect(firstSignal.aborted).toBe(true);
    expect(result.current.uploadQueue.map((item) => [item.name, item.status])).toEqual([
      ["a.pdf", "canceled"],
      ["b.pdf", "uploading"],
      ["c.pdf", "canceled"],
    ]);

    // Tệp đã hủy reject muộn không làm lỗi hoặc ảnh hưởng batch
    await act(async () => {
      first.reject(new DOMException("Cancelled", "AbortError"));
      await Promise.resolve();
    });
    expect(onBatchComplete).not.toHaveBeenCalled();

    // Tệp còn lại hoàn tất
    await act(async () => {
      second.resolve();
      await second.promise;
    });
    expect(onBatchComplete).toHaveBeenCalledExactlyOnceWith({ succeeded: 1, failed: 0, total: 1 });
  });

  it("giữ lại mục đã huỷ trong danh sách và không gọi onBatchComplete khi hủy tệp duy nhất đang tải", async () => {
    const first = createDeferred();
    const onBatchComplete = vi.fn();
    const { result } = renderHook(() => useUploadQueue({ concurrency: 1, onBatchComplete }));

    act(() => {
      result.current.enqueueFiles([makeFile("only.pdf")], { upload: () => first.promise });
    });

    const onlyId = result.current.uploadQueue[0].id!;
    act(() => {
      result.current.cancelUploadItem(onlyId);
    });

    expect(result.current.uploadQueue).toEqual([
      expect.objectContaining({ name: "only.pdf", status: "canceled" }),
    ]);
    expect(result.current.isUploading).toBe(false);
    await act(async () => {
      first.resolve();
      await first.promise;
    });
    expect(onBatchComplete).not.toHaveBeenCalled();
  });

  it("runUploadTask trả về kết quả và reject AbortError khi hủy riêng tệp", async () => {
    const first = createDeferred<string>();
    const second = createDeferred<string>();
    const { result } = renderHook(() => useUploadQueue({ concurrency: 1 }));

    let p1!: Promise<string>;
    let p2!: Promise<string>;
    act(() => {
      p1 = result.current.runUploadTask(makeFile("doc1.pdf"), () => first.promise);
      p2 = result.current.runUploadTask(makeFile("doc2.pdf"), () => second.promise);
    });

    const firstId = result.current.uploadQueue[0].id!;
    act(() => {
      result.current.cancelUploadItem(firstId);
    });

    await expect(p1).rejects.toMatchObject({ name: "AbortError" });
    expect(result.current.uploadQueue).toEqual([
      expect.objectContaining({ name: "doc1.pdf", status: "canceled" }),
      expect.objectContaining({ name: "doc2.pdf", status: "uploading" }),
    ]);

    await act(async () => {
      second.resolve("https://cdn.example/doc2.pdf");
      await expect(p2).resolves.toBe("https://cdn.example/doc2.pdf");
    });
  });

  it("giữ lại tệp đã tải xong và đánh dấu tệp chưa xong là canceled khi bấm hủy toàn bộ hàng đợi", async () => {
    const first = createDeferred();
    const second = createDeferred();
    const { result } = renderHook(() => useUploadQueue({ concurrency: 1 }));

    act(() => {
      result.current.enqueueFiles([makeFile("done.pdf"), makeFile("pending.pdf")], {
        upload: (file) => (file.name === "done.pdf" ? first.promise : second.promise),
      });
    });

    await act(async () => {
      first.resolve();
      await first.promise;
    });

    act(() => {
      result.current.cancelUploadQueue();
    });

    expect(result.current.isUploading).toBe(false);
    expect(result.current.uploadQueue.map((item) => [item.name, item.status])).toEqual([
      ["done.pdf", "done"],
      ["pending.pdf", "canceled"],
    ]);

    act(() => {
      result.current.clearUploadQueue();
    });
    expect(result.current.uploadQueue).toEqual([]);
  });
});

describe("UploadProgressPanel", () => {
  it("hiển thị tổng số tệp đang tải và nút đóng có aria-label khi hoàn tất", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <UploadProgressPanel
        queue={[
          { id: "1", name: "slides.pptx", status: "uploading" },
          { id: "2", name: "bao-cao.pdf", status: "pending" },
        ]}
        onClose={onClose}
      />
    );

    expect(screen.getByText("Đang tải 2 mục lên")).toBeTruthy();
    expect(screen.getByText("Đang bắt đầu tải lên...")).toBeTruthy();
    expect(screen.getByText("slides.pptx")).toBeTruthy();
    expect(screen.getByText("bao-cao.pdf")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Đóng tiến trình tải lên" })).toBeNull();

    rerender(
      <UploadProgressPanel
        queue={[
          { id: "1", name: "slides.pptx", status: "done" },
          { id: "2", name: "bao-cao.pdf", status: "done" },
        ]}
        onClose={onClose}
      />
    );

    expect(screen.getByText("Đã tải xong 2 mục")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Đóng tiến trình tải lên" })).toBeTruthy();
  });

  it("hiển thị đầy đủ thông báo lỗi dài xuống dòng thay vì cắt cụt", () => {
    const longError = "Tệp quá lớn (15.6 MB). Dung lượng tối đa cho loại tệp này là 10 MB. Vui lòng nén tệp nhỏ hơn.";
    render(
      <UploadProgressPanel
        queue={[{ id: "err-1", name: "test-omnireel.pdf", status: "error", error: longError }]}
        onClose={vi.fn()}
      />
    );

    const errorNode = screen.getByText(longError);
    expect(errorNode.className).toContain("break-words");
    expect(errorNode.className).not.toContain("truncate");
  });

  it("cho phép thu gọn và mở rộng danh sách tải lên kiểu Google Drive", () => {
    const view = render(
      <UploadProgressPanel
        queue={[{ id: "up-1", name: "video-demo.mp4", status: "uploading" }]}
        onClose={vi.fn()}
      />
    );

    expect(view.getByText("video-demo.mp4")).toBeTruthy();
    const collapseBtn = view.getByRole("button", { name: "Thu gọn tiến trình tải lên" });
    expect(collapseBtn.getAttribute("aria-expanded")).toBe("true");

    act(() => {
      collapseBtn.click();
    });
    expect(view.queryByText("video-demo.mp4")).toBeNull();

    const expandBtn = view.getByRole("button", { name: "Mở rộng tiến trình tải lên" });
    expect(expandBtn.getAttribute("aria-expanded")).toBe("false");
    act(() => {
      expandBtn.click();
    });
    expect(view.getByText("video-demo.mp4")).toBeTruthy();
  });

  it("hiển thị nút hủy từng tệp cho mục đang tải hoặc đang chờ và gọi onCancelItem khi bấm", () => {
    const onCancelItem = vi.fn();
    render(
      <UploadProgressPanel
        queue={[
          { id: "u1", name: "done.mp4", status: "done" },
          { id: "u2", name: "active.png", status: "uploading" },
          { id: "u3", name: "waiting.pdf", status: "pending" },
        ]}
        onClose={vi.fn()}
        onCancel={vi.fn()}
        onCancelItem={onCancelItem}
      />
    );

    expect(screen.queryByRole("button", { name: "Hủy tải lên done.mp4" })).toBeNull();
    const cancelActive = screen.getByRole("button", { name: "Hủy tải lên active.png" });
    const cancelWaiting = screen.getByRole("button", { name: "Hủy tải lên waiting.pdf" });

    act(() => {
      cancelActive.click();
      cancelWaiting.click();
    });

    expect(onCancelItem).toHaveBeenNthCalledWith(1, "u2");
    expect(onCancelItem).toHaveBeenNthCalledWith(2, "u3");
  });

  it("cho phép bấm nút X đỏ ở mục lỗi để xóa mục đó khỏi danh sách", () => {
    const onCancelItem = vi.fn();
    render(
      <UploadProgressPanel
        queue={[{ id: "err-1", name: "big.pdf", status: "error", error: "Tệp quá lớn" }]}
        onClose={vi.fn()}
        onCancelItem={onCancelItem}
      />
    );

    const dismissBtn = screen.getByRole("button", { name: "Xóa thông báo lỗi big.pdf" });
    act(() => {
      dismissBtn.click();
    });
    expect(onCancelItem).toHaveBeenCalledWith("err-1");
  });

  it("hiển thị minh hoạ PDF, dấu tích xanh, dấu chấm than đỏ và trạng thái đã huỷ giống Google Drive", () => {
    render(
      <UploadProgressPanel
        queue={[
          { id: "c1", name: "CMT Level 1.pdf", status: "canceled" },
          { id: "d1", name: "CMT 1 Wiley 2016.pdf", status: "done" },
          { id: "e1", name: "SLIDE_Loi_nhuan.pdf", status: "error" },
        ]}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText("Đã tải lên 1/3 mục (1 lỗi)")).toBeTruthy();
    expect(screen.getByText("Đã huỷ tải lên")).toBeTruthy();
    expect(screen.getByLabelText("Đã tải lên thành công")).toBeTruthy();
    expect(screen.getByLabelText("Tải lên thất bại")).toBeTruthy();
    expect(screen.getAllByText("PDF")).toHaveLength(3);
  });

  it("hiển thị tiêu đề đã huỷ khi tất cả tệp đều bị huỷ", () => {
    render(
      <UploadProgressPanel
        queue={[{ id: "c1", name: "SLIDE_Loi_nhuan.pdf", status: "canceled" }]}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText("Đã huỷ tải 1 mục lên")).toBeTruthy();
    expect(screen.getByText("Đã huỷ tải lên")).toBeTruthy();
  });

  it("hiển thị nút thư mục định vị tệp khi có onLocate trên mục đã tải xong và gọi callback khi bấm", () => {
    const onLocate = vi.fn();
    render(
      <UploadProgressPanel
        queue={[{ id: "d1", name: "de-nghi-chi-phi.xlsx", status: "done", onLocate }]}
        onClose={vi.fn()}
      />
    );

    const locateBtn = screen.getByRole("button", { name: "Hiển thị vị trí tệp de-nghi-chi-phi.xlsx" });
    act(() => {
      locateBtn.click();
    });
    expect(onLocate).toHaveBeenCalledTimes(1);
  });
});
