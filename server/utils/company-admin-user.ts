import bcrypt from "bcryptjs";
import type { ClientSession } from "mongoose";
import { UserModel } from "../model/user.model";

export interface CreateCompanyAdminUserInput {
  companyCode: string;
  companyName: string;
  ownerName: string;
  ownerEmail: string;
  ownerPassword?: string;
  phone?: string;
  accountSetupTokenHash?: string;
  accountSetupTokenExpiresAt?: Date;
}

/**
 * Tạo tài khoản admin đầu tiên của một doanh nghiệp (dùng chung cho luồng đăng ký công khai
 * `registerCompanyAndAdmin` và luồng super-admin `TenantManagementService.create`).
 * Không kiểm tra trùng companyCode/ownerEmail — caller chịu trách nhiệm kiểm tra trước khi gọi.
 */
export async function createCompanyAdminUser(input: CreateCompanyAdminUserInput, session?: ClientSession) {
  const { companyCode, companyName, ownerName, ownerEmail, ownerPassword } = input;
  if (!ownerPassword && !input.accountSetupTokenHash) throw new Error("An initial password or account setup link is required");
  const hashedPassword = ownerPassword ? await bcrypt.hash(ownerPassword, 10) : undefined;
  const adminUser = new UserModel({
    email: ownerEmail.toLowerCase().trim(),
    password: hashedPassword,
    accountSetupTokenHash: input.accountSetupTokenHash,
    accountSetupTokenExpiresAt: input.accountSetupTokenExpiresAt,
    phone: input.phone,
    displayName: ownerName.trim(),
    role: "admin",
    createdAt: new Date(),
    companyCode,
    companyName: companyName.trim(),
    jobTitle: "CEO",
    department: "Ban Giám Đốc",
    division: "Ban Giám Đốc",
    level: 1,
    status: "offline",
    photoURL: `https://ui-avatars.com/api/?name=${encodeURIComponent(ownerName.trim())}&background=random&color=fff`,
  });
  await adminUser.save(session ? { session } : undefined);
  return adminUser;
}
