import { describe, expect, it } from "vitest";
import {
  calculateOrgChartZoom,
  calculateOrgChartFitZoom,
  calculateOrgChartGestureZoom,
  canScrollOrgChart,
  classifyOrgChartWheel,
  normalizeWheelDelta,
  resolveOrgChartWheelAction,
} from "./orgChartNavigation";

describe("calculateOrgChartFitZoom", () => {
  it("fits both wide and tall organization trees without a fixed starting percentage", () => {
    expect(calculateOrgChartFitZoom(800, 500, 1600, 400)).toBe(0.5);
    expect(calculateOrgChartFitZoom(800, 500, 400, 2000)).toBe(0.25);
    expect(calculateOrgChartFitZoom(800, 500, 200, 200)).toBe(1);
  });
});

describe("classifyOrgChartWheel", () => {
  it("treats ctrl-wheel as pinch zoom", () => {
    expect(classifyOrgChartWheel({ deltaX: 0, deltaY: -2, deltaMode: 0, ctrlKey: true })).toBe("zoom");
  });

  it("treats high-resolution vertical deltas as touchpad pan", () => {
    expect(classifyOrgChartWheel({ deltaX: 0, deltaY: 7.5, deltaMode: 0, ctrlKey: false })).toBe("pan");
  });

  it("treats horizontal movement as touchpad pan", () => {
    expect(classifyOrgChartWheel({ deltaX: 18, deltaY: 2, deltaMode: 0, ctrlKey: false })).toBe("pan");
  });

  it("treats line-based vertical wheel ticks as mouse zoom", () => {
    expect(classifyOrgChartWheel({ deltaX: 0, deltaY: 3, deltaMode: 1, ctrlKey: false })).toBe("zoom");
  });

  it("treats large pixel-based vertical wheel ticks as mouse zoom", () => {
    expect(classifyOrgChartWheel({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false })).toBe("zoom");
  });

  it("treats fractional large vertical pixel deltas as trackpad pan", () => {
    expect(classifyOrgChartWheel({ deltaX: 0, deltaY: 48.5, deltaMode: 0, ctrlKey: false })).toBe("pan");
  });
});

describe("resolveOrgChartWheelAction", () => {
  it("keeps fast trackpad momentum locked to pan during an active pan gesture", () => {
    expect(
      resolveOrgChartWheelAction({ deltaX: 0, deltaY: 65, deltaMode: 0, ctrlKey: false }, 1120, 1000)
    ).toBe("pan");
  });

  it("allows mouse wheel zoom after the pan lock window expires", () => {
    expect(
      resolveOrgChartWheelAction({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false }, 1400, 1000)
    ).toBe("zoom");
  });

  it("allows ctrl pinch zoom immediately even during an active pan lock", () => {
    expect(
      resolveOrgChartWheelAction({ deltaX: 0, deltaY: -4, deltaMode: 0, ctrlKey: true }, 1050, 1000)
    ).toBe("zoom");
  });
});

describe("normalizeWheelDelta", () => {
  it("normalizes pixel, line, and page delta modes", () => {
    expect(normalizeWheelDelta(5, 0)).toBe(5);
    expect(normalizeWheelDelta(2, 1)).toBe(32);
    expect(normalizeWheelDelta(1, 2, 600)).toBe(600);
  });
});

describe("calculateOrgChartZoom", () => {
  it("zooms proportionally and clamps the supported range", () => {
    expect(calculateOrgChartZoom(1, -20)).toBeGreaterThan(1);
    expect(calculateOrgChartZoom(1, -80)).toBeGreaterThan(calculateOrgChartZoom(1, -20));
    expect(calculateOrgChartZoom(1.49, -1000)).toBe(1.5);
    expect(calculateOrgChartZoom(0.51, 1000)).toBe(0.5);
    expect(calculateOrgChartZoom(0.3, 100, 0.01)).toBeLessThan(0.3);
    expect(calculateOrgChartZoom(0.3, 10000, 0.01)).toBe(0.01);
    expect(calculateOrgChartZoom(1, 0)).toBe(1);
  });
});

describe("calculateOrgChartGestureZoom", () => {
  it("scales from the gesture start zoom and clamps to supported bounds", () => {
    expect(calculateOrgChartGestureZoom(0.8, 1.25)).toBe(1);
    expect(calculateOrgChartGestureZoom(1.2, 2)).toBe(1.5);
    expect(calculateOrgChartGestureZoom(0.2, 0.01)).toBe(0.01);
    expect(calculateOrgChartGestureZoom(0.8, 0)).toBe(0.8);
  });
});

describe("canScrollOrgChart", () => {
  const middle = {
    scrollLeft: 50,
    scrollTop: 50,
    scrollWidth: 300,
    scrollHeight: 300,
    clientWidth: 100,
    clientHeight: 100,
  };

  it("allows chart panning while content remains in the gesture direction", () => {
    expect(canScrollOrgChart(middle, 0, 10)).toBe(true);
    expect(canScrollOrgChart(middle, -10, 0)).toBe(true);
  });

  it("releases scrolling to the parent at the matching boundary", () => {
    expect(canScrollOrgChart({ ...middle, scrollTop: 0 }, 0, -10)).toBe(false);
    expect(canScrollOrgChart({ ...middle, scrollTop: 200 }, 0, 10)).toBe(false);
  });
});
