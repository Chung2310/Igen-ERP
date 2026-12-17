// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CreateLeadModal } from "./CreateLeadModal";
import type { LeadSheetColumn } from "./leadSheetUtils";

afterEach(cleanup);

function custom(key: string, label: string, type: LeadSheetColumn["type"] = "text"): LeadSheetColumn {
  return { key: `intake:${key}`, answerKey: key, label, kind: "intake", type, editable: true, defaultWidth: 160 };
}
function open(columns: LeadSheetColumn[]) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<CreateLeadModal columns={columns} accounts={[]} conversations={[]} onClose={vi.fn()} onSave={onSave} />);
  return { form: within(screen.getByRole("dialog", { name: "Thêm Lead" })), onSave };
}

it("uses one system phone input for aliases even when the system column is hidden", async () => {
  const { form, onSave } = open([
    custom("ho_ten", "Họ và tên"), custom("so_dien_thoai", "Số điện thoại", "phone"), custom("sdt", "SĐT", "phone"),
  ]);
  expect(form.getAllByRole("textbox")).toHaveLength(2);
  fireEvent.change(form.getByLabelText("Họ và tên"), { target: { value: "Nguyễn Văn An" } });
  fireEvent.change(form.getByLabelText("Số điện thoại"), { target: { value: "0901234567" } });
  fireEvent.click(form.getByRole("button", { name: "Lưu Lead" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
    customerName: "Nguyễn Văn An", phone: "0901234567",
    answers: { ho_ten: "Nguyễn Văn An", so_dien_thoai: "0901234567", sdt: "0901234567" },
  })));
});

it("normalizes spacing and invisible characters so visually equal fields do not repeat", async () => {
  const { form, onSave } = open([
    custom("phone_copy", "Số\u200b  điện thoại", "phone"),
    { key: "phone", label: "Số điện thoại", kind: "system", type: "phone", editable: true, defaultWidth: 160 },
    custom("dia_chi", "Địa chỉ"), custom("address_copy", "Địa  chỉ"),
  ]);
  expect(form.getAllByRole("textbox")).toHaveLength(2);
  fireEvent.change(form.getByLabelText("Số điện thoại"), { target: { value: "0901234567" } });
  fireEvent.change(form.getByLabelText("Địa chỉ"), { target: { value: "Hà Nội" } });
  fireEvent.click(form.getByRole("button", { name: "Lưu Lead" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
    phone: "0901234567", answers: { phone_copy: "0901234567", dia_chi: "Hà Nội", address_copy: "Hà Nội" },
  })));
});

it("keeps a relative's phone separate from the customer's primary phone", async () => {
  const { form, onSave } = open([
    { key: "phone", label: "Số điện thoại", kind: "system", type: "phone", editable: true, defaultWidth: 160 },
    custom("so_dien_thoai_nguoi_than", "Số điện thoại người thân", "phone"),
  ]);
  fireEvent.change(form.getByLabelText("Số điện thoại"), { target: { value: "0901234567" } });
  fireEvent.change(form.getByLabelText("Số điện thoại người thân"), { target: { value: "0987654321" } });
  fireEvent.click(form.getByRole("button", { name: "Lưu Lead" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ phone: "0901234567", answers: { so_dien_thoai_nguoi_than: "0987654321" } })));
});

it("groups primary name, email and company aliases and saves all configured keys", async () => {
  const { form, onSave } = open([
    custom("ho_ten", "Họ tên"), custom("full_name", "Tên khách hàng"),
    custom("email", "Email", "email"), custom("mail", "E-mail", "email"),
    custom("cong_ty", "Công ty"), custom("doanh_nghiep", "Doanh nghiệp"),
  ]);
  expect(form.getAllByRole("textbox")).toHaveLength(3);
  fireEvent.change(form.getByLabelText("Họ và tên"), { target: { value: "Nguyễn Văn An" } });
  fireEvent.change(form.getByLabelText("Email"), { target: { value: "an@example.com" } });
  fireEvent.change(form.getByLabelText("Doanh nghiệp"), { target: { value: "Công ty An" } });
  fireEvent.click(form.getByRole("button", { name: "Lưu Lead" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
    customerName: "Nguyễn Văn An", email: "an@example.com", company: "Công ty An",
    answers: { ho_ten: "Nguyễn Văn An", full_name: "Nguyễn Văn An", email: "an@example.com", mail: "an@example.com", cong_ty: "Công ty An", doanh_nghiep: "Công ty An" },
  })));
});

it("maps an Excel contact column back to its existing system field", async () => {
  const { form, onSave } = open([
    custom("excel_so_dien_thoai", "Số điện thoại (Excel)", "phone"),
    { key: "phone", label: "Số điện thoại", kind: "system", type: "phone", editable: true, defaultWidth: 160 },
  ]);
  expect(form.getAllByRole("textbox")).toHaveLength(1);
  fireEvent.change(form.getByLabelText("Số điện thoại"), { target: { value: "0901234567" } });
  fireEvent.click(form.getByRole("button", { name: "Lưu Lead" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ phone: "0901234567", answers: { excel_so_dien_thoai: "0901234567" } })));
});
