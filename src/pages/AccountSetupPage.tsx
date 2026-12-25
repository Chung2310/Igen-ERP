import { InitialPasswordForm } from "../components/common/InitialPasswordForm";
import { useState } from "react";

const token = new URLSearchParams(window.location.hash.slice(1)).get("token") || "";
if (token) window.history.replaceState(null, "", window.location.pathname);

export default function AccountSetupPage() {
  const [complete, setComplete] = useState(false);

  async function save(password: string) {
    const response = await fetch("/api/v1/auth/complete-account-setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || "Không thể thiết lập mật khẩu.");
    window.history.replaceState(null, "", window.location.pathname);
    setComplete(true);
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface px-4 py-10 text-on-surface">
      <section className="w-full max-w-md space-y-5 rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 shadow-sm sm:p-7" aria-labelledby="account-setup-title">
        <header className="space-y-2">
          <p className="text-sm font-semibold text-primary">iGen ERP</p>
          <h1 id="account-setup-title" className="text-balance text-xl font-semibold">{complete ? "Tài khoản đã sẵn sàng" : "Đặt mật khẩu quản trị viên"}</h1>
          <p className="text-pretty text-sm text-on-surface-variant">
            {complete
              ? "Mật khẩu đã được lưu. Bạn có thể đăng nhập vào doanh nghiệp của mình."
              : "Tạo mật khẩu để đăng nhập bằng email đã dùng khi đăng ký gói."}
          </p>
        </header>

        {complete ? (
          <a href="/dang-nhap" className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            Đến trang đăng nhập
          </a>
        ) : !token ? (
          <div className="space-y-3">
            <p role="alert" className="rounded-xl border border-error bg-error-container px-3.5 py-3 text-sm text-on-error-container">Liên kết đặt mật khẩu không hợp lệ hoặc đã bị thiếu.</p>
            <a href="/bang-gia" className="text-sm font-medium text-primary underline underline-offset-2">Quay lại bảng giá</a>
          </div>
        ) : (
          <InitialPasswordForm onSave={save} />
        )}
      </section>
    </main>
  );
}
