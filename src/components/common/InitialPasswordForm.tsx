import { useState, type FormEvent } from "react";

export function InitialPasswordForm({ onSave }: { onSave: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
      await onSave(password);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể thiết lập mật khẩu.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={event => void submit(event)} className="space-y-4">
      <label htmlFor="account-setup-password" className="block text-sm font-medium text-on-surface">
        Mật khẩu mới
        <input id="account-setup-password" aria-describedby="account-setup-hint" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={password} onChange={event => setPassword(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-outline-variant bg-surface px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" />
      </label>
      <label htmlFor="account-setup-confirm" className="block text-sm font-medium text-on-surface">
        Nhập lại mật khẩu
        <input id="account-setup-confirm" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-outline-variant bg-surface px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" />
      </label>
      <p id="account-setup-hint" className="text-xs text-on-surface-variant">Mật khẩu cần có ít nhất 8 ký tự.</p>
      {error && <p role="alert" className="rounded-xl border border-error bg-error-container px-3.5 py-3 text-sm text-on-error-container">{error}</p>}
      <button type="submit" disabled={busy} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60">
        {busy ? "Đang lưu mật khẩu…" : "Lưu mật khẩu"}
      </button>
    </form>
  );
}
