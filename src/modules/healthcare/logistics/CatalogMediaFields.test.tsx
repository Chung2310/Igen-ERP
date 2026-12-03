// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CatalogMediaFields from "./CatalogMediaFields";

afterEach(() => {
  cleanup();
});

describe("CatalogMediaFields", () => {
  it("renders Vietnamese empty states and custom triggers without native file labels", () => {
    render(
      <CatalogMediaFields
        documents={[]}
        onImage={vi.fn()}
        onDocuments={vi.fn()}
      />,
    );

    expect(screen.getByText("Chưa có ảnh")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Chọn ảnh" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Chụp ảnh" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Chọn tệp đính kèm/ }),
    ).toBeTruthy();
    expect(screen.getByText("Chưa có tệp tài liệu nào đính kèm.")).toBeTruthy();
  });

  it("handles selecting and removing product image independently of documents", () => {
    const onImage = vi.fn();
    const photo = new File(["img"], "bang-keo.png", { type: "image/png" });

    const { rerender } = render(
      <CatalogMediaFields
        documents={[]}
        onImage={onImage}
        onDocuments={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Tải ảnh lên"), {
      target: { files: [photo] },
    });
    expect(onImage).toHaveBeenCalledWith(photo);

    rerender(
      <CatalogMediaFields
        image={photo}
        documents={[]}
        onImage={onImage}
        onDocuments={vi.fn()}
      />,
    );

    expect(screen.getByRole("status").textContent).toContain("bang-keo.png");
    expect(screen.getByText("Chưa có tệp tài liệu nào đính kèm.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Bỏ ảnh đã chọn" }));
    expect(onImage).toHaveBeenCalledWith(undefined);
  });

  it("merges newly selected CO/CQ documents and removes individual items", () => {
    const onDocuments = vi.fn();
    const doc1 = new File(["pdf1"], "co-cq-1.pdf", { type: "application/pdf" });
    const doc2 = new File(["pdf2"], "hdsd.pdf", { type: "application/pdf" });

    const { rerender } = render(
      <CatalogMediaFields
        documents={[doc1]}
        onImage={vi.fn()}
        onDocuments={onDocuments}
      />,
    );

    fireEvent.change(screen.getByLabelText("Đính kèm tệp"), {
      target: { files: [doc1, doc2] },
    });
    expect(onDocuments).toHaveBeenCalledWith([doc1, doc2]);

    rerender(
      <CatalogMediaFields
        documents={[doc1, doc2]}
        onImage={vi.fn()}
        onDocuments={onDocuments}
      />,
    );

    expect(
      screen.getByRole("list", { name: "Danh sách tệp tài liệu đã chọn" }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Bỏ tệp 1: co-cq-1.pdf" }),
    );
    expect(onDocuments).toHaveBeenCalledWith([doc2]);
  });
});
