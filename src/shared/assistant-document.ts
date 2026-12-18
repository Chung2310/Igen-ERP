export const assistantDocumentFormats = ["xlsx", "csv", "docx", "pdf", "txt", "md", "json"] as const;
export type AssistantDocumentFormat = typeof assistantDocumentFormats[number];

export interface AssistantGeneratedFile {
  id: string;
  documentId: string;
  conversationId: string;
  version: number;
  fileName: string;
  format: AssistantDocumentFormat;
  mimeType: string;
  size: number;
}

export interface AssistantSource {
  title: string;
  url: string;
}

export interface AssistantIllustration {
  alt: string;
  url: string;
  generatedByAi?: boolean;
  sourceTitle?: string;
  sourceUrl?: string;
  sourceCredit?: string;
}

export interface AssistantChatAttachmentReference {
  id: string;
  fileName: string;
}

export interface AssistantChatMessage {
  role: "user" | "assistant";
  content: string;
  createdAt?: string;
  feedback?: {
    rating: number;
    comment?: string;
    submittedAt?: string;
  };
  filePending?: boolean;
  files?: AssistantGeneratedFile[];
  sources?: AssistantSource[];
  illustrations?: AssistantIllustration[];
  attachmentRefs?: AssistantChatAttachmentReference[];
}
