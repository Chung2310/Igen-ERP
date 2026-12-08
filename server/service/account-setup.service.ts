import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { UserModel } from "../model/user.model";
import { EmailService } from "../modules/student-management/services/email.service";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const setupTokenLifetimeMs = 7 * 24 * 60 * 60 * 1000;

export function createAccountSetupCredential(now = new Date()) {
  const token = randomBytes(32).toString("hex");
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + setupTokenLifetimeMs),
  };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  })[char]!);
}

export async function sendAccountSetupEmail(input: {
  email: string;
  displayName: string;
  companyName: string;
  companyCode: string;
  appOrigin: string;
  token: string;
}) {
  const origin = new URL(input.appOrigin);
  if (origin.protocol !== "https:" && origin.protocol !== "http:") throw new Error("Invalid app origin");
  const setupUrl = new URL("/dat-mat-khau", origin);
  setupUrl.hash = new URLSearchParams({ token: input.token }).toString();
  const name = escapeHtml(input.displayName);
  const company = escapeHtml(input.companyName);
  const companyCode = escapeHtml(input.companyCode);
  const link = escapeHtml(setupUrl.toString());
  const result = await EmailService.sendMail({
    to: input.email,
    subject: "Hoàn tất tài khoản quản trị iGen ERP",
    html: `<!doctype html><html lang="vi"><body style="margin:0;padding:24px;background:#f6f8fd;font-family:Arial,sans-serif;color:#071629">
      <main style="max-width:560px;margin:0 auto;padding:28px;border:1px solid #d8e2f0;border-radius:16px;background:#fff">
        <h1 style="margin:0 0 16px;font-size:22px">Tài khoản iGen ERP đã sẵn sàng</h1>
        <p>Xin chào ${name}, doanh nghiệp <strong>${company}</strong> đã được tạo với mã <strong>${companyCode}</strong>.</p>
        <p>Đặt mật khẩu để đăng nhập và sử dụng gói dịch vụ đã đăng ký. Liên kết có hiệu lực trong 7 ngày và chỉ dùng một lần.</p>
        <p style="margin:24px 0"><a href="${link}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#00adfc;color:#fff;text-decoration:none;font-weight:700">Đặt mật khẩu</a></p>
        <p style="font-size:13px;color:#475569">Nếu bạn không thực hiện đăng ký này, hãy bỏ qua email.</p>
      </main>
    </body></html>`,
  });
  if (!result.success) throw new Error(result.error || "Không gửi được email đặt mật khẩu.");
  return result;
}

export async function completeAccountSetup(token: string, password: string) {
  const passwordHash = await bcrypt.hash(password, 10);
  const result = await UserModel.updateOne({
    accountSetupTokenHash: hashToken(token),
    accountSetupTokenExpiresAt: { $gt: new Date() },
    $or: [{ password: { $exists: false } }, { password: null }],
  }, {
    $set: { password: passwordHash },
    $unset: { accountSetupTokenHash: 1, accountSetupTokenExpiresAt: 1 },
  });
  if (result.modifiedCount !== 1) {
    throw Object.assign(new Error("Liên kết đặt mật khẩu không hợp lệ, đã dùng hoặc đã hết hạn."), { statusCode: 400 });
  }
}
