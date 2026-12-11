import { useEffect, useRef, useState } from "react";
import { cn } from "../../modules/student-management/lib/utils";

export interface StickyHorizontalScrollbarProps {
  target: HTMLElement | null;
  className?: string;
  label?: string;
}

const ECHO_BUFFER_LIMIT = 16;
const ECHO_TOLERANCE_PX = 2;
const ACTIVE_SOURCE_TIMEOUT_MS = 180;

function recordProgrammaticWrite(buffer: number[], value: number) {
  buffer.push(value);
  if (buffer.length > ECHO_BUFFER_LIMIT) {
    buffer.splice(0, buffer.length - ECHO_BUFFER_LIMIT);
  }
}

function consumeMatchingEcho(buffer: number[], value: number): boolean {
  const idx = buffer.findIndex((item) => Math.abs(item - value) <= ECHO_TOLERANCE_PX);
  if (idx === -1) return false;
  buffer.splice(0, idx + 1);
  return true;
}

export function StickyHorizontalScrollbar({
  target,
  className,
  label = "Thanh cuộn ngang bảng",
}: StickyHorizontalScrollbarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const recentTargetWritesRef = useRef<number[]>([]);
  const recentBarWritesRef = useRef<number[]>([]);
  const activeSourceRef = useRef<"target" | "bar" | null>(null);
  const activeSourceTimerRef = useRef<number | null>(null);
  const [scrollWidth, setScrollWidth] = useState(0);
  const [hasOverflow, setHasOverflow] = useState(false);

  const claimActiveSource = (source: "target" | "bar") => {
    activeSourceRef.current = source;
    if (source === "target") {
      recentTargetWritesRef.current = [];
    } else {
      recentBarWritesRef.current = [];
    }
    if (activeSourceTimerRef.current !== null) {
      window.clearTimeout(activeSourceTimerRef.current);
    }
    activeSourceTimerRef.current = window.setTimeout(() => {
      activeSourceRef.current = null;
      activeSourceTimerRef.current = null;
    }, ACTIVE_SOURCE_TIMEOUT_MS);
  };

  useEffect(() => {
    if (!target) {
      setHasOverflow(false);
      setScrollWidth(0);
      return;
    }

    let measureFrameId: number | null = null;

    const measure = () => {
      const nextScrollWidth = Math.ceil(target.scrollWidth);
      const nextClientWidth = Math.ceil(target.clientWidth);
      const overflow = nextScrollWidth > nextClientWidth + 1;
      setHasOverflow((prev) => (prev === overflow ? prev : overflow));
      setScrollWidth((prev) => {
        const next = overflow ? nextScrollWidth : 0;
        return prev === next ? prev : next;
      });
      if (overflow && barRef.current) {
        const currentTargetLeft = target.scrollLeft;
        if (Math.abs(barRef.current.scrollLeft - currentTargetLeft) > 0.5) {
          recordProgrammaticWrite(recentBarWritesRef.current, currentTargetLeft);
          barRef.current.scrollLeft = currentTargetLeft;
        }
      }
    };

    const scheduleMeasure = () => {
      if (measureFrameId !== null) return;
      if (typeof requestAnimationFrame === "undefined") {
        measure();
        return;
      }
      measureFrameId = requestAnimationFrame(() => {
        measureFrameId = null;
        measure();
      });
    };

    const handleTargetUserInput = () => {
      claimActiveSource("target");
    };

    const handleTargetScroll = () => {
      const bar = barRef.current;
      if (!bar) return;
      if (activeSourceRef.current === "bar") return;
      const nextLeft = target.scrollLeft;
      if (consumeMatchingEcho(recentTargetWritesRef.current, nextLeft)) {
        return;
      }
      if (Math.abs(bar.scrollLeft - nextLeft) <= 0.5) return;
      recordProgrammaticWrite(recentBarWritesRef.current, nextLeft);
      bar.scrollLeft = nextLeft;
    };

    measure();
    target.addEventListener("scroll", handleTargetScroll, { passive: true });
    target.addEventListener("wheel", handleTargetUserInput, { passive: true });
    target.addEventListener("touchstart", handleTargetUserInput, { passive: true });
    target.addEventListener("pointerdown", handleTargetUserInput, { passive: true });
    window.addEventListener("resize", scheduleMeasure, { passive: true });

    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(scheduleMeasure);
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
        scheduleMeasure();
      });
      mutationObserver.observe(target, { childList: true });
    }

    return () => {
      if (measureFrameId !== null && typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(measureFrameId);
      }
      if (activeSourceTimerRef.current !== null) {
        window.clearTimeout(activeSourceTimerRef.current);
        activeSourceTimerRef.current = null;
      }
      activeSourceRef.current = null;
      target.removeEventListener("scroll", handleTargetScroll);
      target.removeEventListener("wheel", handleTargetUserInput);
      target.removeEventListener("touchstart", handleTargetUserInput);
      target.removeEventListener("pointerdown", handleTargetUserInput);
      window.removeEventListener("resize", scheduleMeasure);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [target]);

  useEffect(() => {
    if (!hasOverflow || !target || !barRef.current) return;
    const nextLeft = target.scrollLeft;
    if (Math.abs(barRef.current.scrollLeft - nextLeft) > 0.5) {
      recordProgrammaticWrite(recentBarWritesRef.current, nextLeft);
      barRef.current.scrollLeft = nextLeft;
    }
  }, [hasOverflow, scrollWidth, target]);

  if (!hasOverflow || !target) return null;

  const handleBarUserInput = () => {
    claimActiveSource("bar");
  };

  const handleBarScroll = () => {
    const bar = barRef.current;
    if (!bar || !target) return;
    if (activeSourceRef.current === "target") return;
    const nextLeft = bar.scrollLeft;
    if (consumeMatchingEcho(recentBarWritesRef.current, nextLeft)) {
      return;
    }
    if (Math.abs(target.scrollLeft - nextLeft) <= 0.5) return;
    recordProgrammaticWrite(recentTargetWritesRef.current, nextLeft);
    target.scrollLeft = nextLeft;
  };

  return (
    <div
      className={cn(
        "sticky bottom-0 z-10 border-t border-outline-variant/60 bg-surface-container-lowest py-1",
        className,
      )}
    >
      <div
        ref={barRef}
        role="region"
        aria-label={label}
        tabIndex={0}
        onScroll={handleBarScroll}
        onWheel={handleBarUserInput}
        onTouchStart={handleBarUserInput}
        onPointerDown={handleBarUserInput}
        className="visible-scrollbar-horizontal overscroll-x-contain w-full overflow-x-auto overflow-y-hidden focus-visible:outline-2 focus-visible:outline-primary"
      >
        <div
          style={{ width: `${scrollWidth}px`, height: "1px" }}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
