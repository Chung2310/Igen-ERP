import type { SocialIntegration } from "../../services/socialIntegrationService";

export function ConnectionStatus({ item }: { item: SocialIntegration }) {
  const connected = item.isConnected !== false;
  const health = connected && item.platform === "Facebook" ? (item.facebookReconnectRequired ? "reconnect" : item.facebookPublishHealth) : undefined;
  const warning = health === "reconnect" || health === "unverified";
  const label = health === "reconnect" ? "Cần kết nối lại Facebook"
    : health === "unverified" ? "Chưa xác minh quyền đăng"
    : connected ? "Đã kết nối" : "Chưa kết nối";
  const tone = health === "reconnect" ? "bg-error/10 text-error"
    : connected && !warning ? "bg-primary/10 text-primary"
    : "border border-outline-variant bg-surface-container-lowest text-on-surface-variant";
  return (
    <span className={`max-w-32 shrink-0 rounded-full px-3 py-1 text-center text-xs font-medium ${tone}`}>
      {label}
    </span>
  );
}

export function FacebookReconnectNotice({ items, onLogin }: { items: SocialIntegration[]; onLogin: () => void }) {
  const pages = items.filter(item => item.platform === "Facebook" && item.isConnected !== false && (item.facebookReconnectRequired || item.facebookPublishHealth === "reconnect"));
  if (!pages.length) return null;

  return (
    <div className="flex flex-col items-start gap-3 rounded-xl border border-error/20 bg-error/5 p-4 sm:flex-row sm:items-center">
      <div role="status" className="min-w-0 flex-1 text-sm text-on-surface">
        <p className="font-semibold text-error">Cần đăng nhập lại Facebook</p>
        <p className="mt-1 wrap-anywhere text-pretty">
          Quyền đăng bài đã hết hạn hoặc không còn hợp lệ với {pages.map(page => page.displayName || page.username).join(", ")}.
          Hãy đăng nhập lại và cấp quyền cho {pages.length === 1 ? "Trang này" : "các Trang này"}.
        </p>
      </div>
      <button
        type="button"
        onClick={onLogin}
        className="inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        Đăng nhập lại Facebook
      </button>
    </div>
  );
}
