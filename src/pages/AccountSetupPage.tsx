import { useState, type FormEvent } from "react";

const token = new URLSearchParams(window.location.hash.slice(1)).get("token") || "";
if (token) window.history.replaceState(null, "", window.location.pathname);

export default function AccountSetupPage() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (password !== confirmPassword) {
      setError("Mật khẩu xác nhận chưa khớp.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/auth/complete-account-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "Không thể thiết lập mật khẩu.");
      window.history.replaceState(null, "", window.location.pathname);
      setComplete(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể thiết lập mật khẩu.");
    } finally {
      setBusy(false);
    }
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
          <form onSubmit={event => void submit(event)} className="space-y-4">
            <label htmlFor="account-setup-password" className="block text-sm font-medium text-on-surface">
              Mật khẩu mới
              <input id="account-setup-password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={password} onChange={event => setPassword(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-outline-variant bg-surface px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none" />
            </label>
            <label htmlFor="account-setup-confirm" className="block text-sm font-medium text-on-surface">
              Nhập lại mật khẩu
              <input id="account-setup-confirm" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-outline-variant bg-surface px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none" />
            </label>
            <p className="text-xs text-on-surface-variant">Mật khẩu cần có ít nhất 8 ký tự.</p>
            {error && <p role="alert" className="rounded-xl border border-error bg-error-container px-3.5 py-3 text-sm text-on-error-container">{error}</p>}
            <button type="submit" disabled={busy} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60">
              {busy ? "Đang lưu mật khẩu…" : "Lưu mật khẩu"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
