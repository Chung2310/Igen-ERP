// @vitest-environment jsdom
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TemplateEditor } from "./ContractTemplateTools";

afterEach(cleanup);

it("replaces only the targeted dotted blank and keeps adjacent fields intact", () => {
  const changed = vi.fn();
  render(<TemplateEditor word template={"Họ tên: .........   Số: ………/2027"} inputClass="" buttonClass="" onChange={changed}/>);
  const editor = screen.getByLabelText("Nội dung mẫu") as HTMLTextAreaElement;
  editor.setSelectionRange(11, 11);
  fireEvent.click(screen.getByRole("button", { name: "Tên khách hàng" }));
  expect(changed).toHaveBeenCalledWith("Họ tên: {{khach}}   Số: ………/2027");
  expect(screen.getByRole("button", { name: "Khoản phí 1" }).draggable).toBe(true);
});

it("lets staff select existing content and map it to readable fields without typing template codes", () => {
  const changed = vi.fn();
  function Example() {
    const [text, setText] = useState("An 0123 {{phi}}");
    return <TemplateEditor word template={text} inputClass="" buttonClass="" onChange={next => { changed(next); setText(next); }} />;
  }
  render(<Example/>);
  const editor = screen.getByLabelText("Nội dung mẫu") as HTMLTextAreaElement;
  editor.setSelectionRange(0, 2);
  fireEvent.click(screen.getByRole("button", { name: "Tên khách hàng" }));
  expect(editor.value).toBe("【Tên khách hàng】 0123 【Tổng phí】");
  const index = editor.value.indexOf("0123");
  editor.setSelectionRange(index, index + 4);
  fireEvent.click(screen.getByRole("button", { name: /Tạo thông tin mới/ }));
  fireEvent.change(screen.getByLabelText("Tên thông tin"), { target: { value: "Số căn cước" } });
  fireEvent.click(screen.getByRole("button", { name: "Chèn vào mẫu" }));
  expect(changed).toHaveBeenLastCalledWith("{{khach}} {{them:Số căn cước}} {{phi}}");
});
