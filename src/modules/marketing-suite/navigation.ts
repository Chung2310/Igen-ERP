import { BookOpen, HeartHandshake, Megaphone, MessageSquare } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { TabType } from "../../types";

/** Navigation only: existing tab IDs, company modules and permissions remain authoritative. */
export const MARKETING_SUITE_MENU = [
  { label: "CHIẾN DỊCH NỘI DUNG", title: "Phòng Marketing AI", icon: Megaphone },
  { label: "MARKETING", title: "Marketing tự động", icon: HeartHandshake },
  { label: "OMNI INBOX", title: "CRM", icon: MessageSquare },
  { label: "KHO TRI THỨC", title: "Kho tri thức", icon: BookOpen },
] as const satisfies ReadonlyArray<{ label: TabType; title: string; icon: LucideIcon }>;
