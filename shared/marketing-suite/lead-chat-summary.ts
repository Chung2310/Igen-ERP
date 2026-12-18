export interface LeadChatSummary {
  shortSummary: string;
  needs: string[];
  botAdvised: string[];
  staffNotes: string[];
  objections: string[];
  nextAction: string;
  lastMessageId?: string;
  lastMessageAt?: string;
  messageCount: number;
  updatedAt: string;
}
