// @vitest-environment jsdom
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttachmentEditor } from "./KanbanTab";
import { UploadManagerProvider } from "../../context/UploadManagerContext";

beforeEach(() => {
  vi.stubGlobal("localStorage", {
    getItem: vi.fn(() => "test-token"),
    setItem: vi.fn(),
    removeItem: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const kanbanSourcePath = resolve(process.cwd(), "src/components/hr/KanbanTab.tsx");

describe("Kanban attachment wiring", () => {
  it("uses the managed Kanban upload source for files, audio recordings, and video recordings", () => {
    const source = readFileSync(kanbanSourcePath, "utf8");

    expect(source).toContain('sourceType: "hr.kanban"');
    expect(source).toContain("uploadToMediaRelay(f, f.name, controller.signal)");
    expect(source).toContain("uploadToMediaRelay(blob, name, controller.signal)");
    expect(source).toContain('type: "audio"');
    expect(source).toContain('type: "video"');
  });

  it("shares the attachment editor between task and project creation", () => {
    const source = readFileSync(kanbanSourcePath, "utf8");

    expect(source).toContain("<AttachmentEditor attachments={editAttachments} onChange={setEditAttachments} />");
    expect(source).toContain("<AttachmentEditor attachments={newProjectAttachments} onChange={setNewProjectAttachments} />");
  });

  it("delegates upload cancellation to the bottom-right upload progress panel without an inline cancel button", async () => {
    let capturedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_url: string, options?: RequestInit) => {
      capturedSignal = options?.signal ?? undefined;
      return new Promise((_resolve, reject) => {
        capturedSignal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const onChange = vi.fn();
    const { container } = render(
      React.createElement(
        UploadManagerProvider,
        null,
        React.createElement(AttachmentEditor, { attachments: [], onChange })
      )
    );

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(["hello"], "sample.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(screen.queryByRole("button", { name: "Hủy tải lên" })).toBeNull();
    const panelCancelButton = await screen.findByRole("button", { name: "Hủy tải lên sample.png" });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fireEvent.click(panelCancelButton);

    expect(capturedSignal?.aborted).toBe(true);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Hủy tải lên sample.png" })).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
  });
});
