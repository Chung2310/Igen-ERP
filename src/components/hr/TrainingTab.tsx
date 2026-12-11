import React, { useState, useEffect, useRef } from "react";
import { HrEmptyIllustration } from "./HrEmptyIllustration";
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Eye,
  Plus,
  Play,
  CheckCircle,
  HelpCircle,
  FileText,
  Trash2,
  X,
  RefreshCw,
  Video,
  AlertCircle,
  Edit2,
  Upload,
  Paperclip,
  Search,
  CalendarDays
} from "lucide-react";
import { EmployeeNode, TrainingCourse, TrainingEnrollment, Lesson, QuizQuestion } from "../../types";
import { getAccessToken, authService } from "../../services/authService";
import { toast } from "../../pages/Toast";
import { getApiErrorMessage } from "../../utils/errorMessage";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { HrFormSelect } from "./HrFormSelect";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";
import { TrainingCourseCardArtwork } from "./TrainingCourseCardArtwork";
import { TrainingCourseMonitorPanel } from "./TrainingCourseMonitorPanel";
import { DocxPreview } from "../resource/DocxPreview";
import { ExcelPreview } from "../resource/ExcelPreview";
import { TextPreview } from "../resource/TextPreview";
import { evaluateTrainingQuiz, trainingPassingScorePercent } from "../../shared/trainingQuiz";

function lessonAttachments(lesson: Lesson) {
  return lesson.attachments?.length
    ? lesson.attachments
    : lesson.url && lesson.type !== "video"
      ? [{ url: lesson.url, fileName: lesson.fileName || lesson.title, uploadToken: lesson.uploadToken }]
      : [];
}

function TrainingPdfPreview({ src, title, className }: { src: string; title: string; className: string }) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  return (
    <div className={`relative ${className}`}>
      {failed ? (
        <div className="flex h-full items-center justify-center p-4 text-center text-xs text-on-surface-variant">
          Không tải được bản xem trước. Bạn có thể tải tài liệu về để mở.
        </div>
      ) : (
        <iframe
          src={src}
          title={title}
          onLoad={() => setLoading(false)}
          onError={() => { setLoading(false); setFailed(true); }}
          className={`h-full w-full border-0 ${loading ? "opacity-0" : "opacity-100"}`}
        />
      )}
      {loading && (
        <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 bg-surface-container-lowest text-xs text-on-surface-variant">
          <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
          Đang tải tài liệu...
        </div>
      )}
    </div>
  );
}

function TrainingCourseIllustration({ category, className = "size-20" }: { category: string; className?: string }) {
  const artwork: Record<string, React.ReactNode> = {
    "Kinh doanh": <>
      <rect x="17" y="18" width="62" height="58" rx="5" />
      <path d="M28 64h42M33 63V52h8v11m8 0V44h8v19m8 0V35h7v28" />
      <path d="m31 41 15-12 10 5 12-12m-7 0h7v7" />
    </>,
    "Văn hóa": <>
      <path d="M48 39c-8-6-18-7-29-4v38c11-3 21-2 29 4 8-6 18-7 29-4V35c-11-3-21-2-29 4Z" />
      <path d="M48 39v38M27 47c5-.5 9 0 14 2m-14 7c5-.5 9 0 14 2m14-9c5-2 9-2.5 14-2m-14 11c5-2 9-2.5 14-2" />
      <path d="M48 30c-7-5-12-9-12-15a7 7 0 0 1 12-4 7 7 0 0 1 12 4c0 6-5 10-12 15Z" />
    </>,
    "Kỹ thuật": <>
      <path d="M68 15a17 17 0 0 0-19 21L23 62a10 10 0 0 0 14 14l26-26a17 17 0 0 0 21-19L73 42 62 31l11-11a17 17 0 0 0-5-5Z" />
      <circle cx="30" cy="69" r="3" />
    </>,
    "Công nghệ": <>
      <rect x="17" y="20" width="62" height="48" rx="5" />
      <path d="M10 77h76l-7-9H17l-7 9ZM38 35l-10 9 10 9m20-18 10 9-10 9M54 32 43 56" />
    </>,
    default: <>
      <path d="M48 34c-9-6-19-7-31-4v43c12-3 22-2 31 4 9-6 19-7 31-4V30c-12-3-22-2-31 4Z" />
      <path d="M48 34v43M26 43c6-.5 10 0 15 2m14 0c5-2 9-2.5 15-2" />
      <path d="m48 13 25 11-25 11-25-11 25-11ZM33 29v8c9 6 21 6 30 0v-8M73 24v15" />
    </>,
  };

  return (
    <svg className={className} viewBox="0 0 96 96" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="66" cy="32" r="23" fill="currentColor" opacity="0.08" stroke="none" />
      {artwork[category] ?? artwork.default}
    </svg>
  );
}

type TrainingCardInfoIconName = "duration" | "instructor" | "learners" | "lessons";

function TrainingCardInfoIcon({ name }: { name: TrainingCardInfoIconName }) {
  const shape: Record<TrainingCardInfoIconName, React.ReactNode> = {
    duration: <><circle cx="12" cy="12.5" r="8.2" /><path d="M12 7.7v5.1l3.3 2M9.4 2.8h5.2M12 2.8v1.5" /></>,
    instructor: <><circle cx="7.4" cy="8" r="2.5" /><path d="M2.8 19v-1.6c0-2.5 1.8-4.1 4.6-4.1 2 0 3.5.8 4.2 2.2M13.3 4.8h7.3v11h-6.3M15.2 11.7l2-2 1.4 1.1" /></>,
    learners: <><circle cx="8.1" cy="8.1" r="2.6" /><circle cx="16.6" cy="9" r="2.2" /><path d="M2.7 19.5v-1.2c0-2.9 2-4.7 5.4-4.7s5.4 1.8 5.4 4.7v1.2m2.9-5.4c2.8.1 4.7 1.8 4.7 4.4v1" /></>,
    lessons: <><path d="M13.8 3.2H6.3c-1.3 0-2.2.9-2.2 2.2v13.2c0 1.3.9 2.2 2.2 2.2h11.3c1.3 0 2.2-.9 2.2-2.2V9.2l-6-6Z" /><path d="M13.8 3.2v6h6M8 13h8m-8 3.4h6" /></>,
  };

  return <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shape[name]}</svg>;
}

function formatCourseDate(value: TrainingCourse["createdAt"]): string | null {
  if (!value) return null;
  const date = typeof value?.toDate === "function"
    ? value.toDate()
    : value?.seconds
      ? new Date(value.seconds * 1000)
      : new Date(value);
  return date instanceof Date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString("vi-VN")
    : null;
}

function TrainingTipIcon() {
  return <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="#007EB8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8.5 16.5c-.2-2-3-3.2-3-6.8a6.5 6.5 0 0 1 13 0c0 3.6-2.8 4.8-3 6.8H8.5Z" fill="#E8F7FF" /><path d="M9 19h6M10 21h4" /></svg>;
}

interface TrainingTabProps {
  userProfile: any;
  selectedCompanyCode: string;
  isManager: boolean;
  courses: TrainingCourse[];
  setCourses: React.Dispatch<React.SetStateAction<TrainingCourse[]>>;
  fetchCourses: (compCode: string) => Promise<void>;
  employees: EmployeeNode[];
  targetCourseId?: string | null;
  onTargetCourseOpened?: () => void;
}

export default function TrainingTab({
  userProfile,
  selectedCompanyCode,
  isManager,
  courses,
  setCourses,
  fetchCourses,
  employees,
  targetCourseId,
  onTargetCourseOpened,
}: TrainingTabProps) {
  const isSupervisor = isManager || (userProfile?.level !== undefined && userProfile?.level <= 3);
  const [enrollments, setEnrollments] = useState<TrainingEnrollment[]>([]);
  const [editingCourse, setEditingCourse] = useState<TrainingCourse | null>(null);
  const [isAddCourseModalOpen, setIsAddCourseModalOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    confirmLabel?: string;
    onConfirm: () => void | Promise<void>;
  } | null>(null);

  const askConfirm = (
    title: string,
    description: string,
    onConfirm: () => void | Promise<void>,
    confirmLabel = "Xác nhận"
  ) => {
    setConfirmState({
      isOpen: true,
      title,
      description,
      confirmLabel,
      onConfirm: async () => {
        await onConfirm();
        setConfirmState(null);
      },
    });
  };
  const [courseFormTitle, setCourseFormTitle] = useState("");
  const [courseFormDesc, setCourseFormDesc] = useState("");
  const [courseFormCategory, setCourseFormCategory] = useState("Văn hóa");
  const [courseFormDuration, setCourseFormDuration] = useState("");
  const [courseFormPassingScorePercent, setCourseFormPassingScorePercent] = useState("80");
  const [courseFormIsRequired, setCourseFormIsRequired] = useState(false);
  const [courseFormAutoOnboarding, setCourseFormAutoOnboarding] = useState(false);

  // New state variables for lessons and quizzes
  const [courseFormLessons, setCourseFormLessons] = useState<Lesson[]>([]);
  const [courseFormQuizzes, setCourseFormQuizzes] = useState<QuizQuestion[]>([]);
  const [uploadingLessonFileIndex, setUploadingLessonFileIndex] = useState<number | null>(null);
  const [courseFormPreview, setCourseFormPreview] = useState<{ lessonIndex?: number; url: string; fileName: string } | null>(null);
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const previewCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const lessonFileInputsRef = useRef<(HTMLInputElement | null)[]>([]);

  // Active study player state
  const [activeStudyCourse, setActiveStudyCourse] = useState<TrainingCourse | null>(null);
  const [monitorCourse, setMonitorCourse] = useState<TrainingCourse | null>(null);
  const monitorTriggerRef = useRef<HTMLButtonElement>(null);
  const canMonitorCourses = userProfile?.role === "admin" || userProfile?.role === "superadmin";
  const [activeLessonIndex, setActiveLessonIndex] = useState<number>(-1);
  const [activeAttachmentIndex, setActiveAttachmentIndex] = useState(0);
  const [failedDocumentPreviewUrl, setFailedDocumentPreviewUrl] = useState<string | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<number[]>([]);
  const [quizSubmitted, setQuizSubmitted] = useState<boolean>(false);
  const [quizErrors, setQuizErrors] = useState<boolean[]>([]);
  const [isQuizEvaluating, setIsQuizEvaluating] = useState<boolean>(false);

  // Supervisory view filter
  const [trainingFilter, setTrainingFilter] = useState<string | null>(null);
  const [supervisorEnrollments, setSupervisorEnrollments] = useState<TrainingEnrollment[]>([]);
  const [supervisorLoading, setSupervisorLoading] = useState(false);
  const [supervisorError, setSupervisorError] = useState("");
  const [courseSearch, setCourseSearch] = useState("");
  const normalizedCourseSearch = courseSearch.trim().toLocaleLowerCase("vi");
  const visibleCourses = normalizedCourseSearch
    ? courses.filter((course) => [course.title, course.category, course.instructor]
        .some((value) => value?.toLocaleLowerCase("vi").includes(normalizedCourseSearch)))
    : courses;

  useEffect(() => {
    if (!courseFormPreview) return;
    previewCloseButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setCourseFormPreview(null);
        previewTriggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [courseFormPreview]);

  const closeFilePreview = () => {
    setCourseFormPreview(null);
    previewTriggerRef.current?.focus();
  };

  const fetchMyEnrollments = async (uid: string) => {
    try {
      const res = await fetch(`/api/v1/crud/training-enrollments?uid=${encodeURIComponent(uid)}`, {
        headers: {
          "Authorization": `Bearer ${getAccessToken()}`,
        },
      });
      if (!res.ok) throw new Error("Không thể tải tiến độ học");
      const json = await res.json();
      const list: TrainingEnrollment[] = (json.data || []).map((item: any) => ({
        ...item,
        id: item._id,
      }));
      setEnrollments(list);
    } catch (err) {
      console.error("Lỗi tải tiến độ học:", err);
    }
  };

  useEffect(() => {
    if (selectedCompanyCode && userProfile) {
      fetchMyEnrollments(userProfile.uid);
    }
  }, [selectedCompanyCode, userProfile]);

  useEffect(() => {
    if (!isSupervisor || !trainingFilter || !selectedCompanyCode) {
      setSupervisorEnrollments([]);
      setSupervisorLoading(false);
      setSupervisorError("");
      return;
    }
    const controller = new AbortController();
    const load = async () => {
      setSupervisorLoading(true);
      setSupervisorError("");
      setSupervisorEnrollments([]);
      try {
        const all: TrainingEnrollment[] = [];
        const pageSize = 100;
        for (let page = 1; ; page += 1) {
          const params = new URLSearchParams({ companyCode: selectedCompanyCode, uid: trainingFilter, page: String(page), limit: String(pageSize) });
          const response = await fetch(`/api/v1/crud/training-enrollments?${params}`, {
            headers: { Authorization: `Bearer ${getAccessToken()}` },
            signal: controller.signal,
          });
          if (!response.ok) throw new Error("Không thể tải tiến độ học của nhân viên.");
          const result = await response.json();
          const rows = Array.isArray(result.data) ? result.data as TrainingEnrollment[] : [];
          all.push(...rows);
          if (rows.length < pageSize || all.length >= Number(result.total)) break;
        }
        if (!controller.signal.aborted) setSupervisorEnrollments(all);
      } catch (reason) {
        if (!controller.signal.aborted) setSupervisorError(reason instanceof Error ? reason.message : "Không thể tải tiến độ học của nhân viên.");
      } finally {
        if (!controller.signal.aborted) setSupervisorLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [isSupervisor, trainingFilter, selectedCompanyCode]);

  useEffect(() => {
    if (!targetCourseId) return;
    const course = courses.find(item => item.id === targetCourseId);
    if (!course) return;
    setActiveStudyCourse(course);
    setActiveLessonIndex(-1);
    setMonitorCourse(null);
    setQuizAnswers([]);
    setQuizSubmitted(false);
    onTargetCourseOpened?.();
  }, [courses, targetCourseId, onTargetCourseOpened]);

  const handleOpenEditCourse = (course: TrainingCourse) => {
    setEditingCourse(course);
    setCourseFormTitle(course.title);
    setCourseFormDesc(course.description || "");
    setCourseFormCategory(course.category || "Văn hóa");
    setCourseFormDuration(course.duration || "");
    setCourseFormPassingScorePercent(String(trainingPassingScorePercent(course.passingScorePercent)));
    setCourseFormIsRequired(course.isRequired || false);
    setCourseFormAutoOnboarding(course.autoAssignOnboarding || false);
    setCourseFormLessons(course.lessons || []);
    setCourseFormQuizzes(course.quizzes || []);
    setIsAddCourseModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsAddCourseModalOpen(false);
    setEditingCourse(null);
    setCourseFormTitle("");
    setCourseFormDesc("");
    setCourseFormCategory("Văn hóa");
    setCourseFormDuration("");
    setCourseFormPassingScorePercent("80");
    setCourseFormIsRequired(false);
    setCourseFormAutoOnboarding(false);
    setCourseFormLessons([]);
    setCourseFormQuizzes([]);
    setCourseFormPreview(null);
  };

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !courseFormTitle.trim()) return;
    const passingScorePercent = Number(courseFormPassingScorePercent);
    if (!Number.isInteger(passingScorePercent) || passingScorePercent < 1 || passingScorePercent > 100) {
      toast.error("Điểm đạt phải là số nguyên từ 1 đến 100%.");
      return;
    }
    const companyCode = selectedCompanyCode || userProfile.companyCode || "SYSTEM";
    if (userProfile.role !== "superadmin" && (!companyCode || companyCode === "SYSTEM")) {
      toast.error("Tài khoản của bạn chưa được gắn với doanh nghiệp. Không thể tạo khóa học.");
      return;
    }
    const creatorName = userProfile.displayName || userProfile.email || "iGen Academy";
    try {
      if (editingCourse) {
        // Edit Mode
        const courseData = {
          title: courseFormTitle.trim(),
          description: courseFormDesc.trim(),
          category: courseFormCategory,
          tags: [courseFormCategory],
          isRequired: courseFormIsRequired,
          duration: courseFormDuration.trim() || "Chưa xác định",
          passingScorePercent,
          instructor: creatorName,
          companyCode: companyCode,
          autoAssignOnboarding: courseFormAutoOnboarding,
          lessons: courseFormLessons,
          quizzes: courseFormQuizzes,
        };

        const res = await fetch(`/api/v1/crud/training-courses/${editingCourse.id}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${getAccessToken()}`,
          },
          body: JSON.stringify(courseData),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.message || "Cập nhật khóa học thất bại");
        }

        toast.success("Đã cập nhật khóa học thành công!");
        handleCloseModal();

        // Update local state
        setCourses(prev => prev.map(c => c.id === editingCourse.id
          ? { ...c, ...courseData }
          : c
        ));

        if (courseFormIsRequired) {
          await fetchMyEnrollments(userProfile.uid);
        }
        return;
      }

      // Create Mode
      const courseData = {
        title: courseFormTitle.trim(),
        description: courseFormDesc.trim(),
        category: courseFormCategory,
        tags: [courseFormCategory],
        isRequired: courseFormIsRequired,
        icon: "book",
        duration: courseFormDuration.trim() || "Chưa xác định",
        passingScorePercent,
        instructor: creatorName,
        companyCode: companyCode,
        creatorUid: userProfile.uid,
        createdAt: new Date().toISOString(),
        enrolledCount: 0,
        companyProgress: 0,
        autoAssignOnboarding: courseFormAutoOnboarding,
        lessons: courseFormLessons,
        quizzes: courseFormQuizzes,
      };

      const res = await fetch("/api/v1/crud/training-courses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${getAccessToken()}`,
        },
        body: JSON.stringify(courseData),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Tạo khóa học thất bại");
      }

      const json = await res.json();
      const createdCourseId = json.data._id;

      let enrolledCount = 0;
      if (courseFormIsRequired) {
        try {
          const companyUsers = await authService.getUsersByCompany(companyCode);
          const targetEmployees = companyUsers.filter(u => u.role !== "superadmin");

          if (targetEmployees.length > 0) {
            await Promise.all(
              targetEmployees.map(emp =>
                fetch("/api/v1/crud/training-enrollments", {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${getAccessToken()}`,
                  },
                  body: JSON.stringify({
                    courseId: createdCourseId,
                    courseTitle: courseFormTitle.trim(),
                    uid: emp.uid,
                    userName: emp.displayName || emp.email || "Nhân viên",
                    companyCode: companyCode,
                    progress: 0,
                    status: "in_progress",
                    createdAt: new Date().toISOString(),
                    startedAt: new Date().toISOString(),
                    completedLessons: [],
                    quizPassed: false,
                  }),
                })
              )
            );
            enrolledCount = targetEmployees.length;

            // Cập nhật lại enrolledCount trên khóa học
            await fetch(`/api/v1/crud/training-courses/${createdCourseId}`, {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${getAccessToken()}`,
              },
              body: JSON.stringify({
                enrolledCount: enrolledCount
              }),
            });
          }
        } catch (enrollErr) {
          console.error("Lỗi tự động gán khóa học bắt buộc:", enrollErr);
        }
      }

      toast.success("Đã tạo khóa học thành công!");
      handleCloseModal();

      // Thêm vào local state ngay không cần reload
      setCourses(prev => [...prev, {
        ...courseData,
        id: createdCourseId,
        enrolledCount: enrolledCount,
      }]);

      if (courseFormIsRequired) {
        await fetchMyEnrollments(userProfile.uid);
      }
    } catch (err) {
      console.error("Lỗi tạo khóa học:", err);
      toast.error(getApiErrorMessage(err, "Không thể tạo khóa học."));
    }
  };

  const handleEnrollAndStart = async (course: TrainingCourse) => {
    if (!userProfile) return;
    const existing = enrollments.find(e => e.courseId === course.id);
    if (!existing) {
      try {
        const res = await fetch("/api/v1/crud/training-enrollments", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${getAccessToken()}`,
          },
          body: JSON.stringify({
            courseId: course.id,
            courseTitle: course.title,
            uid: userProfile.uid,
            userName: userProfile.displayName || userProfile.email || "Nhân viên",
            companyCode: course.companyCode,
            progress: 0,
            status: "in_progress",
            startedAt: new Date().toISOString(),
            createdAt: new Date().toISOString(),
            completedLessons: [],
            quizPassed: false,
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.message || "Đăng ký khóa học thất bại");
        }

        const json = await res.json();
        const createdEnrollId = json.data._id;

        // Tăng enrolledCount trên course
        await fetch(`/api/v1/crud/training-courses/${course.id}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${getAccessToken()}`,
          },
          body: JSON.stringify({
            enrolledCount: (course.enrolledCount || 0) + 1
          }),
        });

        const newEnroll: TrainingEnrollment = {
          id: createdEnrollId, courseId: course.id, courseTitle: course.title,
          uid: userProfile.uid, userName: userProfile.displayName || userProfile.email || "Nhân viên",
          companyCode: course.companyCode, progress: 0,
          status: "in_progress", createdAt: new Date().toISOString(),
          completedLessons: [],
          quizPassed: false,
        };
        setEnrollments(prev => [...prev, newEnroll]);
        setCourses(prev => prev.map(c => c.id === course.id
          ? { ...c, enrolledCount: (c.enrolledCount || 0) + 1 }
          : c
        ));

        // Mở modal học tập
        setActiveStudyCourse(course);
        setActiveLessonIndex(-1); // Intro
        setQuizAnswers([]);
        setQuizSubmitted(false);
        setQuizErrors([]);
        toast.success(`Bắt đầu học "${course.title}"!`);
      } catch (err) {
        console.error(err);
        toast.error(getApiErrorMessage(err, "Không thể đăng ký khóa học."));
      }
    } else {
      // Đã enroll → Mở modal học tập
      setActiveStudyCourse(course);

      const completed = existing.completedLessons || [];
      const lessons = course.lessons || [];
      let nextIdx = -1;
      for (let i = 0; i < lessons.length; i++) {
        if (!completed.includes(`lesson_${i}`)) {
          nextIdx = i;
          break;
        }
      }

      if (nextIdx === -1 && !existing.quizPassed && (course.quizzes && course.quizzes.length > 0)) {
        nextIdx = lessons.length;
      }

      setActiveLessonIndex(nextIdx);
      setQuizAnswers([]);
      setQuizSubmitted(false);
      setQuizErrors([]);
    }
  };

  const handleMarkLessonComplete = async (lesson: Lesson, currentIdx?: number) => {
    if (!activeStudyCourse || !userProfile) return;
    const enroll = enrollments.find(e => e.courseId === activeStudyCourse.id);
    if (!enroll) return;

    const completed = enroll.completedLessons || [];
    const lessons = activeStudyCourse.lessons || [];
    const currentIndex = currentIdx !== undefined ? currentIdx : lessons.findIndex(l => l.url === lesson.url);
    const lessonKey = `lesson_${currentIndex}`;

    if (!completed.includes(lessonKey)) {
      const nextCompleted = [...completed, lessonKey];

      const totalLessons = lessons.length;
      const totalQuizzes = (activeStudyCourse.quizzes && activeStudyCourse.quizzes.length > 0) ? 1 : 0;
      const totalItems = totalLessons + totalQuizzes;

      const finishedItems = nextCompleted.length + (enroll.quizPassed ? 1 : 0);
      const progressPercent = Math.round((finishedItems / (totalItems || 1)) * 100);
      const isCourseDone = progressPercent >= 100;
      const newStatus = isCourseDone ? "completed" : "in_progress";

      try {
        const updateData: Record<string, any> = {
          completedLessons: nextCompleted,
          progress: progressPercent,
          status: newStatus,
        };
        if (isCourseDone) {
          updateData.completedAt = new Date().toISOString();
        }

        const res = await fetch(`/api/v1/crud/training-enrollments/${enroll.id}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${getAccessToken()}`,
          },
          body: JSON.stringify(updateData),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.message || "Cập nhật bài học thất bại");
        }

        setEnrollments(prev => prev.map(e => e.id === enroll.id
          ? { ...e, completedLessons: nextCompleted, progress: progressPercent, status: newStatus }
          : e
        ));

        // Tự động chuyển bài học tiếp theo hoặc quiz
        if (currentIndex < lessons.length - 1) {
          setActiveLessonIndex(currentIndex + 1);
        } else if (totalQuizzes > 0) {
          setActiveLessonIndex(lessons.length); // Chuyển sang phần thi trắc nghiệm
        } else {
          toast.success(`Chúc mừng! Bạn đã hoàn thành khóa học "${activeStudyCourse.title}"!`);
          setActiveStudyCourse(null);
          fetchCourses(userProfile.companyCode!);
        }
      } catch (err) {
        toast.error(getApiErrorMessage(err, "Không thể lưu tiến độ học tập."));
      }
    } else {
      const totalQuizzes = (activeStudyCourse.quizzes && activeStudyCourse.quizzes.length > 0) ? 1 : 0;

      if (currentIndex < lessons.length - 1) {
        setActiveLessonIndex(currentIndex + 1);
      } else if (totalQuizzes > 0) {
        setActiveLessonIndex(lessons.length);
      } else {
        setActiveStudyCourse(null);
      }
    }
  };

  const handleSubmitQuiz = async () => {
    if (!activeStudyCourse || !userProfile) return;
    const enroll = enrollments.find(e => e.courseId === activeStudyCourse.id);
    if (!enroll) return;

    const quizzes = activeStudyCourse.quizzes || [];
    if (quizzes.length === 0) return;

    const unanswered = quizzes.some((_, idx) => quizAnswers[idx] === undefined || quizAnswers[idx] === null);
    if (unanswered) {
      toast.warning("Vui lòng trả lời đầy đủ tất cả các câu hỏi trắc nghiệm!");
      return;
    }

    const result = evaluateTrainingQuiz(quizzes, quizAnswers, activeStudyCourse.passingScorePercent);
    const totalItems = (activeStudyCourse.lessons?.length ?? 0) + 1;
    const finishedItems = (enroll.completedLessons || []).length + Number(result.passed);
    const progressPercent = Math.round(finishedItems * 100 / totalItems);
    const newStatus: TrainingEnrollment["status"] = result.passed && progressPercent >= 100 ? "completed" : "in_progress";
    setIsQuizEvaluating(true);
    try {
      const updateData = {
        quizPassed: result.passed,
        quizCorrectCount: result.correctCount,
        quizScorePercent: result.scorePercent,
        progress: progressPercent,
        status: newStatus,
        ...(newStatus === "completed" ? { completedAt: new Date().toISOString() } : {}),
      };
      const res = await fetch(`/api/v1/crud/training-enrollments/${enroll.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${getAccessToken()}` },
        body: JSON.stringify(updateData),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Nộp bài thi thất bại");
      }
      setEnrollments(prev => prev.map(item => item.id === enroll.id ? { ...item, ...updateData } : item));
      setQuizSubmitted(true);
      setQuizErrors(result.errors);
      if (result.passed) toast.success(`Đạt bài kiểm tra: ${result.correctCount}/${quizzes.length} câu đúng (${result.scorePercent}%).`);
      else toast.error(`Chưa đạt: ${result.correctCount}/${quizzes.length} câu đúng (${result.scorePercent}%). Cần ít nhất ${result.requiredCorrect} câu đúng.`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể lưu kết quả thi."));
    } finally {
      setIsQuizEvaluating(false);
    }
  };

  const handleFinishCourse = () => {
    if (!activeStudyCourse || !userProfile) return;
    toast.success(`Chúc mừng! Bạn đã hoàn thành khóa học "${activeStudyCourse.title}"!`);
    setActiveStudyCourse(null);
    fetchCourses(userProfile.companyCode!);
  };

  const handleCompleteCourseDirectly = async () => {
    if (!activeStudyCourse || !userProfile) return;
    const enroll = enrollments.find(e => e.courseId === activeStudyCourse.id);
    if (!enroll) return;

    try {
      const res = await fetch(`/api/v1/crud/training-enrollments/${enroll.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${getAccessToken()}`,
        },
        body: JSON.stringify({
          progress: 100,
          status: "completed",
          completedAt: new Date().toISOString(),
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Hoàn thành khóa học thất bại");
      }

      setEnrollments(prev => prev.map(e => e.id === enroll.id
        ? { ...e, progress: 100, status: "completed" }
        : e
      ));
      toast.success(`Bạn đã hoàn thành khóa học "${activeStudyCourse.title}"!`);
      setActiveStudyCourse(null);
      fetchCourses(userProfile.companyCode!);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể hoàn thành khóa học."));
    }
  };

  const deleteCourseConfirmed = async (courseId: string) => {
    try {
      const res = await fetch(`/api/v1/crud/training-courses/${courseId}`, {
        method: "DELETE",
        headers: {
          "Authorization": `Bearer ${getAccessToken()}`,
        },
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Xóa khóa học thất bại");
      }

      setCourses(prev => prev.filter(c => c.id !== courseId));
      toast.success("Đã xóa khóa học.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Không thể xóa khóa học."));
    }
  };

  const handleDeleteCourse = (courseId: string) => {
    askConfirm(
      "Xóa khóa học này?",
      "Thao tác này không thể hoàn tác.",
      () => deleteCourseConfirmed(courseId),
      "Xóa khóa học"
    );
  };

  const handleAddLessonForm = () => {
    setCourseFormLessons(prev => [
      ...prev,
      { title: "", type: "text", content: "", url: "" }
    ]);
  };

  const handleRemoveLessonForm = (index: number) => {
    setCourseFormLessons(prev => prev.filter((_, idx) => idx !== index));
  };

  const handleLessonFormChange = (index: number, field: keyof Lesson, value: string) => {
    setCourseFormLessons(prev => prev.map((les, idx) => {
      if (idx === index) {
        return { ...les, [field]: value };
      }
      return les;
    }));
  };

  const handleLessonFilesUpload = async (index: number, files: File[]) => {
    if (files.length === 0) return;
    setUploadingLessonFileIndex(index);
    try {
      const results = await Promise.allSettled(
        files.map(async (file) => {
          const { url, uploadToken } = await authService.uploadManagedFile(file, "hr.training");
          return { url, fileName: file.name, uploadToken };
        }),
      );
      const uploaded: Array<{ url: string; fileName: string; uploadToken: string }> = [];
      const failed: Array<{ fileName: string; message?: string }> = [];
      results.forEach((result, fileIdx) => {
        if (result.status === "fulfilled") {
          uploaded.push(result.value);
        } else {
          const err = result.reason as { message?: string } | undefined;
          failed.push({ fileName: files[fileIdx].name, message: err?.message });
        }
      });

      if (uploaded.length > 0) {
        setCourseFormLessons(prev => prev.map((les, idx) => idx === index
          ? { ...les, url: "", fileName: undefined, uploadToken: undefined, attachments: [...lessonAttachments(les), ...uploaded] }
          : les));
      }

      if (failed.length === 0) {
        toast.success(
          uploaded.length === 1
            ? `Đã tải lên tài liệu "${uploaded[0].fileName}" thành công!`
            : `Đã tải lên ${uploaded.length} tài liệu thành công!`,
        );
      } else if (uploaded.length > 0) {
        toast.warning(
          `Đã tải lên ${uploaded.length}/${files.length} tài liệu. Không thể tải: ${failed.map((item) => item.fileName).join(", ")}.`,
        );
      } else {
        toast.error(
          failed.length === 1
            ? (failed[0].message || "Tải file tài liệu thất bại.")
            : `Tải lên thất bại ${failed.length} tài liệu: ${failed.map((item) => item.fileName).join(", ")}.`,
        );
      }
    } finally {
      setUploadingLessonFileIndex(null);
    }
  };

  const handleRemoveLessonAttachment = (lessonIndex: number, fileIndex: number) => {
    const removed = courseFormLessons[lessonIndex] ? lessonAttachments(courseFormLessons[lessonIndex])[fileIndex] : undefined;
    if (removed?.url === courseFormPreview?.url) setCourseFormPreview(null);
    setCourseFormLessons(prev => prev.map((lesson, index) => index === lessonIndex
      ? { ...lesson, url: "", fileName: undefined, uploadToken: undefined, attachments: lessonAttachments(lesson).filter((_, index) => index !== fileIndex) }
      : lesson));
  };

  const handleAddQuizForm = () => {
    setCourseFormQuizzes(prev => [
      ...prev,
      { question: "", options: ["", ""], correctOptionIndex: 0, explanation: "" }
    ]);
  };

  const handleRemoveQuizForm = (index: number) => {
    setCourseFormQuizzes(prev => prev.filter((_, idx) => idx !== index));
  };

  const handleQuizQuestionChange = (index: number, question: string) => {
    setCourseFormQuizzes(prev => prev.map((q, idx) => idx === index ? { ...q, question } : q));
  };

  const handleQuizExplanationChange = (index: number, explanation: string) => {
    setCourseFormQuizzes(prev => prev.map((question, idx) => idx === index ? { ...question, explanation } : question));
  };

  const handleQuizOptionChange = (qIndex: number, optIndex: number, value: string) => {
    setCourseFormQuizzes(prev => prev.map((q, idx) => {
      if (idx === qIndex) {
        const updatedOptions = [...q.options];
        updatedOptions[optIndex] = value;
        return { ...q, options: updatedOptions };
      }
      return q;
    }));
  };

  const handleAddQuizOption = (qIndex: number) => {
    setCourseFormQuizzes(prev => prev.map((q, idx) => {
      if (idx === qIndex) {
        return { ...q, options: [...q.options, ""] };
      }
      return q;
    }));
  };

  const handleRemoveQuizOption = (qIndex: number, optIndex: number) => {
    setCourseFormQuizzes(prev => prev.map((q, idx) => {
      if (idx === qIndex && q.options.length > 2) {
        const updatedOptions = q.options.filter((_, oIdx) => oIdx !== optIndex);
        let updatedCorrectIndex = q.correctOptionIndex;
        if (updatedCorrectIndex >= updatedOptions.length) {
          updatedCorrectIndex = updatedOptions.length - 1;
        }
        return { ...q, options: updatedOptions, correctOptionIndex: updatedCorrectIndex };
      }
      return q;
    }));
  };

  const handleQuizCorrectIndexChange = (qIndex: number, val: number) => {
    setCourseFormQuizzes(prev => prev.map((q, idx) => idx === qIndex ? { ...q, correctOptionIndex: val } : q));
  };

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto" id="hr_tab_content">
        <div className="min-h-full space-y-4 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-6" id="elearning_catalog">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="relative min-w-0 flex-1 basis-56 sm:max-w-md">
              <span className="sr-only">Tìm khóa đào tạo theo tên, danh mục hoặc người hướng dẫn</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant" aria-hidden="true" />
              <input
                type="search"
                value={courseSearch}
                onChange={(event) => setCourseSearch(event.target.value)}
                placeholder="Tìm theo tên, danh mục hoặc người hướng dẫn..."
                className="min-h-10 w-full rounded-xl border border-outline-variant bg-surface-container-lowest py-2 pl-9 pr-3 text-sm text-on-surface placeholder:text-on-surface-variant/50 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </label>
            {isSupervisor && <div className="ml-auto flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              <div className="w-full text-xs sm:w-64">
                <HrFormSelect
                  value={trainingFilter || ""}
                  onChange={(value) => setTrainingFilter(value || null)}
                  label="Giám sát tiến độ học nhân viên"
                  options={[
                    { value: "", label: "Giám sát tiến độ học nhân viên" },
                    ...employees.map(employee => ({ value: employee.id, label: `${employee.name} (${employee.role})` })),
                  ]}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  handleCloseModal();
                  setIsAddCourseModalOpen(true);
                }}
                className={`w-full justify-center sm:w-auto ${primaryCreateButtonClass}`}
              >
                <Plus className="size-4 stroke-[2.5]" aria-hidden="true" />
                Tạo khóa đào tạo
              </button>
            </div>}
          </div>

          {/* Course Catalog list */}
          <div className="grid grid-cols-1 items-start gap-3 text-left md:grid-cols-2 xl:grid-cols-3">
            {courses.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
                <HrEmptyIllustration kind="training" className="mx-auto" />
                <p className="mt-1 text-sm font-medium text-on-surface">Chưa có khóa học nào</p>
                <p className="mt-1 text-pretty text-sm text-on-surface-variant">
                  {isSupervisor ? "Tạo khóa học đầu tiên để nhân viên bắt đầu học." : "Khóa học sẽ xuất hiện tại đây khi được đăng tải."}
                </p>
              </div>
            ) : visibleCourses.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-outline-variant bg-surface-container-lowest px-6 py-12 text-center">
                <HrEmptyIllustration kind="search" className="mx-auto" />
                <p className="mt-1 text-sm font-medium text-on-surface">Không tìm thấy khóa học phù hợp.</p>
              </div>
            ) : (
              visibleCourses.map((course) => {
                const targetUid = trainingFilter || userProfile?.uid;
                const visibleEnrollments = trainingFilter ? supervisorEnrollments : enrollments;
                const myEnrollment = visibleEnrollments.find(e => e.courseId === course.id && e.uid === targetUid);

                const progress = myEnrollment ? myEnrollment.progress : 0;
                const isCompleted = myEnrollment ? myEnrollment.status === "completed" : false;
                const actionLabel = !myEnrollment ? "Bắt đầu" : isCompleted ? "Xem bằng" : "Tiếp tục";
                const actionAccessibleLabel = !myEnrollment ? "Bắt đầu học" : isCompleted ? "Xem văn bằng" : "Tiếp tục học";
                const category = course.category || "Văn hóa";
                const normalizedCategory = category.trim().toLocaleLowerCase("vi");
                const additionalTags = [...new Set((course.tags || []).map((tag) => tag.trim()).filter(Boolean))]
                  .filter((tag) => {
                    const normalizedTag = tag.toLocaleLowerCase("vi");
                    if (normalizedTag === normalizedCategory) return false;
                    if (course.isRequired && normalizedTag === "bắt buộc") return false;
                    return true;
                  });
                const createdAtLabel = formatCourseDate(course.createdAt);

                return (
                  <article key={course.id} className="flex min-w-0 overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest">
                    <TrainingCourseCardArtwork id={course.id || course.title} category={category} />
                    <div className="flex min-w-0 flex-1 flex-col p-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-on-surface" title={course.title}>{course.title}</h3>
                      <span className="max-w-24 shrink-0 truncate rounded-full bg-[#D9EDF7] px-2.5 py-0.5 text-[11px] font-semibold text-[#286090]" title={category}>{category}</span>
                    </div>
                    <div className="mt-2 flex min-h-5 min-w-0 items-center justify-between gap-2 text-xs text-on-surface-variant">
                      <div className="flex min-w-0 items-center gap-3">
                        {createdAtLabel && <span className="inline-flex shrink-0 items-center gap-1 tabular-nums"><CalendarDays className="size-3.5" aria-hidden="true" />{createdAtLabel}</span>}
                        <span className="inline-flex min-w-0 items-center gap-1" title={`Giảng viên: ${course.instructor}`}><TrainingCardInfoIcon name="instructor" /><span className="truncate">{course.instructor || "Chưa cập nhật"}</span></span>
                      </div>
                      {(course.isRequired || additionalTags.length > 0) && (
                        <div className="flex shrink-0 items-center gap-1.5">
                          {course.isRequired && <span className="rounded-full bg-[#E06666] px-2.5 py-0.5 text-[11px] font-semibold text-white">Bắt buộc</span>}
                          {additionalTags.slice(0, 2).map((tag) => <span key={tag} className="max-w-20 truncate rounded-full border border-[#DCDCDC] bg-[#F3F4F6] px-2.5 py-0.5 text-[11px] font-medium text-[#555555]" title={tag}>{tag}</span>)}
                          {additionalTags.length > 2 && <span className="text-[11px] text-on-surface-variant tabular-nums">+{additionalTags.length - 2}</span>}
                        </div>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5" title={`Tiến độ học ${progress}%`}>
                        <div
                          role="progressbar"
                          aria-label={`Tiến độ học khóa ${course.title}`}
                          aria-valuenow={progress}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="h-1.5 w-full max-w-14 overflow-hidden rounded-full bg-primary-container"
                        >
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <span className="shrink-0 text-xs text-on-surface tabular-nums">{progress}%</span>
                      </div>
                      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
                        {canMonitorCourses && <button type="button" onClick={() => { setActiveStudyCourse(course); setActiveLessonIndex(-1); setMonitorCourse(course); }} className="inline-flex h-8 items-center justify-center rounded-md border border-outline-variant px-2 text-xs font-medium text-primary hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary" aria-label={`Giám sát tiến độ học khóa ${course.title}`}>Giám sát</button>}
                        {isSupervisor && course.creatorUid === userProfile?.uid && !trainingFilter && (
                          <>
                            <button type="button" onClick={() => handleOpenEditCourse(course)} className="flex size-8 items-center justify-center rounded-lg text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary" title="Sửa khóa học" aria-label={`Sửa khóa học ${course.title}`}><Edit2 className="size-4" aria-hidden="true" /></button>
                            <button type="button" onClick={() => handleDeleteCourse(course.id)} className="flex size-8 items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-rose-600" title="Xóa khóa học" aria-label={`Xóa khóa học ${course.title}`}><Trash2 className="size-4" aria-hidden="true" /></button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={!!trainingFilter}
                          onClick={() => handleEnrollAndStart(course)}
                          aria-label={`${actionAccessibleLabel} khóa ${course.title}`}
                          className="inline-flex h-8 w-24 shrink-0 items-center justify-center whitespace-nowrap rounded-md bg-primary px-2 text-xs font-semibold text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {actionLabel}
                        </button>
                      </div>
                    </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
          {trainingFilter && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant bg-primary-container p-3 text-left">
              <div className="min-w-0">
                <p className="text-sm font-medium text-on-surface">Tiến độ của {employees.find(employee => employee.id === trainingFilter)?.name || "Nhân sự"}</p>
                {supervisorLoading && <p role="status" className="text-xs text-on-surface-variant">Đang tải tiến độ học...</p>}
                {supervisorError && <p role="alert" className="text-xs text-on-surface-variant">{supervisorError}</p>}
              </div>
              <button type="button" onClick={() => setTrainingFilter(null)} aria-label="Đóng giám sát" className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container-lowest focus-visible:outline-2 focus-visible:outline-primary">
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* CREATE NEW COURSE MODAL */}
      {isAddCourseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-2xs sm:p-4">
          <form onSubmit={handleCreateCourse} className="training-course-popup relative flex max-h-[calc(100dvh-2rem)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-100 bg-white p-3 text-left shadow-xl md:p-4">
            <div className="mb-2 flex shrink-0 items-center justify-between border-b border-slate-100 pb-2">
              <h4 className="flex items-center gap-2 text-sm text-slate-900 font-sans">
                <span className="h-4 w-1 rounded-full bg-[#00ADFC]" />
                {editingCourse ? "Cập nhật khóa đào tạo" : "Tạo khóa đào tạo mới"}
              </h4>
              <button type="button" onClick={handleCloseModal} aria-label="Đóng" className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-500 text-white transition-colors hover:bg-rose-600 cursor-pointer" data-erp-modal-close>
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid min-h-0 grid-cols-1 gap-3 overflow-y-auto pr-1 text-xs lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
              <div className="grid min-w-0 content-start gap-2.5">
              <div>
                <label htmlFor="training-course-title" className="block font-bold text-gray-500 mb-1 font-sans">Tên khóa đào tạo *</label>
                <input
                  id="training-course-title"
                  type="text"
                  required
                  placeholder="Ví dụ: Quy chế bảo mật và ISO 27001"
                  value={courseFormTitle}
                  onChange={(e) => setCourseFormTitle(e.target.value)}
                  className="w-full px-3.5 py-2 bg-white border border-gray-200 text-slate-850 hover:border-gray-300 outline-none focus:border-[#00ADFC] focus:ring-2 focus:ring-[#00ADFC]/20 rounded-xl"
                />
              </div>

              <div>
                <label htmlFor="training-course-description" className="block font-bold text-gray-500 mb-1 font-sans">Mô tả nội dung chính khóa đào tạo</label>
                <textarea
                  id="training-course-description"
                  placeholder="Mô tả nội dung chính khóa đào tạo..."
                  value={courseFormDesc}
                  onChange={(e) => setCourseFormDesc(e.target.value)}
                  className="w-full resize-y rounded-xl border border-gray-200 bg-white p-2.5 text-slate-850 outline-none min-h-[56px] hover:border-gray-300 focus:border-[#00ADFC] focus:ring-2 focus:ring-[#00ADFC]/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="block font-bold text-gray-500 mb-1 font-sans">Danh mục đào tạo</label>
                  <HrFormSelect
                    value={courseFormCategory}
                    onChange={setCourseFormCategory}
                    label="Danh mục đào tạo"
                    options={[
                      { value: "Văn hóa", label: "Văn hóa & Quy chế" },
                      { value: "Kỹ thuật", label: "Nghiệp vụ kỹ thuật" },
                      { value: "Kinh doanh", label: "Kỹ năng bán hàng" },
                      { value: "Công nghệ", label: "Công nghệ & Tooling" },
                    ]}
                  />
                </div>

                <div>
                  <label htmlFor="training-course-duration" className="block font-bold text-gray-500 mb-1 font-sans">Thời lượng</label>
                  <input
                    id="training-course-duration"
                    type="text"
                    placeholder="Ví dụ: 2 giờ 30 phút"
                    value={courseFormDuration}
                    onChange={(e) => setCourseFormDuration(e.target.value)}
                    className="w-full px-3.5 py-2 border border-gray-200 text-slate-850 hover:border-gray-300 outline-none focus:border-[#00ADFC] focus:ring-2 focus:ring-[#00ADFC]/20 rounded-xl"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-x-3 gap-y-2 rounded-xl border border-[#E1EAF5] bg-[#F8FBFF] p-2.5 select-none font-sans">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={courseFormIsRequired}
                    onChange={(e) => setCourseFormIsRequired(e.target.checked)}
                    className="rounded text-[#007eb8] focus:ring-[#00ADFC]/20 cursor-pointer"
                  />
                  Khóa đào tạo bắt buộc
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={courseFormAutoOnboarding}
                    onChange={(e) => setCourseFormAutoOnboarding(e.target.checked)}
                    className="rounded text-[#007eb8] focus:ring-[#00ADFC]/20 cursor-pointer"
                  />
                  Tự động giao khi có nhân sự mới
                </label>
              </div>
              </div>

              <div className="min-w-0 space-y-2.5">

              {/* Dynamic Lesson Form block */}
              <div className="space-y-2">
                <div className="flex justify-between items-center select-none">
                  <h5 className="font-bold text-xs text-slate-800 uppercase font-sans">Cấu trúc bài giảng ({courseFormLessons.length})</h5>
                  <button
                    type="button"
                    onClick={handleAddLessonForm}
                    className="px-2.5 py-1.5 border border-dashed border-[#9bdfff] hover:bg-[#E8F7FF] text-[#007eb8] font-bold rounded-xl flex items-center gap-1 active:scale-95 transition-all cursor-pointer font-sans"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm bài giảng
                  </button>
                </div>

                <div className="max-h-[min(48dvh,440px)] space-y-2 overflow-y-auto rounded-xl border border-slate-100 bg-slate-50/60 p-2">
                  {courseFormLessons.length === 0 ? (
                    <p className="text-[11px] text-gray-400 italic text-center py-2 select-none">Khóa học chưa có bài giảng nào. Vui lòng thêm bài giảng bằng nút phía trên.</p>
                  ) : (
                    courseFormLessons.map((les, index) => (
                      <div key={index} className="relative space-y-2 rounded-xl border border-[#beeaff] bg-white p-3 text-left shadow-2xs">
                        <div className="flex items-center justify-between pr-8 select-none">
                          <span className="text-[10px] font-bold text-[#007eb8] bg-[#E8F7FF] px-2 py-0.5 rounded-md uppercase font-mono">
                            Bài học {index + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveLessonForm(index)}
                            className="absolute top-2 right-2 text-slate-400 hover:text-rose-600 transition-colors p-1 hover:bg-slate-50 rounded-lg cursor-pointer"
                            title="Xóa bài học"
                            aria-label={`Xóa bài học ${index + 1}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <div className="col-span-2">
                            <label htmlFor={`training-lesson-title-${index}`} className="block text-[9px] font-bold text-slate-450 uppercase mb-1 select-none">Tên bài học *</label>
                            <input
                              id={`training-lesson-title-${index}`}
                              type="text"
                              required
                              placeholder="Bài giảng chính..."
                              value={les.title}
                              onChange={(e) => handleLessonFormChange(index, "title", e.target.value)}
                              className="w-full px-3 py-1.5 bg-slate-50 border border-transparent hover:border-slate-200 focus:bg-white focus:border-[#00ADFC] rounded-lg text-xs outline-none transition-all"
                            />
                          </div>
                          <div>
                            <label className="block text-[9px] font-bold text-slate-450 uppercase mb-1 select-none">Phân loại</label>
                            <HrFormSelect
                              value={les.type}
                              onChange={(value) => handleLessonFormChange(index, "type", value)}
                              label="Phân loại"
                              options={[
                                { value: "text", label: "Văn bản / Doc" },
                                { value: "video", label: "Video" },
                              ]}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2">
                          {les.type === "video" ? (
                            <div>
                              <label className="block text-[9px] font-bold text-slate-450 uppercase mb-1 select-none">Đường dẫn Video YouTube / Vimeo *</label>
                              <input
                                type="text"
                                required
                                placeholder="http://youtube.com/watch?v=..."
                                value={les.url}
                                onChange={(e) => handleLessonFormChange(index, "url", e.target.value)}
                                className="w-full px-3 py-1.5 bg-slate-50 border border-transparent hover:border-slate-200 focus:bg-white focus:border-[#00ADFC] rounded-lg text-xs outline-none transition-all"
                              />
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              {/* File upload for text/document lesson */}
                              <div>
                                <label className="block text-[9px] font-bold text-slate-450 uppercase mb-1 select-none">Tài liệu đính kèm (PDF, Word, PPT...)</label>
                                <div className="flex flex-wrap items-center gap-2">
                                  <input
                                    ref={el => { lessonFileInputsRef.current[index] = el; }}
                                    type="file"
                                    multiple
                                    accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md"
                                    className="hidden"
                                    aria-label={`Chọn tài liệu cho bài học ${index + 1}`}
                                    onChange={(e) => {
                                      const files = Array.from(e.target.files ?? []);
                                      e.target.value = "";
                                      if (files.length > 0) void handleLessonFilesUpload(index, files);
                                    }}
                                  />
                                  <button
                                    type="button"
                                    disabled={uploadingLessonFileIndex === index}
                                    onClick={() => lessonFileInputsRef.current[index]?.click()}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[#E8F7FF] hover:bg-[#D8F1FF] border border-[#beeaff] text-[#007eb8] rounded-lg text-[10px] font-bold cursor-pointer active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                  >
                                    {uploadingLessonFileIndex === index ? (
                                      <><RefreshCw className="size-3 animate-spin" aria-hidden="true" /> Đang tải lên...</>
                                    ) : (
                                      <><Upload className="size-3" aria-hidden="true" /> Tải file lên</>
                                    )}
                                  </button>
                                </div>
                                {lessonAttachments(les).length > 0 && (
                                  <ul className="mt-2 space-y-1" aria-label={`Tài liệu bài học ${index + 1}`}>
                                    {lessonAttachments(les).map((attachment, fileIndex) => (
                                      <li key={`${attachment.url}-${fileIndex}`} className="flex min-w-0 items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-2 py-1 text-xs">
                                        <Paperclip className="size-3.5 shrink-0 text-on-surface-variant" aria-hidden="true" />
                                        <button type="button" onClick={(event) => { previewTriggerRef.current = event.currentTarget; setCourseFormPreview({ lessonIndex: index, url: attachment.url, fileName: attachment.fileName }); }} className="min-w-0 flex-1 truncate text-left text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary" title={`Xem ${attachment.fileName}`}>
                                          {attachment.fileName}
                                        </button>
                                        <button type="button" onClick={() => handleRemoveLessonAttachment(index, fileIndex)} aria-label={`Xóa tài liệu ${attachment.fileName}`} className="rounded p-1 text-on-surface-variant hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                                          <X className="size-3.5" aria-hidden="true" />
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                              {/* Text content area */}
                              <div>
                                <label htmlFor={`training-lesson-content-${index}`} className="block text-[9px] font-bold text-slate-450 uppercase mb-1 select-none">Nội dung (Tùy chọn)</label>
                                <textarea
                                  id={`training-lesson-content-${index}`}
                                  placeholder="Nhập nội dung chi tiết..."
                                  value={les.content}
                                  onChange={(e) => handleLessonFormChange(index, "content", e.target.value)}
                                  className="w-full min-h-[48px] resize-y rounded-lg border border-transparent bg-slate-50 p-2 text-xs outline-none transition-all hover:border-slate-200 focus:border-[#00ADFC] focus:bg-white"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Dynamic Quiz Form block */}
              <div className="space-y-2 border-t border-slate-100 pt-2">
                <div className="flex items-center gap-2">
                  <label htmlFor="training-passing-score" className="text-xs font-medium text-on-surface">
                    Điểm đạt bài kiểm tra (%)
                  </label>
                  <input
                    id="training-passing-score"
                    data-erp-inline-input
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    required
                    value={courseFormPassingScorePercent}
                    onChange={(event) => setCourseFormPassingScorePercent(event.target.value)}
                    className="w-12 rounded-none border-x-0 border-t-0 border-b border-outline-variant bg-transparent px-0 py-0.5 text-center text-sm leading-5 tabular-nums text-on-surface focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="flex justify-between items-center select-none">
                  <h5 className="font-bold text-xs text-slate-800 uppercase font-sans">Bài kiểm tra trắc nghiệm ({courseFormQuizzes.length})</h5>
                  <button
                    type="button"
                    onClick={handleAddQuizForm}
                    className="px-2.5 py-1.5 border border-dashed border-emerald-350 hover:bg-emerald-50 text-emerald-705 text-emerald-700 font-bold rounded-xl flex items-center gap-1 active:scale-95 transition-all cursor-pointer font-sans"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm câu trắc nghiệm
                  </button>
                </div>

                <div className="max-h-[min(28dvh,240px)] space-y-2 overflow-y-auto rounded-xl border border-slate-100 bg-slate-50/60 p-2">
                  {courseFormQuizzes.length === 0 ? (
                    <p className="text-[11px] text-gray-400 italic text-center py-2 select-none">Khóa đào tạo này chưa có câu hỏi trắc nghiệm. Thêm câu hỏi nếu cần kiểm tra đánh giá chất lượng.</p>
                  ) : (
                    courseFormQuizzes.map((quiz, qIdx) => (
                      <div key={qIdx} className="relative space-y-2 rounded-xl border border-emerald-200 bg-white p-3 text-left shadow-2xs">
                        <button
                          type="button"
                          onClick={() => handleRemoveQuizForm(qIdx)}
                          className="absolute top-2 right-2 text-slate-400 hover:text-rose-600 transition-colors p-1 hover:bg-slate-50 rounded-lg cursor-pointer"
                          title="Xóa câu hỏi"
                          aria-label={`Xóa câu hỏi ${qIdx + 1}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>

                        <div>
                          <label htmlFor={`training-quiz-question-${qIdx}`} className="block text-[9px] font-bold text-slate-450 uppercase mb-1 select-none">Câu hỏi {qIdx + 1} *</label>
                          <input
                            id={`training-quiz-question-${qIdx}`}
                            type="text"
                            required
                            placeholder="Ví dụ: Đâu là định nghĩa đúng về bảo mật thông tin?"
                            value={quiz.question}
                            onChange={(e) => handleQuizQuestionChange(qIdx, e.target.value)}
                            className="w-full px-3 py-1.5 bg-slate-50 border border-transparent hover:border-slate-200 focus:bg-white focus:border-[#00ADFC] rounded-lg text-xs outline-none transition-all font-semibold text-slate-800"
                          />
                        </div>

                        <div className="space-y-2">
                          <div className="flex justify-end items-center select-none border-b border-slate-100 pb-1.5">
                            <button
                              type="button"
                              onClick={() => handleAddQuizOption(qIdx)}
                              className="text-[9px] text-[#007eb8] font-bold hover:text-[#006b9d] hover:underline cursor-pointer"
                            >
                              + Thêm đáp án
                            </button>
                          </div>

                          <div className="space-y-2">
                            {quiz.options.map((opt, optIdx) => (
                              <div key={optIdx} className="flex items-center gap-3 group">
                                <input
                                  type="radio"
                                  name={`quiz_${qIdx}_correct`}
                                  checked={quiz.correctOptionIndex === optIdx}
                                  onChange={() => handleQuizCorrectIndexChange(qIdx, optIdx)}
                                  className="text-emerald-500 focus:ring-emerald-500 cursor-pointer w-4 h-4 shrink-0 border-gray-300"
                                  title="Đánh dấu đáp án ĐÚNG"
                                  aria-label={`Đánh dấu đáp án ${optIdx + 1} là đúng cho câu hỏi ${qIdx + 1}`}
                                />
                                <input
                                  type="text"
                                  aria-label={`Đáp án ${optIdx + 1} của câu hỏi ${qIdx + 1}`}
                                  required
                                  placeholder={`Đáp án số ${optIdx + 1}`}
                                  value={opt}
                                  onChange={(e) => handleQuizOptionChange(qIdx, optIdx, e.target.value)}
                                  className="flex-1 px-3 py-1.5 bg-slate-50 border border-transparent hover:border-slate-200 focus:bg-white focus:border-[#00ADFC] rounded-lg text-[11px] outline-none transition-all"
                                />
                                {quiz.options.length > 2 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveQuizOption(qIdx, optIdx)}
                                    className="text-gray-400 hover:text-rose-600 transition-colors p-1 hover:bg-slate-50 rounded-lg cursor-pointer text-base leading-none"
                                    title="Xóa đáp án này"
                                    aria-label={`Xóa đáp án ${optIdx + 1} của câu hỏi ${qIdx + 1}`}
                                  >
                                    &times;
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                        <div>
                          <label htmlFor={`training-quiz-explanation-${qIdx}`} className="mb-1 block text-xs font-medium text-on-surface">Giải thích đáp án (Tùy chọn)</label>
                          <textarea id={`training-quiz-explanation-${qIdx}`} value={quiz.explanation || ""} onChange={(event) => handleQuizExplanationChange(qIdx, event.target.value)} placeholder="Giải thích vì sao đáp án này đúng..." className="min-h-14 w-full resize-y rounded-lg border border-outline-variant bg-surface-container-lowest p-2 text-xs text-on-surface focus:border-primary focus:outline-none" />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
              </div>
            </div>

            <div className="mt-2 flex shrink-0 justify-end gap-2 border-t border-slate-100 pt-2 text-xs">
              <button
                type="button"
                onClick={handleCloseModal}
                className="cursor-pointer rounded-xl bg-rose-500 px-4 py-2 text-white transition-colors hover:bg-rose-600 font-sans"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#00ADFC] px-5 py-2 text-white transition-all hover:bg-[#0097dc] active:scale-95 cursor-pointer font-sans"
              >
                {editingCourse ? "Cập nhật khóa đào tạo" : "Đăng tải khóa đào tạo"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ACTIVE STUDY PLAYER / E-LEARNING STUDY ROOM */}
      {activeStudyCourse && (
        <div className="fixed inset-0 bg-black/55 backdrop-blur-2xs flex items-center justify-center z-50 p-4">
          <div className="training-study-popup flex h-[min(90dvh,780px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest font-sans shadow-xl">
            {/* Player header */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-outline-variant bg-surface-container-lowest px-4 py-3 text-on-surface md:px-5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-container" aria-hidden="true">
                  <TrainingCourseIllustration category={activeStudyCourse.category || "Đào tạo"} className="size-9 text-primary" />
                </span>
                <div className="min-w-0 text-left">
                  <span className="rounded-full bg-primary-container px-2 py-0.5 text-[11px] text-on-surface-variant">
                    {activeStudyCourse.category || "Đào tạo"}
                  </span>
                  <h4 className="mt-1 truncate text-sm font-medium leading-snug text-on-surface">{activeStudyCourse.title}</h4>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
              {canMonitorCourses && !monitorCourse && <button ref={monitorTriggerRef} type="button" onClick={() => setMonitorCourse(activeStudyCourse)} className="rounded-lg border border-outline-variant px-3 py-2 text-xs font-medium text-primary hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary">Giám sát tiến độ học nhân viên</button>}
              <button
                type="button"
                onClick={() => { setActiveStudyCourse(null); setMonitorCourse(null); }}
                aria-label="Đóng"
                className="flex size-9 shrink-0 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
               data-erp-modal-close>
                <X className="size-5" aria-hidden="true" />
              </button>
              </div>
            </div>

            {/* Main view study space */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
              {/* Left sidebar: Course syllabus outline */}
              <div className="training-study-scroll flex max-h-48 w-full shrink-0 flex-col justify-between overflow-y-auto border-b border-outline-variant bg-surface-container-low p-4 md:max-h-none md:w-60 md:border-b-0 md:border-r">
                <div className="space-y-4">
                  <div className="text-left select-none">
                    <span className="block text-sm font-medium text-on-surface">Tiến độ hoàn thành</span>
                    <div className="flex items-center gap-2 mt-1">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-primary-container">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${enrollments.find(e => e.courseId === activeStudyCourse.id)?.progress ?? 0}%` }}
                        />
                      </div>
                      <span className="text-xs text-on-surface-variant tabular-nums">
                        {enrollments.find(e => e.courseId === activeStudyCourse.id)?.progress ?? 0}%
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-outline-variant pt-3">
                    <span className="block text-left text-sm font-medium text-on-surface">Danh sách bài học</span>
                    <div className="space-y-1 text-xs">
                      {/* Course Overview / Introduction */}
                      <button
                        onClick={() => {
                          setMonitorCourse(null);
                          setActiveLessonIndex(-1);
                          setQuizSubmitted(false);
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg p-2.5 text-left font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${activeLessonIndex === -1 ? "bg-primary-container text-on-surface" : "text-on-surface-variant hover:bg-surface-container-lowest"
                          }`}
                      >
                        <BookOpen className="size-4 shrink-0 text-primary" aria-hidden="true" />
                        <span>Giới thiệu khóa học</span>
                      </button>

                      {/* Course Lesson Syllabus items */}
                      {(activeStudyCourse.lessons || []).map((les, index) => {
                        const isCompleted = enrollments.find(e => e.courseId === activeStudyCourse.id)?.completedLessons?.includes(`lesson_${index}`);
                        const isActive = activeLessonIndex === index;

                        return (
                          <button
                            key={index}
                            onClick={() => {
                              setMonitorCourse(null);
                              setActiveLessonIndex(index);
                              setQuizSubmitted(false);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg p-2.5 text-left font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${isActive ? "bg-primary-container text-on-surface" : "text-on-surface-variant hover:bg-surface-container-lowest"
                              }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {les.type === "video" ? (
                                <Video className="w-4 h-4 text-slate-400 shrink-0" />
                              ) : (
                                <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <span className="truncate">{index + 1}. {les.title}</span>
                            </div>
                            {isCompleted && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
                          </button>
                        );
                      })}

                      {/* Course Quiz Syllabus item */}
                      {activeStudyCourse.quizzes && activeStudyCourse.quizzes.length > 0 && (() => {
                        const isPassed = enrollments.find(e => e.courseId === activeStudyCourse.id)?.quizPassed;
                        const isLessonsDone = (activeStudyCourse.lessons || []).every((_, idx) =>
                          enrollments.find(e => e.courseId === activeStudyCourse.id)?.completedLessons?.includes(`lesson_${idx}`)
                        );

                        return (
                          <button
                            onClick={() => {
                              if (!isLessonsDone) {
                                toast.warning("Bạn cần hoàn thành tất cả bài học trước khi làm bài kiểm tra.");
                                return;
                              }
                              setMonitorCourse(null);
                              setActiveLessonIndex((activeStudyCourse.lessons || []).length);
                            }}
                            disabled={!isLessonsDone}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg p-2.5 text-left font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 ${activeLessonIndex === (activeStudyCourse.lessons || []).length
                                ? "bg-primary-container text-on-surface"
                                : "text-on-surface-variant hover:bg-surface-container-lowest"
                              }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <HelpCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                              <span>Câu hỏi trắc nghiệm</span>
                            </div>
                            {isPassed && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
                          </button>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                {/* Supervisor fast finish bypass */}
                {isSupervisor && (
                  <div className="mt-4 space-y-2 border-t border-outline-variant pt-3 text-left">
                    <span className="block text-xs font-medium text-on-surface-variant">Dành cho quản lý</span>
                    <button
                      type="button"
                      onClick={handleCompleteCourseDirectly}
                      className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-center text-xs font-medium text-on-surface-variant transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      Bỏ qua & Hoàn thành học
                    </button>
                  </div>
                )}
              </div>

              {/* Right panel: Active lesson reader viewport */}
              <div className="training-study-scroll flex min-h-0 flex-1 flex-col justify-between overflow-y-auto bg-surface p-4 md:p-5">
                {monitorCourse?.id === activeStudyCourse.id ? (
                  <TrainingCourseMonitorPanel course={monitorCourse} companyCode={selectedCompanyCode} employees={employees} onClose={() => { setMonitorCourse(null); requestAnimationFrame(() => monitorTriggerRef.current?.focus()); }} />
                ) : <>
                {/* Section 1: Intro Overview display */}
                {activeLessonIndex === -1 && (
                  <div className="mx-auto flex h-full w-full max-w-2xl flex-col justify-between gap-6 text-left">
                    <div className="space-y-5">
                      <div className="border-b border-outline-variant pb-5">
                        <h2 className="text-balance text-xl font-semibold leading-tight text-on-surface">{activeStudyCourse.title}</h2>
                        <p className="mt-1 text-sm text-on-surface-variant">Giảng viên: {activeStudyCourse.instructor || "Chưa cập nhật"}</p>
                      </div>

                      <div className="space-y-3">
                        <h3 className="text-sm font-semibold text-on-surface">Giới thiệu</h3>
                        <p className="text-pretty text-sm leading-relaxed text-on-surface-variant">{activeStudyCourse.description || "Khóa học chưa có mô tả."}</p>
                      </div>

                      <div className="space-y-2">
                        <h3 className="text-sm font-semibold text-on-surface">Nội dung học</h3>
                        <ul className="list-inside list-disc space-y-1 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 text-sm text-on-surface-variant">
                          <li>{activeStudyCourse.lessons?.length ?? 0} bài học</li>
                          {activeStudyCourse.quizzes && activeStudyCourse.quizzes.length > 0 ? (
                            <li>Đạt ít nhất {trainingPassingScorePercent(activeStudyCourse.passingScorePercent)}% bài kiểm tra trắc nghiệm</li>
                          ) : (
                            <li>Hoàn thành tất cả bài học</li>
                          )}
                        </ul>
                      </div>
                    </div>

                    <div className="flex shrink-0 justify-end border-t border-outline-variant pt-4">
                      <button
                        type="button"
                        onClick={() => {
                          if (activeStudyCourse.lessons && activeStudyCourse.lessons.length > 0) {
                            setActiveLessonIndex(0);
                          } else if (activeStudyCourse.quizzes && activeStudyCourse.quizzes.length > 0) {
                            setActiveLessonIndex(0);
                          } else {
                            toast.warning("Khóa học chưa có tài liệu giảng dạy!");
                          }
                        }}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <Play className="size-4" aria-hidden="true" />
                        Bắt đầu học
                      </button>
                    </div>
                  </div>
                )}

                {/* Section 2: Active study lesson viewer */}
                {activeLessonIndex >= 0 && activeLessonIndex < (activeStudyCourse.lessons?.length ?? 0) && (() => {
                  const les = activeStudyCourse.lessons?.[activeLessonIndex];
                  if (!les) return null;
                  const attachments = lessonAttachments(les);
                  const attachment = attachments[activeAttachmentIndex] || attachments[0];
                  const isCompleted = enrollments.find(e => e.courseId === activeStudyCourse.id)?.completedLessons?.includes(`lesson_${activeLessonIndex}`);

                  return (
                    <div className="flex h-full w-full flex-col justify-between gap-6 text-left">
                      <div className="training-study-scroll min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
                        <div className="pb-4 border-b">
                          <span className="text-xs text-slate-600">Bài giảng {activeLessonIndex + 1} / {activeStudyCourse.lessons?.length}</span>
                          <h3 className="text-lg font-bold text-slate-800 mt-1 font-sans leading-snug">{les.title}</h3>
                        </div>

                        {les.type === "video" ? (
                          <div className="space-y-4">
                            <div className="aspect-video bg-black rounded-2xl overflow-hidden shadow-md border border-slate-350 relative flex items-center justify-center">
                              {/* Youtube standard embed iframe */}
                              {les.url && (les.url.includes("youtube.com") || les.url.includes("youtu.be")) ? (() => {
                                let ytId = "";
                                if (les.url.includes("v=")) {
                                  ytId = les.url.split("v=")[1]?.split("&")[0] || "";
                                } else if (les.url.includes("youtu.be/")) {
                                  ytId = les.url.split("youtu.be/")[1]?.split("?")[0] || "";
                                }
                                return (
                                  <iframe
                                    className="w-full h-full"
                                    src={`https://www.youtube.com/embed/${ytId}`}
                                    title={les.title}
                                    frameBorder="0"
                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                    allowFullScreen
                                  />
                                );
                              })() : (
                                <div className="text-slate-400 p-8 text-center flex flex-col items-center">
                                  <Video className="w-12 h-12 text-slate-600 mb-3" />
                                  <p className="text-xs font-bold font-sans">Bài giảng Video</p>
                                  <a href={les.url} target="_blank" rel="noreferrer" className="mt-2 block break-all text-[10px] text-[#007eb8] underline font-mono">
                                    {les.url}
                                  </a>
                                </div>
                              )}
                            </div>
                            <div className="flex items-start gap-2 rounded-2xl border border-gray-150 bg-white p-4 text-xs leading-relaxed text-slate-600 shadow-3xs">
                              <TrainingTipIcon />
                              <span>Lớp học video: Nhấp vào nút chạy Video phía trên và hoàn thành theo thời lượng video trước khi nhấp "Hoàn thành bài học" bên dưới.</span>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-4">
                            {/* Document attachment preview */}
                            {attachment && (
                              <div className="bg-white border border-gray-200 rounded-2xl shadow-xs overflow-hidden">
                                <div className="space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-gray-100">
                                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1.5 font-sans">
                                      <FileText className="w-3.5 h-3.5" /> Xem tài liệu bài giảng
                                    </span>
                                    <div className="flex items-center gap-3">
                                      <button
                                        type="button"
                                        onClick={(event) => {
                                          previewTriggerRef.current = event.currentTarget;
                                          setCourseFormPreview({ url: attachment.url, fileName: attachment.fileName });
                                        }}
                                        className="text-[10px] font-bold text-primary hover:underline flex items-center gap-1 font-sans focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
                                      >
                                        <Eye className="size-3" aria-hidden="true" /> Mở popup xem
                                      </button>
                                      <a
                                        href={`/api/v1/media/download?url=${encodeURIComponent(attachment.url)}&filename=${encodeURIComponent(attachment.fileName)}&token=${encodeURIComponent(localStorage.getItem("accessToken") || "")}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[10px] font-bold text-[#007eb8] hover:text-[#006b9d] hover:underline flex items-center gap-1 font-sans"
                                      >
                                        <ExternalLink className="size-3" aria-hidden="true" /> Tải về tài liệu
                                      </a>
                                    </div>
                                  </div>
                                  {attachments.length > 1 && <div className="flex flex-wrap gap-2 px-4" aria-label="Danh sách tài liệu bài giảng">
                                    {attachments.map((file, index) => <button key={`${file.url}-${index}`} type="button" onClick={() => setActiveAttachmentIndex(index)} aria-pressed={file.url === attachment.url} className={`rounded-lg border px-2 py-1 text-xs focus-visible:outline-2 focus-visible:outline-primary ${file.url === attachment.url ? "border-primary text-primary" : "border-outline-variant text-on-surface-variant"}`}>{file.fileName}</button>)}
                                  </div>}
                                  <div className="relative min-h-[260px] w-full overflow-auto" style={{ height: "550px" }}>
                                    {(() => {
                                      const url = attachment.url;
                                      const token = localStorage.getItem("accessToken") || "";
                                      const previewSrc = `/api/v1/media/preview?url=${encodeURIComponent(url)}&token=${encodeURIComponent(token)}`;
                                      const nameExtension = attachment.fileName.match(/\.([a-z0-9]+)$/i)?.[1];
                                      const urlExtension = url.split("?")[0].match(/\.([a-z0-9]+)$/i)?.[1];
                                      const ext = (nameExtension || urlExtension || "").toLowerCase();
                                      const isPdf = ext === "pdf";
                                      if (isPdf) {
                                        return (
                                          <TrainingPdfPreview key={url} src={previewSrc} title={attachment.fileName} className="h-full w-full" />
                                        );
                                      }
                                      if (ext === "docx" && failedDocumentPreviewUrl !== url) {
                                        return <DocxPreview key={url} downloadHref={previewSrc} fileName={attachment.fileName} onError={() => setFailedDocumentPreviewUrl(url)} />;
                                      }
                                      if ((ext === "xlsx" || ext === "xls" || ext === "csv") && failedDocumentPreviewUrl !== url) {
                                        return <ExcelPreview key={url} downloadHref={previewSrc} fileName={attachment.fileName} onError={() => setFailedDocumentPreviewUrl(url)} />;
                                      }
                                      if ((ext === "txt" || ext === "md") && failedDocumentPreviewUrl !== url) {
                                        return <TextPreview key={url} downloadHref={previewSrc} fileName={attachment.fileName} onError={() => setFailedDocumentPreviewUrl(url)} />;
                                      }
                                      return (
                                        <div className="flex flex-col items-center justify-center h-full gap-4 text-on-surface-variant">
                                          <FileText className="w-12 h-12 opacity-30" />
                                          <p className="text-xs font-medium">Không thể xem trực tiếp tệp này. Bạn có thể tải về để mở.</p>
                                          <a
                                            href={`/api/v1/media/download?url=${encodeURIComponent(url)}&filename=${encodeURIComponent(attachment.fileName)}&token=${encodeURIComponent(token)}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="rounded-xl border border-outline-variant bg-surface-container-low px-4 py-2 text-xs font-bold text-primary hover:underline"
                                          >
                                            Tải về tài liệu
                                          </a>
                                        </div>
                                      );
                                    })()}
                                  </div>
                                </div>
                              </div>
                            )}
                            {/* Text content */}
                            {les.content && (
                              <div className="bg-white border border-gray-200 p-6 rounded-2xl shadow-xs leading-relaxed text-xs text-slate-700 whitespace-pre-wrap font-sans">
                                {les.content}
                              </div>
                            )}
                            {attachments.length === 0 && !les.content && (
                              <div className="bg-slate-50 border border-dashed border-slate-200 p-8 rounded-2xl text-center text-xs text-slate-400">
                                Bài giảng này chưa có nội dung hoặc tài liệu đính kèm.
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="pt-6 border-t flex justify-between items-center shrink-0 select-none">
                        <button
                          type="button"
                          onClick={() => setActiveLessonIndex(prev => prev - 1)}
                          className="px-4 py-2 border border-gray-200 hover:bg-slate-100 text-slate-650 font-bold rounded-xl text-xs transition-colors cursor-pointer"
                        >
                          ← Bài trước
                        </button>

                        <button
                          type="button"
                          onClick={() => handleMarkLessonComplete(les, activeLessonIndex)}
                          className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer active:scale-95 flex items-center gap-1.5 font-sans ${isCompleted
                              ? "bg-slate-100 border border-gray-200 text-slate-450 hover:bg-slate-200"
                              : "bg-[#00ADFC] hover:bg-[#0097dc] text-white"
                            }`}
                        >
                          <CheckCircle className="h-4 w-4" />
                          {activeLessonIndex === (activeStudyCourse.lessons?.length ?? 0) - 1 ? "Hoàn thành" : "Hoàn thành bài & Tiếp tục →"}
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* Section 3: Quiz test room */}
                {activeLessonIndex === (activeStudyCourse.lessons?.length ?? 0) && activeStudyCourse.quizzes && activeStudyCourse.quizzes.length > 0 && (() => {
                  const quizzes = activeStudyCourse.quizzes || [];
                  const isPassed = enrollments.find(e => e.courseId === activeStudyCourse.id)?.quizPassed;

                  return (
                    <div className="flex h-full w-full flex-col justify-between gap-6 text-left">
                      <div className="training-study-scroll min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
                        <div className="pb-4 border-b select-none">
                          <span className="text-[10px] font-medium text-emerald-600 uppercase tracking-widest font-mono flex items-center gap-1">
                            <HelpCircle className="w-3.5 h-3.5" />
                            Bài kiểm tra trắc nghiệm
                          </span>
                          <h3 className="mt-1 text-balance font-sans text-lg font-semibold leading-snug text-on-surface">Bài thi cuối khóa: {activeStudyCourse.title}</h3>
                          <p className="mt-1 text-pretty text-xs text-on-surface-variant">Cần đúng ít nhất {Math.ceil(quizzes.length * trainingPassingScorePercent(activeStudyCourse.passingScorePercent) / 100)}/{quizzes.length} câu để đạt {trainingPassingScorePercent(activeStudyCourse.passingScorePercent)}%.</p>
                        </div>

                        {quizSubmitted && <p role="status" className="rounded-lg border border-outline-variant bg-surface-container-low p-3 text-xs text-on-surface">
                          Kết quả: {enrollments.find(item => item.courseId === activeStudyCourse.id)?.quizCorrectCount ?? 0}/{quizzes.length} câu đúng ({enrollments.find(item => item.courseId === activeStudyCourse.id)?.quizScorePercent ?? 0}%). {isPassed ? "Đã đạt." : "Chưa đạt, bạn có thể làm lại."}
                        </p>}

                        {/* Quiz form listing */}
                        <div className="space-y-5">
                          {quizzes.map((q, idx) => {
                            const isError = quizSubmitted && quizErrors[idx];

                            return (
                              <div
                                key={idx}
                                className={`p-5 rounded-2xl border transition-all ${isError ? "bg-rose-50/50 border-rose-200 shadow-rose-50" : "bg-white border-gray-150 shadow-3xs"
                                  }`}
                              >
                                <h4 className="flex gap-2 text-balance text-xs font-medium leading-snug text-on-surface">
                                  <span className="font-mono text-[#007eb8] shrink-0">Q{idx + 1}:</span>
                                  {q.question}
                                </h4>

                                <div className="mt-4 space-y-2.5 text-xs">
                                  {q.options.map((opt, oIdx) => {
                                    const isSelected = quizAnswers[idx] === oIdx;

                                    return (
                                      <label
                                        key={oIdx}
                                        className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer select-none transition-all ${isSelected
                                            ? "bg-[#E8F7FF] border-[#9bdfff] ring-2 ring-[#00ADFC]/10 text-[#006b9d] font-medium"
                                            : "hover:bg-slate-50 border-gray-150 text-slate-650 font-medium"
                                          }`}
                                      >
                                        <input
                                          type="radio"
                                          name={`test_q_${idx}`}
                                          checked={isSelected}
                                          disabled={isQuizEvaluating || isPassed}
                                          onChange={() => {
                                            setQuizAnswers(prev => {
                                              const next = [...prev];
                                              next[idx] = oIdx;
                                              return next;
                                            });
                                            setQuizSubmitted(false);
                                            setQuizErrors([]);
                                          }}
                                          className="text-[#007eb8] focus:ring-[#00ADFC]/20 cursor-pointer w-4.5 h-4.5 shrink-0"
                                        />
                                        <span>{opt}</span>
                                      </label>
                                    );
                                  })}
                                </div>

                                {isError && (
                                  <div className="mt-3 text-[10px] text-rose-650 font-medium flex items-center gap-1 font-sans">
                                    <AlertCircle className="w-3.5 h-3.5" />
                                    Câu trả lời chưa chính xác. Đáp án đúng: {q.options[q.correctOptionIndex]}.
                                  </div>
                                )}
                                {quizSubmitted && q.explanation?.trim() && <p className="mt-2 rounded-lg bg-surface-container-low p-2 text-xs text-on-surface">Giải thích: {q.explanation}</p>}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center justify-between border-t border-outline-variant pt-4">
                        <button
                          type="button"
                          onClick={() => {
                            if (activeStudyCourse.lessons && activeStudyCourse.lessons.length > 0) {
                              setActiveLessonIndex(activeStudyCourse.lessons.length - 1);
                            }
                          }}
                          className="px-4 py-2 border border-gray-200 hover:bg-slate-100 text-slate-655 font-medium rounded-xl text-xs transition-colors cursor-pointer"
                        >
                          ← Quay lại bài giảng
                        </button>

                        {!isPassed ? (
                          <button
                            type="button"
                            onClick={handleSubmitQuiz}
                            disabled={isQuizEvaluating}
                            className="px-6 py-2.5 bg-[#00ADFC] hover:bg-[#0097dc] text-white font-semibold rounded-xl text-xs shadow-md transition-all cursor-pointer active:scale-95 flex items-center gap-1.5 font-sans"
                          >
                            {isQuizEvaluating ? (
                              <>
                                <RefreshCw className="animate-spin w-4 h-4" />
                                Đang đánh giá...
                              </>
                            ) : (
                              "Nộp bài thi & Đánh giá →"
                            )}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleFinishCourse}
                            className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-semibold rounded-xl text-xs shadow-md transition-all cursor-pointer font-sans"
                          >
                            Hoàn thành
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })()}

                </>}

              </div>
            </div>
          </div>
        </div>
      )}

      {/* Document preview popup */}
      {courseFormPreview && (() => {
        const token = getAccessToken() || localStorage.getItem("accessToken") || "";
        const previewSrc = `/api/v1/media/preview?url=${encodeURIComponent(courseFormPreview.url)}&token=${encodeURIComponent(token)}`;
        const downloadHref = `/api/v1/media/download?url=${encodeURIComponent(courseFormPreview.url)}&filename=${encodeURIComponent(courseFormPreview.fileName)}&token=${encodeURIComponent(token)}`;
        const nameExtension = courseFormPreview.fileName.match(/\.([a-z0-9]+)$/i)?.[1];
        const urlExtension = courseFormPreview.url.split("?")[0].match(/\.([a-z0-9]+)$/i)?.[1];
        const ext = (nameExtension || urlExtension || "").toLowerCase();
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-6"
            onClick={(event) => {
              if (event.target === event.currentTarget) closeFilePreview();
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="training-file-preview-title"
              className="flex h-[min(85dvh,760px)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest text-left shadow-xl"
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-outline-variant px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <Paperclip className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <h4 id="training-file-preview-title" className="min-w-0 truncate text-sm font-medium text-on-surface">
                    {courseFormPreview.fileName}
                  </h4>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <a
                    href={downloadHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-xs font-medium text-primary hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                    Tải về tài liệu
                  </a>
                  <button
                    ref={previewCloseButtonRef}
                    type="button"
                    onClick={closeFilePreview}
                    aria-label="Đóng xem tài liệu"
                    data-erp-modal-close
                    className="flex size-8 items-center justify-center rounded-full bg-rose-500 text-white transition-colors hover:bg-rose-600 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="flex min-h-0 flex-1 flex-col overflow-auto bg-surface p-3 sm:p-4">
                {ext === "pdf" ? (
                  <TrainingPdfPreview key={courseFormPreview.url} title={courseFormPreview.fileName} src={previewSrc} className="h-full min-h-[420px] w-full rounded-xl border border-outline-variant bg-surface-container-lowest" />
                ) : ext === "docx" && failedDocumentPreviewUrl !== courseFormPreview.url ? (
                  <DocxPreview key={courseFormPreview.url} downloadHref={previewSrc} fileName={courseFormPreview.fileName} onError={() => setFailedDocumentPreviewUrl(courseFormPreview.url)} className="h-full min-h-[420px] rounded-xl border border-outline-variant bg-surface-container-lowest" />
                ) : (ext === "xlsx" || ext === "xls" || ext === "csv") && failedDocumentPreviewUrl !== courseFormPreview.url ? (
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
                    <ExcelPreview key={courseFormPreview.url} downloadHref={previewSrc} fileName={courseFormPreview.fileName} onError={() => setFailedDocumentPreviewUrl(courseFormPreview.url)} />
                  </div>
                ) : (ext === "txt" || ext === "md") && failedDocumentPreviewUrl !== courseFormPreview.url ? (
                  <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
                    <TextPreview key={courseFormPreview.url} downloadHref={previewSrc} fileName={courseFormPreview.fileName} onError={() => setFailedDocumentPreviewUrl(courseFormPreview.url)} />
                  </div>
                ) : (
                  <div className="flex h-full min-h-[300px] flex-col items-center justify-center gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-6 text-center">
                    <FileText className="size-10 text-on-surface-variant opacity-40" aria-hidden="true" />
                    <p className="text-pretty text-xs text-on-surface-variant">Không thể xem trực tiếp tệp này. Bạn có thể tải về để mở.</p>
                    <a
                      href={downloadHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                      Tải về tài liệu
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Custom confirm dialog */}
      {confirmState && (
        <ConfirmDialog
          appearance="erp"
          isOpen={confirmState.isOpen}
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          showCancel={false}
          onClose={() => setConfirmState(null)}
          onConfirm={confirmState.onConfirm}
        />
      )}
    </>
  );
}
