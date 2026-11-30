import { useEffect, useRef, useState } from "react";
import { cn } from "../../modules/student-management/lib/utils";

export type AssistantStudioHeroSlide = {
  src: string;
  alt: string;
};

const DEFAULT_INTERVAL_MS = 3000;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function AssistantStudioHeroSlideshow({
  slides,
  intervalMs = DEFAULT_INTERVAL_MS,
  className,
}: {
  slides: readonly AssistantStudioHeroSlide[];
  intervalMs?: number;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    const element = containerRef.current;
    if (!element || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver(
      entries => {
        setIsVisible(entries.some(entry => entry.isIntersecting));
      },
      { threshold: 0.1 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [slides]);

  useEffect(() => {
    if (slides.length <= 1 || !isVisible || prefersReducedMotion()) return;
    const timerId = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      setActiveIndex(current => (current + 1) % slides.length);
    }, intervalMs);
    return () => window.clearInterval(timerId);
  }, [slides.length, intervalMs, isVisible]);

  if (slides.length === 0) return null;

  const safeIndex = activeIndex % slides.length;

  return (
    <div ref={containerRef} className={cn("grid w-full max-w-2xl place-items-center", className)}>
      {slides.map((slide, index) => {
        const isActive = index === safeIndex;
        return (
          <img
            key={slide.src}
            src={slide.src}
            alt={isActive ? slide.alt : ""}
            aria-hidden={isActive ? undefined : true}
            width="1536"
            height="1024"
            decoding="async"
            className={cn(
              "col-start-1 row-start-1 h-auto max-h-[38dvh] w-full object-contain drop-shadow-xs transition-opacity duration-500 ease-out motion-reduce:transition-none",
              isActive ? "opacity-100" : "pointer-events-none opacity-0",
            )}
          />
        );
      })}
    </div>
  );
}
