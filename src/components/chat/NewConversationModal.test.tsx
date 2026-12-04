// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserProfile } from "../../types";
import { NewConversationModal } from "./NewConversationModal";

const mockUsers: UserProfile[] = [
  {
    uid: "user-self",
    email: "qa@igen.vn",
    displayName: "QA",
    role: "admin",
    branchName: "Trụ sở chính",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    uid: "user-1",
    email: "hphuc@gmail.com",
    displayName: "Do Hong Phuc",
    role: "employee",
    branchName: "Trụ sở chính",
    status: "online",
    createdAt: "2026-01-02T00:00:00.000Z",
  },
  {
    uid: "user-2",
    email: "tduyen@gmail.com",
    displayName: "Nguyễn Thị Duyên",
    role: "employee",
    branchName: "Chi nhánh HCM",
    createdAt: "2026-01-03T00:00:00.000Z",
  },
];

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("NewConversationModal", () => {
  it("defaults to direct messaging, excludes current user, marks existing direct chats, and starts 1-1 chat", async () => {
    const onClose = vi.fn();
    const onStartDirectChat = vi.fn().mockResolvedValue(undefined);
    const onCreateGroup = vi.fn().mockResolvedValue(undefined);

    render(
      <NewConversationModal
        isOpen={true}
        onClose={onClose}
        companyUsers={mockUsers}
        currentUserId="user-self"
        existingDirectUserIds={new Set(["user-1"])}
        onStartDirectChat={onStartDirectChat}
        onCreateGroup={onCreateGroup}
      />,
    );

    const directTab = screen.getByRole("tab", { name: "Nhắn tin trực tiếp" });
    const groupTab = screen.getByRole("tab", { name: "Tạo nhóm" });
    expect(directTab.getAttribute("aria-selected")).toBe("true");
    expect(groupTab.getAttribute("aria-selected")).toBe("false");

    // Current user is excluded from the list
    expect(screen.queryByText("qa@igen.vn")).toBeNull();
    expect(screen.getByText("Do Hong Phuc")).toBeTruthy();
    expect(screen.getByText("Đã nhắn")).toBeTruthy();
    expect(screen.getByText("Nguyễn Thị Duyên")).toBeTruthy();

    // Submitting without choosing a colleague displays inline error
    fireEvent.click(screen.getByRole("button", { name: "Nhắn tin ngay" }));
    expect(screen.getByRole("alert").textContent).toContain("Vui lòng chọn một nhân sự");
    expect(onStartDirectChat).not.toHaveBeenCalled();

    // Search filters by branch/name and supports clearing
    const searchInput = screen.getByPlaceholderText("Tìm theo tên, email hoặc chi nhánh...");
    fireEvent.change(searchInput, { target: { value: "HCM" } });
    expect(screen.queryByText("Do Hong Phuc")).toBeNull();
    expect(screen.getByText("Nguyễn Thị Duyên")).toBeTruthy();

    // Select colleague and start direct chat
    fireEvent.click(screen.getByRole("button", { name: /Nguyễn Thị Duyên/ }));
    fireEvent.click(screen.getByRole("button", { name: "Nhắn tin ngay" }));

    await waitFor(() => {
      expect(onStartDirectChat).toHaveBeenCalledWith(mockUsers[2]);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(onCreateGroup).not.toHaveBeenCalled();
  });

  it("supports switching to group mode, keyboard tab navigation, validation, and group creation", async () => {
    const onClose = vi.fn();
    const onStartDirectChat = vi.fn().mockResolvedValue(undefined);
    const onCreateGroup = vi.fn().mockResolvedValue(undefined);

    render(
      <NewConversationModal
        isOpen={true}
        onClose={onClose}
        companyUsers={mockUsers}
        currentUserId="user-self"
        onStartDirectChat={onStartDirectChat}
        onCreateGroup={onCreateGroup}
      />,
    );

    const directTab = screen.getByRole("tab", { name: "Nhắn tin trực tiếp" });
    fireEvent.keyDown(directTab, { key: "ArrowRight" });

    const groupTab = screen.getByRole("tab", { name: "Tạo nhóm" });
    expect(groupTab.getAttribute("aria-selected")).toBe("true");

    // Submit empty group form -> shows both inline errors
    fireEvent.click(screen.getByRole("button", { name: "Tạo nhóm" }));
    const alerts = screen.getAllByRole("alert");
    expect(alerts.map((a) => a.textContent).join(" ")).toContain("Vui lòng nhập tên nhóm");
    expect(alerts.map((a) => a.textContent).join(" ")).toContain("Vui lòng chọn ít nhất 1 thành viên");
    expect(onCreateGroup).not.toHaveBeenCalled();

    // Fill group name & select 2 members
    const groupNameInput = screen.getByLabelText(/Tên nhóm/);
    fireEvent.change(groupNameInput, { target: { value: "  Nhóm Dự án Q4  " } });
    fireEvent.click(screen.getByRole("button", { name: /Do Hong Phuc/ }));
    fireEvent.click(screen.getByRole("button", { name: /Nguyễn Thị Duyên/ }));

    expect(screen.getByText("Đã chọn 2")).toBeTruthy();

    // Remove 1 member via chip button
    fireEvent.click(screen.getByRole("button", { name: "Bỏ chọn Do Hong Phuc" }));
    expect(screen.getByText("Đã chọn 1")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Tạo nhóm" }));

    await waitFor(() => {
      expect(onCreateGroup).toHaveBeenCalledWith({
        name: "Nhóm Dự án Q4",
        memberIds: ["user-2"],
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps the modal open and displays an inline error when direct chat API fails", async () => {
    const onClose = vi.fn();
    const onStartDirectChat = vi.fn().mockRejectedValue(new Error("Lỗi kết nối máy chủ."));

    render(
      <NewConversationModal
        isOpen={true}
        onClose={onClose}
        companyUsers={mockUsers}
        currentUserId="user-self"
        onStartDirectChat={onStartDirectChat}
        onCreateGroup={vi.fn()}
      />,
    );

    fireEvent.doubleClick(screen.getByRole("button", { name: /Do Hong Phuc/ }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("Lỗi kết nối máy chủ.");
    });
    expect(onClose).not.toHaveBeenCalled();
  });
});
