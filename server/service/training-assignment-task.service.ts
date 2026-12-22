import { hasAdvancedFeatures } from "./erp-features";
import { KanbanTaskModel } from "../model/kanban-task.model";
import { TrainingCourseModel } from "../model/training-course.model";
import { UserModel } from "../model/user.model";
import { emitToCompany } from "../socket";

type EnrollmentForTask = {
  _id?: unknown;
  id?: unknown;
  courseId: string;
  uid: string;
  companyCode: string;
  progress?: number;
  status?: string;
  completedAt?: Date | string;
};

export function trainingAssignmentTaskFields(enrollment: EnrollmentForTask, course: { title: string; description?: string; creatorUid?: string }, user: { displayName?: string; email?: string; photoURL?: string; branchId?: string }) {
  const progress = Math.max(0, Math.min(100, Number(enrollment.progress) || 0));
  const completed = enrollment.status === "completed";
  return {
    title: `Hoàn thành khóa đào tạo: ${course.title}`,
    description: course.description || `Học và hoàn thành khóa đào tạo “${course.title}” trong mục Đào tạo.`,
    assigneeUid: enrollment.uid,
    assignee: user.displayName || user.email || "Nhân viên",
    assigneeAvatar: user.photoURL || "",
    branchId: user.branchId || "",
    category: "Đào tạo",
    status: completed ? "Done" : progress > 0 ? "In Progress" : "Not Started",
    progress,
    completedAt: completed ? enrollment.completedAt || new Date().toISOString() : undefined,
    trainingCourseId: enrollment.courseId,
  };
}

export async function syncTrainingAssignmentTask(enrollment: EnrollmentForTask) {
  const enrollmentId = String(enrollment._id || enrollment.id || "");
  if (!enrollmentId || !enrollment.companyCode || !enrollment.uid || !enrollment.courseId) return;
  if (!await hasAdvancedFeatures(enrollment.companyCode)) return;
  const [course, user] = await Promise.all([
    TrainingCourseModel.findOne({ _id: enrollment.courseId, companyCode: enrollment.companyCode }).select("title description creatorUid").lean(),
    UserModel.findOne({ _id: enrollment.uid, companyCode: enrollment.companyCode }).select("displayName email photoURL branchId").lean(),
  ]);
  if (!course || !user) return;
  const fields = trainingAssignmentTaskFields(enrollment, course, user);
  const task = await KanbanTaskModel.findOneAndUpdate(
    { companyCode: enrollment.companyCode, trainingEnrollmentId: enrollmentId },
    {
      $set: fields,
      $setOnInsert: {
        companyCode: enrollment.companyCode,
        trainingEnrollmentId: enrollmentId,
        creatorUid: course.creatorUid || enrollment.uid,
        dueDate: "Chưa cập nhật",
        priority: "Medium",
        createdAt: new Date(),
        history: [{ time: new Date().toISOString(), user: "Hệ thống", action: "Giao khóa đào tạo" }],
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  if (task) emitToCompany(enrollment.companyCode, "kanban:task-updated", { id: String(task._id) });
}

export async function removeTrainingAssignmentTask(companyCode: string, enrollmentId: string) {
  const task = await KanbanTaskModel.findOneAndDelete({ companyCode, trainingEnrollmentId: enrollmentId });
  if (task) emitToCompany(companyCode, "kanban:task-deleted", { id: String(task._id) });
}
