import { basicRoles, effectiveRole, hasFixedRoles, rolePlanError } from "../service/erp-roles";
import { UserModel } from "../model/user.model";
import { BranchModel } from "../model/branch.model";
import { SuperAdminImpersonationModel } from "../model/super-admin-impersonation.model";
import { auditService } from "../service/audit.service";
import { emitToUserSession } from "../socket";
import { PERMISSION_CODES, normalizeStoredPermissions } from "../config/permission-catalog";
import { revokeAccountSessions } from "../security/revoke-account-sessions";

const scoped = (tenantId: string) => tenantId === "SYSTEM" ? {} : { companyCode: tenantId };
export function createUserAccessManagementService(deps: any) {
  const audit = (actionType: string, data: any) => deps.audit({ actionType, actorSuperAdminId: data.actorId || data.userId, result: "success", ...data });
  async function user(data: any) { const value = await deps.users.find(data.userId); if (!value || (data.tenantId !== "SYSTEM" && value.companyCode !== data.tenantId)) throw new Error("User is outside tenant scope"); return value; }
  return {
    async search({ tenantId, page = 1, limit = 20, q }: any) { const filter = { ...scoped(tenantId), ...(q ? { $or: [{ email: new RegExp(q, "i") }, { displayName: new RegExp(q, "i") }] } : {}) }; const total = await deps.users.count(filter); return { data: await deps.users.search(filter, { skip: (page - 1) * limit, limit }), total, page, limit }; },
    async detail(data: any) {
      const value = await user(data);
      if (!await hasFixedRoles(value.companyCode)) return value;
      return { ...(value.toObject?.() ?? value), fixedRoles: true, role: effectiveRole(value.role, true), permissions: [] };
    },
    async update(data: any) {
      const value = await user(data);
      const allowed = ["role", "permissions", "status", "lockedAt", "displayName", "department", "jobTitle"];
      const patch = data.patch || {};
      const revoke = "role" in patch || "permissions" in patch || Boolean(patch.lockedAt);
      const previousSessionId = revoke ? value.activeSessionId : "";
      for (const key of allowed) if (key in patch) value[key] = patch[key];
      if (revoke) value.activeSessionId = "";
      await value.save();
      if (revoke) await deps.sessions.revokeAll(data.userId);
      if (previousSessionId) emitToUserSession(previousSessionId, "auth:session-replaced", { code: "SESSION_REPLACED" });
      await audit("user.access.update", { actorId: data.actorId, userId: data.userId, tenantId: data.tenantId, correlationId: data.correlationId, changedFields: Object.keys(patch).filter(key => allowed.includes(key)) });
      return value;
    },
    async lock(data: any) { return this.update({ ...data, patch: { status: "offline", lockedAt: new Date() } }); },
    async unlock(data: any) { return this.update({ ...data, patch: { lockedAt: null } }); },
    async revokeSessions(data: any) { await user(data); await deps.sessions.revokeAll(data.userId); await audit("security.session.revoke", data); return { revoked: true }; },
    async resetTwoFactor(data: any) { const value = await user(data); if (value.role !== "superadmin") throw new Error("2FA recovery is restricted to privileged accounts"); value.superAdminSecurity = { totpEnabled: false, recoveryCodeHashes: [], failedTotpAttempts: 0 }; await value.save?.(); await deps.sessions.revokeAll(data.userId); await audit("security.2fa.reset", data); return { reset: true }; },
    async assignRole(data: any) {
      if (data.role === "superadmin") throw new Error("Super Admin role cannot be assigned through user management");
      const permissions = data.permissions || [];
      const invalid = permissions.filter((code: string) => !PERMISSION_CODES.includes(code));
      if (invalid.length) throw new Error(`Unknown permission codes: ${invalid.join(", ")}`);
      const current = await user(data);
      if (current.role === "superadmin") throw new Error("The sole Super Admin role cannot be changed");
      if (data.role === "pos_cashier") {
        if (!current.companyCode || current.companyCode === "SYSTEM" || !current.branchId) {
          throw new Error("POS cashiers must be assigned to an active company branch");
        }
        const activeBranch = await BranchModel.findOne({ _id: current.branchId, companyCode: current.companyCode, isActive: true }).select("_id").lean();
        if (!activeBranch) throw new Error("POS cashiers must be assigned to an active company branch");
      }
      if (await hasFixedRoles(current.companyCode)) {
        if (!basicRoles.includes(data.role) || permissions.length) throw rolePlanError();
        return this.update({ ...data, patch: { role: data.role } });
      }
      return this.update({ ...data, patch: { role: data.role, permissions: normalizeStoredPermissions(permissions) } });
    },
    async startImpersonation(data: any) {
      if (!data.reason?.trim()) throw new Error("A written reason is required");
      const value = await user(data);
      if (value.role === "superadmin") throw new Error("Cannot impersonate Super Admin");
      const expiresAt = new Date(Date.now() + Math.min(data.durationMinutes || 30, 30) * 60_000);
      await deps.impersonations.create({ actionId: data.correlationId || `imp_${Date.now().toString(36)}`, actorId: String(data.actorId || ""), targetUserId: String(value._id), companyCode: value.companyCode, reason: data.reason, expiresAt });
      await audit("security.impersonation.start", { ...data, expiresAt });
      return { userId: String(value._id), expiresAt, restrictions: ["recovery", "secrets", "super-admin", "audit-mutation"] };
    },
    async stopImpersonation(data: any) { await deps.impersonations.stop(String(data.userId)); await audit("security.impersonation.stop", data); return { stopped: true }; },
    async activeImpersonation(data: any) { const value = await user(data); return { active: await deps.impersonations.findActive(String(value._id)) }; },
  };
}
export const userAccessManagementService = createUserAccessManagementService({ users: { find: (id: string) => UserModel.findById(id), findOtherSuperAdmin: (userId: string) => UserModel.findOne({ role: "superadmin", _id: { $ne: userId } }).select("_id email").lean(), count: (q: any) => UserModel.countDocuments(q), search: (q: any, p: any) => UserModel.find(q).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit) }, sessions: { revokeAll: revokeAccountSessions }, impersonations: { create: (doc: any) => SuperAdminImpersonationModel.create(doc), stop: (targetUserId: string) => SuperAdminImpersonationModel.updateMany({ targetUserId, stoppedAt: null }, { $set: { stoppedAt: new Date() } }), findActive: (targetUserId: string) => SuperAdminImpersonationModel.findOne({ targetUserId, stoppedAt: null, expiresAt: { $gt: new Date() } }).lean() }, audit: (event: any) => auditService.record(event) });
