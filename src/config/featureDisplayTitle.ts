import type { TabType } from '../types';

const FEATURE_TITLE_OVERRIDES: Partial<Record<TabType, string>> = {
  GYM: 'Quản lý chuỗi phòng Gym',
  'QUẢN LÝ Y TẾ': 'Quản lý Hệ thống Y tế',
  'TRỢ LÝ AI': 'Trợ lý AI',
};

export function getFeatureDisplayTitle(item: { label: TabType; title: string }): string {
  return FEATURE_TITLE_OVERRIDES[item.label] ?? item.title;
}
