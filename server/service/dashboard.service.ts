import mongoose from "mongoose";
import { hasAdvancedFeatures } from "./erp-features";
import { ProjectModel } from "../model/project.model";
import { KanbanTaskModel } from "../model/kanban-task.model";
import { TimekeepingLogModel } from "../model/timekeeping.model";
import { UserModel } from "../model/user.model";
import { ChatRoomModel } from "../model/chat-room.model";
import { ChatMessageModel } from "../model/chat-message.model";
import { ResourceItemModel } from "../model/resource-item.model";
import { TrainingCourseModel } from "../model/training-course.model";
import { TrainingEnrollmentModel } from "../model/training-enrollment.model";
import { Student } from "../modules/student-management/models/student.model";
import { Payment } from "../modules/student-management/models/payment.model";
import { Course } from "../modules/student-management/models/course.model";
import { Batch } from "../modules/student-management/models/batch.model";
import { getAllowedOwnerIds } from "../modules/student-management/utils/auth.util";
import { resolveDashboardModuleAccess } from "./dashboard-module-access";
import { ProductModel } from "../model/product.model";
import { HRLeaveApplicationModel } from "../model/hr-leave-application.model";
import { analyticsService } from "./analytics.service";
import { HRContractExtensionModel, HRContractModel } from "../model/hr-contract.model";
import { summarizeEmployeeContracts } from "./hr-contract-overview";

export interface DashboardUser {
  id: string;
  role: string;
  companyCode?: string;
  branchId?: string;
  enabledModules?: string[];
  /** Tập hợp mã quyền hiệu lực của user, dùng để lọc dữ liệu theo RolePermission. */
  permissions?: Set<string>;
}

export interface DashboardRange {
  start: Date;
  end: Date;
  filter: string;
}

/**
 * Xây query cách ly theo doanh nghiệp — cùng quy ước với crud.service.ts:
 * superadmin thuộc công ty SYSTEM (hoặc không có companyCode) xem toàn hệ thống,
 * còn lại chỉ xem dữ liệu của doanh nghiệp mình.
 */
function buildCompanyQuery(user: DashboardUser): Record<string, any> {
  if (user.role !== "superadmin" || (user.companyCode && user.companyCode !== "SYSTEM")) {
    return { companyCode: user.companyCode, ...(user.branchId ? { branchId: user.branchId } : {}) };
  }
  return {};
}

// Chuỗi ngày local YYYY-MM-DD (cùng cách tính với timekeeping.controller.ts)
function getLocalDateString(): string {
  const localOffset = new Date().getTimezoneOffset() * 60000;
  return new Date(Date.now() - localOffset).toISOString().slice(0, 10);
}

// Chuỗi datetime-local YYYY-MM-DDTHH:mm hiện tại, dùng so sánh lexicographic với KanbanTask.dueDate
function getLocalDateTimeString(): string {
  const localOffset = new Date().getTimezoneOffset() * 60000;
  return new Date(Date.now() - localOffset).toISOString().slice(0, 16);
}

function parseFeeString(fee: unknown): number {
  return parseInt(String(fee || "").replace(/\D/g, ""), 10) || 0;
}

/** Công việc được tạo trong khoảng ngày đã chọn, nhóm theo trạng thái hiện tại. */
export async function getProjectStats(companyQ: Record<string, any>, range: DashboardRange) {
  const periodQ = { ...companyQ, createdAt: { $gte: range.start, $lte: range.end } };
  const [activeProjects, byStatus, overdueTasks] = await Promise.all([
    ProjectModel.countDocuments(periodQ),
    KanbanTaskModel.aggregate([
      { $match: periodQ },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    // dueDate là chuỗi "YYYY-MM-DDTHH:mm" — $gt: "" loại giá trị rỗng,
    // "Chưa cập nhật" bắt đầu bằng chữ nên sắp sau chữ số và bị $lt loại luôn
    KanbanTaskModel.countDocuments({
      ...periodQ,
      status: { $nin: ["Done", "done"] },
      dueDate: { $gt: "", $lt: getLocalDateTimeString() },
    }),
  ]);

  const statusCount = (names: string[]) =>
    byStatus
      .filter((s: { _id: string; count: number }) => names.includes(s._id))
      .reduce((acc: number, s: { count: number }) => acc + s.count, 0);

  const todo = statusCount(["Not Started", "todo"]);
  const doing = statusCount(["In Progress", "doing"]);
  const done = statusCount(["Done", "done"]);
  const total = byStatus.reduce((acc: number, s: { count: number }) => acc + s.count, 0);

  return { activeProjects, tasks: { todo, doing, done, total }, overdueTasks };
}

/** Quản lý Học viên — scope theo ownerId của module học viên */
async function getStudentStats(user: DashboardUser, range: DashboardRange) {
  const owner = await getAllowedOwnerIds({
    uid: user.id,
    role: user.role,
    centerId: user.companyCode || "SYSTEM",
    companyCode: user.companyCode,
  });
  const ownerQ =
    owner === "ALL" ? {} : { ownerId: { $in: Array.isArray(owner) ? owner : [owner] } };
  const branchQ = user.branchId ? { branchId: user.branchId } : {};
  const studentQ = { ...ownerQ, ...branchQ };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const endOfToday = new Date(today);
  endOfToday.setHours(23, 59, 59, 999);
  
  const twoWeeksFromNow = new Date(today);
  twoWeeksFromNow.setDate(today.getDate() + 14);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

  const [totalStudents, newStudents, tuitionAgg, debtRows, activeCourses, activeBatches, openingTodayCount, endingSoonCount, missingInstructorCount, tuitionTodayAgg, dueTodayAgg, unpaidStudentCount, activeBatchRows] =
    await Promise.all([
      Student.countDocuments(studentQ),
      Student.countDocuments({ ...studentQ, createdAt: { $gte: range.start, $lte: range.end } }),
      Payment.aggregate([
        { $match: { ...studentQ, paidOn: { $gte: monthStart, $lte: endOfToday } } },
        { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
      ]),
      // fee là chuỗi định dạng tiền tệ nên phải parse tại Node thay vì aggregate
      Student.find(studentQ).select("fee paidAmount").lean(),
      Course.countDocuments({ ...ownerQ, ...branchQ, status: "Hoạt động" }),
      Batch.countDocuments({ ...ownerQ, ...branchQ, status: "Đang học" }),
      Batch.countDocuments({ ...ownerQ, ...branchQ, startDate: getLocalDateString() }),
      Batch.countDocuments({ ...ownerQ, ...branchQ, status: "Đang học", endDate: { $lte: twoWeeksFromNow.toISOString().slice(0, 10) } }),
      Batch.countDocuments({ ...ownerQ, ...branchQ, status: "Đang học", $or: [{ instructorId: null }, { instructorId: "" }, { instructorId: { $exists: false } }] }),
      Payment.aggregate([
        { $match: { ...studentQ, paidOn: { $gte: today, $lte: endOfToday } } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      Student.aggregate([
        { $match: studentQ },
        { $unwind: "$installmentStatus" },
        { $match: { "installmentStatus.status": { $ne: "Đã thu" }, "installmentStatus.amountDue": { $gt: 0 }, "installmentStatus.dueAt": { $gte: today, $lte: endOfToday } } },
        { $group: { _id: null, total: { $sum: "$installmentStatus.amountDue" } } },
      ]),
      Student.countDocuments({ ...studentQ, installmentStatus: { $elemMatch: { status: { $ne: "Đã thu" }, amountDue: { $gt: 0 } } } }),
      Batch.find({ ...ownerQ, ...branchQ, status: "Đang học" }).select("instructorId attendanceSessions").lean(),
    ]);

  const instructorIds = [...new Set(activeBatchRows.map((batch: any) => String(batch.instructorId || "")).filter(Boolean))];
  const onLeaveToday = instructorIds.length
    ? await HRLeaveApplicationModel.countDocuments({
        ...buildCompanyQuery(user),
        status: "approved",
        employeeId: { $in: instructorIds },
        startDate: { $lte: endOfToday },
        endDate: { $gte: today },
      })
    : 0;
  const absentCounts = new Map<string, number>();
  for (const batch of activeBatchRows as any[]) {
    for (const session of batch.attendanceSessions || []) {
      for (const record of session.records || []) {
        if (record.status === "absent") absentCounts.set(String(record.studentId), (absentCounts.get(String(record.studentId)) || 0) + 1);
      }
    }
  }

  const outstandingDebt = debtRows.reduce((acc, s: any) => {
    const totalFee = parseFeeString(s.fee);
    return acc + Math.max(0, totalFee - (s.paidAmount || 0));
  }, 0);

  const students = {
    totalStudents,
    newStudents,
    tuitionRevenue: tuitionAgg[0]?.total || 0,
    revenueToday: tuitionTodayAgg?.[0]?.total || 0,
    paymentCount: tuitionAgg[0]?.count || 0,
    outstandingDebt,
    activeCourses,
    activeBatches,
    expiringStudentCount: 0, // Fallback as it requires deep batch enrollment aggregation
    unpaidStudentCount,
  };
  
  const batches = {
    activeCount: activeBatches,
    openingTodayCount,
    missingInstructorCount,
    endingSoonCount,
    frequentAbsentStudents: [...absentCounts.values()].filter((count) => count >= 3).length,
  };

  return {
    students,
    batches,
    instructors: { onLeaveToday },
    receivables: {
      overdueAmount: 0,
      dueTodayAmount: dueTodayAgg[0]?.total || 0,
      collectedTodayAmount: tuitionTodayAgg?.[0]?.total || 0,
    },
  };
}

/** Chấm công toàn doanh nghiệp trong ngày hôm nay */
export async function getTimekeepingStats(user: DashboardUser, range?: DashboardRange) {
  const todayStr = getLocalDateString();
  const tkQ = buildCompanyQuery(user);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const endOfToday = new Date(today);
  endOfToday.setHours(23, 59, 59, 999);

  const [checkedInToday, lateToday, totalEmployees, employeesExistingAtRangeEnd, onApprovedLeaveToday] = await Promise.all([
    TimekeepingLogModel.countDocuments({ ...tkQ, date: todayStr, checkIn: { $ne: null } }),
    TimekeepingLogModel.countDocuments({ ...tkQ, date: todayStr, status: { $in: ["Late", "Late-Left-Early"] } }),
    UserModel.countDocuments({ ...tkQ, role: { $ne: "superadmin" } }),
    range ? UserModel.countDocuments({ ...tkQ, role: { $ne: "superadmin" }, createdAt: { $lte: range.end } }) : Promise.resolve(null),
    HRLeaveApplicationModel.countDocuments({
      ...tkQ,
      status: "approved",
      requestKind: "leave",
      startDate: { $lte: endOfToday },
      endDate: { $gte: today },
    }),
  ]);

  const absentWithoutLeave = Math.max(0, totalEmployees - checkedInToday - onApprovedLeaveToday);

  return { checkedInToday, lateToday, totalEmployees, employeesExistingAtRangeEnd, onApprovedLeaveToday, absentWithoutLeave, date: todayStr };
}

export async function getPersonnelNow(user: DashboardUser, range: DashboardRange, includeWork: boolean) {
  const companyQ = buildCompanyQuery(user);
  const canApproveLeave = user.role === "superadmin" || Boolean(user.permissions?.has("*") || user.permissions?.has("timekeeping:manage"));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiringBy = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 30, 23, 59, 59, 999);
  const contractQ = { ...companyQ, status: "active" as const, startDate: { $lte: new Date() }, endDate: { $gte: today, $lte: expiringBy } };
  const taskQ = { ...companyQ, status: { $nin: ["Done", "done", "Archived"] as const } };
  const inProgressTaskQ = { ...companyQ, status: { $in: ["In Progress", "doing"] as const } };
  const activeContractQ = { ...companyQ, status: "active" as const, startDate: { $lte: new Date() }, endDate: { $gte: today } };
  const rosterQ = { ...companyQ, role: { $ne: "superadmin" }, isActive: { $ne: false } };
  const headcountQ = { ...companyQ, role: { $ne: "superadmin" }, createdAt: { $lte: range.end } };
  const [expiringContractCount, contracts, roster, departmentCounts, activeContractEmployeeIds, renewedEmployeeIds, pendingTaskCount, tasks, inProgressTaskCount, inProgressTasks, pendingApprovalCount, pendingApprovals] = await Promise.all([
    HRContractModel.countDocuments(contractQ),
    HRContractModel.find(contractQ).select("_id employeeName endDate").sort({ endDate: 1 }).limit(5).lean(),
    UserModel.find(rosterQ).select("_id displayName email").sort({ displayName: 1 }).lean(),
    UserModel.aggregate([{ $match: headcountQ }, { $group: { _id: "$department", value: { $sum: 1 } } }]),
    HRContractModel.distinct("employeeId", activeContractQ),
    HRContractExtensionModel.distinct("employeeId", { ...companyQ, extensionDate: { $gte: range.start, $lte: range.end } }),
    includeWork ? KanbanTaskModel.countDocuments(taskQ) : 0,
    includeWork ? KanbanTaskModel.find(taskQ).select("_id title assignee dueDate status").sort({ dueDate: 1 }).limit(5).lean() : [],
    includeWork ? KanbanTaskModel.countDocuments(inProgressTaskQ) : 0,
    includeWork ? KanbanTaskModel.find(inProgressTaskQ).select("_id title assignee dueDate status").sort({ dueDate: 1 }).limit(5).lean() : [],
    canApproveLeave ? HRLeaveApplicationModel.countDocuments({ ...companyQ, status: "pending" }) : Promise.resolve(0),
    canApproveLeave ? HRLeaveApplicationModel.find({ ...companyQ, status: "pending" }).select("_id employeeName type createdAt").sort({ createdAt: 1 }).limit(3).lean() : Promise.resolve([]),
  ]);
  const headcountsByName = new Map<string, { name: string; value: number }>();
  for (const row of departmentCounts as Array<{ _id: string | null; value: number }>) {
    const name = row._id?.trim() || "Chưa phân phòng ban";
    const key = name.toLocaleLowerCase("vi");
    const previous = headcountsByName.get(key);
    headcountsByName.set(key, { name: previous?.name || name, value: (previous?.value || 0) + row.value });
  }
  return {
    expiringContractCount,
    expiringContracts: contracts.map((contract) => ({ id: String(contract._id), employeeName: contract.employeeName, endDate: contract.endDate })),
    departmentHeadcounts: [...headcountsByName.values()],
    ...summarizeEmployeeContracts(roster, activeContractEmployeeIds, renewedEmployeeIds),
    pendingTaskCount,
    pendingTasks: tasks.map((task) => ({ id: String(task._id), title: task.title, assignee: task.assignee, dueDate: task.dueDate, status: task.status })),
    inProgressTaskCount,
    inProgressTasks: inProgressTasks.map((task) => ({ id: String(task._id), title: task.title, assignee: task.assignee, dueDate: task.dueDate })),
    pendingApprovalCount,
    pendingApprovals: pendingApprovals.map((application) => ({ id: String(application._id), employeeName: application.employeeName, type: application.type })),
  };
}

/** Chat nội bộ — luôn scope theo chính người gọi, không theo toàn công ty */
async function getChatStats(user: DashboardUser) {
  const userObjectId = new mongoose.Types.ObjectId(user.id);
  const rooms = await ChatRoomModel.find({
    ...(user.companyCode ? { companyCode: user.companyCode } : {}),
    "members.userId": userObjectId,
  })
    .select("_id")
    .lean();

  const unreadMessages = rooms.length
    ? await ChatMessageModel.countDocuments({
        roomId: { $in: rooms.map((r) => r._id) },
        senderId: { $ne: userObjectId },
        readBy: { $ne: userObjectId },
        isDeleted: false,
      })
    : 0;

  return { unreadMessages, roomCount: rooms.length };
}

/** Tài nguyên — số file và dung lượng, upload mới theo bộ lọc thời gian */
async function getResourceStats(companyQ: Record<string, any>, range: DashboardRange) {
  const [fileCount, recentUploads, sizeAgg] = await Promise.all([
    ResourceItemModel.countDocuments({ ...companyQ, type: "file" }),
    ResourceItemModel.countDocuments({
      ...companyQ,
      type: "file",
      createdAt: { $gte: range.start, $lte: range.end },
    }),
    ResourceItemModel.aggregate([
      { $match: { ...companyQ, type: "file" } },
      { $group: { _id: null, totalSize: { $sum: "$size" } } },
    ]),
  ]);

  return { fileCount, recentUploads, totalSize: sizeAgg[0]?.totalSize || 0 };
}

/** Đào tạo nội bộ — khóa học và ghi danh */
async function getTrainingStats(companyQ: Record<string, any>, range: DashboardRange) {
  const periodQ = { ...companyQ, createdAt: { $gte: range.start, $lte: range.end } };
  const [totalCourses, enrollAgg, ongoingCourseIds] = await Promise.all([
    TrainingCourseModel.countDocuments(periodQ),
    TrainingEnrollmentModel.aggregate([
      { $match: periodQ },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    TrainingEnrollmentModel.distinct("courseId", { ...periodQ, status: "in_progress" }),
  ]);

  const enrollCount = (status: string) =>
    enrollAgg.find((e: { _id: string }) => e._id === status)?.count || 0;
  const notStarted = enrollCount("not_started");
  const inProgress = enrollCount("in_progress");
  const completed = enrollCount("completed");

  return {
    totalCourses,
    ongoingCourses: ongoingCourseIds.length,
    enrollments: { notStarted, inProgress, completed, total: notStarted + inProgress + completed },
  };
}

const isManagerOrAbove = (role: string) => role === "admin" || role === "manager" || role === "superadmin";

/**
 * Việc cần xử lý hôm nay — tổng hợp gọn để hiển thị ở đầu trang Tổng quan.
 * Lưu ý giới hạn đã biết: `pendingApprovals` cho role "manager" hiện lấy
 * toàn bộ đơn pending trong công ty (chưa lọc theo cây tổ chức phía server
 * vì util scope theo parentId hiện chỉ tồn tại ở frontend
 * `getDescendantEmployees` trong DashboardTab.tsx). Sẽ thu hẹp lại khi có
 * util backend tương đương.
 */
async function getActionItems(user: DashboardUser) {
  const companyQ = buildCompanyQuery(user);
  const access = resolveDashboardModuleAccess(user);
  const manages = isManagerOrAbove(user.role);

  const [overdueTasksRaw, pendingApprovalsRaw, lowStockRaw] = await Promise.all([
    access.hr && await hasAdvancedFeatures(user.companyCode)
      ? KanbanTaskModel.find({
          ...companyQ,
          assigneeUid: user.id,
          status: { $nin: ["Done", "done"] },
          dueDate: { $gt: "", $lt: getLocalDateTimeString() },
        })
          .select("_id title dueDate")
          .sort({ dueDate: 1 })
          .limit(5)
          .lean()
      : Promise.resolve([]),
    access.hr && manages
      ? HRLeaveApplicationModel.find({ ...companyQ, status: "pending" })
          .select("_id employeeName createdAt")
          .sort({ createdAt: 1 })
          .limit(5)
          .lean()
      : Promise.resolve([]),
    manages && access.inventory
      ? ProductModel.find({ ...companyQ, $expr: { $lte: ["$stock", "$minStockAlert"] } })
          .select("_id name sku stock minStockAlert")
          .limit(5)
          .lean()
      : Promise.resolve([]),
  ]);

  return {
    overdueTasks: overdueTasksRaw.map((t: any) => ({ id: String(t._id), title: t.title, dueDate: t.dueDate })),
    pendingApprovals: pendingApprovalsRaw.map((a: any) => ({
      id: String(a._id),
      type: "leave" as const,
      employeeName: a.employeeName,
      since: a.createdAt,
    })),
    lowStockAlerts: lowStockRaw.map((p: any) => ({ id: String(p._id), name: p.name, sku: p.sku, stock: p.stock, minStockAlert: p.minStockAlert })),
  };
}

export const dashboardService = {
  getActionItems,
  /**
   * Tổng hợp số liệu tất cả module cho trang tổng quan trong một lần gọi.
   */
  async getSummary(user: DashboardUser, range: DashboardRange) {
    const companyQ = buildCompanyQuery(user);
    const access = resolveDashboardModuleAccess(user);

    const includeWork = access.hr && await hasAdvancedFeatures(user.companyCode);
    const [projects, students, timekeeping, chat, resources, training, personnelNow] = await Promise.all([
      includeWork
        ? getProjectStats(companyQ, range)
        : Promise.resolve({ activeProjects: 0, tasks: { todo: 0, doing: 0, done: 0, total: 0 }, overdueTasks: 0 }),
      access.student
        ? getStudentStats(user, range)
        : Promise.resolve({ students: { totalStudents: 0, newStudents: 0, tuitionRevenue: 0, paymentCount: 0, outstandingDebt: 0, activeCourses: 0, activeBatches: 0, unpaidStudentCount: 0 }, batches: { activeCount: 0, openingTodayCount: 0, missingInstructorCount: 0, endingSoonCount: 0, frequentAbsentStudents: 0 }, instructors: { onLeaveToday: 0 }, receivables: { overdueAmount: 0, dueTodayAmount: 0, collectedTodayAmount: 0 } }),
      access.timekeeping
        ? getTimekeepingStats(user, range)
        : Promise.resolve({ checkedInToday: 0, lateToday: 0, totalEmployees: 0, employeesExistingAtRangeEnd: null, onApprovedLeaveToday: 0, absentWithoutLeave: 0, date: getLocalDateString() }),
      access.chat ? getChatStats(user) : Promise.resolve({ unreadMessages: 0, roomCount: 0 }),
      access.resource ? getResourceStats(companyQ, range) : Promise.resolve({ fileCount: 0, recentUploads: 0, totalSize: 0 }),
      access.hr
        ? getTrainingStats(companyQ, range)
        : Promise.resolve({ totalCourses: 0, ongoingCourses: 0, enrollments: { notStarted: 0, inProgress: 0, completed: 0, total: 0 } }),
      access.hr ? getPersonnelNow(user, range, includeWork) : Promise.resolve({ expiringContractCount: 0, expiringContracts: [], departmentHeadcounts: [], activeContractEmployeeCount: 0, withoutContractCount: 0, withoutContractEmployees: [], renewedEmployeeCount: 0, pendingTaskCount: 0, pendingTasks: [], inProgressTaskCount: 0, inProgressTasks: [], pendingApprovalCount: 0, pendingApprovals: [] }),
    ]);

    let receivables = students.receivables;
    if (access.student) {
      try {
        const receivablesData = await analyticsService.getReceivables(
          { companyCode: user.companyCode, branchId: user.branchId },
          new Date()
        );
        receivables = {
          overdueAmount: receivablesData.aging.reduce((acc, row) => (["notScheduled", "notDue"].includes(row.bucket) ? acc : acc + row.amount), 0),
          dueTodayAmount: students.receivables.dueTodayAmount,
          collectedTodayAmount: students.receivables.collectedTodayAmount,
        };
        students.students.unpaidStudentCount = receivablesData.count;
      } catch (e) {
        console.error("Error fetching receivables for summary", e);
      }
    }

    const instructors = students.instructors;

    return {
      range: { start: range.start, end: range.end, filter: range.filter },
      projects,
      students: students.students,
      batches: students.batches,
      timekeeping,
      chat,
      resources,
      training,
      personnelNow,
      receivables,
      instructors,
    };
  },
};
