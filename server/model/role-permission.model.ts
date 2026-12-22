import { hasFixedRoles } from "../service/erp-roles";
import { guardWrites } from "../service/erp-usage";
import { Schema, model } from "mongoose";
import { IRolePermission } from "../interface/role-permission.interface";

const RolePermissionSchema = new Schema<IRolePermission>({
  companyCode: { type: String, required: true, index: true },
  role: { type: String, required: true, index: true },
  permissions: { type: [String], default: [] },
  level: { type: Number, required: true },
  displayName: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Đảm bảo tính duy nhất của cấu hình role trong cùng một doanh nghiệp
RolePermissionSchema.index({ companyCode: 1, role: 1 }, { unique: true });

export const RolePermissionModel = model<IRolePermission>("RolePermission", RolePermissionSchema);
guardWrites(RolePermissionModel.collection, "RolePermission");

export async function activeRoleConfig(filter: { companyCode?: string; role: string }) {
  if (await hasFixedRoles(filter.companyCode)) return null;
  return RolePermissionModel.findOne(filter);
}
