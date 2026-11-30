import { useId, type ReactNode } from "react";
import type { TabType } from "../../types";

type ArtworkProps = { module: TabType; className?: string };

export type ModuleIconPalette = {
  from: string;
  to: string;
  accent: string;
};

/**
 * Maps web ERP TabType to the shared mobile icon slug (synced with ERP-MOBILE/src/components/ModuleAppIcons.tsx).
 * New web-only slugs follow the exact same 56x56 / rx="15.5" structure so they can be copied straight back to mobile.
 */
export const MODULE_ICON_SLUGS: Partial<Record<TabType, string>> = {
  // Synced 1:1 with ERP-MOBILE
  "GÓI AI & LƯỢT SỬ DỤNG": "ai-plans",
  "QUẢN TRỊ USER": "users",
  "NHÂN SỰ": "hr",
  "QUẢN LÝ LAO ĐỘNG": "worker-management",
  "QUẢN LÝ HỌC VIÊN": "student-management",
  "QUẢN LÝ TÀI NGUYÊN": "resources",
  "TÀI NGUYÊN": "resources",
  "BÁO GIÁ": "quotes",
  "KHO & SẢN PHẨM": "inventory",
  "BÁN LẺ": "retail-sales",
  "SỬA CHỮA & BẢO HÀNH": "repair-warranty",
  "ĐỐI TÁC": "student-partners",
  "ĐỐI TÁC LAO ĐỘNG": "labor-partners",
  "ĐỐI TÁC BÁN LẺ": "retail-partners",

  // Extended web modules (ready to port back to ERP-MOBILE)
  "GYM": "gym",
  "TRỢ LÝ KIẾN TRÚC": "architect-assistant",
  "TỔNG QUAN": "overview",
  "TRỢ LÝ AI": "ai-assistant",
  "QUẢN LÝ Y TẾ": "healthcare",
  "QUẢN LÝ KHÁCH HÀNG": "customer-management",
  "TÀI CHÍNH": "finance",
  "CHIẾN DỊCH NỘI DUNG": "social-marketing",
  "OMNI INBOX": "omni-inbox",
  "MARKETING": "marketing",
  "KHO TRI THỨC": "company-knowledge",
  "TÍCH HỢP MARKETING": "marketing-integrations",
  "TRÒ CHUYỆN": "chat",
  "VĂN BẢN PHÁP LUẬT": "legal-reference",
  "PHÂN TÍCH & BÁO CÁO": "analytics",
  "CÀI ĐẶT": "settings",
};

export const MODULE_PALETTES: Record<string, ModuleIconPalette> = {
  // Synced 1:1 with ERP-MOBILE/src/components/ModuleAppIcons.tsx
  "quick-attendance": { from: "#16C9A2", to: "#089974", accent: "#0DA981" },
  "ai-plans": { from: "#8E63FA", to: "#5E38E8", accent: "#6C42EE" },
  users: { from: "#28C4FF", to: "#0B8CE8", accent: "#1299EE" },
  hr: { from: "#FF8452", to: "#F25430", accent: "#F5603A" },
  "worker-management": { from: "#86DA1C", to: "#4BB60B", accent: "#5DC210" },
  "student-management": { from: "#1EC5B5", to: "#0A968D", accent: "#11A79B" },
  resources: { from: "#FFD22A", to: "#F4A307", accent: "#F7B010" },
  quotes: { from: "#22CA7E", to: "#0DA361", accent: "#14B06B" },
  inventory: { from: "#3E7EFF", to: "#1E54E8", accent: "#2860EE" },
  "retail-sales": { from: "#FF9E2C", to: "#EB6209", accent: "#F27814" },
  "repair-warranty": { from: "#5B6CFF", to: "#3844E6", accent: "#4854F0" },
  "student-partners": { from: "#38B6FF", to: "#0E7AE6", accent: "#1E92F0" },
  "labor-partners": { from: "#34D399", to: "#059669", accent: "#10B981" },
  "retail-partners": { from: "#F45CA8", to: "#D12677", accent: "#E0398B" },

  // Extended web modules (ready to port back to ERP-MOBILE)
  gym: { from: "#FF5E62", to: "#E12D39", accent: "#EE3E48" },
  "architect-assistant": { from: "#2BB8F0", to: "#1560C8", accent: "#1E88DC" },
  overview: { from: "#3B9BFF", to: "#1A63EB", accent: "#2578F2" },
  "ai-assistant": { from: "#9E62FF", to: "#6231E8", accent: "#7B46F2" },
  healthcare: { from: "#FF5E7E", to: "#E11D48", accent: "#F0355E" },
  "customer-management": { from: "#FF6B9D", to: "#D92B6B", accent: "#EC4482" },
  finance: { from: "#2D9CDB", to: "#1455B8", accent: "#1F74CA" },
  "social-marketing": { from: "#FF6B57", to: "#E0343E", accent: "#EE4B4B" },
  "omni-inbox": { from: "#9D6BFF", to: "#6739E8", accent: "#7E4FF2" },
  marketing: { from: "#FFA524", to: "#F05319", accent: "#F8741E" },
  "company-knowledge": { from: "#24C7D8", to: "#0888A2", accent: "#12A6BC" },
  "marketing-integrations": { from: "#38A8FF", to: "#1766E5", accent: "#2482F0" },
  chat: { from: "#8E62FF", to: "#5A32E6", accent: "#7145F2" },
  "legal-reference": { from: "#5B7BFF", to: "#344FD6", accent: "#4462EA" },
  analytics: { from: "#38BDF8", to: "#0284C7", accent: "#0EA5E9" },
  settings: { from: "#64748B", to: "#334155", accent: "#475569" },
};

const DEFAULT_PALETTE: ModuleIconPalette = {
  from: "#4B83FF",
  to: "#2458E8",
  accent: "#2D62EE",
};

function renderGlyph(slug: string, accent: string): ReactNode {
  switch (slug) {
    // ── Synced 1:1 with ERP-MOBILE/src/components/ModuleAppIcons.tsx ──
    case "quick-attendance":
      return (
        <>
          <circle cx="26.5" cy="27" r="12.5" fill="#FFFFFF" />
          <path
            d="M26.5 20.4V27.2L31 29.8"
            stroke={accent}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <rect x="23.5" y="11.2" width="6" height="2.6" rx="1.3" fill="#FFFFFF" fillOpacity={0.86} />
          <circle cx="38.2" cy="37.4" r="6.8" fill={accent} />
          <circle cx="38.2" cy="37.4" r="5.3" fill="#FFFFFF" />
          <path
            d="M35.7 37.5L37.4 39.2L40.9 35.7"
            stroke={accent}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </>
      );

    case "ai-plans":
      return (
        <>
          <path
            d="M25.5 14C26.75 21.1 30.9 25.25 38 26.5C30.9 27.75 26.75 31.9 25.5 39C24.25 31.9 20.1 27.75 13 26.5C20.1 25.25 24.25 21.1 25.5 14Z"
            fill="#FFFFFF"
          />
          <path
            d="M38.5 13.5C39.05 16.55 40.85 18.35 43.9 18.9C40.85 19.45 39.05 21.25 38.5 24.3C37.95 21.25 36.15 19.45 33.1 18.9C36.15 18.35 37.95 16.55 38.5 13.5Z"
            fill="#FFFFFF"
            fillOpacity={0.82}
          />
          <circle cx="38.5" cy="36.5" r="2.3" fill="#FFFFFF" fillOpacity={0.68} />
        </>
      );

    case "users":
      return (
        <>
          <circle cx="36.2" cy="22.8" r="4.1" fill="#FFFFFF" fillOpacity={0.72} />
          <path
            d="M32.4 37.8C32.7 33.2 35.5 30.2 39.2 30.2C42.1 30.2 44.3 32.1 45 35.2C45.3 36.6 44.3 37.8 42.9 37.8H32.4Z"
            fill="#FFFFFF"
            fillOpacity={0.72}
          />
          <circle cx="23.5" cy="21.2" r="5.5" fill="#FFFFFF" />
          <path
            d="M12.5 38.5C12.5 32.6 17.2 28.8 23.5 28.8C29.8 28.8 34.5 32.6 34.5 38.5C34.5 39.7 33.5 40.7 32.3 40.7H14.7C13.5 40.7 12.5 39.7 12.5 38.5Z"
            fill="#FFFFFF"
          />
        </>
      );

    case "hr":
      return (
        <>
          <rect x="23" y="12.5" width="10" height="5" rx="2.5" fill="#FFFFFF" fillOpacity={0.72} />
          <rect x="13" y="16.5" width="30" height="26" rx="6" fill="#FFFFFF" />
          <circle cx="22.5" cy="26.2" r="3.4" fill={accent} />
          <path
            d="M17.2 36.2C17.4 33 19.6 31.1 22.5 31.1C25.4 31.1 27.6 33 27.8 36.2C27.9 36.9 27.3 37.5 26.6 37.5H18.4C17.7 37.5 17.1 36.9 17.2 36.2Z"
            fill={accent}
          />
          <rect x="30.5" y="24.2" width="8.5" height="2.7" rx="1.35" fill={accent} />
          <rect x="30.5" y="29.5" width="6.5" height="2.7" rx="1.35" fill={accent} fillOpacity={0.65} />
        </>
      );

    case "worker-management":
      return (
        <>
          <path
            d="M16.5 28.5V26.2C16.5 20.1 21.4 15.2 27.5 15.2H28.5C34.6 15.2 39.5 20.1 39.5 26.2V28.5H16.5Z"
            fill="#FFFFFF"
          />
          <rect x="26.1" y="13.5" width="3.8" height="10.5" rx="1.9" fill="#FFFFFF" />
          <rect x="13.2" y="27.2" width="29.6" height="4.1" rx="2.05" fill="#FFFFFF" />
          <path
            d="M18.2 34.8C20.5 38.4 24 40.3 28 40.3C32 40.3 35.5 38.4 37.8 34.8"
            stroke="#FFFFFF"
            strokeOpacity={0.88}
            strokeWidth="3.6"
            strokeLinecap="round"
            fill="none"
          />
        </>
      );

    case "student-management":
      return (
        <>
          <path
            d="M28 15.5L11.5 23.2L28 30.9L44.5 23.2L28 15.5Z"
            fill="#FFFFFF"
          />
          <path
            d="M18.5 28.3V34.6C18.5 37.4 22.8 39.8 28 39.8C33.2 39.8 37.5 37.4 37.5 34.6V28.3L28 32.8L18.5 28.3Z"
            fill="#FFFFFF"
            fillOpacity={0.84}
          />
          <path
            d="M41.5 24.8V34.2"
            stroke="#FFFFFF"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle cx="41.5" cy="35.6" r="2.2" fill="#FFFFFF" />
        </>
      );

    case "resources":
      return (
        <>
          <path
            d="M14 19.2C14 16.9 15.9 15 18.2 15H24.6C25.9 15 27.1 15.6 27.9 16.6L29.6 18.8H37.8C40.1 18.8 42 20.7 42 23V25.5H14V19.2Z"
            fill="#FFFFFF"
            fillOpacity={0.72}
          />
          <rect x="13.5" y="21.2" width="29" height="19.8" rx="5.2" fill="#FFFFFF" />
          <rect x="22" y="29.4" width="12" height="3" rx="1.5" fill={accent} fillOpacity={0.78} />
        </>
      );

    case "quotes":
      return (
        <>
          <path
            d="M16 17.2C16 14.6 18.1 12.5 20.7 12.5H31.2L39.5 20.8V38.8C39.5 41.4 37.4 43.5 34.8 43.5H20.7C18.1 43.5 16 41.4 16 38.8V17.2Z"
            fill="#FFFFFF"
          />
          <path
            d="M31.2 12.5V18.3C31.2 19.7 32.3 20.8 33.7 20.8H39.5L31.2 12.5Z"
            fill={accent}
            fillOpacity={0.35}
          />
          <rect x="20.8" y="24" width="13.4" height="2.7" rx="1.35" fill={accent} />
          <rect x="20.8" y="29.5" width="9.5" height="2.7" rx="1.35" fill={accent} fillOpacity={0.72} />
          <rect x="20.8" y="35" width="6.5" height="2.7" rx="1.35" fill={accent} fillOpacity={0.5} />
        </>
      );

    case "inventory":
      return (
        <>
          <path
            d="M25.8 14.8C27.1 13.7 28.9 13.7 30.2 14.8L41.8 24.4C42.6 25.1 43 26 43 27V37.6C43 39.5 41.5 41 39.6 41H35.2V31.4C35.2 29.8 33.9 28.5 32.3 28.5H23.7C22.1 28.5 20.8 29.8 20.8 31.4V41H16.4C14.5 41 13 39.5 13 37.6V27C13 26 13.4 25.1 14.2 24.4L25.8 14.8Z"
            fill="#FFFFFF"
          />
          <rect x="23.6" y="31.4" width="8.8" height="9.6" rx="2.2" fill="#FFFFFF" fillOpacity={0.62} />
        </>
      );

    case "retail-sales":
      return (
        <>
          <path
            d="M21 21.5V19C21 15.1 24.1 12 28 12C31.9 12 35 15.1 35 19V21.5"
            stroke="#FFFFFF"
            strokeOpacity={0.82}
            strokeWidth="3.2"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M14.5 21.5C14.5 20.1 15.6 19 17 19H39C40.4 19 41.5 20.1 41.5 21.5L40.1 38.2C39.9 40.9 37.6 43 34.9 43H21.1C18.4 43 16.1 40.9 15.9 38.2L14.5 21.5Z"
            fill="#FFFFFF"
          />
          <circle cx="22.8" cy="25.8" r="2.2" fill={accent} />
          <circle cx="33.2" cy="25.8" r="2.2" fill={accent} />
          <path
            d="M23 32.5C24.3 34.8 26 35.8 28 35.8C30 35.8 31.7 34.8 33 32.5"
            stroke={accent}
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
          />
        </>
      );

    case "repair-warranty":
      return (
        <>
          <path
            d="M28 12.2L40.2 17.2C41.3 17.6 42 18.7 42 19.9V28.4C42 35.4 36.2 40.8 28 43.8C19.8 40.8 14 35.4 14 28.4V19.9C14 18.7 14.7 17.6 15.8 17.2L28 12.2Z"
            fill="#FFFFFF"
          />
          <path
            d="M22.2 28.4L26.2 32.4L34.4 23.8"
            stroke={accent}
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </>
      );

    case "student-partners":
      return (
        <>
          <circle cx="35.6" cy="23.2" r="4.1" fill="#FFFFFF" fillOpacity={0.76} />
          <path
            d="M31.4 39.2C31.8 34.4 34.6 31.2 38.4 31.2C41.4 31.2 43.4 33.1 44 36.4C44.2 37.9 43.2 39.2 41.7 39.2H31.4Z"
            fill="#FFFFFF"
            fillOpacity={0.76}
          />
          <circle cx="22.8" cy="23.8" r="5" fill="#FFFFFF" />
          <path
            d="M12.2 39.4C12.2 33.9 16.7 30.4 22.8 30.4C28.9 30.4 33.4 33.9 33.4 39.4C33.4 40.6 32.4 41.6 31.2 41.6H14.4C13.2 41.6 12.2 40.6 12.2 39.4Z"
            fill="#FFFFFF"
          />
          <path d="M22.8 14L15.8 17.2L22.8 20.4L29.8 17.2L22.8 14Z" fill="#FFFFFF" fillOpacity={0.92} />
        </>
      );

    case "labor-partners":
      return (
        <>
          <path
            d="M22 18.8V16.8C22 15.1 23.4 13.8 25 13.8H31C32.6 13.8 34 15.1 34 16.8V18.8"
            stroke="#FFFFFF"
            strokeOpacity={0.82}
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />
          <rect x="13" y="18.8" width="30" height="22.4" rx="5.5" fill="#FFFFFF" />
          <path
            d="M13 27.6H43"
            stroke={accent}
            strokeOpacity={0.3}
            strokeWidth="2.2"
          />
          <rect x="24.2" y="25.2" width="7.6" height="5.2" rx="2.2" fill={accent} />
        </>
      );

    case "retail-partners":
      return (
        <>
          <rect x="17" y="11.5" width="22" height="33" rx="4.8" fill="#FFFFFF" />
          <rect x="25" y="14" width="6" height="1.6" rx="0.8" fill={accent} fillOpacity={0.6} />
          <rect x="25.2" y="40.5" width="5.6" height="1.6" rx="0.8" fill={accent} fillOpacity={0.6} />
          <rect x="19.5" y="17.2" width="17" height="21.4" rx="2.2" fill={accent} fillOpacity={0.16} />
          <circle cx="31.6" cy="25.2" r="2.1" fill={accent} fillOpacity={0.58} />
          <path
            d="M29.4 33.4C29.7 30.9 30.9 29.4 32.5 29.4C33.8 29.4 34.7 30.4 35 32.1C35.1 32.8 34.6 33.4 33.9 33.4H29.4Z"
            fill={accent}
            fillOpacity={0.58}
          />
          <circle cx="25.8" cy="24.2" r="2.75" fill={accent} />
          <path
            d="M21.2 33.8C21.2 30.8 23.2 28.8 25.8 28.8C28.4 28.8 30.4 30.8 30.4 33.8C30.4 34.4 29.9 34.9 29.3 34.9H22.3C21.7 34.9 21.2 34.4 21.2 33.8Z"
            fill={accent}
          />
        </>
      );

    // ── Extended web modules (56x56 mobile style — ready to port back to ERP-MOBILE) ──
    case "gym":
      return (
        <g transform="rotate(-35 28 28)">
          <rect x="19" y="25.5" width="18" height="5" rx="2.5" fill="#FFFFFF" fillOpacity={0.86} />
          <rect x="14.5" y="16.5" width="5.5" height="23" rx="2.75" fill="#FFFFFF" />
          <rect x="9.5" y="20" width="4.2" height="16" rx="2.1" fill="#FFFFFF" fillOpacity={0.76} />
          <rect x="36" y="16.5" width="5.5" height="23" rx="2.75" fill="#FFFFFF" />
          <rect x="42.3" y="20" width="4.2" height="16" rx="2.1" fill="#FFFFFF" fillOpacity={0.76} />
          <rect x="24.5" y="26.9" width="7" height="2.2" rx="1.1" fill={accent} fillOpacity={0.72} />
        </g>
      );

    case "architect-assistant":
      return (
        <>
          <path
            d="M14 14.5C14 13.4 15.3 12.8 16.1 13.6L42.4 39.9C43.2 40.7 42.6 42 41.5 42H16.5C15.1 42 14 40.9 14 39.5V14.5Z"
            fill="#FFFFFF"
          />
          <path d="M20 25.5L30.5 36H20V25.5Z" fill={accent} />
          <rect x="14" y="21.5" width="3.2" height="1.9" rx="0.95" fill={accent} fillOpacity={0.7} />
          <rect x="14" y="27.2" width="4.4" height="1.9" rx="0.95" fill={accent} fillOpacity={0.7} />
          <rect x="14" y="32.9" width="3.2" height="1.9" rx="0.95" fill={accent} fillOpacity={0.7} />
          <g transform="rotate(-45 34.5 21.5)">
            <rect x="27.5" y="18.8" width="13.5" height="5.4" rx="2.2" fill="#FFFFFF" fillOpacity={0.86} />
            <path d="M27.5 19.3L23 21.5L27.5 23.7V19.3Z" fill="#FFFFFF" />
          </g>
        </>
      );

    case "overview":
      return (
        <>
          <rect x="14" y="29" width="7" height="11" rx="2.8" fill="#FFFFFF" fillOpacity={0.72} />
          <rect x="24.5" y="22.5" width="7" height="17.5" rx="2.8" fill="#FFFFFF" fillOpacity={0.88} />
          <rect x="35" y="15.5" width="7" height="24.5" rx="2.8" fill="#FFFFFF" />
          <rect x="12.5" y="41.8" width="31" height="2.6" rx="1.3" fill="#FFFFFF" fillOpacity={0.62} />
          <circle cx="17.5" cy="23.5" r="2.4" fill="#FFFFFF" />
        </>
      );

    case "ai-assistant":
      return (
        <>
          <path d="M28 12.5V17" stroke="#FFFFFF" strokeOpacity={0.84} strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="28" cy="11.5" r="2.4" fill="#FFFFFF" />
          <rect x="10.5" y="25.5" width="3.5" height="8.5" rx="1.75" fill="#FFFFFF" fillOpacity={0.72} />
          <rect x="42" y="25.5" width="3.5" height="8.5" rx="1.75" fill="#FFFFFF" fillOpacity={0.72} />
          <rect x="14.5" y="17" width="27" height="24.5" rx="7.5" fill="#FFFFFF" />
          <rect x="18.5" y="22.5" width="19" height="11" rx="4.5" fill={accent} />
          <circle cx="24" cy="28" r="2.1" fill="#FFFFFF" />
          <circle cx="32" cy="28" r="2.1" fill="#FFFFFF" />
          <rect x="24.2" y="36.2" width="7.6" height="2.2" rx="1.1" fill={accent} fillOpacity={0.65} />
        </>
      );

    case "healthcare":
      return (
        <>
          <path
            d="M22.5 19V16.8C22.5 15.1 23.9 13.8 25.5 13.8H30.5C32.1 13.8 33.5 15.1 33.5 16.8V19"
            stroke="#FFFFFF"
            strokeOpacity={0.82}
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />
          <rect x="13" y="19" width="30" height="23" rx="6" fill="#FFFFFF" />
          <rect x="25.6" y="24" width="4.8" height="13" rx="1.8" fill={accent} />
          <rect x="21.5" y="28.1" width="13" height="4.8" rx="1.8" fill={accent} />
        </>
      );

    case "customer-management":
      return (
        <>
          <circle cx="25.2" cy="21" r="5.6" fill="#FFFFFF" />
          <path
            d="M13.5 38.8C13.5 32.7 18.4 28.8 25.2 28.8C32 28.8 36.9 32.7 36.9 38.8C36.9 40 35.9 41 34.7 41H15.7C14.5 41 13.5 40 13.5 38.8Z"
            fill="#FFFFFF"
          />
          <circle cx="38.2" cy="36.8" r="7" fill={accent} />
          <circle cx="38.2" cy="36.8" r="5.5" fill="#FFFFFF" />
          <path
            d="M38.2 33.2L39.25 35.35L41.6 35.7L39.9 37.35L40.3 39.7L38.2 38.6L36.1 39.7L36.5 37.35L34.8 35.7L37.15 35.35L38.2 33.2Z"
            fill={accent}
          />
        </>
      );

    case "finance":
      return (
        <>
          <path
            d="M27.1 13.4C27.6 13.1 28.4 13.1 28.9 13.4L42 20.6C42.8 21.1 42.5 22.4 41.5 22.4H14.5C13.5 22.4 13.2 21.1 14 20.6L27.1 13.4Z"
            fill="#FFFFFF"
          />
          <circle cx="28" cy="18.6" r="1.7" fill={accent} />
          <rect x="16.5" y="24.5" width="4.5" height="12" rx="1.6" fill="#FFFFFF" fillOpacity={0.86} />
          <rect x="25.75" y="24.5" width="4.5" height="12" rx="1.6" fill="#FFFFFF" fillOpacity={0.86} />
          <rect x="35" y="24.5" width="4.5" height="12" rx="1.6" fill="#FFFFFF" fillOpacity={0.86} />
          <rect x="13" y="38.2" width="30" height="4" rx="2" fill="#FFFFFF" />
        </>
      );

    case "social-marketing":
      return (
        <>
          <path
            d="M18 32L20.5 39.5C20.9 40.6 22 41.3 23.1 41H24.6C25.8 40.7 26.5 39.4 26.1 38.2L23.8 31.8"
            fill="#FFFFFF"
            fillOpacity={0.76}
          />
          <path
            d="M15 23.5C13.3 23.5 12 24.8 12 26.5V29.5C12 31.2 13.3 32.5 15 32.5H20L33.2 38.2C34.5 38.8 36 37.8 36 36.4V19.6C36 18.2 34.5 17.2 33.2 17.8L20 23.5H15Z"
            fill="#FFFFFF"
          />
          <path
            d="M39.5 23.5C41.4 25.4 41.4 30.6 39.5 32.5"
            stroke="#FFFFFF"
            strokeOpacity={0.88}
            strokeWidth="2.8"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M43 20.2C46.2 23.6 46.2 32.4 43 35.8"
            stroke="#FFFFFF"
            strokeOpacity={0.62}
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
          />
        </>
      );

    case "omni-inbox":
      return (
        <>
          <path
            d="M23 15.5H39C41.5 15.5 43.5 17.5 43.5 20V28.5C43.5 31 41.5 33 39 33H37V36.8L32.2 33H23C20.5 33 18.5 31 18.5 28.5V20C18.5 17.5 20.5 15.5 23 15.5Z"
            fill="#FFFFFF"
            fillOpacity={0.68}
          />
          <path
            d="M16.5 21.5H33C35.5 21.5 37.5 23.5 37.5 26V34.5C37.5 37 35.5 39 33 39H22.2L16.5 43V39C14 39 12 37 12 34.5V26C12 23.5 14 21.5 16.5 21.5Z"
            fill="#FFFFFF"
          />
          <rect x="17.5" y="27.2" width="14" height="2.6" rx="1.3" fill={accent} />
          <rect x="17.5" y="32" width="9.5" height="2.6" rx="1.3" fill={accent} fillOpacity={0.68} />
        </>
      );

    case "marketing":
      return (
        <>
          <path
            d="M30.4 12.5L16.2 29.8C15.5 30.7 16.1 32 17.3 32H26.4L24.6 42.8C24.4 44.1 26 44.9 26.8 43.9L40.8 26.2C41.5 25.3 40.9 24 39.7 24H30.8L32.6 13.6C32.8 12.3 31.2 11.5 30.4 12.5Z"
            fill="#FFFFFF"
          />
          <circle cx="17.5" cy="18.5" r="2.4" fill="#FFFFFF" fillOpacity={0.76} />
          <circle cx="39.5" cy="37.5" r="2.4" fill="#FFFFFF" fillOpacity={0.76} />
        </>
      );

    case "company-knowledge":
      return (
        <>
          <path
            d="M13 18.2C13 16.6 14.3 15.4 15.9 15.5C19.8 15.7 23.6 16.9 26.8 19.2V40.5C23.5 38.4 19.6 37.3 15.6 37.2C14.1 37.2 13 36 13 34.5V18.2Z"
            fill="#FFFFFF"
          />
          <path
            d="M43 18.2C43 16.6 41.7 15.4 40.1 15.5C36.2 15.7 32.4 16.9 29.2 19.2V40.5C32.5 38.4 36.4 37.3 40.4 37.2C41.9 37.2 43 36 43 34.5V18.2Z"
            fill="#FFFFFF"
            fillOpacity={0.82}
          />
          <rect x="16.5" y="22.5" width="7" height="2.3" rx="1.15" fill={accent} />
          <rect x="16.5" y="27.5" width="5.5" height="2.3" rx="1.15" fill={accent} fillOpacity={0.68} />
          <rect x="32.5" y="22.5" width="7" height="2.3" rx="1.15" fill={accent} />
          <rect x="32.5" y="27.5" width="5.5" height="2.3" rx="1.15" fill={accent} fillOpacity={0.68} />
        </>
      );

    case "marketing-integrations":
      return (
        <>
          <rect x="13" y="13.5" width="15" height="14" rx="4.2" fill="#FFFFFF" />
          <circle cx="20.5" cy="20.5" r="2.6" fill={accent} />
          <rect x="28" y="28.5" width="15" height="14" rx="4.2" fill="#FFFFFF" fillOpacity={0.84} />
          <circle cx="35.5" cy="35.5" r="2.6" fill={accent} />
          <path
            d="M31.5 18.5H35.5C37.2 18.5 38.5 19.8 38.5 21.5V25"
            stroke="#FFFFFF"
            strokeOpacity={0.82}
            strokeWidth="2.8"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M24.5 37.5H20.5C18.8 37.5 17.5 36.2 17.5 34.5V31"
            stroke="#FFFFFF"
            strokeOpacity={0.82}
            strokeWidth="2.8"
            strokeLinecap="round"
            fill="none"
          />
        </>
      );

    case "chat":
      return (
        <>
          <path
            d="M18.5 14.5H37.5C41.1 14.5 44 17.4 44 21V31.5C44 35.1 41.1 38 37.5 38H24.2L16.5 43.2V37.7C13.9 36.9 12 34.4 12 31.5V21C12 17.4 14.9 14.5 18.5 14.5Z"
            fill="#FFFFFF"
          />
          <circle cx="21.5" cy="26.3" r="2.5" fill={accent} />
          <circle cx="28" cy="26.3" r="2.5" fill={accent} fillOpacity={0.78} />
          <circle cx="34.5" cy="26.3" r="2.5" fill={accent} fillOpacity={0.56} />
        </>
      );

    case "legal-reference":
      return (
        <>
          <path d="M28 14V40" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
          <circle cx="28" cy="13.5" r="2.5" fill="#FFFFFF" />
          <path d="M16 19.5H40" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" />
          <path
            d="M18 19.5L13.5 29.5H22.5L18 19.5Z"
            stroke="#FFFFFF"
            strokeOpacity={0.78}
            strokeWidth="2"
            strokeLinejoin="round"
            fill="none"
          />
          <path
            d="M12.5 29.5H23.5C22.9 32.8 20.7 34.5 18 34.5C15.3 34.5 13.1 32.8 12.5 29.5Z"
            fill="#FFFFFF"
          />
          <path
            d="M38 19.5L33.5 29.5H42.5L38 19.5Z"
            stroke="#FFFFFF"
            strokeOpacity={0.78}
            strokeWidth="2"
            strokeLinejoin="round"
            fill="none"
          />
          <path
            d="M32.5 29.5H43.5C42.9 32.8 40.7 34.5 38 34.5C35.3 34.5 33.1 32.8 32.5 29.5Z"
            fill="#FFFFFF"
          />
          <rect x="20.5" y="39.5" width="15" height="3.2" rx="1.6" fill="#FFFFFF" fillOpacity={0.86} />
        </>
      );

    case "analytics":
      return (
        <>
          <path
            d="M26.5 16.5C19.6 16.5 14 22.1 14 29C14 35.9 19.6 41.5 26.5 41.5C33.4 41.5 39 35.9 39 29H26.5V16.5Z"
            fill="#FFFFFF"
          />
          <path d="M30 13.5V25.5H42C42 18.9 36.6 13.5 30 13.5Z" fill="#FFFFFF" fillOpacity={0.78} />
        </>
      );

    case "settings":
      return (
        <>
          <rect x="25.2" y="13.5" width="5.6" height="29" rx="2.5" fill="#FFFFFF" />
          <rect x="25.2" y="13.5" width="5.6" height="29" rx="2.5" fill="#FFFFFF" transform="rotate(45 28 28)" />
          <rect x="25.2" y="13.5" width="5.6" height="29" rx="2.5" fill="#FFFFFF" transform="rotate(90 28 28)" />
          <rect x="25.2" y="13.5" width="5.6" height="29" rx="2.5" fill="#FFFFFF" transform="rotate(135 28 28)" />
          <circle cx="28" cy="28" r="11" fill="#FFFFFF" />
          <circle cx="28" cy="28" r="5.2" fill={accent} />
        </>
      );

    default:
      return (
        <>
          <rect x="15.5" y="15.5" width="10.5" height="10.5" rx="3.2" fill="#FFFFFF" />
          <rect x="30" y="15.5" width="10.5" height="10.5" rx="3.2" fill="#FFFFFF" fillOpacity={0.78} />
          <rect x="15.5" y="30" width="10.5" height="10.5" rx="3.2" fill="#FFFFFF" fillOpacity={0.78} />
          <rect x="30" y="30" width="10.5" height="10.5" rx="3.2" fill="#FFFFFF" />
        </>
      );
  }
}

export function ModuleArtwork({ module, className = "" }: ArtworkProps) {
  const slug = MODULE_ICON_SLUGS[module] ?? "";
  const palette = MODULE_PALETTES[slug] ?? DEFAULT_PALETTE;
  const gradientId = `mod_bg_${useId().replace(/:/g, "")}`;

  return (
    <svg
      viewBox="0 0 56 56"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.from} />
          <stop offset="100%" stopColor={palette.to} />
        </linearGradient>
      </defs>

      <rect x="0" y="0" width="56" height="56" rx="15.5" fill={`url(#${gradientId})`} />

      {renderGlyph(slug, palette.accent)}
    </svg>
  );
}
