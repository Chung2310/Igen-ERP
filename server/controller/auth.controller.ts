import { Request, Response } from "express";
import { authService } from "../service/auth.service";
import { AuthenticatedRequest } from "../middleware/auth";
import { UserModel } from "../model/user.model";
import { BranchModel } from "../model/branch.model";
import { googleOAuthService } from "../service/google-oauth.service";
import { getSuperAdminRequestMetadata } from "../security/super-admin-request-context";
import { CompanyModel } from "../model/company.model";
import { ModuleSettings } from "../modules/student-management/models/module-settings.model";
import { includesAssistantPersonalization } from "../assistant/personalization";
import { resolveProfileEnabledModules } from "../service/auth-profile-modules";
import { recordUserActivity } from "../middleware/user-activity";
import { clearModuleCache } from "../middleware/require-module";
import { notifyCompanyModulesChanged } from "../service/company-module-notify";
import { hasCompleteFeatures, includesCompleteFeatures, includesAdvancedErpConfig, includesAdvancedFeatures, payrollAccess } from "../service/erp-features";
import { effectiveRole } from "../service/erp-roles";
import { PERMISSION_CODES } from "../config/permission-catalog";
import { getEffectivePermissions, hasAnyPermission } from "../middleware/auth";
import { profileResourceService } from "../service/profile-resource.service";
import { employeeDocumentResourceService } from "../service/employee-document-resource.service";
import { resourceIndexingService } from "../service/resource-indexing.service";
import { completeAccountSetup as completeAccountSetupService } from "../service/account-setup.service";
import { buildBranchRosterFilter } from "../utils/branch-roster-filter";
import { toAttendanceRosterProfile } from "../utils/attendance-roster";
import { matchesDepartmentName } from "../utils/department-name";

/** Redirect URI cho OAuth Google Drive (khớp Google Cloud Console). */
function buildDriveRedirectUri(req: Request): string {
  const host = req.get("host") || "";
  const isLocal = host.includes("localhost") || host.includes("127.0.0.1") || host.includes("192.168.");
  const protocol = isLocal ? req.protocol : "https";
  return `${protocol}://${host}/api/v1/auth/companies/drive/oauth-callback`;
}

/** Trang HTML đóng popup và gửi kết quả OAuth về cửa sổ cha. */
function driveOAuthResultHtml(ok: boolean, message: string): string {
  const payload = JSON.stringify({ type: "GOOGLE_DRIVE_OAUTH_RESULT", ok, message });
  const title = ok ? "Đã kết nối Google Drive" : "Kết nối Google Drive thất bại";
  const color = ok ? "#16a34a" : "#dc2626";
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"/><title>${title}</title>
<style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc}
.box{background:#fff;border-radius:16px;padding:28px 32px;max-width:420px;text-align:center;box-shadow:0 8px 40px rgba(0,0,0,.08)}
h2{color:${color};margin:0 0 8px;font-size:18px}p{color:#64748b;font-size:13px;line-height:1.5;margin:0}</style></head>
<body><div class="box"><h2>${ok ? "✅ " : "❌ "}${title}</h2><p>${ok ? `Tài khoản: ${message}` : message}</p></div>
<script>
  try { localStorage.setItem('gdrive_oauth_result', ${JSON.stringify(payload)}); } catch(e){}
  if (window.opener) { window.opener.postMessage(${payload}, '*'); }
  setTimeout(function(){ window.close(); }, ${ok ? 1200 : 4000});
</script></body></html>`;
}

async function resolveProfilePermissions(
  userId?: string,
  role?: string,
  companyCode?: string
): Promise<string[]> {
  if (!role || role === "superadmin") return PERMISSION_CODES;
  const effective = await getEffectivePermissions(userId || "", role, companyCode);
  return Array.from(effective);
}

export function buildUserRosterFilter(
  companyCode?: string,
  branchId?: string,
  includeUnassignedBranchUsers = false,
  search?: string,
): Record<string, unknown> {
  const filter: Record<string, unknown> = {
    ...(companyCode ? { companyCode } : {}),
    ...(companyCode ? buildBranchRosterFilter(branchId, includeUnassignedBranchUsers) : {}),
  };
  const term = String(search || "").trim().slice(0, 100);
  if (term) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$and = [{ $or: ["displayName", "email", "phone"].map(field => ({ [field]: { $regex: escaped, $options: "i" } })) }];
  }
  return filter;
}

export function resolveUserCountScope(userBranchId: unknown, requestedBranchId: unknown, requestedScope: unknown) {
  const scope = requestedScope === "company" ? "company" : "branch";
  const branchId = scope === "company" ? "" : String(userBranchId || requestedBranchId || "").trim();
  return { branchId, scope: branchId ? "branch" as const : "company" as const };
}
export const authController = {
  /**
   * POST /api/v1/auth/register
   */
  async register(req: Request, res: Response) {
    try {
      const user = await authService.register(req.body);
      const userObj = user.toObject();
      delete userObj.password;

      return res.status(201).json({
        status: "success",
        message: "Đăng ký tài khoản thành công",
        data: userObj,
      });
    } catch (error: any) {
      console.error("[authController.register] Error:", error);
      return res.status(400).json({
        status: "error",
        message: error.message || "Không thể đăng ký tài khoản",
      });
    }
  },

  /**
   * POST /api/v1/auth/login
   */
  async login(req: Request, res: Response) {
    try {
      const { email, password, rememberMe = true } = req.body;
      const result = await authService.login(email, password, getSuperAdminRequestMetadata(req));
      if (result.kind === "super_admin_challenge") {
        return res.status(202).json({ status: "challenge_required", challengeId: result.challengeId, enrollmentRequired: result.enrollmentRequired, expiresAt: result.expiresAt.toISOString() });
      }
      const { user, accessToken, refreshToken } = result;

      // Lưu Refresh Token vào HTTPOnly Cookie bảo mật
      res.cookie("refreshToken", refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        ...(rememberMe ? { maxAge: 7 * 24 * 60 * 60 * 1000 } : {}),
      });

      const userObj = user.toObject();
      delete userObj.password;

      const company = userObj.companyCode && userObj.companyCode !== "SYSTEM"
        ? await CompanyModel.findOne({ code: userObj.companyCode }).select("driveOAuth driveFolderId serviceSubscription").lean()
        : null;
      if (!includesCompleteFeatures(company?.serviceSubscription)) delete userObj.aiAutoReplyConfig;
      if (company && company.driveOAuth?.refreshToken) {
        userObj.googleDriveIntegration = {
          isConnected: true,
          driveEmail: company.driveOAuth.connectedEmail || "Company Google Drive",
          rootFolderId: company.driveFolderId || "root",
          connectedAt: company.driveOAuth.connectedAt
        };
      }

      void recordUserActivity({
        userId: String(user._id), companyCode: user.companyCode || "SYSTEM", actionType: "auth.login",
        category: "authentication", result: "success", method: "POST", route: "/api/v1/auth/login",
        description: "Đăng nhập thành công",
        input: { body: { email: "[REDACTED]" } },
        output: { status: "success", message: "Đăng nhập thành công" },
        ...getSuperAdminRequestMetadata(req),
      });

      return res.status(200).json({
        status: "success",
        message: "Đăng nhập thành công",
        accessToken,
        user: userObj,
      });
    } catch (error: any) {
      const attemptedEmail = String(req.body?.email || "").trim().toLowerCase();
      if (attemptedEmail) void UserModel.findOne({ email: attemptedEmail }).select("_id companyCode").lean().then((attemptedUser: any) => {
        if (attemptedUser) return recordUserActivity({
          userId: String(attemptedUser._id), companyCode: attemptedUser.companyCode || "SYSTEM", actionType: "auth.login",
          category: "authentication", result: "failure", method: "POST", route: "/api/v1/auth/login",
          description: "Đăng nhập thất bại",
          input: { body: { email: "[REDACTED]" } },
          output: { status: "error", message: "Đăng nhập thất bại" },
          ...getSuperAdminRequestMetadata(req),
        });
      }).catch(() => undefined);
      console.error("[authController.login] Error:", error);
      return res.status(401).json({
        status: "error",
        message: error.message || "Đăng nhập thất bại",
      });
    }
  },

  /**
   * POST /api/v1/auth/refresh-token
   */
  async refreshToken(req: Request, res: Response) {
    try {
      // Ưu tiên đọc từ Cookies
      const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;

      if (!refreshToken) {
        return res.status(401).json({
          status: "error",
          message: "Yêu cầu mã làm mới (Refresh Token).",
        });
      }

      const { accessToken } = await authService.refresh(refreshToken);
      return res.status(200).json({
        status: "success",
        accessToken,
      });
    } catch (error: any) {
      console.error("[authController.refreshToken] Error:", error);
      return res.status(401).json({
        status: "error",
        message: error.message || "Làm mới mã truy cập thất bại",
      });
    }
  },

  /**
   * POST /api/v1/auth/logout
   */
  async logout(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (userId) {
        const activeSessionClear = req.user?.sessionId
          ? { $set: { status: "offline" }, $unset: { activeSessionId: "", activeSessionIssuedAt: "", activeSessionLastSeenAt: "", activeSessionUserAgent: "", activeSessionIp: "" } }
          : { $set: { status: "offline" } };
        await UserModel.updateOne({ _id: userId, ...(req.user?.sessionId ? { activeSessionId: req.user.sessionId } : {}) }, activeSessionClear);
      }

      res.clearCookie("refreshToken", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
      });

      return res.status(200).json({
        status: "success",
        message: "Đăng xuất tài khoản thành công",
      });
    } catch (error: any) {
      console.error("[authController.logout] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Có lỗi xảy ra khi đăng xuất",
      });
    }
  },

  /**
   * GET /api/v1/auth/me
   */
  async getMe(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      // console.log(`[Auth getMe] Request từ User ID: ${userId}, Email: ${req.user?.email}, Role: ${req.user?.role}`);
      if (!userId) {
        console.warn("[Auth getMe] Từ chối: Không tìm thấy User ID trong JWT.");
        return res.status(401).json({
          status: "error",
          message: "Người dùng chưa xác thực.",
        });
      }

      const user = await authService.getMe(userId);
      if (!user) {
        console.warn(`[Auth getMe] Không tìm thấy user với ID: ${userId}`);
        return res.status(404).json({
          status: "error",
          message: "Không tìm thấy hồ sơ người dùng.",
        });
      }

      // console.log(`[Auth getMe] Trả về profile cho user ${user.email}. FBConnected=${user.facebookIntegration?.isConnected}, FBPageId=${user.facebookIntegration?.pageId}`);
      const userObj = user.toObject();
      const company = userObj.companyCode && userObj.companyCode !== "SYSTEM"
        ? await CompanyModel.findOne({ code: userObj.companyCode }).select("enabledModules businessType serviceSubscription driveOAuth driveFolderId").lean()
        : null;
      const legacyEntityPreset = company && !company.businessType
        ? (await ModuleSettings.findOne({ tenantId: userObj.companyCode }).select("entityPreset").lean())?.entityPreset
        : undefined;
      userObj.businessType = company?.businessType ?? "general";
      userObj.enabledModules = company?.serviceSubscription && (company.serviceSubscription.status !== "active" || company.serviceSubscription.expiresAt <= new Date())
        ? [] : resolveProfileEnabledModules(company?.enabledModules, company?.businessType, legacyEntityPreset, includesCompleteFeatures(company?.serviceSubscription), !!company && includesAdvancedFeatures(company.serviceSubscription));
      userObj.role = effectiveRole(userObj.role, company?.serviceSubscription?.contract?.pricing?.plan === "basic");
      userObj.permissions = await resolveProfilePermissions(userId, userObj.role, userObj.companyCode);

      if (company && company.driveOAuth?.refreshToken) {
        userObj.googleDriveIntegration = {
          isConnected: true,
          driveEmail: company.driveOAuth.connectedEmail || "Company Google Drive",
          rootFolderId: company.driveFolderId || "root",
          connectedAt: company.driveOAuth.connectedAt
        };
      }

      return res.status(200).json({
        status: "success",
        user: {
          ...userObj,
          ...(userObj.role === "superadmin" && userObj.companyCode === "SYSTEM"
            ? { canManagePayroll: true, canReconcilePayroll: true }
            : payrollAccess(company)),
          subscriptionExpiresAt: company?.serviceSubscription?.status === "active" && company.serviceSubscription.expiresAt > new Date()
            ? company.serviceSubscription.expiresAt : undefined,
          subscriptionVersion: company?.serviceSubscription ? [
            company.serviceSubscription.status,
            company.serviceSubscription.contract?.revision ?? company.serviceSubscription.planId,
            company.serviceSubscription.next?.contract?.revision ?? "",
          ].join("/") : undefined,
          canUseAdvancedFeatures: !!company && includesAdvancedFeatures(company.serviceSubscription),
          canUseCompleteFeatures: includesCompleteFeatures(company?.serviceSubscription),
          canUseWorkManagement: (userObj.role === "superadmin" && userObj.companyCode === "SYSTEM") ||
            (!!company && includesAdvancedFeatures(company.serviceSubscription)),
          canPersonalizeAssistant: includesAssistantPersonalization(company?.serviceSubscription),
          canUseAssistantVisualTools: includesCompleteFeatures(company?.serviceSubscription),
          canUseAccountBot: includesCompleteFeatures(company?.serviceSubscription),
          aiAutoReplyConfig: includesCompleteFeatures(company?.serviceSubscription) ? userObj.aiAutoReplyConfig : undefined,
          canUseConversationSales: !!company && includesAdvancedFeatures(company.serviceSubscription),
          canUseAdvancedMarketing: !!company && includesAdvancedFeatures(company.serviceSubscription),
          canUseFinancialReports: !!company && includesAdvancedFeatures(company.serviceSubscription),
          canUseAdvancedErpConfig: includesAdvancedErpConfig(company?.serviceSubscription),
          canUseCustomFields: userObj.role === "superadmin" || (!!company && includesAdvancedFeatures(company.serviceSubscription)),
          canUseCompanyCommunications: !!company && includesAdvancedFeatures(company.serviceSubscription),
          canViewActivity: userObj.role === "superadmin" ||
            (userObj.role === "admin" && !!company && includesAdvancedFeatures(company.serviceSubscription)),
        },
      });
    } catch (error: any) {
      console.error("[Auth getMe] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Không thể lấy thông tin người dùng",
        details: error.message,
      });
    }
  },

  async getTelegramLinkStatus(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Người dùng chưa xác thực." });
      }

      const data = await authService.getTelegramLinkStatus(userId);
      return res.status(200).json({ status: "success", data });
    } catch (error: any) {
      console.error("[authController.getTelegramLinkStatus] Error:", error);
      return res.status(500).json({ status: "error", message: error.message || "Không thể lấy trạng thái liên kết Telegram." });
    }
  },

  async createTelegramLinkCode(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Người dùng chưa xác thực." });
      }

      const data = await authService.createTelegramLinkCode(userId);
      return res.status(200).json({ status: "success", message: "Đã tạo mã liên kết Telegram.", data });
    } catch (error: any) {
      console.error("[authController.createTelegramLinkCode] Error:", error);
      return res.status(500).json({ status: "error", message: error.message || "Không thể tạo mã liên kết Telegram." });
    }
  },

  async unlinkTelegram(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Người dùng chưa xác thực." });
      }

      const data = await authService.unlinkTelegram(userId);
      return res.status(200).json({ status: "success", message: "Đã hủy liên kết Telegram.", data });
    } catch (error: any) {
      console.error("[authController.unlinkTelegram] Error:", error);
      return res.status(500).json({ status: "error", message: error.message || "Không thể hủy liên kết Telegram." });
    }
  },

  /**
   * PATCH /api/v1/auth/profile
   */
  async updateProfile(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      // console.log(`[Auth updateProfile] Request từ User ID: ${userId}. Body:`, JSON.stringify(req.body));
      if (!userId) {
        return res.status(401).json({
          status: "error",
          message: "Người dùng chưa xác thực.",
        });
      }

      if (req.body.facebookIntegration) {
        // console.log(`[Auth updateProfile] Đang cập nhật Facebook Integration cho User ${userId}:`, JSON.stringify(req.body.facebookIntegration));
      }
      if (req.body.tiktokIntegration) {
        // console.log(`[Auth updateProfile] Đang cập nhật TikTok Integration cho User ${userId}:`, JSON.stringify(req.body.tiktokIntegration));
      }

      if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "aiAutoReplyConfig")
        && !await hasCompleteFeatures(req.user?.companyCode)) {
        return res.status(403).json({ status: "error", code: "ERP_ACCOUNT_BOT_UNAVAILABLE",
          message: "Bot trả lời AI theo từng tài khoản cần gói Toàn diện còn hiệu lực." });
      }
      const updatedUser = await authService.updateProfile(userId, req.body);
      if (!updatedUser) {
        console.warn(`[Auth updateProfile] Không tìm thấy user với ID: ${userId}`);
        return res.status(404).json({
          status: "error",
          message: "Không tìm thấy hồ sơ người dùng.",
        });
      }

      const userObj = updatedUser.toObject();
      if (req.body.photoUploadToken) {
        await profileResourceService.finalizeAvatar({
          companyCode: userObj.companyCode,
          branchId: userObj.branchId,
          actorId: userId,
          actorName: userObj.displayName || userObj.email,
        }, userObj, req.body.photoUploadToken);
      }
      const company = userObj.companyCode && userObj.companyCode !== "SYSTEM"
        ? await CompanyModel.findOne({ code: userObj.companyCode }).select("driveOAuth driveFolderId serviceSubscription").lean()
        : null;
      if (!includesCompleteFeatures(company?.serviceSubscription)) delete userObj.aiAutoReplyConfig;
      if (company && company.driveOAuth?.refreshToken) {
        userObj.googleDriveIntegration = {
          isConnected: true,
          driveEmail: company.driveOAuth.connectedEmail || "Company Google Drive",
          rootFolderId: company.driveFolderId || "root",
          connectedAt: company.driveOAuth.connectedAt
        };
      }

      // console.log(`[Auth updateProfile] Cập nhật thành công cho user ${updatedUser.email}. FBConnected=${updatedUser.facebookIntegration?.isConnected}, FBPageId=${updatedUser.facebookIntegration?.pageId}`);
      return res.status(200).json({
        status: "success",
        message: "Cập nhật hồ sơ người dùng thành công",
        user: userObj,
      });
    } catch (error: any) {
      if (error.code === "SOCIAL_ACCOUNT_LIMIT" || error.statusCode === 409 || error.statusCode === 400) {
        return res.status(error.statusCode).json({ status: "error", code: error.code, message: error.message });
      }
      console.error("[Auth updateProfile] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Không thể cập nhật hồ sơ người dùng",
        details: error.message,
      });
    }
  },

  /**
   * POST /api/v1/auth/change-password
   */
  async changePassword(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user?.id;
      const { password } = req.body;

      if (!userId) {
        return res.status(401).json({
          status: "error",
          message: "Người dùng chưa xác thực.",
        });
      }

      await authService.changePassword(userId, password);
      return res.status(200).json({
        status: "success",
        message: "Thay đổi mật khẩu thành công",
      });
    } catch (error: any) {
      console.error("[authController.changePassword] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Không thể thay đổi mật khẩu",
        details: error.message,
      });
    }
  },

  /** POST /api/v1/auth/complete-account-setup */
  async completeAccountSetup(req: Request, res: Response) {
    try {
      await completeAccountSetupService(req.body.token, req.body.password);
      return res.status(200).json({ status: "success", message: "Đã thiết lập mật khẩu. Bạn có thể đăng nhập." });
    } catch (error: any) {
      return res.status(error.statusCode || 400).json({ status: "error", message: error.message || "Không thể thiết lập mật khẩu." });
    }
  },

  /**
   * POST /api/v1/auth/register-company
   * (Chỉ dành cho superadmin)
   */
  async registerCompany(req: AuthenticatedRequest, res: Response) {
    try {
      const result = await authService.registerCompanyAndAdmin(req.body);
      const adminObj = result.admin.toObject();
      delete adminObj.password;

      return res.status(201).json({
        status: "success",
        message: "Đăng ký doanh nghiệp và tài khoản Admin thành công",
        data: {
          company: result.company,
          admin: adminObj,
        },
      });
    } catch (error: any) {
      console.error("[authController.registerCompany] Error:", error);
      return res.status(400).json({
        status: "error",
        message: error.message || "Không thể đăng ký doanh nghiệp",
      });
    }
  },

  /**
   * POST /api/v1/auth/register-user
   * (Dành cho superadmin hoặc admin)
   */
  async registerUser(req: AuthenticatedRequest, res: Response) {
    try {
      const callerRole = req.user?.role;
      const callerCompanyCode = req.user?.companyCode;

      if (callerRole !== "superadmin") {
        // Chỉ superadmin mới được đăng ký user cho công ty khác
        req.body.companyCode = callerCompanyCode;
      }

      const newUser = await authService.registerUserForCompany(req.body, callerCompanyCode, callerRole);
      const userObj = newUser.toObject();
      delete userObj.password;
      if (req.body.jobDescriptionUploadToken) {
        await employeeDocumentResourceService.finalizeJobDescription({
          companyCode: userObj.companyCode,
          branchId: userObj.branchId,
          actorId: req.user!.id,
          actorName: req.user!.email,
        }, userObj, req.body.jobDescriptionUploadToken);
      }

      return res.status(201).json({
        status: "success",
        message: "Đăng ký thành viên doanh nghiệp thành công",
        data: userObj,
      });
    } catch (error: any) {
      console.error("[authController.registerUser] Error:", error);
      return res.status(400).json({
        status: "error",
        message: error.message || "Không thể đăng ký thành viên",
      });
    }
  },

  /**
   * GET /api/v1/auth/users
   */
  async getUsers(req: AuthenticatedRequest, res: Response) {
    try {
      let companyCode = req.query.companyCode as string;

      // Bảo vệ dữ liệu đa doanh nghiệp (Tenant Isolation)
      if (req.user?.role !== "superadmin") {
        companyCode = req.user?.companyCode;
      }

      const requestedBranchId = typeof req.query.branchId === "string" ? req.query.branchId : "";
      let includeUnassignedBranchUsers = false;
      if (requestedBranchId && companyCode) {
        const branch = await BranchModel.findOne({ _id: requestedBranchId, companyCode }).select("_id code").lean();
        if (!branch) return res.status(403).json({ status: "error", message: "Chi nhánh không thuộc công ty." });
        includeUnassignedBranchUsers = String(branch.code || "").toUpperCase() === "MAIN";
      }
      const filter = buildUserRosterFilter(companyCode, requestedBranchId, includeUnassignedBranchUsers, String(req.query.search || ""));
      const users = await authService.getUsers(filter);
      const departmentQuery = String(req.query.department || "").trim();
      const departmentUsers = departmentQuery
        ? users.filter(user => matchesDepartmentName(user.department, departmentQuery))
        : users;
      const permissions = await getEffectivePermissions(req.user?.id || "", req.user?.role || "user", companyCode);
      const canViewFullRoster = hasAnyPermission(permissions, ["access:read", "hr:read"]);
      const data = canViewFullRoster ? departmentUsers : departmentUsers.map(toAttendanceRosterProfile);

      return res.status(200).json({
        status: "success",
        data,
      });
    } catch (error: any) {
      console.error("[authController.getUsers] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Không thể lấy danh sách nhân sự",
        details: error.message,
      });
    }
  },

  async countUsers(req: AuthenticatedRequest, res: Response) {
    try {
      const companyCode = req.user?.role === "superadmin"
        ? String(req.query.companyCode || "").trim()
        : String(req.user?.companyCode || "").trim();
      if (!companyCode) return res.status(400).json({ status: "error", message: "Vui lòng chọn doanh nghiệp để thống kê nhân sự." });

      const { branchId: requestedBranchId, scope } = resolveUserCountScope(req.user?.branchId, req.query.branchId, req.query.scope);
      let branch: { code?: string; name?: string } | null = null;
      let includeUnassignedBranchUsers = false;
      if (requestedBranchId) {
        const foundBranch = await BranchModel.findOne({ _id: requestedBranchId, companyCode }).select("_id code name").lean();
        if (!foundBranch) return res.status(403).json({ status: "error", message: "Chi nhánh không thuộc công ty." });
        branch = foundBranch;
        includeUnassignedBranchUsers = String(foundBranch.code || "").toUpperCase() === "MAIN";
      }

      const rosterFilter = buildUserRosterFilter(companyCode, requestedBranchId, includeUnassignedBranchUsers);
      const createdFrom = String(req.query.createdFrom || ""), createdTo = String(req.query.createdTo || "");
      if (createdFrom && createdTo && createdFrom > createdTo) return res.status(400).json({ status: "error", message: "Ngày bắt đầu phải trước ngày kết thúc." });
      const createdAt = {
        ...(createdFrom ? { $gte: new Date(`${createdFrom}T00:00:00+07:00`) } : {}),
        ...(createdTo ? { $lt: new Date(new Date(`${createdTo}T00:00:00+07:00`).getTime() + 86400000) } : {}),
      };
      const count = await UserModel.countDocuments({ ...rosterFilter, ...(Object.keys(createdAt).length ? { createdAt } : {}) });
      return res.status(200).json({
        status: "success",
        data: {
          count,
          scope: requestedBranchId ? "branch" : "company",
          ...(branch?.name ? { branchName: branch.name } : {}),
          ...(branch?.code ? { branchCode: branch.code } : {}),
        },
      });
    } catch (error: any) {
      console.error("[authController.countUsers] Error:", error);
      return res.status(500).json({ status: "error", message: "Không thể thống kê số lượng nhân sự." });
    }
  },

  /**
   * GET /api/v1/auth/companies
   * (Chỉ dành cho superadmin)
   */
  async getCompanies(req: AuthenticatedRequest, res: Response) {
    try {
      const companies = await authService.getAllCompanies();
      return res.status(200).json({
        status: "success",
        data: companies,
      });
    } catch (error: any) {
      console.error("[authController.getCompanies] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Không thể lấy danh sách doanh nghiệp",
        details: error.message,
      });
    }
  },

  /**
   * PATCH /api/v1/auth/companies/:id
   * (Chỉ dành cho superadmin)
   */
  async updateCompany(req: AuthenticatedRequest, res: Response) {
    try {
      const updatedCompany = await authService.updateCompany(req.params.id, req.body);
      if (updatedCompany?.code) {
        const socket = await import("../socket");
        await notifyCompanyModulesChanged(
          updatedCompany.code,
          updatedCompany.enabledModules || [],
          { clearModuleCache, emitToCompany: socket.emitToCompany },
          "authController.updateCompany"
        );
      }
      return res.status(200).json({
        status: "success",
        message: "Cập nhật doanh nghiệp thành công",
        data: updatedCompany,
      });
    } catch (error: any) {
      console.error("[authController.updateCompany] Error:", error);
      return res.status(400).json({
        status: "error",
        message: error.message || "Không thể cập nhật doanh nghiệp",
      });
    }
  },

  async getCompanyDriveConfig(req: AuthenticatedRequest, res: Response) {
    try {
      if (req.user?.role !== "superadmin" && req.user?.companyCode !== req.params.code) {
        return res.status(403).json({ status: "error", message: "Bạn không có quyền xem cấu hình Google Drive của doanh nghiệp này." });
      }
      const result = await authService.getCompanyDriveConfig(req.params.code);
      return res.status(200).json({ status: "success", data: result });
    } catch (error: any) {
      console.error("[authController.getCompanyDriveConfig] Error:", error);
      return res.status(400).json({ status: "error", message: error.message || "Không thể lấy cấu hình Google Drive doanh nghiệp" });
    }
  },

  /** GET /api/v1/auth/companies/:code/drive/oauth-url — tạo link OAuth cho popup (admin). */
  async getDriveOAuthUrl(req: AuthenticatedRequest, res: Response) {
    try {
      if (!["admin", "superadmin"].includes(String(req.user?.role || ""))) {
        return res.status(403).json({ status: "error", message: "Bạn không có quyền kết nối Google Drive." });
      }
      if (req.user?.role !== "superadmin" && req.user?.companyCode !== req.params.code) {
        return res.status(403).json({ status: "error", message: "Bạn không có quyền kết nối Google Drive của doanh nghiệp này." });
      }
      const redirectUri = buildDriveRedirectUri(req);
      const url = googleOAuthService.buildAuthUrl(redirectUri, req.params.code);
      return res.status(200).json({ status: "success", data: { url } });
    } catch (error: any) {
      console.error("[authController.getDriveOAuthUrl] Error:", error);
      return res.status(400).json({ status: "error", message: error.message || "Không tạo được link kết nối Google Drive" });
    }
  },

  /** GET /api/v1/auth/companies/drive/oauth-callback — Google redirect về đây (public). */
  async driveOAuthCallback(req: Request, res: Response) {
    try {
      const { code, state, error } = req.query;
      if (error) return res.send(driveOAuthResultHtml(false, String(error)));
      if (!code || !state) return res.send(driveOAuthResultHtml(false, "Thiếu mã xác thực hoặc thông tin doanh nghiệp."));

      const redirectUri = buildDriveRedirectUri(req);
      const { refreshToken, email } = await googleOAuthService.exchangeCode(String(code), redirectUri);
      await authService.saveDriveOAuth(String(state), { refreshToken, email });
      return res.send(driveOAuthResultHtml(true, email || "Google Drive"));
    } catch (error: any) {
      console.error("[authController.driveOAuthCallback] Error:", error);
      return res.send(driveOAuthResultHtml(false, error.message || "Kết nối Google Drive thất bại."));
    }
  },

  /** POST /api/v1/auth/companies/:code/drive/disconnect — ngắt kết nối (admin). */
  async disconnectDrive(req: AuthenticatedRequest, res: Response) {
    try {
      if (!["admin", "superadmin"].includes(String(req.user?.role || ""))) {
        return res.status(403).json({ status: "error", message: "Bạn không có quyền ngắt kết nối Google Drive." });
      }
      if (req.user?.role !== "superadmin" && req.user?.companyCode !== req.params.code) {
        return res.status(403).json({ status: "error", message: "Bạn không có quyền thao tác trên doanh nghiệp này." });
      }
      const result = await authService.disconnectDrive(req.params.code);
      return res.status(200).json({ status: "success", message: "Đã ngắt kết nối Google Drive", data: result });
    } catch (error: any) {
      console.error("[authController.disconnectDrive] Error:", error);
      return res.status(400).json({ status: "error", message: error.message || "Không thể ngắt kết nối Google Drive" });
    }
  },

  async bulkUpdateUsers(req: AuthenticatedRequest, res: Response) {
    try {
      const callerRole = req.user?.role;
      const callerCompanyCode = req.user?.companyCode;

      await authService.bulkUpdateUsers(req.body.updates, callerCompanyCode!, callerRole!);

      return res.status(200).json({
        status: "success",
        message: "Cập nhật cấu trúc nhân sự thành công",
      });
    } catch (error: any) {
      console.error("[authController.bulkUpdateUsers] Error:", error);
      return res.status(400).json({
        status: "error",
        message: error.message || "Không thể cập nhật cấu trúc nhân sự",
      });
    }
  },

  /**
   * PATCH /api/v1/auth/users/:id
   */
  async updateUser(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const callerRole = req.user?.role;
      const callerCompanyCode = req.user?.companyCode;

      const updatedUser = await authService.updateUser(id, req.body, callerCompanyCode!, callerRole!, req.user?.id);
      if (updatedUser && req.body.jobDescriptionUploadToken) {
        await employeeDocumentResourceService.finalizeJobDescription({
          companyCode: updatedUser.companyCode,
          branchId: updatedUser.branchId,
          actorId: req.user!.id,
          actorName: req.user!.email,
        }, updatedUser, req.body.jobDescriptionUploadToken);
      }

      return res.status(200).json({
        status: "success",
        message: "Cập nhật thông tin nhân sự thành công",
        data: updatedUser,
      });
    } catch (error: any) {
      console.error("[authController.updateUser] Error:", error);
      return res.status(400).json({
        status: "error",
        message: error.message || "Không thể cập nhật thông tin nhân sự",
      });
    }
  },

  /**
   * DELETE /api/v1/auth/users/:id
   */
  async deleteUser(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const callerRole = req.user?.role;
      const callerCompanyCode = req.user?.companyCode;
      const target = await UserModel.findById(id).select("companyCode").lean();

      await authService.deleteUser(id, callerCompanyCode!, callerRole!);
      if (target?.companyCode) {
        await Promise.all([
          resourceIndexingService.trashSourceRecordResources(target.companyCode, "hr.employee", id),
          resourceIndexingService.trashSourceRecordResources(target.companyCode, "hr.org-chart", id),
        ]);
      }

      return res.status(200).json({
        status: "success",
        message: "Xóa nhân sự thành công",
      });
    } catch (error: any) {
      console.error("[authController.deleteUser] Error:", error);
      return res.status(400).json({
        status: "error",
        message: error.message || "Không thể xóa nhân sự",
      });
    }
  },
  /**
   * GET /api/v1/auth/users/attendance-roster
   * Returns only names and IDs needed to label a branch attendance table.
   */
  async getAttendanceRoster(req: AuthenticatedRequest, res: Response) {
    try {
      const companyCode = req.user?.companyCode;
      const userId = req.user?.id;
      if (!companyCode || !userId) {
        return res.status(400).json({ status: "error", message: "Company account required." });
      }

      const role = req.user?.role || "user";
      const permissions = await getEffectivePermissions(userId, role, companyCode);
      const canReadBranchRoster = hasAnyPermission(permissions, [
        "access:read",
        "hr:read",
        "timekeeping:read",
        "timekeeping:manage",
        "payroll-period:manage",
      ]);
      const userBranchId = String(req.user?.branchId || "").trim();
      const requestedBranchId = typeof req.query.branchId === "string" ? req.query.branchId.trim() : "";
      const branchId = userBranchId || (canReadBranchRoster ? requestedBranchId : "");

      let rosterFilter: Record<string, unknown>;
      if (!canReadBranchRoster && !userBranchId) {
        rosterFilter = { companyCode, _id: userId };
      } else if (branchId) {
        const branch = await BranchModel.findOne({ _id: branchId, companyCode }).select("_id code").lean();
        if (!branch) return res.status(403).json({ status: "error", message: "Chi nhánh không thuộc công ty." });
        const includeUnassigned = String(branch.code || "").toUpperCase() === "MAIN";
        rosterFilter = buildUserRosterFilter(companyCode, branchId, includeUnassigned);
      } else {
        rosterFilter = buildUserRosterFilter(companyCode);
      }

      const employees = await UserModel.find({ ...rosterFilter, isDeleted: { $ne: true } })
        .select("_id displayName")
        .sort({ displayName: 1 })
        .lean();

      return res.status(200).json({
        status: "success",
        data: employees.map((employee: any) => ({
          uid: String(employee._id),
          displayName: String(employee.displayName || "Nhân viên"),
        })),
      });
    } catch (error: any) {
      console.error("[authController.getAttendanceRoster] Error:", error);
      return res.status(500).json({ status: "error", message: "Không thể lấy danh sách chấm công." });
    }
  },
  /**
   * GET /api/v1/auth/users/colleagues
   * Trả về danh sách đồng nghiệp cùng công ty (chỉ các trường an toàn).
   * Dành cho tất cả user đã đăng nhập (để dùng trong share picker, chat, v.v.)
   */
  async getColleagues(req: AuthenticatedRequest, res: Response) {
    try {
      const companyCode = req.user?.companyCode;
      if (!companyCode) {
        return res.status(400).json({ status: "error", message: "Không xác định được công ty." });
      }

      const colleagues = await UserModel.find(
        { companyCode, isDeleted: { $ne: true } },
        { _id: 1, displayName: 1, email: 1, photoURL: 1, jobTitle: 1, qualification: 1, department: 1, role: 1, branchId: 1, isActive: 1 }
      ).lean();

      const branchIds = colleagues
        .map((colleague: any) => colleague.branchId)
        .filter(Boolean)
        .map((branchId: any) => branchId.toString());
      const branches = branchIds.length
        ? await BranchModel.find(
            { companyCode, _id: { $in: Array.from(new Set(branchIds)) } },
            { _id: 1, name: 1 },
          ).lean()
        : [];
      const branchNames = new Map(branches.map((branch: any) => [branch._id.toString(), branch.name]));
      const safeColleagues = colleagues.map((colleague: any) => ({
        _id: colleague._id,
        displayName: colleague.displayName,
        email: colleague.email,
        isActive: colleague.isActive !== false,
        ...(colleague.photoURL ? { photoURL: colleague.photoURL } : {}),
        ...(colleague.jobTitle ? { jobTitle: colleague.jobTitle } : {}),
        ...(colleague.qualification ? { qualification: colleague.qualification } : {}),
        ...(colleague.department ? { department: colleague.department } : {}),
        ...(colleague.role ? { role: colleague.role } : {}),
        ...(colleague.branchId
          ? {
              branchId: colleague.branchId.toString(),
              branchName: branchNames.get(colleague.branchId.toString()) || "",
            }
          : {}),
      }));

      return res.status(200).json({ status: "success", data: safeColleagues });
    } catch (error: any) {
      console.error("[authController.getColleagues] Error:", error);
      return res.status(500).json({ status: "error", message: "Không thể lấy danh sách đồng nghiệp." });
    }
  },
};
