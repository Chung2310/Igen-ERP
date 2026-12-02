import { useEffect, useRef, useState } from "react";
import type { EmployeeNode, TrainingCourse, TrainingEnrollment } from "../../types";
import { getAccessToken } from "../../services/authService";

type Props = {
  course: TrainingCourse;
  companyCode: string;
  employees: EmployeeNode[];
  onClose: () => void;
};

const PAGE_SIZE = 100;

export function TrainingCourseMonitorPanel({ course, companyCode, employees, onClose }: Props) {
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const [enrollments, setEnrollments] = useState<TrainingEnrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => { backButtonRef.current?.focus(); }, []);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const all: TrainingEnrollment[] = [];
        for (let page = 1; ; page += 1) {
          const params = new URLSearchParams({ companyCode, courseId: course.id, page: String(page), limit: String(PAGE_SIZE) });
          const response = await fetch(`/api/v1/crud/training-enrollments?${params}`, {
            headers: { Authorization: `Bearer ${getAccessToken()}` },
            signal: controller.signal,
          });
          if (!response.ok) throw new Error("Không thể tải tiến độ học của khóa học.");
          const result = await response.json();
          const pageRows = Array.isArray(result.data) ? result.data as TrainingEnrollment[] : [];
          all.push(...pageRows);
          if (pageRows.length < PAGE_SIZE || all.length >= Number(result.total)) break;
        }
        if (!controller.signal.aborted) setEnrollments(all);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Không thể tải tiến độ học của khóa học.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [companyCode, course.id]);

  const employeesById = new Map(employees.map(employee => [employee.id, employee]));
  const rows = [...enrollments].sort((first, second) =>
    (employeesById.get(first.uid)?.name || first.userName || "").localeCompare(employeesById.get(second.uid)?.name || second.userName || "", "vi"),
  );

  return (
    <section
      aria-labelledby="training-monitor-title"
      className="flex min-h-full w-full flex-col text-on-surface"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-outline-variant pb-4">
          <div className="min-w-0">
            <h2 id="training-monitor-title" className="text-balance text-lg font-semibold">Giám sát tiến độ học nhân viên</h2>
            <p className="truncate text-sm text-on-surface-variant" title={course.title}>{course.title}</p>
          </div>
          <button ref={backButtonRef} type="button" onClick={onClose} className="shrink-0 rounded-lg border border-outline-variant px-3 py-2 text-xs font-medium text-primary hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary">Trở về bài học</button>
        </header>
        <div className="min-h-0 overflow-auto pt-4">
          {loading ? <p role="status" className="text-sm text-on-surface-variant">Đang tải tiến độ học...</p>
            : error ? <p role="alert" className="text-sm text-error">{error}</p>
              : rows.length === 0 ? <p role="status" className="text-sm text-on-surface-variant">Chưa có nhân viên được gán khóa học này.</p>
                : <table className="w-full min-w-160 border-collapse text-left text-sm">
                  <thead className="bg-surface-container-low text-on-surface-variant"><tr><th scope="col" className="p-3 font-medium">Nhân viên</th><th scope="col" className="p-3 font-medium">Phòng ban</th><th scope="col" className="p-3 font-medium">Tiến độ</th><th scope="col" className="p-3 font-medium">Trạng thái</th></tr></thead>
                  <tbody className="divide-y divide-outline-variant">{rows.map(enrollment => {
                    const employee = employeesById.get(enrollment.uid);
                    const progress = Math.max(0, Math.min(100, Number(enrollment.progress) || 0));
                    const status = enrollment.status === "completed" ? "Hoàn thành" : enrollment.status === "in_progress" ? "Đang học" : "Chưa bắt đầu";
                    return <tr key={enrollment.id || enrollment.uid}><th scope="row" className="p-3 font-medium text-on-surface">{employee?.name || enrollment.userName || "Nhân viên"}</th><td className="p-3 text-on-surface-variant">{employee?.department || "—"}</td><td className="p-3 tabular-nums"><div className="flex items-center gap-2"><div role="progressbar" aria-label={`Tiến độ của ${employee?.name || enrollment.userName || "nhân viên"}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} className="h-1.5 w-20 overflow-hidden rounded-full bg-primary-container"><div className="h-full bg-primary" style={{ width: `${progress}%` }} /></div><span>{progress}%</span></div></td><td className="p-3 text-on-surface-variant">{status}</td></tr>;
                  })}</tbody>
                </table>}
        </div>
      </div>
    </section>
  );
}
