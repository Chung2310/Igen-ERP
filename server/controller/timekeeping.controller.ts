import { Response } from "express";
import { AuthenticatedRequest } from "../middleware/auth";
import { hasAdvancedErpConfig } from "../service/erp-features";
import { CompanyModel } from "../model/company.model";
import { TimekeepingLogModel } from "../model/timekeeping.model";
import { HRLeaveApplicationModel } from "../model/hr-leave-application.model";
import { UserModel } from "../model/user.model";
import { getDayContext, listWorkingDates, toVietnamDate } from "../service/company-work-calendar.service";
import { resolveShift, shiftWindow, vietnamWorkDate } from "../service/work-shift.service";
import { attendanceResourceService } from "../service/attendance-resource.service";
import { BranchModel } from "../model/branch.model";
import { AttendanceAttemptModel } from "../model/attendance-attempt.model";
import { BranchAttendanceGateError, validateBranchAttendance } from "../service/branch-attendance-gate.service";
import { getRequestPublicIp } from "../utils/request-ip";
import { isAttendanceLogActiveOnDate } from "../service/active-attendance-log.service";
import { buildBranchRosterFilter } from "../utils/branch-roster-filter";
import { buildAttendanceReportRows } from "../utils/attendance-report";
import { buildApprovedLeaveAttendanceLogs, buildMonthlyAttendanceReport } from "../utils/monthly-attendance-report";
import { AttendancePeriodResultModel } from "../model/attendance-period-result.model";
import { TimekeepingAdjustmentAuditModel } from "../model/timekeeping-adjustment-audit.model";
import type { ClientSession } from "mongoose";
import { runAttendancePeriodMutation } from "../service/attendance-period-mutation.service";

const attendanceAction = (req: AuthenticatedRequest) => req.path.includes("check-out") ? "check-out" as const : "check-in" as const;
const withSession = (query: any, session?: ClientSession) => session ? query.session(session) : query;
async function enforceBranchAttendance(req: AuthenticatedRequest, latitude: number, longitude: number) {
  if ((req as any).attendanceBranchGate) return (req as any).attendanceBranchGate;
  const base = { uid: req.user!.id, companyCode: req.user?.companyCode || "SYSTEM", branchId: req.user?.branchId,
    action: attendanceAction(req), latitude, longitude, ipAddress: getRequestPublicIp(req), attemptedAt: new Date() };
  if (!req.user?.branchId) {
    await AttendanceAttemptModel.create({ ...base, outcome: "rejected", reasonCode: "branch_missing" });
    throw new BranchAttendanceGateError("branch_attendance_not_configured");
  }
  const branch = await BranchModel.findOne({ _id: req.user.branchId, companyCode: base.companyCode, isActive: true }).lean();
  try {
    const result = validateBranchAttendance({ branch, latitude, longitude, requestIp: base.ipAddress });
    return { ...base, ...result };
  } catch (error) {
    const gateError = error as BranchAttendanceGateError;
    await AttendanceAttemptModel.create({ ...base, distance: gateError.distance, outcome: "rejected", reasonCode: gateError.reasonCode });
    throw error;
  }
}

const gateMessage = (reasonCode: string) => reasonCode === "outside_radius" ? "Bạn đang ở ngoài khu vực chấm công của chi nhánh."
  : reasonCode === "network_not_allowed" ? "Bạn phải kết nối đúng mạng Wi-Fi của chi nhánh để chấm công."
  : "Chi nhánh chưa cấu hình đầy đủ vị trí và mạng chấm công. Vui lòng liên hệ quản trị viên.";

async function indexAttendanceEvidence(req: AuthenticatedRequest, log: any, action: "check-in" | "check-out") {
  const evidence = (req as any).attendanceEvidence;
  if (!evidence) return;
  await attendanceResourceService.indexAcceptedEvidence({
    companyCode: req.user?.companyCode || "SYSTEM",
    branchId: req.user?.branchId,
    userId: req.user?.id || "",
    userLabel: req.user?.email || req.user?.id || "Nhân viên",
    recordId: String(log._id),
    action,
    mimeType: (req as any).file?.mimetype || "image/jpeg",
    evidence,
  });
}

async function recordAttendanceAttempt(attempt: Record<string, unknown>) {
  try {
    await AttendanceAttemptModel.create(attempt);
    return true;
  } catch (error) {
    console.error("[timekeepingController] Unable to save attendance attempt:", error);
    return false;
  }
}

async function finalizeAcceptedAttendance(
  req: AuthenticatedRequest,
  gate: Awaited<ReturnType<typeof enforceBranchAttendance>>,
  log: any,
  action: "check-in" | "check-out",
) {
  let complete = true;
  try {
    await indexAttendanceEvidence(req, log, action);
  } catch (error) {
    complete = false;
    console.error(`[timekeepingController.${action}] Unable to index attendance evidence:`, error);
  }
  const recorded = await recordAttendanceAttempt({
    ...gate,
    outcome: "accepted",
    reasonCode: "verified",
    evidence: (req as any).attendanceEvidence,
    evidenceDeleteAfter: (req as any).attendanceEvidenceDeleteAfter,
  });
  return complete && recorded;
}

// Haversine formula to compute distance in meters
function calculateHaversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) *
    Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

// Helper to calculate attendance status based on check-in/out times and limits
function calculateAttendanceStatus(
  checkInTime: Date,
  checkOutTime: Date | null,
  config: {
    checkInLimit?: string;
    checkOutLimit?: string;
    lunchBreakStart?: string;
    lunchBreakEnd?: string;
  }
): string {
  const parseTimeToMinutes = (timeStr?: string, defaultVal: number = 0): number => {
    if (!timeStr) return defaultVal;
    const [h, m] = timeStr.split(":").map(Number);
    return h * 60 + m;
  };

  const T_in_limit = parseTimeToMinutes(config.checkInLimit, 8 * 60 + 30); // default 08:30
  const T_out_limit = parseTimeToMinutes(config.checkOutLimit, 17 * 60 + 30); // default 17:30
  const T_lunch_start = parseTimeToMinutes(config.lunchBreakStart, 12 * 60); // default 12:00
  const T_lunch_end = parseTimeToMinutes(config.lunchBreakEnd, 13 * 60); // default 13:00

  const getLocalMinutes = (date: Date): number => {
    const localTime = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localTime.getUTCHours() * 60 + localTime.getUTCMinutes();
  };

  const m_in = getLocalMinutes(checkInTime);

  if (!checkOutTime) {
    if (m_in >= T_lunch_start) {
      return "Half-Day";
    }
    if (m_in > T_in_limit) {
      return "Late";
    }
    return "Present";
  }

  const m_out = getLocalMinutes(checkOutTime);

  const onlyMorning = m_out <= T_lunch_end;
  const onlyAfternoon = m_in >= T_lunch_start;

  if (onlyMorning || onlyAfternoon) {
    return "Half-Day";
  }

  const isLate = m_in > T_in_limit;
  const isEarly = m_out < T_out_limit;

  if (isLate && isEarly) {
    return "Late-Left-Early";
  }
  if (isLate) {
    return "Late";
  }
  if (isEarly) {
    return "Left-Early";
  }
  return "Present";
}

function calculateShiftStatus(checkInTime: Date, checkOutTime: Date | null, scheduledStartAt: Date, scheduledEndAt: Date, allowedLateMinutes = 0, allowedEarlyLeaveMinutes = 0): string {
  const late = checkInTime.getTime() > scheduledStartAt.getTime() + allowedLateMinutes * 60_000;
  if (!checkOutTime) return late ? "Late" : "Present";
  const early = checkOutTime.getTime() < scheduledEndAt.getTime() - allowedEarlyLeaveMinutes * 60_000;
  if (late && early) return "Late-Left-Early";
  if (late) return "Late";
  if (early) return "Left-Early";
  return "Present";
}

const policyFields = ["checkInLimit", "checkOutLimit", "lunchBreakStart", "lunchBreakEnd", "workingDays", "annualLeaveDays"] as const;
const policyDenied = { status: "error", code: "ERP_ADVANCED_CONFIG_REQUIRED", message: "Cần gói Toàn diện còn hiệu lực để chỉnh chính sách giờ làm và nghỉ phép." };

export const timekeepingController = {
  /**
   * GET /api/v1/timekeeping/records
   * Company/branch scoped daily roster and attendance summary.
   */
  async listAttendanceRecords(req: AuthenticatedRequest, res: Response) {
    try {
      const companyCode = req.user?.companyCode || "SYSTEM";
      const date = typeof req.query.date === "string" && req.query.date
        ? req.query.date
        : vietnamWorkDate();
      const parsedDate = new Date(`${date}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.valueOf()) || parsedDate.toISOString().slice(0, 10) !== date) {
        return res.status(400).json({ status: "error", message: "Ngày cần tra cứu phải theo định dạng YYYY-MM-DD." });
      }

      const companyWide = req.query.scope === "company";
      if (companyWide && !["admin", "superadmin"].includes(String(req.user?.role || ""))) {
        return res.status(403).json({ status: "error", message: "Chỉ quản trị viên được xem báo cáo chấm công toàn công ty." });
      }
      const rosterScope = companyWide ? {} : buildBranchRosterFilter(req.user?.branchId);
      const employees = await UserModel.find({ companyCode, ...rosterScope })
        .select("_id displayName")
        .sort({ displayName: 1 })
        .lean();
      const employeeIds = employees.map(employee => String(employee._id));
      const logs = employeeIds.length
        ? await TimekeepingLogModel.find({ companyCode, date, uid: { $in: employeeIds }, ...rosterScope })
          .select("uid status checkIn.time checkOut.time")
          .lean()
        : [];

      return res.status(200).json({ status: "success", data: buildAttendanceReportRows(date, employees, logs) });
    } catch (error: any) {
      console.error("[timekeepingController.listAttendanceRecords] Error:", error);
      return res.status(500).json({ status: "error", message: "Không thể tải bảng chấm công nhân sự." });
    }
  },

  async listMonthlyAttendanceReport(req: AuthenticatedRequest, res: Response) {
    try {
      const companyCode = req.user?.companyCode || "SYSTEM";
      const year = Number(req.query.year);
      const month = Number(req.query.month);
      if (!Number.isInteger(year) || year < 2000 || year > 2200 || !Number.isInteger(month) || month < 1 || month > 12) {
        return res.status(400).json({ status: "error", message: "Tháng hoặc năm báo cáo chấm công không hợp lệ." });
      }

      const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
      const endDate = `${year}-${String(month).padStart(2, "0")}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, "0")}`;
        const today = vietnamWorkDate();
        const monthKey = startDate.slice(0, 7);
        const reportEndDate = monthKey > today.slice(0, 7) ? "" : monthKey === today.slice(0, 7) ? (today < endDate ? today : endDate) : endDate;
      const rosterScope = buildBranchRosterFilter(req.user?.branchId);
      const employees = await UserModel.find({ companyCode, ...rosterScope })
          .select("_id displayName createdAt")
        .sort({ displayName: 1 })
        .lean();
      const employeeIds = employees.map((employee) => String(employee._id));
        const workingDates = reportEndDate ? await listWorkingDates(companyCode, startDate, reportEndDate) : [];
      const logs = employeeIds.length
        ? await TimekeepingLogModel.find({ companyCode, date: { $gte: startDate, $lte: endDate }, uid: { $in: employeeIds }, ...rosterScope })
            .select("uid date status")
          .lean()
        : [];

      const approvedLeaves = employeeIds.length
        ? await HRLeaveApplicationModel.find({
            companyCode,
            status: "approved",
            employeeId: { $in: employeeIds },
            startDate: { $lte: new Date(`${endDate}T23:59:59.999+07:00`) },
            endDate: { $gte: new Date(`${startDate}T00:00:00.000+07:00`) },
            $or: [{ requestKind: "leave" }, { requestKind: { $exists: false } }],
            ...rosterScope,
          })
            .select("employeeId requestKind startDate endDate chargeableDates")
            .lean()
        : [];

      const reportEmployees = employees.map((employee) => ({
        id: String(employee._id),
        displayName: employee.displayName,
        createdAt: employee.createdAt,
      }));
      const attendanceLogs = logs.map((log) => ({ uid: log.uid, date: log.date, status: log.status }));
      const leaveLogs = buildApprovedLeaveAttendanceLogs(year, month, reportEmployees, attendanceLogs, approvedLeaves.map(leave => ({
        employeeId: leave.employeeId,
        requestKind: leave.requestKind,
        startDate: leave.startDate,
        endDate: leave.endDate,
        chargeableDates: leave.chargeableDates,
      })), workingDates);

      const records = buildMonthlyAttendanceReport(year, month, reportEmployees, [...attendanceLogs, ...leaveLogs], workingDates);
      return res.status(200).json({ status: "success", data: { year, month, records } });
    } catch (error: any) {
      console.error("[timekeepingController.listMonthlyAttendanceReport] Error:", error);
      return res.status(500).json({ status: "error", message: "Không thể tổng hợp dữ liệu chấm công theo tháng." });
    }
  },

  /**
   * PATCH /api/v1/timekeeping/records/adjust
   * Correct a timekeeping row by employee and date, creating it when absent.
   */
  async adjustAttendanceRecord(req: AuthenticatedRequest, res: Response) {
    try {
      const companyCode = req.user?.companyCode || "SYSTEM";
      const employeeId = String(req.body.employeeId || "");
      const date = String(req.body.date || "");
      const reason = String(req.body.editReason || "").trim();
      const checkInInput = req.body.checkInTime;
      const checkOutInput = req.body.checkOutTime;
      const dateValue = new Date(`${date}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(dateValue.valueOf()) || dateValue.toISOString().slice(0, 10) !== date) {
        return res.status(400).json({ status: "error", message: "Ngày chấm công không hợp lệ." });
      }
      if (!checkInInput && !checkOutInput) {
        return res.status(400).json({ status: "error", message: "Hãy nêu giờ vào hoặc giờ ra cần điều chỉnh." });
      }
      if (reason.length < 3) {
        return res.status(400).json({ status: "error", message: "Vui lòng nhập lý do chỉnh sửa chấm công." });
      }
      const normalizeTime = (value: unknown): string | null => {
        if (value === undefined || value === null || value === "") return "";
        if (typeof value !== "string" || !/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(value)) return null;
        return value.length === 4 ? `0${value}` : value;
      };
      const checkInTime = normalizeTime(checkInInput);
      const checkOutTime = normalizeTime(checkOutInput);
      if (checkInTime === null || checkOutTime === null) {
        return res.status(400).json({ status: "error", message: "Giờ chấm công cần theo định dạng HH:MM." });
      }

      const employee = await UserModel.findOne({
        _id: employeeId,
        companyCode,
        ...buildBranchRosterFilter(req.user?.branchId, true),
      }).lean();
      if (!employee) return res.status(404).json({ status: "error", message: "Không tìm thấy nhân sự trong phạm vi được cấp quyền." });

      const branchId = String(employee.branchId || req.user?.branchId || "");
      if (!branchId) return res.status(400).json({ status: "error", message: "Nhân sự chưa được gán chi nhánh để quản lý kỳ công." });
      const periodKey = date.slice(0, 7);
      const resolved = await resolveShift(companyCode, employeeId, date);
      const shiftWindowDefaults = shiftWindow(resolved.shift, date);
      const toLocalDateTime = (time: string, nextDay = false) => {
        const value = new Date(`${date}T${time}:00+07:00`);
        if (nextDay) value.setUTCDate(value.getUTCDate() + 1);
        return value;
      };

      const item = await runAttendancePeriodMutation({ companyCode, branchId }, periodKey, async (session) => {
        const log: any = await withSession(TimekeepingLogModel.findOne({ uid: employeeId, companyCode, date }), session);
        if (log && req.user?.branchId && log.branchId && log.branchId !== req.user.branchId) {
          throw Object.assign(new Error("Không tìm thấy bản ghi chấm công trong phạm vi được cấp quyền."), { statusCode: 404 });
        }
        if (!log && !checkInTime) {
          throw Object.assign(new Error("Chưa có bản ghi trong ngày; cần cung cấp giờ vào để tạo bản ghi điều chỉnh."), { statusCode: 400 });
        }
        if (log && !log.checkIn?.time && !checkInTime) {
          throw Object.assign(new Error("Bản ghi chưa có giờ vào; cần cung cấp giờ vào để hoàn tất điều chỉnh."), { statusCode: 400 });
        }

        const scheduledStartAt = log?.scheduledStartAt || shiftWindowDefaults.scheduledStartAt;
        const scheduledEndAt = log?.scheduledEndAt || shiftWindowDefaults.scheduledEndAt;
        const before = log ? (typeof log.toObject === "function" ? log.toObject() : { ...log }) : {};
        const previousCheckIn = log?.checkIn && typeof log.checkIn.toObject === "function" ? log.checkIn.toObject() : log?.checkIn;
        const previousCheckOut = log?.checkOut && typeof log.checkOut.toObject === "function" ? log.checkOut.toObject() : log?.checkOut;
        const nextCheckInTime = checkInTime ? toLocalDateTime(checkInTime) : new Date(log!.checkIn!.time);
        const checkoutValue = checkOutTime || "";
        const previousOut = previousCheckOut?.time ? new Date(previousCheckOut.time) : null;
        const nextCheckOutTime = checkoutValue
          ? toLocalDateTime(checkoutValue, Boolean(checkoutValue < new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(nextCheckInTime)))
          : previousOut;
        const detailDefaults = { latitude: 0, longitude: 0, distance: 0, deviceInfo: "Manual attendance adjustment", ipAddress: "" };
        const checkIn = checkInTime ? { ...detailDefaults, ...(previousCheckIn || {}), time: nextCheckInTime } : previousCheckIn;
        const checkOut = checkoutValue ? { ...detailDefaults, ...(previousCheckOut || {}), time: nextCheckOutTime } : previousCheckOut;
        const status = calculateShiftStatus(
          nextCheckInTime,
          nextCheckOutTime,
          scheduledStartAt,
          scheduledEndAt,
          resolved.shift.allowedLateMinutes,
          resolved.shift.allowedEarlyLeaveMinutes,
        ) as any;
        const adjustedLog = log || new TimekeepingLogModel({ uid: employeeId, companyCode, branchId, date });
        adjustedLog.checkIn = checkIn as any;
        adjustedLog.checkOut = (checkOut || null) as any;
        adjustedLog.status = status;
        adjustedLog.branchId = adjustedLog.branchId || branchId;
        adjustedLog.workDate = adjustedLog.workDate || date;
        adjustedLog.scheduledStartAt = adjustedLog.scheduledStartAt || scheduledStartAt;
        adjustedLog.scheduledEndAt = adjustedLog.scheduledEndAt || scheduledEndAt;
        adjustedLog.shiftId = adjustedLog.shiftId || (resolved.shift._id ? String(resolved.shift._id) : undefined);
        adjustedLog.shiftName = adjustedLog.shiftName || resolved.shift.name;
        adjustedLog.shiftCode = adjustedLog.shiftCode || resolved.shift.code;
        adjustedLog.standardMinutes = adjustedLog.standardMinutes || resolved.shift.standardMinutes;
        adjustedLog.breakPeriods = adjustedLog.breakPeriods || resolved.shift.breakPeriods;
        adjustedLog.assignmentSource = adjustedLog.assignmentSource || resolved.source;
        adjustedLog.manuallyAdjusted = true;
        adjustedLog.adjustedAt = new Date();
        adjustedLog.adjustedBy = req.user?.id;
        adjustedLog.adjustmentReason = reason;
        await adjustedLog.save(session ? { session } : undefined);

        const after = typeof adjustedLog.toObject === "function" ? adjustedLog.toObject() : adjustedLog;
        await TimekeepingAdjustmentAuditModel.create([{
          companyCode,
          logId: adjustedLog._id,
          employeeId,
          date,
          actorId: req.user!.id,
          reason,
          before,
          after,
        }], session ? { session } : {});
        await AttendancePeriodResultModel.updateMany(
          { companyCode, branchId, periodKey, status: "draft" },
          { $set: { needsRecalculation: true } },
          session ? { session } : {},
        );
        return adjustedLog;
      });
      return res.status(200).json({ status: "success", message: "Đã điều chỉnh dữ liệu chấm công.", data: item });
    } catch (error: any) {
      console.error("[timekeepingController.adjustAttendanceRecord] Error:", error);
      if (error?.code === 11000) {
        return res.status(409).json({ status: "error", message: "Bản ghi chấm công vừa được tạo bởi thao tác khác. Hãy tải lại và thử điều chỉnh lần nữa." });
      }
      if (error?.statusCode || error?.status === 503) {
        return res.status(error.statusCode || error.status).json({ status: "error", message: error.message });
      }
      return res.status(500).json({ status: "error", message: "Không thể điều chỉnh dữ liệu chấm công." });
    }
  },

  /**
   * GET /api/v1/timekeeping/today
   */
  async getTodayStatus(req: AuthenticatedRequest, res: Response) {
    try {
      const uid = req.user?.id;
      const companyCode = req.user?.companyCode || "SYSTEM";
      const todayStr = vietnamWorkDate();
      const vietnamDate = toVietnamDate();

      if (!uid) {
        return res.status(401).json({
          status: "error",
          message: "Không xác định được danh tính nhân sự.",
        });
      }

      const yesterday = vietnamWorkDate(new Date(Date.now() - 24 * 60 * 60 * 1000));
      const candidate = await TimekeepingLogModel.findOne({ uid, companyCode, $or: [{ date: todayStr }, { date: yesterday, checkOut: null }] }).sort({ date: -1 }).lean();
      const log = isAttendanceLogActiveOnDate(candidate, todayStr) ? candidate : null;
      const dayContext = await getDayContext(companyCode, vietnamDate);
      return res.status(200).json({
        status: "success",
        data: {
          log: log || null,
          workCalendar: {
            date: dayContext.date,
            isWorkingDay: dayContext.isWorkingDay,
            label: dayContext.label,
          },
        },
      });
    } catch (error: any) {
      console.error("[timekeepingController.getTodayStatus] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Lỗi hệ thống khi lấy trạng thái chấm công hôm nay.",
      });
    }
  },

  /**
   * POST /api/v1/timekeeping/check-in
   */
  async checkIn(req: AuthenticatedRequest, res: Response) {
    try {
      const uid = req.user?.id;
      const companyCode = req.user?.companyCode || "SYSTEM";
      const { latitude, longitude, deviceInfo } = req.body;

      if (!uid) {
        return res.status(401).json({
          status: "error",
          message: "Không xác định được danh tính nhân sự.",
        });
      }

      let gate: Awaited<ReturnType<typeof enforceBranchAttendance>>;
      try { gate = await enforceBranchAttendance(req, Number(latitude), Number(longitude)); }
      catch (error) { const reasonCode = error instanceof BranchAttendanceGateError ? error.reasonCode : "branch_attendance_not_configured"; return res.status(400).json({ status: "error", reasonCode, message: gateMessage(reasonCode) }); }

      // 1. Get company location configuration or default fallback
      const company = await CompanyModel.findOne({ code: companyCode }).lean();
      const distance = gate.distance;

      const todayStr = vietnamWorkDate();
      const ipAddress = req.ip || (req.headers["x-forwarded-for"] as string) || "";

      const yesterday = vietnamWorkDate(new Date(Date.now() - 24 * 60 * 60 * 1000));
      const candidate = await TimekeepingLogModel.findOne({ uid, companyCode, $or: [{ date: todayStr }, { date: yesterday, checkIn: { $ne: null }, checkOut: null }] }).sort({ date: -1 });
      const hasActiveCandidate = isAttendanceLogActiveOnDate(candidate, todayStr);
      let log = hasActiveCandidate ? candidate : null;
      if (log && log.checkIn) {
        await recordAttendanceAttempt({ ...gate, outcome: "rejected", reasonCode: "already_checked_in", evidence: (req as any).attendanceEvidence, evidenceDeleteAfter: (req as any).attendanceEvidenceDeleteAfter });
        return res.status(400).json({
          status: "error",
          message: "Bạn đã thực hiện check-in hôm nay rồi.",
        });
      }

      const now = new Date();
      const resolved = await resolveShift(companyCode, uid, todayStr);
      const { scheduledStartAt, scheduledEndAt } = shiftWindow(resolved.shift, todayStr);
      const status = calculateShiftStatus(now, null, scheduledStartAt, scheduledEndAt, resolved.shift.allowedLateMinutes) as any;

      const checkInDetail = {
        time: now,
        latitude,
        longitude,
        distance,
        deviceInfo: deviceInfo || "",
        ipAddress,
      };

      if (!log) {
        log = new TimekeepingLogModel({
          uid,
          companyCode,
          branchId: req.user?.branchId || undefined,
          date: todayStr,
          checkIn: checkInDetail,
          status,
          shiftId: resolved.shift._id ? String(resolved.shift._id) : undefined,
          shiftName: resolved.shift.name,
          shiftCode: resolved.shift.code,
          workDate: todayStr,
          scheduledStartAt,
          scheduledEndAt,
          standardMinutes: resolved.shift.standardMinutes,
          breakPeriods: resolved.shift.breakPeriods,
          assignmentSource: resolved.source,
        });
      } else {
        const updated = await TimekeepingLogModel.findOneAndUpdate(
          { _id: log._id, checkIn: null },
          { $set: { checkIn: checkInDetail, status, ...(log.branchId || !req.user?.branchId ? {} : { branchId: req.user.branchId }) } },
          { returnDocument: "after", runValidators: true },
        );
        if (!updated) {
          await recordAttendanceAttempt({ ...gate, outcome: "rejected", reasonCode: "already_checked_in", evidence: (req as any).attendanceEvidence, evidenceDeleteAfter: (req as any).attendanceEvidenceDeleteAfter });
          return res.status(409).json({ status: "error", message: "Bản ghi chấm công vừa được cập nhật. Hãy tải lại trạng thái rồi thử lại." });
        }
        log = updated;
      }

      if (!hasActiveCandidate) {
        try {
          await log.save();
        } catch (error: any) {
          if (error?.code === 11000) {
            await recordAttendanceAttempt({ ...gate, outcome: "rejected", reasonCode: "already_checked_in", evidence: (req as any).attendanceEvidence, evidenceDeleteAfter: (req as any).attendanceEvidenceDeleteAfter });
            return res.status(409).json({ status: "error", message: "Bạn đã chấm công vào hôm nay. Hãy tải lại trạng thái để xem dữ liệu mới nhất." });
          }
          throw error;
        }
      }
      const auditComplete = await finalizeAcceptedAttendance(req, gate, log, "check-in");

      return res.status(200).json({
        status: "success",
        message: auditComplete ? "Chấm công vào (Check-in) thành công!" : "Đã chấm công vào thành công. Nhật ký minh chứng chưa được ghi đầy đủ, vui lòng báo quản trị viên.",
        data: log,
      });
    } catch (error: any) {
      console.error("[timekeepingController.checkIn] Error:", error);
      if (error?.code === 11000) {
        return res.status(409).json({ status: "error", message: "Bạn đã chấm công vào hôm nay. Hãy tải lại trạng thái để xem dữ liệu mới nhất." });
      }
      return res.status(500).json({
        status: "error",
        message: "Lỗi hệ thống khi check-in.",
      });
    }
  },

  /**
   * POST /api/v1/timekeeping/check-out
   */
  async checkOut(req: AuthenticatedRequest, res: Response) {
    try {
      const uid = req.user?.id;
      const companyCode = req.user?.companyCode || "SYSTEM";
      const { latitude, longitude, deviceInfo } = req.body;

      if (!uid) {
        return res.status(401).json({
          status: "error",
          message: "Không xác định được danh tính nhân sự.",
        });
      }

      let gate: Awaited<ReturnType<typeof enforceBranchAttendance>>;
      try { gate = await enforceBranchAttendance(req, Number(latitude), Number(longitude)); }
      catch (error) { const reasonCode = error instanceof BranchAttendanceGateError ? error.reasonCode : "branch_attendance_not_configured"; return res.status(400).json({ status: "error", reasonCode, message: gateMessage(reasonCode) }); }

      // 1. Get company location configuration or default fallback
      const company = await CompanyModel.findOne({ code: companyCode }).lean();
      const distance = gate.distance;

      const todayStr = vietnamWorkDate();
      const ipAddress = req.ip || (req.headers["x-forwarded-for"] as string) || "";

      const yesterday = vietnamWorkDate(new Date(Date.now() - 24 * 60 * 60 * 1000));
      const candidate = await TimekeepingLogModel.findOne({ uid, companyCode, date: { $in: [todayStr, yesterday] }, checkIn: { $ne: null }, checkOut: null }).sort({ date: -1 });
      const log = isAttendanceLogActiveOnDate(candidate, todayStr) ? candidate : null;
      if (!log || !log.checkIn) {
        await recordAttendanceAttempt({ ...gate, outcome: "rejected", reasonCode: "missing_check_in", evidence: (req as any).attendanceEvidence, evidenceDeleteAfter: (req as any).attendanceEvidenceDeleteAfter });
        return res.status(400).json({
          status: "error",
          message: "Bạn chưa thực hiện Check-in hôm nay. Không thể Check-out.",
        });
      }

      if (log.checkOut) {
        await recordAttendanceAttempt({ ...gate, outcome: "rejected", reasonCode: "already_checked_out", evidence: (req as any).attendanceEvidence, evidenceDeleteAfter: (req as any).attendanceEvidenceDeleteAfter });
        return res.status(400).json({
          status: "error",
          message: "Bạn đã thực hiện check-out hôm nay rồi.",
        });
      }

      const checkOutTime = new Date();
      const checkOutDetail = {
        time: checkOutTime,
        latitude,
        longitude,
        distance,
        deviceInfo: deviceInfo || "",
        ipAddress,
      };

      if (log.scheduledStartAt && log.scheduledEndAt) {
        const resolved = await resolveShift(companyCode, uid, log.workDate || log.date);
        log.status = calculateShiftStatus(log.checkIn.time, checkOutTime, log.scheduledStartAt, log.scheduledEndAt, resolved.shift.allowedLateMinutes, resolved.shift.allowedEarlyLeaveMinutes) as any;
      } else {
        const me = await UserModel.findById(uid).select("workHoursConfig").lean();
        const custom = me?.workHoursConfig?.useCustom ? me.workHoursConfig : undefined;
        log.status = calculateAttendanceStatus(log.checkIn.time, checkOutTime, {
          checkInLimit: custom?.checkInLimit || company?.locationConfig?.checkInLimit || "08:30",
          checkOutLimit: custom?.checkOutLimit || company?.locationConfig?.checkOutLimit || "17:30",
          lunchBreakStart: custom?.lunchBreakStart || company?.locationConfig?.lunchBreakStart || "12:00",
          lunchBreakEnd: custom?.lunchBreakEnd || company?.locationConfig?.lunchBreakEnd || "13:00",
        }) as any;
      }

      const updated = await TimekeepingLogModel.findOneAndUpdate(
        { _id: log._id, checkOut: null },
        { $set: { checkOut: checkOutDetail, status: log.status, ...(log.branchId || !req.user?.branchId ? {} : { branchId: req.user.branchId }) } },
        { returnDocument: "after", runValidators: true },
      );
      if (!updated) {
        await recordAttendanceAttempt({ ...gate, outcome: "rejected", reasonCode: "already_checked_out", evidence: (req as any).attendanceEvidence, evidenceDeleteAfter: (req as any).attendanceEvidenceDeleteAfter });
        return res.status(409).json({ status: "error", message: "Bản ghi chấm công vừa được cập nhật. Hãy tải lại trạng thái rồi thử lại." });
      }
      const savedLog = updated;
      const auditComplete = await finalizeAcceptedAttendance(req, gate, savedLog, "check-out");

      return res.status(200).json({
        status: "success",
        message: auditComplete ? "Chấm công ra (Check-out) thành công!" : "Đã chấm công ra thành công. Nhật ký minh chứng chưa được ghi đầy đủ, vui lòng báo quản trị viên.",
        data: savedLog,
      });
    } catch (error: any) {
      console.error("[timekeepingController.checkOut] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Lỗi hệ thống khi check-out.",
      });
    }
  },

  /**
   * GET /api/v1/timekeeping/company-location
   */
  async getCompanyLocation(req: AuthenticatedRequest, res: Response) {
    try {
      const companyCode = req.user?.companyCode || "SYSTEM";
      const company = await CompanyModel.findOne({ code: companyCode }).lean();

      const fallbackConfig = {
        latitude: 10.7769,
        longitude: 106.7009,
        allowedRadius: 1000,
        addressName: "Tòa nhà Bitexco",
        checkInLimit: "08:30",
        checkOutLimit: "17:30",
        lunchBreakStart: "12:00",
        lunchBreakEnd: "13:00",
        workingDays: [1, 2, 3, 4, 5],
      };

      return res.status(200).json({
        status: "success",
        data: { ...fallbackConfig, ...(company?.locationConfig || {}), annualLeaveDays: company?.annualLeaveDays ?? 12 },
      });
    } catch (error: any) {
      console.error("[timekeepingController.getCompanyLocation] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Lỗi hệ thống khi lấy vị trí công ty.",
        details: error.message,
      });
    }
  },

  /**
   * PATCH /api/v1/timekeeping/company-location
   */
  async updateCompanyLocation(req: AuthenticatedRequest, res: Response) {
    try {
      const companyCode = req.user?.companyCode || "SYSTEM";

      const fields = policyFields.filter(key => req.body[key] !== undefined);
      if (fields.length && !await hasAdvancedErpConfig(companyCode)) return res.status(403).json(policyDenied);

      // A GPS-only patch must preserve the company's existing working hours and leave policy.
      const changes: Record<string, unknown> = {};
      for (const key of ["latitude", "longitude", "allowedRadius", "addressName", ...fields]) {
        if (req.body[key] !== undefined) changes[key === "annualLeaveDays" ? key : `locationConfig.${key}`] = req.body[key];
      }
      const updatedCompany = await CompanyModel.findOneAndUpdate(
        { code: companyCode }, { $set: changes }, { returnDocument: "after" }
      ).lean();

      if (!updatedCompany) {
        return res.status(404).json({
          status: "error",
          message: "Không tìm thấy thông tin doanh nghiệp cần cập nhật.",
        });
      }

      return res.status(200).json({
        status: "success",
        message: "Cập nhật tọa độ chấm công doanh nghiệp thành công!",
        data: updatedCompany.locationConfig,
      });
    } catch (error: any) {
      console.error("[timekeepingController.updateCompanyLocation] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Lỗi hệ thống khi cập nhật vị trí công ty.",
        details: error.message,
      });
    }
  },

  /**
   * GET /api/v1/timekeeping/work-hours
   */
  async listEmployeeWorkHours(req: AuthenticatedRequest, res: Response) {
    try {
      const companyCode = req.user?.companyCode || "SYSTEM";

      const users = await UserModel.find({ companyCode })
        .select("_id displayName fullName email role employmentStatus officialDate workHoursConfig")
        .lean();

      return res.status(200).json({ status: "success", data: users });
    } catch (error: any) {
      console.error("[timekeepingController.listEmployeeWorkHours] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Lỗi hệ thống khi lấy giờ làm việc nhân viên.",
        details: error.message,
      });
    }
  },

  /**
   * PATCH /api/v1/timekeeping/work-hours/:uid
   */
  async updateEmployeeWorkHours(req: AuthenticatedRequest, res: Response) {
    try {
      const companyCode = req.user?.companyCode || "SYSTEM";

      if (!await hasAdvancedErpConfig(companyCode)) return res.status(403).json(policyDenied);
      const { uid } = req.params;
      const { useCustom, checkInLimit, checkOutLimit, lunchBreakStart, lunchBreakEnd, workingDays, annualLeaveDays, employmentStatus, officialDate } = req.body;

      const updatedUser = await UserModel.findOneAndUpdate(
        { _id: uid, companyCode },
        {
          $set: {
            workHoursConfig: {
              useCustom: !!useCustom,
              checkInLimit: checkInLimit || "08:30",
              checkOutLimit: checkOutLimit || "17:30",
              lunchBreakStart: lunchBreakStart || "12:00",
              lunchBreakEnd: lunchBreakEnd || "13:00",
              workingDays: workingDays || [1, 2, 3, 4, 5],
              annualLeaveDays: Number.isInteger(annualLeaveDays) ? annualLeaveDays : undefined,
              employmentStatus: employmentStatus || "official",
              officialDate: officialDate || undefined,
            },
          },
        },
        { returnDocument: 'after' }
      )
        .select("_id fullName email role employmentStatus officialDate workHoursConfig")
        .lean();

      if (!updatedUser) {
        return res.status(404).json({
          status: "error",
          message: "Không tìm thấy nhân viên cần cập nhật.",
        });
      }

      return res.status(200).json({
        status: "success",
        message: "Cập nhật giờ làm việc nhân viên thành công!",
        data: updatedUser,
      });
    } catch (error: any) {
      console.error("[timekeepingController.updateEmployeeWorkHours] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Lỗi hệ thống khi cập nhật giờ làm việc nhân viên.",
        details: error.message,
      });
    }
  },
};
