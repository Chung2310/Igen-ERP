import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { cn } from "../../../../student-management/lib/utils";
import { secondaryBtnClass } from "./crmFormStyles";

export const leadActionItemClass = "flex min-h-9 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-on-surface hover:bg-surface-container-low focus-visible:outline-1 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
export const leadDangerActionClass = cn(leadActionItemClass, "border-t border-outline-variant rounded-t-none text-error hover:bg-error-container");

const iconOnlyBtnClass = "inline-flex size-8 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-1 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";

/** Native popover supplies top-layer rendering, outside dismissal and Escape handling. */
export function LeadActionMenu({ label, ariaLabel, disabled, iconOnly, children, className }: {
  label: string; ariaLabel?: string; disabled?: boolean; iconOnly?: boolean; className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => { panel.current?.hidePopover?.(); setOpen(false); };

  useLayoutEffect(() => {
    if (!open || !panel.current || !trigger.current) return;
    const element = panel.current;
    element.showPopover?.();
    const anchor = trigger.current.getBoundingClientRect();
    const height = element.getBoundingClientRect().height;
    const left = Math.max(8, Math.min(anchor.right - element.offsetWidth, window.innerWidth - element.offsetWidth - 8));
    const top = anchor.bottom + height + 8 <= window.innerHeight ? anchor.bottom + 4 : Math.max(8, anchor.top - height - 4);
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
    element.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")?.focus();
    const dismiss = (event: Event) => {
      if (event.type === "scroll" && event.target instanceof Node && element.contains(event.target)) return;
      close();
    };
    window.addEventListener("resize", dismiss);
    document.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("resize", dismiss);
      document.removeEventListener("scroll", dismiss, true);
    };
  }, [open]);

  return <>
    <button ref={trigger} type="button" disabled={disabled} aria-label={ariaLabel || label} title={iconOnly ? (ariaLabel || label) : undefined} aria-expanded={open}
      aria-controls={id} popoverTarget={id} popoverTargetAction="show" onClick={event => { if (open) { event.preventDefault(); close(); } else setOpen(true); }}
      className={cn(iconOnly ? iconOnlyBtnClass : secondaryBtnClass, "disabled:cursor-not-allowed disabled:opacity-50", className)}>
      {iconOnly ? <MoreHorizontal aria-hidden="true" className="size-4 shrink-0" /> : <>{label}<ChevronDown aria-hidden="true" className="size-3.5 shrink-0" /></>}
    </button>
    <div ref={panel} id={id} popover="auto" role="group" aria-label={ariaLabel || label}
      onToggle={event => { if ((event.nativeEvent as ToggleEvent).newState === "closed") setOpen(false); }}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation(); }}
      className="fixed inset-auto m-0 max-h-96 w-72 max-w-full overflow-y-auto rounded-xl border border-outline-variant bg-surface-container-lowest p-1.5 text-on-surface shadow-lg">
      {open && children(close)}
    </div>
  </>;
}
