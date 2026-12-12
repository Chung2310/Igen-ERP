import type { TabType } from '../../types';

export const globalSearchIndex = [
  { label: 'Tổng quan', tab: 'TỔNG QUAN' as TabType, keywords: 'tong quan dashboard kpi hieu suat bieu do' },
  { label: 'Sơ đồ tổ chức', tab: 'NHÂN SỰ' as TabType, subTab: 'SƠ ĐỒ TỔ CHỨC', keywords: 'hr so do to chuc nhan su phong ban' },
  { label: 'Giao Việc', tab: 'NHÂN SỰ' as TabType, subTab: 'Giao Việc', keywords: 'hr giao viec task list cong viec' },
  { label: 'Đào tạo e-Learning', tab: 'NHÂN SỰ' as TabType, subTab: 'ĐÀO TẠO', keywords: 'onboarding hoc tap dao tao kien thuc video' },
  { label: 'Danh mục Kho & Sản phẩm', tab: 'KHO & SẢN PHẨM' as TabType, subTab: 'DANH MỤC', keywords: 'kho hang san pham price danh muc gia ban' },
  { label: 'Nhập / Xuất kho hàng', tab: 'KHO & SẢN PHẨM' as TabType, subTab: 'NHẬP / XUẤT KHO', keywords: 'nhap kho xuat kho phieu nhap phieu xuat chung tu' },
  { label: 'Dự báo AI & cảnh báo tồn kho', tab: 'KHO & SẢN PHẨM' as TabType, subTab: 'DỰ BÁO AI', keywords: 'ai forecast du bao nhu cau canh bao' },
  { label: 'Phễu Khách hàng', tab: 'SALES CRM' as TabType, subTab: 'PHỄU KHÁCH HÀNG', keywords: 'crm phieu khach hang lead cold warm hot' },
  { label: 'Chatbot', tab: 'SALES CRM' as TabType, subTab: 'OMNI-INBOX CHAT', keywords: 'chatbot hop thu da kenh chat vip mailbox tro ly ai' },
];
