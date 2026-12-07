// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PricingComparisonTable } from "./PricingComparisonTable";

afterEach(cleanup);

it("renders the Zalo-style plan comparison table with all groups, plan headers, and accessible tooltips", () => {
  render(<PricingComparisonTable />);

  const table = screen.getByRole("table", { name: "So sánh quyền lợi các gói iGen ERP" });
  expect(table).not.toBeNull();
  expect(table.id).toBe("so-sanh-quyen-loi");

  expect(screen.getByRole("heading", { name: "So sánh quyền lợi gói" })).not.toBeNull();
  expect(screen.getByRole("columnheader", { name: "Cơ bản" })).not.toBeNull();
  expect(screen.getByRole("columnheader", { name: "Nâng cao" })).not.toBeNull();
  expect(screen.getByRole("columnheader", { name: "Toàn diện" })).not.toBeNull();

  for (const groupTitle of [
    "Nền tảng và quản trị",
    "Nhân sự, khách hàng và tài chính",
    "Marketing và hộp thư đa kênh",
    "Trợ lý AI, credit và lưu trữ",
    "Gói ngành và dịch vụ",
  ]) {
    expect(screen.getByRole("heading", { name: groupTitle })).not.toBeNull();
  }

  const tooltipButton = screen.getByRole("button", { name: /Giải thích: Credit Trợ lý AI/ });
  const tooltipId = tooltipButton.getAttribute("aria-describedby");
  expect(tooltipId).toBeTruthy();
  expect(document.getElementById(tooltipId ?? "")?.getAttribute("role")).toBe("tooltip");

  expect(screen.getByText("500 / tháng")).not.toBeNull();
  expect(screen.getByText("1.000 / tháng")).not.toBeNull();
  expect(screen.getByText("2.000 / tháng")).not.toBeNull();
  expect(screen.getByText("58 / tháng")).not.toBeNull();
  expect(screen.getByText("220 / tháng")).not.toBeNull();
  expect(screen.getByText("640 / tháng")).not.toBeNull();
});
