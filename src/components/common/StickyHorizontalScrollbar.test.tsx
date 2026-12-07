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
});
