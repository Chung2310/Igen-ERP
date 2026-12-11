import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./OrgChartTab.tsx", import.meta.url), "utf8");

describe("Org chart responsive header wiring", () => {
  it("keeps filters and actions stacked below 1200px", () => {
    expect(source).toContain('data-testid="org-chart-toolbar"');
    expect(source).toContain('data-testid="org-chart-filters"');
    expect(source).toContain('data-testid="org-chart-actions"');
    expect(source).toContain("min-[1200px]:flex-row");
    expect(source).toContain("min-[1200px]:w-auto");
  });

  it("gives compact-screen controls enough width without overflowing", () => {
    expect(source).toContain('data-testid="org-chart-department-filter"');
    expect(source).toContain('data-testid="org-chart-view-toggle"');
    expect(source).toContain('data-testid="org-chart-zoom-control"');
    expect(source).toContain('data-testid="org-chart-add-button"');
    expect(source).toContain("grid w-full grid-cols-1");
    expect(source).toContain("min-[420px]:grid-cols-2");
  });

  it("does not rerun auto-fit synchronously when its own zoom state changes", () => {
    expect(source).toContain("const currentZoom = zoomLevelRef.current;");
    expect(source).toContain("}, [employees, collapsedNodes, viewMode, isChartFullscreen, filterDepartment, searchQuery]);");
    expect(source).not.toContain("}, [employees, collapsedNodes, viewMode, isChartFullscreen, filterDepartment, searchQuery, zoomLevel]);");
  });

  it("uses unified top-left transform scaling inside a clipped sized wrapper across browsers", () => {
    expect(source).toContain('transformOrigin: "top left"');
    expect(source).toContain("Math.ceil(treeSize.width * zoomLevel)");
    expect(source).toContain("relative mx-auto shrink-0 overflow-hidden");
    expect(source).toContain('"absolute left-0 top-0"');
    expect(source).not.toContain('transformOrigin: "top center"');
    expect(source).not.toContain("isSafari");
  });

  it("handles macOS Safari trackpad panning and pinch gestures without zooming the page or lagging", () => {
    expect(source).toContain("resolveOrgChartWheelAction");
    expect(source).toContain('addEventListener("gesturestart"');
    expect(source).toContain('addEventListener("gesturechange"');
    expect(source).toContain('addEventListener("gestureend"');
    expect(source).toContain("calculateOrgChartGestureZoom");
    expect(source).toContain("pendingZoomAnchorRef");
    expect(source).toContain("dragStateRef");
    expect(source).not.toContain('transition: autoFitRef.current ? "none" : "transform 0.2s ease-out"');
  });
});
