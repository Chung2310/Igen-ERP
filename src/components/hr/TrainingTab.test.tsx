// @vitest-environment jsdom
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import TrainingTab from "./TrainingTab";
import { EmployeeNode, TrainingCourse } from "../../types";
import { authService } from "../../services/authService";
import { toast } from "../../pages/Toast";

vi.mock("../../services/authService", () => ({
  getAccessToken: () => "test-token",
  authService: {
    getUsersByCompany: vi.fn().mockResolvedValue([]),
    uploadManagedFile: vi.fn(),
  },
}));

vi.mock("../../pages/Toast", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

const baseUser = {
  uid: "user-1",
  displayName: "QA",
  email: "qa@example.com",
  companyCode: "MAIN",
  role: "admin",
  level: 1,
};

function TrainingTabHarness({ initialCourses, profile = baseUser, employees = [], targetCourseId, onTargetCourseOpened }: { initialCourses: TrainingCourse[]; profile?: typeof baseUser; employees?: EmployeeNode[]; targetCourseId?: string; onTargetCourseOpened?: () => void }) {
  const [courses, setCourses] = useState<TrainingCourse[]>(initialCourses);
  return (
    <TrainingTab
      userProfile={profile}
      selectedCompanyCode="MAIN"
      isManager
      courses={courses}
      setCourses={setCourses}
      fetchCourses={vi.fn().mockResolvedValue(undefined)}
      employees={employees}
      targetCourseId={targetCourseId}
      onTargetCourseOpened={onTargetCourseOpened}
    />
  );
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/crud/training-courses") && init?.method === "POST") {
        return new Response(JSON.stringify({ data: { _id: "created-course-1" } }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("TrainingTab required badge deduplication", () => {
  it("renders only one 'Bắt buộc' badge even when legacy course data has both isRequired and 'Bắt buộc' in tags", () => {
    const legacyCourse: TrainingCourse = {
      id: "course-legacy",
      title: "Khoá test 25/11/2026",
      description: "",
      category: "Văn hóa",
      tags: ["Bắt buộc", "Onboarding"],
      isRequired: true,
      icon: "book",
      duration: "1 giờ",
      instructor: "QA",
      companyCode: "MAIN",
      creatorUid: "user-1",
      createdAt: "2026-11-25T00:00:00.000Z",
      enrolledCount: 1,
      companyProgress: 0,
      autoAssignOnboarding: false,
      lessons: [],
      quizzes: [],
    };

    render(<TrainingTabHarness initialCourses={[legacyCourse]} />);

    const card = screen.getByRole("article");
    expect(within(card).getAllByText("Bắt buộc")).toHaveLength(1);
    expect(within(card).getByText("Onboarding")).toBeTruthy();
  });

  it("creates a required course without duplicating 'Bắt buộc' into tags and renders a single badge", async () => {
    render(<TrainingTabHarness initialCourses={[]} />);

    expect(screen.getByPlaceholderText("Tìm theo tên, danh mục hoặc người hướng dẫn...")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Tạo khóa đào tạo/i }));

    fireEvent.change(screen.getByPlaceholderText("Ví dụ: Quy chế bảo mật và ISO 27001"), {
      target: { value: "Khóa học nội bộ mới" },
    });
    fireEvent.click(screen.getByLabelText(/Khóa đào tạo bắt buộc/i));
    fireEvent.click(screen.getByRole("button", { name: "Đăng tải khóa đào tạo" }));

    await waitFor(() => {
      expect(screen.getByText("Khóa học nội bộ mới")).toBeTruthy();
    });

    const fetchMock = vi.mocked(fetch);
    const createCall = fetchMock.mock.calls.find(
      ([url, init]) => String(url) === "/api/v1/crud/training-courses" && init?.method === "POST"
    );
    expect(createCall).toBeTruthy();
    const payload = JSON.parse(String(createCall?.[1]?.body));
    expect(payload.isRequired).toBe(true);
    expect(payload.tags).toEqual(["Văn hóa"]);

    const card = screen.getByRole("article");
    expect(within(card).getAllByText("Bắt buộc")).toHaveLength(1);
  });
});

describe("TrainingTab lesson documents", () => {
  it("shows a document saved by older courses in the edit form", () => {
    const course: TrainingCourse = {
      id: "course-old", title: "Quy định cũ", description: "", category: "Văn hóa", tags: [], isRequired: false,
      icon: "book", duration: "1 giờ", instructor: "QA", companyCode: "MAIN", creatorUid: "user-1",
      createdAt: "2026-11-25T00:00:00.000Z", enrolledCount: 0, companyProgress: 0, autoAssignOnboarding: false,
      lessons: [{ title: "Giới thiệu", type: "text", content: "", url: "https://res.cloudinary.com/a/old.docx", fileName: "old.docx" }], quizzes: [],
    };
    render(<TrainingTabHarness initialCourses={[course]} />);
    fireEvent.click(screen.getByRole("button", { name: "Sửa khóa học Quy định cũ" }));
    expect(screen.getByRole("button", { name: "old.docx" })).toBeTruthy();
  });

  it("keeps multiple uploaded files and allows removing one before publishing", async () => {
    vi.mocked(authService.uploadManagedFile)
      .mockResolvedValueOnce({ url: "https://res.cloudinary.com/a/guide.docx", uploadToken: "token-1" })
      .mockResolvedValueOnce({ url: "https://res.cloudinary.com/a/checklist.pdf", uploadToken: "token-2" });
    render(<TrainingTabHarness initialCourses={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Tạo khóa đào tạo/i }));
    fireEvent.change(screen.getByPlaceholderText("Ví dụ: Quy chế bảo mật và ISO 27001"), { target: { value: "Đào tạo nội bộ" } });
    fireEvent.click(screen.getByRole("button", { name: "Thêm bài giảng" }));
    expect(screen.getByText("Phân loại")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("Bài giảng chính..."), { target: { value: "Bài đầu tiên" } });
    const fileInput = screen.getByLabelText("Chọn tài liệu cho bài học 1");
    fireEvent.change(fileInput, { target: { files: [new File(["word"], "guide.docx")] } });
    await waitFor(() => expect(screen.getByText("guide.docx")).toBeTruthy());
    fireEvent.change(fileInput, { target: { files: [new File(["pdf"], "checklist.pdf")] } });
    await waitFor(() => expect(screen.getByText("checklist.pdf")).toBeTruthy());
    expect(screen.getByText("guide.docx")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "checklist.pdf" }));
    const previewDialog = screen.getByRole("dialog", { name: "checklist.pdf" });
    expect(within(previewDialog).getByTitle("checklist.pdf").tagName).toBe("IFRAME");
    expect(within(previewDialog).getByRole("status").textContent).toContain("Đang tải tài liệu");
    fireEvent.load(within(previewDialog).getByTitle("checklist.pdf"));
    expect(within(previewDialog).queryByRole("status")).toBeNull();
    expect(within(previewDialog).getByRole("link", { name: "Tải về tài liệu" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "checklist.pdf" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Xóa tài liệu guide.docx" }));
    expect(screen.queryByText("guide.docx")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Đăng tải khóa đào tạo" }));
    await waitFor(() => expect(screen.getByText("Đào tạo nội bộ")).toBeTruthy());
    const createCall = vi.mocked(fetch).mock.calls.find(([url, init]) => String(url) === "/api/v1/crud/training-courses" && init?.method === "POST");
    const payload = JSON.parse(String(createCall?.[1]?.body));
    expect(payload.lessons[0].attachments).toEqual([{ url: "https://res.cloudinary.com/a/checklist.pdf", fileName: "checklist.pdf", uploadToken: "token-2" }]);
  });

  it("uploads multiple files selected at once and keeps succeeded files when one fails", async () => {
    vi.mocked(authService.uploadManagedFile)
      .mockResolvedValueOnce({ url: "https://res.cloudinary.com/a/slide-1.pdf", uploadToken: "token-a" })
      .mockRejectedValueOnce(new Error("File quá lớn"))
      .mockResolvedValueOnce({ url: "https://res.cloudinary.com/a/slide-3.docx", uploadToken: "token-c" });

    render(<TrainingTabHarness initialCourses={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Tạo khóa đào tạo/i }));
    fireEvent.click(screen.getByRole("button", { name: "Thêm bài giảng" }));

    const fileInput = screen.getByLabelText("Chọn tài liệu cho bài học 1") as HTMLInputElement;
    expect(fileInput.multiple).toBe(true);

    fireEvent.change(fileInput, {
      target: {
        files: [
          new File(["pdf"], "slide-1.pdf"),
          new File(["bad"], "slide-2.pdf"),
          new File(["doc"], "slide-3.docx"),
        ],
      },
    });

    await waitFor(() => expect(screen.getByText("slide-1.pdf")).toBeTruthy());
    expect(screen.getByText("slide-3.docx")).toBeTruthy();
    expect(screen.queryByText("slide-2.pdf")).toBeNull();
    expect(vi.mocked(authService.uploadManagedFile)).toHaveBeenCalledTimes(3);
    expect(vi.mocked(toast.warning)).toHaveBeenCalledWith(
      expect.stringContaining("2/3 tài liệu"),
    );
  });

  it("previews an Excel attachment inside the popup dialog", async () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([["Hạng mục", "Chi phí"], ["Server", 5000000]]);
    XLSX.utils.book_append_sheet(wb, ws, "ChiPhi");
    const xlsxBytes = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes("/api/v1/media/preview")) {
          return {
            ok: true,
            status: 200,
            arrayBuffer: async () => xlsxBytes,
          } as unknown as Response;
        }
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const course: TrainingCourse = {
      id: "course-xlsx", title: "Dự toán dự án", description: "", category: "Văn hóa", tags: [], isRequired: false,
      icon: "book", duration: "1 giờ", instructor: "QA", companyCode: "MAIN", creatorUid: "user-1",
      createdAt: "2026-11-25T00:00:00.000Z", enrolledCount: 0, companyProgress: 0, autoAssignOnboarding: false,
      lessons: [{ title: "Tài liệu", type: "text", content: "", url: "", attachments: [{ url: "https://res.cloudinary.com/a/budget.xlsx", fileName: "budget.xlsx" }] }],
      quizzes: [],
    };

    render(<TrainingTabHarness initialCourses={[course]} />);
    fireEvent.click(screen.getByRole("button", { name: "Sửa khóa học Dự toán dự án" }));
    fireEvent.click(screen.getByRole("button", { name: "budget.xlsx" }));

    const previewDialog = screen.getByRole("dialog", { name: "budget.xlsx" });
    await waitFor(() => expect(within(previewDialog).getByText("Hạng mục")).toBeTruthy());
    expect(within(previewDialog).getByText("Server")).toBeTruthy();
    expect(within(previewDialog).getByText("5000000")).toBeTruthy();
  });
});

describe("TrainingTab quiz scoring", () => {
  it("saves the passing threshold and each question explanation", async () => {
    render(<TrainingTabHarness initialCourses={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Tạo khóa đào tạo/i }));
    fireEvent.change(screen.getByLabelText("Tên khóa đào tạo *"), { target: { value: "Đào tạo an toàn" } });
    const passingScoreInput = screen.getByLabelText("Điểm đạt bài kiểm tra (%)") as HTMLInputElement;
    fireEvent.change(passingScoreInput, { target: { value: "" } });
    expect(passingScoreInput.value).toBe("");
    fireEvent.change(passingScoreInput, { target: { value: "80" } });
    expect(passingScoreInput.value).toBe("80");
    fireEvent.click(screen.getByRole("button", { name: "Thêm câu trắc nghiệm" }));
    fireEvent.change(screen.getByPlaceholderText("Ví dụ: Đâu là định nghĩa đúng về bảo mật thông tin?"), { target: { value: "Quy định nào đúng?" } });
    fireEvent.change(screen.getByPlaceholderText("Đáp án số 1"), { target: { value: "Quy định A" } });
    fireEvent.change(screen.getByPlaceholderText("Đáp án số 2"), { target: { value: "Quy định B" } });
    fireEvent.change(screen.getByLabelText("Giải thích đáp án (Tùy chọn)"), { target: { value: "Quy định A được áp dụng." } });
    fireEvent.click(screen.getByRole("button", { name: "Đăng tải khóa đào tạo" }));
    await waitFor(() => expect(screen.getByText("Đào tạo an toàn")).toBeTruthy());
    const createCall = vi.mocked(fetch).mock.calls.find(([url, init]) => String(url) === "/api/v1/crud/training-courses" && init?.method === "POST");
    expect(JSON.parse(String(createCall?.[1]?.body))).toMatchObject({ passingScorePercent: 80, quizzes: [{ explanation: "Quy định A được áp dụng." }] });
  });

  it("passes at the configured threshold and shows the answer explanation", async () => {
    const course: TrainingCourse = {
      id: "course-quiz", title: "An toàn thông tin", description: "", category: "Văn hóa", tags: [], isRequired: true,
      icon: "book", duration: "1 giờ", instructor: "QA", companyCode: "MAIN", creatorUid: "user-1",
      createdAt: "2026-11-25T00:00:00.000Z", enrolledCount: 1, companyProgress: 0, autoAssignOnboarding: false,
      lessons: [], passingScorePercent: 50,
      quizzes: [
        { question: "Câu thứ nhất?", options: ["Đúng", "Sai"], correctOptionIndex: 0, explanation: "Vì đây là quy định." },
        { question: "Câu thứ hai?", options: ["Đúng", "Sai"], correctOptionIndex: 0, explanation: "Cần kiểm tra nguồn." },
      ],
    };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("training-enrollments?uid=")) return new Response(JSON.stringify({ data: [{
        _id: "enrollment-quiz", courseId: "course-quiz", uid: "user-1", companyCode: "MAIN", progress: 0, status: "in_progress", completedLessons: [], quizPassed: false,
      }] }), { status: 200, headers: { "Content-Type": "application/json" } });
      if (String(input).includes("training-enrollments/enrollment-quiz") && init?.method === "PATCH") return new Response(JSON.stringify({ data: {} }), { status: 200, headers: { "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    render(<TrainingTabHarness initialCourses={[course]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Tiếp tục học khóa An toàn thông tin" }));
    expect(screen.getByText("Cần đúng ít nhất 1/2 câu để đạt 50%.")).toBeTruthy();
    fireEvent.click(screen.getAllByLabelText("Đúng")[0]);
    fireEvent.click(screen.getAllByLabelText("Sai")[1]);
    fireEvent.click(screen.getByRole("button", { name: "Nộp bài thi & Đánh giá →" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("1/2 câu đúng (50%). Đã đạt."));
    expect(screen.getByText("Giải thích: Vì đây là quy định.")).toBeTruthy();
    expect(screen.getByText("Giải thích: Cần kiểm tra nguồn.")).toBeTruthy();
    const patchCall = vi.mocked(fetch).mock.calls.find(([url, init]) => String(url).includes("training-enrollments/enrollment-quiz") && init?.method === "PATCH");
    expect(JSON.parse(String(patchCall?.[1]?.body))).toMatchObject({ quizPassed: true, quizCorrectCount: 1, quizScorePercent: 50, progress: 100, status: "completed" });
  });
});

describe("TrainingTab course monitoring", () => {
  it("keeps the employee progress filter in the catalog and returns to the current user's progress", async () => {
    const course: TrainingCourse = {
      id: "course-filter", title: "An toàn lao động", description: "", category: "Văn hóa", tags: [], isRequired: false,
      icon: "book", duration: "1 giờ", instructor: "QA", companyCode: "MAIN", creatorUid: "user-1",
      createdAt: "2026-11-25T00:00:00.000Z", enrolledCount: 1, companyProgress: 0, autoAssignOnboarding: false, lessons: [], quizzes: [],
    };
    const employee: EmployeeNode = {
      id: "employee-1", name: "Nhân viên A", role: "Nhân viên", department: "Nhân sự", email: "employee@example.com",
      phone: "", avatar: "", level: 4, status: "offline", division: "",
    };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const data = url.includes("uid=employee-1") ? [{
        _id: "enrollment-1", uid: "employee-1", courseId: "course-filter", progress: 75, status: "in_progress",
      }] : [];
      return new Response(JSON.stringify({ data, total: data.length }), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    render(<TrainingTabHarness initialCourses={[course]} employees={[employee]} />);
    const progress = screen.getByRole("progressbar", { name: "Tiến độ học khóa An toàn lao động" });
    expect(progress.getAttribute("aria-valuenow")).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: "Giám sát tiến độ học nhân viên" }));
    fireEvent.click(screen.getByRole("option", { name: "Nhân viên A (Nhân viên)" }));
    await waitFor(() => expect(progress.getAttribute("aria-valuenow")).toBe("75"));
    expect(screen.getByRole("button", { name: "Tiếp tục học khóa An toàn lao động" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Đóng giám sát" }));
    expect(progress.getAttribute("aria-valuenow")).toBe("0");
  });

  it("opens the assigned course directly from a task link", async () => {
    const course: TrainingCourse = {
      id: "course-linked", title: "Đào tạo an toàn", description: "", category: "Văn hóa", tags: [], isRequired: true,
      icon: "book", duration: "1 giờ", instructor: "QA", companyCode: "MAIN", creatorUid: "user-1",
      createdAt: "2026-11-25T00:00:00.000Z", enrolledCount: 1, companyProgress: 0, autoAssignOnboarding: false, lessons: [], quizzes: [],
    };
    const opened = vi.fn();
    render(<TrainingTabHarness initialCourses={[course]} targetCourseId="course-linked" onTargetCourseOpened={opened} />);
    await waitFor(() => expect(opened).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "Giới thiệu khóa học" })).toBeTruthy();
  });

  it("keeps course monitoring unavailable to regular employees", () => {
    const course: TrainingCourse = {
      id: "course-1", title: "An toàn lao động", description: "", category: "Văn hóa", tags: [], isRequired: false,
      icon: "book", duration: "1 giờ", instructor: "QA", companyCode: "MAIN", creatorUid: "user-1",
      createdAt: "2026-11-25T00:00:00.000Z", enrolledCount: 1, companyProgress: 0, autoAssignOnboarding: false, lessons: [], quizzes: [],
    };
    render(<TrainingTabHarness initialCourses={[course]} profile={{ ...baseUser, role: "user", level: 4 }} />);
    expect(screen.queryByRole("button", { name: "Giám sát tiến độ học khóa An toàn lao động" })).toBeNull();
  });

  it("shows every employee enrolled in the selected course across API pages", async () => {
    const course: TrainingCourse = {
      id: "course-1", title: "An toàn lao động", description: "", category: "Văn hóa", tags: [], isRequired: true,
      icon: "book", duration: "1 giờ", instructor: "QA", companyCode: "MAIN", creatorUid: "user-1",
      createdAt: "2026-11-25T00:00:00.000Z", enrolledCount: 101, companyProgress: 0, autoAssignOnboarding: false, lessons: [], quizzes: [],
    };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/crud/training-enrollments" && url.searchParams.has("courseId")) {
        const page = Number(url.searchParams.get("page"));
        const count = page === 1 ? 100 : 1;
        return new Response(JSON.stringify({ total: 101, data: Array.from({ length: count }, (_, index) => ({
          _id: `enrollment-${page}-${index}`, uid: `employee-${page}-${index}`, userName: `Nhân viên ${page}-${index}`,
          courseId: "course-1", progress: index === 0 ? 100 : 25, status: index === 0 ? "completed" : "in_progress",
        })) }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }));

    render(<TrainingTabHarness initialCourses={[course]} />);
    expect(screen.getByRole("button", { name: "Giám sát tiến độ học nhân viên" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Giám sát tiến độ học khóa An toàn lao động" }));
    const panel = screen.getByRole("region", { name: "Giám sát tiến độ học nhân viên" });
    expect(screen.getByText("Danh sách bài học")).toBeTruthy();
    expect(panel.closest(".training-study-scroll")?.className).toContain("bg-surface");
    await waitFor(() => expect(within(panel).getAllByRole("row")).toHaveLength(102));
    expect(within(panel).getByText("Nhân viên 2-0")).toBeTruthy();
    const requests = vi.mocked(fetch).mock.calls.filter(([input]) => String(input).includes("courseId=course-1"));
    expect(requests).toHaveLength(2);
  });
});
