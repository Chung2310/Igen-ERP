const messages = {
  empty: "Tệp đang trống (không có dữ liệu) nên chưa thể gửi. Hãy kiểm tra lại tệp rồi chọn tệp khác.",
  network: "Mất kết nối mạng hoặc đường truyền bị gián đoạn nên chưa gửi được tệp. Hãy kiểm tra kết nối mạng rồi thử lại.",
  timeout: "Tệp tải lên quá lâu nên hệ thống đã tạm dừng. Hãy kiểm tra đường truyền mạng hoặc chọn tệp nhẹ hơn rồi thử lại.",
  size: "Tệp có dung lượng quá lớn, vượt mức cho phép khi gửi. Hãy nén nhỏ tệp hoặc chia thành nhiều tệp rồi gửi lại.",
  format: "Loại tệp này hiện chưa được hỗ trợ gửi trong trò chuyện. Hãy chuyển sang định dạng thông dụng khác rồi thử lại.",
  damaged: "Không thể xử lý tệp vì tệp bị hỏng hoặc không đọc được nội dung. Hãy mở kiểm tra hoặc lưu lại tệp mới rồi gửi lại.",
  read: "Không đọc được tệp từ máy của bạn. Tệp có thể đã đổi vị trí hoặc không còn tồn tại. Hãy chọn lại tệp rồi gửi.",
  auth: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại rồi gửi lại tệp.",
  permission: "Bạn không có quyền gửi tệp trong cuộc trò chuyện này. Hãy liên hệ trưởng nhóm hoặc người quản trị để được cấp quyền.",
  roomNotFound: "Cuộc trò chuyện này không còn tồn tại hoặc bạn không còn trong phòng. Hãy tải lại trang để cập nhật.",
  busy: "Bạn đang gửi quá nhiều tệp liên tiếp. Hãy chờ vài giây rồi thử lại.",
  storage: "Hệ thống lưu trữ tệp hiện đang tạm ngừng hoạt động. Hãy báo cho người quản trị để kiểm tra.",
  quota: "Dung lượng lưu trữ của hệ thống đã đầy nên chưa thể nhận thêm tệp. Hãy liên hệ người quản trị để mở rộng dung lượng.",
  invalid: "Thông tin tệp gửi lên chưa hợp lệ nên hệ thống chưa thể tiếp nhận. Hãy chọn lại tệp rồi thử lại.",
  server: "Hệ thống nhận tệp đang tạm gặp sự cố. Hãy chờ một lát rồi bấm Thử lại.",
  aborted: "Bạn đã hủy quá trình gửi tệp này.",
  unknown: "Chưa gửi được tệp do sự cố không mong muốn. Hãy kiểm tra lại tệp và kết nối mạng rồi bấm Thử lại; nếu vẫn không được, hãy báo cho người quản trị.",
} as const;

export class ChatUploadError extends Error {
  constructor(error: unknown, status?: number, fileName?: string) {
    const message = getChatUploadErrorMessage(error, status);
    const hasFilePrefix = Boolean(fileName && message.startsWith(`${fileName}: `));
    super(fileName && !hasFilePrefix ? `${fileName}: ${message}` : message);
    this.name = "ChatUploadError";
  }
}

// Inspect diagnostic fields, but only return approved plain-Vietnamese messages.
function diagnostics(error: unknown, depth = 0): string {
  if (depth > 3 || error == null) return "";
  if (typeof error === "string") return error.slice(0, 8000);
  if (typeof error !== "object") return "";
  const fields = error as Record<string, unknown>;
  return ["name", "code", "message", "details", "error", "cause"]
    .map(key => diagnostics(fields[key], depth + 1)).join(" ");
}

export function getChatUploadErrorMessage(error: unknown, status?: number): string {
  if (error instanceof ChatUploadError) return error.message;
  const text = diagnostics(error);
  if (/AbortError|đã hủy tải/i.test(text)) return messages.aborted;
  if (/CHAT_FILE_EMPTY|empty file|file is empty|0 bytes?|tệp.{0,20}(?:trống|rỗng)/i.test(text)) return messages.empty;
  if (status === 401) return messages.auth;
  if (status === 403) return messages.permission;
  if (status === 404 || /phòng chat không tồn tại|không còn tồn tại/i.test(text)) return messages.roomNotFound;
  if (status === 413 || /LIMIT_FILE_SIZE|PAYLOAD_TOO_LARGE|entity.too.large|(?:file|payload|entity|request).{0,40}(?:too large|too big)|(?:file size|maximum).{0,40}(?:exceed|limit|is \d+)|tệp.{0,40}(?:quá lớn|vượt quá)|dung lượng.{0,40}(?:vượt|giới hạn)/i.test(text)) return messages.size;
  if (status === 415 || /unsupported.{0,30}(?:format|type|media|extension)|(?:format|type|extension).{0,30}(?:not supported|not allowed|invalid)|định dạng.{0,30}(?:không|chưa).{0,10}hỗ trợ/i.test(text)) return messages.format;
  if (/invalid (?:image|video|audio|file)|corrupt|tệp.{0,10}hỏng/i.test(text)) return messages.damaged;
  if (/CHAT_FILE_READ|NotReadableError|NotFoundError|SecurityError/i.test(text)) return messages.read;
  if (status === 429) return messages.busy;
  if (/quota|storage.{0,30}(?:full|exceed)|hết dung lượng/i.test(text)) return messages.quota;
  if (/cloud_name is disabled|configuration is incomplete|cấu hình.{0,30}(?:chưa|thiếu)|chưa cấu hình|bị vô hiệu hóa/i.test(text)) return messages.storage;
  if (status === 408 || status === 504 || /timeout|timed? ?out|ETIMEDOUT|ECONNABORTED|hết thời gian chờ/i.test(text)) return messages.timeout;
  if (status !== undefined && status >= 500) return messages.server;
  if (/failed to fetch|network.?error|network request failed|load failed|ERR_NETWORK|ERR_CONNECTION|ECONNRESET|ECONNREFUSED|ENOTFOUND|socket hang up|mất kết nối/i.test(text)) return messages.network;
  if (/unauthorized|token.{0,15}expired|phiên đăng nhập.{0,20}(?:hết hạn|không hợp lệ)/i.test(text)) return messages.auth;
  if (/permission denied|forbidden|không có quyền|chỉ trưởng nhóm|không phải là thành viên/i.test(text)) return messages.permission;
  if (status === 400) return messages.invalid;
  return messages.unknown;
}
