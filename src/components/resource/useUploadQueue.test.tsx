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

  it("xử lý lỗi từng tệp độc lập và làm mới hàng đợi khi bắt đầu đợt tải mới", async () => {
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

    // Đợt tải mới sau khi đợt cũ đã xong sẽ thay thế danh sách đã hoàn thành
    const nextDeferred = createDeferred();
    act(() => {
      result.current.enqueueFiles([makeFile("moi.docx")], {
        upload: () => nextDeferred.promise,
      });
    });

    expect(result.current.uploadQueue).toHaveLength(1);
    expect(result.current.uploadQueue[0]).toMatchObject({
      name: "moi.docx",
      status: "uploading",
    });

    // Không cho xóa hàng đợi khi vẫn đang tải
    act(() => {
      result.current.clearUploadQueue();
    });
    expect(result.current.uploadQueue).toHaveLength(1);

    await act(async () => {
      nextDeferred.resolve();
      await nextDeferred.promise;
    });

    act(() => {
      result.current.clearUploadQueue();
    });
    expect(result.current.uploadQueue).toHaveLength(0);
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
});
