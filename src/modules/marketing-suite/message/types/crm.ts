export type CRMSubTabType = "LEAD" | "OMNI-INBOX CHAT" | "AI COMMENT AUTO-REPLY" | "ZALO ZBS" | "TIKTOK COMMENTS";

export interface ChatMessage {
  id: string;
  providerMessageId?: string;
  sender: "user" | "ai" | "agent";
  text: string;
  timestamp: Date;
  status?: "sent" | "delivered" | "read";
  isRecalled?: boolean;
  replyTo?: {
    messageId?: string;
    senderLabel?: string;
    text?: string;
  };
  attachments?: Array<{
    type: string;
    url: string;
  }>;
  conversationId?: string;
}

export interface ChatPagination {
  limit: number;
  hasMore: boolean;
  nextBefore: string | null;
  loadingMore: boolean;
}

export interface CustomerInbox {
  id: string; // Mongo conversation _id used by inbox APIs
  recipientId?: string; // Real customer identifier from the provider (PSID/UID/OA-scoped ID)
  name: string;
  avatar: string;
  avatarUrl?: string;
  lastMessage: string;
  time: string;
  unreadCount: number;
  isVip: boolean;
  status: "online" | "offline";
  tags: string[];
  channel?: "facebook" | "zalo" | "tiktok";
  accountId?: string;
  aiPausedUntil?: string | null;
  pageId?: string;
  lastMessageAt?: Date;
}

export interface AIChatConfig {
  enabled: boolean;
  chatReplyEnabled?: boolean;
  commentReplyEnabled?: boolean;
  imageReplyEnabled?: boolean;
  humanReplyPauseMinutes?: number;
  autoClassify: boolean;
  autoCloseDeal: boolean;
  autoFeedback: boolean;
  replyDelay: number; // in seconds
  customerAddressStyle?: string;
  advancedInstructions: string;
  customerServiceScript?: string;
  customerServiceScriptFileName?: string;
  trainingKnowledge: string;
  model?: string;
  autoFollowUpEnabled?: boolean;
  followUpDelayHours?: number;
  followUpPrompt?: string;
  businessIndustry?: "general" | "retail" | "food_beverage" | "beauty" | "education" | "real_estate" | "services";
  scenarioDocumentId?: string;
  disabledAt?: string | null;
}

export interface LeadCard {
  id: string;
  customerName: string;
  company: string;
  value: number;
  phone: string;
  avatar: string;
  email: string;
  productOfChoice: string;
  status: "cold" | "warm" | "hot" | "won" | "upsell";
  lastInteraction?: string;
}

