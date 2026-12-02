export type ZbsMethod = "uid" | "phone";
export type ZbsMapping = Record<string, { source: "lead" | "answer" | "constant"; key: string }>;
export type ZbsParam = { name: string; required: boolean; type: string; minLength: number; maxLength: number; acceptNull: boolean };
export type ZbsTemplate = {
  templateId: string; name: string; status: string; params: ZbsParam[];
  buttons: Array<{ title: string; content: string; type: number }>;
  previewUrl: string; uidSupported: boolean; phoneSupported: boolean;
  priceUid: number | null; pricePhone: number | null; mapping: ZbsMapping; syncedAt?: string;
  detailsError?: string;
};
export type ZbsRowStatus = "blocked" | "pending" | "sending" | "accepted" | "delivered" | "read" | "failed" | "unknown" | "cancelled";
export type ZbsRow = {
  id: string; leadId?: string; name: string; recipient: string; method: ZbsMethod;
  data: Record<string, string>; status: ZbsRowStatus; reason: string;
  trackingId: string; messageId?: string; sentAt?: string; deliveredAt?: string; readAt?: string;
  suggestedMethod?: ZbsMethod; statusCheckedAt?: string;
};
export type ZbsBatch = {
  id: string; name: string; oaId: string; templateId: string; templateName: string;
  method: ZbsMethod; status: "draft" | "queued" | "running" | "paused" | "completed" | "cancelled";
  test: boolean; development: boolean; rows: ZbsRow[]; createdAt: string;
  estimatedCost: number | null; expiresAt: string; confirmedAt?: string; statusSyncError?: string;
};
export type ZbsDraftInput = {
  name: string; oaId: string; templateId: string; method: ZbsMethod;
  leadIds: string[]; mapping: ZbsMapping; test?: boolean; development?: boolean;
  manualRecipient?: string;
};
export type ZbsBatchSummary = Pick<ZbsBatch, "id" | "name" | "templateName" | "method" | "status" | "createdAt" | "test"> & { total: number; delivered: number; counts?: ZbsRowCounts; issues?: string[]; statusSyncError?: string };
export const zbsRowLabels: Record<ZbsRowStatus, string> = {
  blocked: "Cần bổ sung", pending: "Chờ gửi", sending: "Đang gửi", accepted: "Zalo đã tiếp nhận",
  delivered: "Đã gửi", read: "Đã đọc", failed: "Thất bại", unknown: "Chờ đối soát", cancelled: "Đã hủy",
};
export const zbsBatchLabels: Record<ZbsBatch["status"], string> = {
  draft: "Chờ xác nhận", queued: "Chờ gửi", running: "Đang gửi", paused: "Tạm dừng", completed: "Đã xử lý", cancelled: "Đã hủy",
};

export type ZbsRowCounts = Record<ZbsRowStatus, number>;
export function countZbsRows(rows: Pick<ZbsRow, "status">[]): ZbsRowCounts {
  const counts: ZbsRowCounts = { blocked: 0, pending: 0, sending: 0, accepted: 0, delivered: 0, read: 0, failed: 0, unknown: 0, cancelled: 0 };
  for (const row of rows) counts[row.status]++;
  return counts;
}
export function zbsResultLabel(status: ZbsBatch["status"], counts?: ZbsRowCounts) {
  if (status !== "completed" || !counts) return zbsBatchLabels[status];
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  if (total && counts.delivered + counts.read === total) return "Đã gửi tất cả";
  if (counts.failed && counts.failed + counts.blocked + counts.cancelled === total) return "Gửi thất bại";
  if (counts.failed) return "Có tin thất bại";
  if (counts.unknown) return "Cần đối soát";
  if (counts.blocked) return "Có tin cần bổ sung";
  if (counts.accepted) return "Đã gửi, chờ xác nhận giao";
  return "Đã xử lý";
}
export function zbsErrorHint(code: number): string | undefined {
  return ({
    [-101]: "App gửi tin không hợp lệ. Kiểm tra App ID đã kết nối với OA.",
    [-103]: "App chưa được kích hoạt trên Zalo Developers.",
    [-104]: "Thông tin xác thực App không hợp lệ. Kiểm tra cấu hình App đã kết nối.",
    [-127]: "Tin thử chỉ gửi được tới số điện thoại quản trị viên OA hoặc App. Dùng đúng số quản trị viên hoặc tắt chế độ thử cho quản trị viên trước khi tạo lần gửi mới.",
    [-115]: "Tài khoản ZBS không đủ số dư. Kiểm tra ví ZBS trước khi tạo lần gửi mới.",
    [-126]: "Ví gửi thử không đủ số dư/hạn mức. Kiểm tra hạn mức development của App/OA.",
    [-137]: "Thanh toán ZBS thất bại. Kiểm tra số dư và tài khoản ZBS đã liên kết.",
    [-117]: "OA hoặc App chưa có quyền dùng mẫu này. Kiểm tra đúng OA, App và mã mẫu.",
    [-131]: "Mẫu chưa được Zalo phê duyệt.",
    [-132]: "Dữ liệu tham số của mẫu không hợp lệ. Kiểm tra tên, định dạng và giá trị các biến.",
    [-133]: "Zalo không cho phép gửi loại tin này trong khung giờ 22:00–07:00 (giờ Việt Nam).",
    [-118]: "Số điện thoại chưa có tài khoản Zalo hợp lệ hoặc tài khoản đã bị vô hiệu hóa.",
    [-120]: "OA chưa có quyền dùng tính năng gửi này. Kiểm tra gói dịch vụ OA.",
    [-135]: "OA chưa có quyền gửi qua số điện thoại. Kiểm tra xác thực và gói dịch vụ OA.",
    [-1351]: "Zalo đang chặn quyền gửi SĐT của OA. Kiểm tra cảnh báo vi phạm hoặc liên hệ Zalo.",
    [-136]: "App chưa liên kết tài khoản ZBS. Kiểm tra kết nối ZBS Account.",
    [-138]: "App chưa được cấp quyền dùng API này. Kiểm tra quyền Message Template trên Zalo Developers.",
    [-1381]: "OA chưa cấp cho App quyền dùng tài khoản ZBS đang liên kết.",
    [-124]: "Token OA không còn hợp lệ. Hãy kết nối lại OA.",
    [-108]: "Số điện thoại người nhận không hợp lệ.",
    [-139]: "Người nhận đã từ chối nhận loại tin mẫu này qua SĐT.",
    [-140]: "Người nhận chưa đủ điều kiện nhận loại tin này theo chính sách gửi của Zalo.",
    [-141]: "Người nhận đã từ chối nhận tin qua SĐT từ OA này.",
    [-144]: "OA đã vượt hạn mức gửi trong ngày.",
    [-1441]: "OA đã vượt hạn mức gửi tin hậu mãi trong tháng.",
    [-145]: "OA chưa được phép gửi loại nội dung của mẫu này qua SĐT.",
    [-147]: "Mẫu đã vượt hạn mức gửi trong ngày.",
    [-1471]: "Đã vượt hạn mức gửi cho khách này trong tháng.",
    [-1472]: "Đã vượt hạn mức gửi tin hậu mãi cho khách này trong ngày.",
    [-153]: "Dữ liệu gửi không đúng quy định của mẫu. Kiểm tra lại các biến và định dạng.",
    [-249]: "Mẫu chưa hỗ trợ gửi qua UID. Chọn gửi qua số điện thoại hoặc mẫu có hỗ trợ UID.",
  } as Record<number, string>)[code];
}
export function readableZbsReason(reason: string) {
  const match = reason.match(/mã\s+(-\d+)/i);
  const hint = match && zbsErrorHint(Number(match[1]));
  return hint ? `${hint} (mã ${match[1]})` : reason;
}
