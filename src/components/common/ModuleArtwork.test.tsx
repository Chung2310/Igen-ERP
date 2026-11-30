import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TabType } from "../../types";
import { ModuleArtwork } from "./ModuleArtwork";

const launcherModules: TabType[] = [
  "GYM",
  "TRỢ LÝ KIẾN TRÚC",
  "BÁO GIÁ",
  "TỔNG QUAN",
  "TRỢ LÝ AI",
  "NHÂN SỰ",
  "ĐỐI TÁC LAO ĐỘNG",
  "ĐỐI TÁC",
  "KHO & SẢN PHẨM",
  "SỬA CHỮA & BẢO HÀNH",
  "QUẢN LÝ HỌC VIÊN",
  "QUẢN LÝ Y TẾ",
  "QUẢN LÝ LAO ĐỘNG",
  "QUẢN LÝ KHÁCH HÀNG",
  "BÁN LẺ",
  "ĐỐI TÁC BÁN LẺ",
  "TÀI CHÍNH",
  "CHIẾN DỊCH NỘI DUNG",
  "OMNI INBOX",
  "MARKETING",
  "KHO TRI THỨC",
  "VĂN BẢN PHÁP LUẬT",
  "TÍCH HỢP MARKETING",
  "GÓI AI & LƯỢT SỬ DỤNG",
  "QUẢN LÝ TÀI NGUYÊN",
  "TRÒ CHUYỆN",
  "PHÂN TÍCH & BÁO CÁO",
  "QUẢN TRỊ USER",
  "CÀI ĐẶT",
];

describe("ModuleArtwork", () => {
  it("gives every launcher module distinct artwork", () => {
    const rendered = launcherModules.map((module) => renderToStaticMarkup(<ModuleArtwork module={module} />));
    const fallback = renderToStaticMarkup(<ModuleArtwork module={"__unknown__" as TabType} />);
    expect(new Set(rendered).size).toBe(launcherModules.length);
    expect(rendered).not.toContain(fallback);
  });

  it("uses ERP-MOBILE gradient tiles (56x56, rx=15.5) with white pictograms", () => {
    const hr = renderToStaticMarkup(<ModuleArtwork module="NHÂN SỰ" />);
    expect(hr).toContain('viewBox="0 0 56 56"');
    expect(hr).toContain('rx="15.5"');
    expect(hr).toContain("<linearGradient");
    expect(hr).toContain('stop-color="#FF8452"');
    expect(hr).toContain('fill="#FFFFFF"');
    expect(hr).not.toContain('class="lucide');
    const chat = renderToStaticMarkup(<ModuleArtwork module="TRÒ CHUYỆN" />);
    expect(chat).toContain('stop-color="#8E62FF"');
    expect(chat).toContain("M18.5 14.5H37.5");
  });

  it("keeps Báo giá and Tài chính visually distinct", () => {
    const quotation = renderToStaticMarkup(<ModuleArtwork module="BÁO GIÁ" />);
    const finance = renderToStaticMarkup(<ModuleArtwork module="TÀI CHÍNH" />);
    expect(quotation).toContain('stop-color="#22CA7E"');
    expect(finance).toContain('stop-color="#2D9CDB"');
    expect(quotation).not.toBe(finance);
  });
});
