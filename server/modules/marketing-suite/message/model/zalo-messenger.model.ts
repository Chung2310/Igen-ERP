import mongoose, { Schema, Document } from "mongoose";

// Interface cho Cuộc hội thoại Zalo
export interface IZaloConversation extends Document {
  recipientId: string;    // Zalo User ID (OA-Scoped ID) của khách hàng
  zaloConversationId?: string;
  senderName: string;     // Tên khách hàng Zalo
  avatarUrl: string;      // Ảnh đại diện khách hàng
  oaId: string;           // ID Zalo OA của mình
  lastMessageText: string;
  lastMessageAt: Date;
  unreadCount: number;
  status: "open" | "closed";
  tags: string[];
  isVip: boolean;
  aiPausedUntil?: Date;
  lastHumanReplyAt?: Date;
  aiResumeStatus?: "idle" | "pending" | "processing" | "resumed" | "cancelled" | "failed";
  aiResumeAt?: Date;
  aiResumeSourceMessageId?: string;
  aiResumeAttempts?: number;
  aiResumeLeaseToken?: string;
  aiResumeLeaseUntil?: Date;
  lastSender?: "user" | "assistant";
  lastAssistantMessageAt?: Date;
  lastAssistantMessageId?: string;
  followUpCount?: number;
  followUpStatus?: "idle" | "pending" | "sending" | "sent" | "failed" | "responded";
  followUpDeliveryStartedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// Interface cho Tin nhắn chi tiết Zalo
export interface IZaloMessage extends Document {
  conversationId: mongoose.Types.ObjectId;
  senderId: string;       // User ID người gửi
  recipientId: string;    // User ID người nhận
  direction: "inbound" | "outbound"; // inbound: khách nhắn tới, outbound: mình gửi đi
  senderType?: "human" | "ai";
  text: string;
  ocrText?: string;
  attachments: Array<{
    type: string;
    url: string;
  }>;
  messageId: string;      // ID tin nhắn của Zalo
  timestamp: Date;
  status: "sent" | "delivered" | "read";
  isRecalled?: boolean;
  replyTo?: {
    messageId?: string;
    senderLabel?: string;
    text?: string;
  };
  createdAt: Date;
}

// Schema Cuộc hội thoại
const ZaloConversationSchema: Schema = new Schema(
  {
    recipientId: { type: String, required: true },
    zaloConversationId: { type: String, default: "" },
    senderName: { type: String, default: "Khách hàng Zalo" },
    avatarUrl: { type: String, default: "" },
    oaId: { type: String, required: true },
    lastMessageText: { type: String, default: "" },
    lastMessageAt: { type: Date, default: Date.now },
    unreadCount: { type: Number, default: 0 },
    pendingInboundMessageIds: { type: [String], default: undefined, select: false },
    status: { type: String, enum: ["open", "closed"], default: "open" },
    tags: { type: [String], default: [] },
    isVip: { type: Boolean, default: false },
    aiPausedUntil: { type: Date, default: null },
    lastHumanReplyAt: { type: Date, default: null },
    aiResumeStatus: { type: String, enum: ["idle", "pending", "processing", "resumed", "cancelled", "failed"], default: "idle", index: true },
    aiResumeAt: { type: Date, default: null, index: true },
    aiResumeSourceMessageId: { type: String, default: "" },
    aiResumeAttempts: { type: Number, default: 0 },
    aiResumeLeaseToken: { type: String },
    aiResumeLeaseUntil: { type: Date },
    lastSender: { type: String, enum: ["user", "assistant"], default: "user" },
    lastAssistantMessageAt: { type: Date, default: null },
    lastAssistantMessageId: { type: String },
    followUpCount: { type: Number, default: 0 },
    followUpStatus: { type: String, enum: ["idle", "pending", "sending", "sent", "failed", "responded"], default: "idle" },
    followUpDeliveryStartedAt: { type: Date },
  },
  { timestamps: true }
);

// Ràng buộc unique theo Zalo OA và ID khách hàng
ZaloConversationSchema.index({ oaId: 1, recipientId: 1 }, { unique: true });
ZaloConversationSchema.index({ oaId: 1, lastMessageAt: -1 });

// Schema Tin nhắn
const ZaloMessageSchema: Schema = new Schema(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: "ZaloConversation", required: true },
    senderId: { type: String, required: true },
    recipientId: { type: String, required: true },
    direction: { type: String, enum: ["inbound", "outbound"], required: true },
    senderType: { type: String, enum: ["human", "ai"], default: undefined },
    text: { type: String, default: "" },
    ocrText: { type: String, default: "", maxlength: 5000, select: false },
    attachments: [
      {
        type: { type: String },
        url: { type: String }
      }
    ],
    messageId: { type: String, required: true, unique: true },
    timestamp: { type: Date, required: true },
    status: { type: String, enum: ["sent", "delivered", "read"], default: "sent" },
    isRecalled: { type: Boolean, default: false },
    replyTo: {
      messageId: { type: String },
      senderLabel: { type: String },
      text: { type: String },
      _id: false,
    },
  },
  { timestamps: true }
);

ZaloMessageSchema.index({ conversationId: 1, timestamp: -1, _id: -1 });

export const ZaloConversationModel = mongoose.model<IZaloConversation>("ZaloConversation", ZaloConversationSchema);
export const ZaloMessageModel = mongoose.model<IZaloMessage>("ZaloMessage", ZaloMessageSchema);
