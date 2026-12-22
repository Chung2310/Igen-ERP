import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./KanbanTab.tsx", import.meta.url), "utf8");

describe("Kanban mobile header wiring", () => {
  it("places the horizontally scrollable view navigation before the controls", () => {
    const tabs = source.indexOf('data-testid="kanban-view-tabs"');
    const controls = source.indexOf('data-testid="kanban-header-controls"');
    expect(tabs).toBeGreaterThan(-1);
    expect(controls).toBeGreaterThan(tabs);
    const navigation = source.slice(tabs, controls);
    expect(navigation).toContain('aria-label="Chế độ xem công việc"');
    expect(navigation).toContain("overflow-x-auto");
    expect(source).not.toContain('aria-label="Cuộn tab sang trái"');
    expect(source).not.toContain('aria-label="Cuộn tab sang phải"');
  });

  it("stacks the header on mobile and allows the filter and actions to wrap", () => {
    const header = source.slice(source.indexOf('id="job_delegation_kanban"'), source.indexOf('data-testid="kanban-manager-actions"') + 120);
    expect(header).toMatch(/flex-col[^"]*lg:flex-row/);
    expect(header).toMatch(/data-testid="kanban-header-controls"[^>]+flex-wrap/);
    expect(header).toMatch(/data-testid="kanban-person-filter"[^>]+w-full[^>]+sm:w-44/);
    expect(header).toMatch(/data-testid="kanban-manager-actions"[^>]+flex-wrap/);
  });

  it("keeps the selected tab visible in the mobile scroller", () => {
    expect(source).toContain("tabRefs");
    expect(source).toContain("selectKanbanViewTab");
    expect(source).toContain('scrollIntoView({');
    expect(source).toContain('behavior: "smooth"');
    expect(source).toContain('block: "nearest"');
    expect(source).toContain('inline: "nearest"');
    expect(source).toContain("tabRefs.current[vt] = element");
    expect(source).toContain("onClick={() => selectKanbanViewTab(vt)}");
  });
});
