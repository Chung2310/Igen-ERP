export function dateLabel(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(date);
}

export const inputClass =
  "min-h-9 w-full min-w-0 rounded-md border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-sm font-normal text-on-surface outline-none placeholder:text-on-surface-variant/60 focus:border-primary";
export const secondaryButtonClass =
  "inline-flex min-h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-xs font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
export const panelClass =
  "min-w-0 rounded-md border border-outline-variant bg-surface-container-lowest p-3 shadow-xs sm:p-4";
