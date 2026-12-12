// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { StickyHorizontalScrollbar } from "./StickyHorizontalScrollbar";

afterEach(() => {
  cleanup();
});

function setScrollMetrics(el: HTMLElement, { clientWidth, scrollWidth }: { clientWidth: number; scrollWidth: number }) {
  Object.defineProperty(el, "clientWidth", { configurable: true, value: clientWidth });
  Object.defineProperty(el, "scrollWidth", { configurable: true, value: scrollWidth });
}

function Harness({ clientWidth, scrollWidth }: { clientWidth: number; scrollWidth: number }) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return (
    <div>
      <div
        data-testid="table-scroll"
        ref={(node) => {
          if (node) setScrollMetrics(node, { clientWidth, scrollWidth });
          setTarget(node);
        }}
      >
        <table>
          <tbody>
            <tr>
              <td>Nội dung bảng</td>
            </tr>
          </tbody>
        </table>
      </div>
      <StickyHorizontalScrollbar target={target} />
    </div>
  );
}

describe("StickyHorizontalScrollbar", () => {
  it("hides when table fits inside viewport without horizontal overflow", () => {
    render(<Harness clientWidth={900} scrollWidth={900} />);
    expect(screen.queryByRole("region", { name: "Thanh cuộn ngang bảng" })).toBeNull();
  });

  it("renders when table overflows horizontally and syncs scrollLeft in both directions", () => {
    render(<Harness clientWidth={800} scrollWidth={1280} />);
    const tableScroll = screen.getByTestId("table-scroll");
    const bar = screen.getByRole("region", { name: "Thanh cuộn ngang bảng" });

    expect(bar.firstElementChild?.getAttribute("style")).toContain("width: 1280px");

    bar.scrollLeft = 240;
    fireEvent.scroll(bar);
    expect(tableScroll.scrollLeft).toBe(240);

    tableScroll.scrollLeft = 410;
    fireEvent.scroll(tableScroll);
    expect(bar.scrollLeft).toBe(410);
  });

  it("ignores delayed async echo scroll events so dragging the bar never snaps back", () => {
    render(<Harness clientWidth={800} scrollWidth={1280} />);
    const tableScroll = screen.getByTestId("table-scroll");
    const bar = screen.getByRole("region", { name: "Thanh cuộn ngang bảng" });

    bar.scrollLeft = 240;
    fireEvent.scroll(bar);
    expect(tableScroll.scrollLeft).toBe(240);

    // User continues dragging the bar before the target's async scroll echo at 240 fires.
    bar.scrollLeft = 280;
    fireEvent.scroll(tableScroll);

    expect(bar.scrollLeft).toBe(280);
  });

  it("does not snap back during rapid trackpad momentum scrolling with out-of-order bar echoes", () => {
    render(<Harness clientWidth={800} scrollWidth={1280} />);
    const tableScroll = screen.getByTestId("table-scroll");
    const bar = screen.getByRole("region", { name: "Thanh cuộn ngang bảng" });

    // Simulate rapid trackpad momentum scroll on the table.
    fireEvent.wheel(tableScroll, { deltaX: 18 });
    tableScroll.scrollLeft = 18;
    fireEvent.scroll(tableScroll);
    tableScroll.scrollLeft = 36;
    fireEvent.scroll(tableScroll);
    tableScroll.scrollLeft = 64;
    fireEvent.scroll(tableScroll);

    // Delayed async echo from an earlier programmatic bar write fires at 18.
    bar.scrollLeft = 18;
    fireEvent.scroll(bar);

    expect(tableScroll.scrollLeft).toBe(64);
  });
});
