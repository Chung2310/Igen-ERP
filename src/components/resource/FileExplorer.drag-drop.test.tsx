// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileExplorer } from "./FileExplorer";

const mocks = vi.hoisted(() => ({ list: vi.fn(), listTrash: vi.fn(), breadcrumb: vi.fn(), move: vi.fn() }));
vi.mock("../../services/resourceService", () => ({ resourceService: mocks }));
vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ userProfile: { uid: "me" } }) }));
vi.mock("../../context/UploadManagerContext", () => ({ useUploadManager: () => null }));
vi.mock("../../pages/Toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const folder = { _id: "folder", name: "Tài liệu mẫu", type: "folder", createdAt: "2026-12-22T00:00:00Z" };
const file = new File(["test"], "bao-gia.txt", { type: "text/plain" });
const externalDrag = () => ({ dataTransfer: { types: ["Files"], files: [file], dropEffect: "none", getData: () => "" } });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockResolvedValue([folder]);
  mocks.listTrash.mockResolvedValue([]);
  mocks.breadcrumb.mockResolvedValue([]);
});
afterEach(cleanup);

describe("FileExplorer external file drops", () => {
  it("keeps the upload prompt when crossing children and clears it on leaving", async () => {
    const { container } = render(<FileExplorer />);
    const label = await screen.findByText(folder.name);
    const root = container.firstElementChild!;
    fireEvent.dragEnter(root, externalDrag());
    expect(screen.getByRole("status").textContent).toContain("Thả tệp vào đây để tải lên");
    fireEvent.dragEnter(label, externalDrag());
    fireEvent.dragLeave(root, externalDrag());
    expect(screen.queryByRole("status")).not.toBeNull();
    fireEvent.dragLeave(label, externalDrag());
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each(["grid", "list"] as const)("uploads once when dropped over an item in %s view", async (viewMode) => {
    const onUploadFiles = vi.fn();
    render(<FileExplorer viewMode={viewMode} onUploadFiles={onUploadFiles} />);
    const label = await screen.findByText(folder.name);
    fireEvent.dragEnter(label, externalDrag());
    fireEvent.drop(label, externalDrag());
    expect(onUploadFiles).toHaveBeenCalledExactlyOnceWith([file]);
    expect(mocks.move).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each(["drop", "dragend", "blur"])("clears the overlay on window %s", async (eventName) => {
    const { container } = render(<FileExplorer />);
    await screen.findByText(folder.name);
    fireEvent.dragEnter(container.firstElementChild!, externalDrag());
    fireEvent(window, new Event(eventName));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("does not activate upload feedback for internal moves", async () => {
    const { container } = render(<FileExplorer />);
    await screen.findByText(folder.name);
    fireEvent.dragEnter(container.firstElementChild!, { dataTransfer: { types: ["text/plain"] } });
    fireEvent.dragOver(container.firstElementChild!, { dataTransfer: { types: ["text/plain"] } });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("rejects uploads in trash without showing the overlay", async () => {
    const onUploadFiles = vi.fn();
    const { container } = render(<FileExplorer showTrash onUploadFiles={onUploadFiles} />);
    await screen.findByText("Thùng rác trống");
    fireEvent.dragEnter(container.firstElementChild!, externalDrag());
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.drop(container.firstElementChild!, externalDrag());
    expect(onUploadFiles).not.toHaveBeenCalled();
  });

  it("rejects uploads inside a fixed folder", async () => {
    const onUploadFiles = vi.fn();
    mocks.breadcrumb.mockResolvedValue([{ _id: folder._id, name: "Google Drive", isFixed: true }]);
    const { container } = render(<FileExplorer onUploadFiles={onUploadFiles} />);
    fireEvent.doubleClick(await screen.findByText(folder.name));
    await screen.findByText("Google Drive");
    fireEvent.dragEnter(container.firstElementChild!, externalDrag());
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.drop(container.firstElementChild!, externalDrag());
    expect(onUploadFiles).not.toHaveBeenCalled();
  });

  it("preserves moving an existing item into a folder", async () => {
    mocks.list.mockResolvedValue([folder, { ...folder, _id: "target", name: "Đích" }]);
    const onUploadFiles = vi.fn();
    render(<FileExplorer onUploadFiles={onUploadFiles} />);
    const source = (await screen.findByText(folder.name)).closest('[draggable="true"]')!;
    const target = screen.getByText("Đích").closest('[draggable="true"]')!;
    const dataTransfer = { types: ["text/plain"], files: [], setData: vi.fn(), getData: () => folder._id };
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.dragEnter(target, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.drop(target, { dataTransfer });
    expect(mocks.move).toHaveBeenCalledWith(folder._id, "target", null, null);
    expect(onUploadFiles).not.toHaveBeenCalled();
  });
});
