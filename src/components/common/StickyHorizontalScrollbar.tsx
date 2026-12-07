import { useEffect, useRef, useState } from "react";
import { cn } from "../../modules/student-management/lib/utils";

export interface StickyHorizontalScrollbarProps {
  target: HTMLElement | null;
  className?: string;
  label?: string;
}

export function StickyHorizontalScrollbar({
  target,
  className,
  label = "Thanh cuộn ngang bảng",
}: StickyHorizontalScrollbarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const syncingRef = useRef<"bar" | "target" | null>(null);
  const [scrollWidth, setScrollWidth] = useState(0);
  const [hasOverflow, setHasOverflow] = useState(false);

  useEffect(() => {
    if (!target) {
      setHasOverflow(false);
      setScrollWidth(0);
      return;
    }

    const measure = () => {
      const nextScrollWidth = Math.ceil(target.scrollWidth);
      const nextClientWidth = Math.ceil(target.clientWidth);
      const overflow = nextScrollWidth > nextClientWidth + 1;
      setHasOverflow(overflow);
      setScrollWidth(overflow ? nextScrollWidth : 0);
      if (overflow && barRef.current && syncingRef.current !== "bar") {
        if (Math.abs(barRef.current.scrollLeft - target.scrollLeft) > 0.5) {
          syncingRef.current = "target";
          barRef.current.scrollLeft = target.scrollLeft;
          syncingRef.current = null;
        }
      }
    };

    const handleTargetScroll = () => {
      const bar = barRef.current;
      if (!bar || syncingRef.current === "bar") return;
      if (Math.abs(bar.scrollLeft - target.scrollLeft) <= 0.5) return;
      syncingRef.current = "target";
      bar.scrollLeft = target.scrollLeft;
      syncingRef.current = null;
    };

    measure();
    target.addEventListener("scroll", handleTargetScroll, { passive: true });
    window.addEventListener("resize", measure);

    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(measure);
      resizeObserver.observe(target);
      if (target.firstElementChild) {
        resizeObserver.observe(target.firstElementChild);
      }
    }

    let mutationObserver: MutationObserver | undefined;
    if (typeof MutationObserver !== "undefined") {
      mutationObserver = new MutationObserver(() => {
        if (resizeObserver && target.firstElementChild) {
          resizeObserver.observe(target.firstElementChild);
        }
        measure();
      });
      mutationObserver.observe(target, { childList: true, subtree: true });
    }

    return () => {
      target.removeEventListener("scroll", handleTargetScroll);
      window.removeEventListener("resize", measure);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [target]);

  useEffect(() => {
    if (!hasOverflow || !target || !barRef.current) return;
    if (Math.abs(barRef.current.scrollLeft - target.scrollLeft) > 0.5) {
      syncingRef.current = "target";
      barRef.current.scrollLeft = target.scrollLeft;
      syncingRef.current = null;
    }
  }, [hasOverflow, scrollWidth, target]);

  if (!hasOverflow || !target) return null;

  const handleBarScroll = () => {
    const bar = barRef.current;
    if (!bar || !target || syncingRef.current === "target") return;
    if (Math.abs(target.scrollLeft - bar.scrollLeft) <= 0.5) return;
    syncingRef.current = "bar";
    target.scrollLeft = bar.scrollLeft;
    syncingRef.current = null;
  };

  return (
    <div
      className={cn(
        "sticky bottom-0 z-10 bg-surface-container-lowest/95 py-1 backdrop-blur-xs",
        className,
      )}
    >
      <div
        ref={barRef}
        role="region"
        aria-label={label}
        tabIndex={0}
        onScroll={handleBarScroll}
        className="visible-scrollbar-horizontal w-full overflow-x-auto overflow-y-hidden focus-visible:outline-2 focus-visible:outline-primary"
      >
        <div
          style={{ width: `${scrollWidth}px`, height: "1px" }}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
