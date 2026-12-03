import { AI_PROVIDER_TEMPORARY_ERROR, isAiProviderBillingError } from "../../shared/ai-provider-error";

const fallbackMessage = "Hệ thống tạm thời chưa thể xử lý yêu cầu này. Vui lòng thử lại sau ít phút.";
const aiBusyMessage = "Hệ thống AI hiện đang bận hoặc quá tải. Vui lòng thử lại sau ít phút.";
const aiUnavailableMessage = "Hệ thống AI đang tạm gián đoạn. Vui lòng thử lại sau ít phút.";

const genericPlaceholderPattern = /^(?:yêu cầu không thể xử lý\.?|đã xảy ra lỗi hệ thống\.?|không thể xử lý yêu cầu\.?|internal server error|bad gateway|service unavailable|gateway timeout|too many requests|unprocessable entity|unknown error)$/i;

function extractStatus(value: unknown): number | undefined {
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as { status?: unknown; statusCode?: unknown };
  if (typeof candidate.status === "number" && Number.isFinite(candidate.status) && candidate.status > 0) {
    return candidate.status;
  }
  if (typeof candidate.statusCode === "number" && Number.isFinite(candidate.statusCode) && candidate.statusCode > 0) {
    return candidate.statusCode;
  }
  return undefined;
}

function extractMessage(value: unknown): string {
  if (value instanceof Error) return value.message;
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && typeof (value as { message?: unknown }).message === "string") {
    return (value as { message: string }).message;
  }
  return "";
}

function messageForStatus(status: number | undefined, fallback: string): string {
  if (!status) return fallback;
  if (status === 429) return "Hệ thống đang bận do có quá nhiều yêu cầu cùng lúc. Vui lòng đợi một chút rồi thử lại.";
  if (status === 408 || status === 504) return "Máy chủ phản hồi quá thời gian chờ do đang bận. Vui lòng thử lại sau ít phút.";
  if (status === 502 || status === 503) return "Máy chủ đang bận hoặc tạm thời gián đoạn. Vui lòng thử lại sau ít phút.";
  if (status >= 500) return "Máy chủ đang gặp sự cố tạm thời khi xử lý. Vui lòng thử lại sau ít phút.";
  if (status === 401) return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.";
  if (status === 403) return "Bạn không có quyền thực hiện thao tác này.";
  if (status === 404) return "Dữ liệu hoặc tài liệu không còn tồn tại. Vui lòng tải lại trang để kiểm tra.";
  if (status === 409) return "Dữ liệu vừa được cập nhật ở nơi khác. Vui lòng tải lại trang rồi thử lại.";
  if (status === 413) return "Tệp hoặc dữ liệu gửi lên vượt quá dung lượng cho phép.";
  if (status === 400 || status === 422) return "Thông tin hoặc dữ liệu chưa đủ hợp lệ để xử lý. Vui lòng kiểm tra lại rồi thử lại.";
  return fallback;
}

/** Also handles old saved errors and browser failures when a server has not yet been updated. */
export function userMessage(value: unknown, fallback = fallbackMessage): string {
  const status = extractStatus(value);
  const message = extractMessage(value).trim();
  if (!message) return messageForStatus(status, fallback);
  if (isAiProviderBillingError(message)) return AI_PROVIDER_TEMPORARY_ERROR;
  if (/vẫn đang xử lý|still processing/i.test(message)) return "Yêu cầu vẫn đang được xử lý. Bạn có thể kiểm tra lại sau ít phút.";
  if (/cloudinary/i.test(message)) {
    return /download|tải (?:file|tệp) từ|xem trước/i.test(message)
      ? "Chưa tải được tệp đã lưu. Vui lòng thử lại sau ít phút."
      : "Chưa lưu được tệp vào hệ thống. Vui lòng thử lại sau ít phút.";
  }
  if (/open\s*router?|openai|anthropic|gemini|gpt-[\w.-]+|\bluna\b|provider|dịch vụ ai\b/i.test(message)) {
    if (/(?:429|502|503|504|rate[\s-]?limit|too many requests|overloaded|busy|quá tải|đang bận|tạm thời không khả dụng)/i.test(message) || (status !== undefined && [429, 502, 503, 504].includes(status))) {
      return aiBusyMessage;
    }
    if (/\btimeout\b|timed?\s*out|quá thời gian/i.test(message) || status === 408) {
      return "Hệ thống AI phản hồi lâu hơn dự kiến do đang bận. Vui lòng thử lại sau ít phút.";
    }
    return aiUnavailableMessage;
  }
  if (/insufficient (?:funds|credits?)|\bcredits?\b|max[_ ](?:output[_ ])?tokens?/i.test(message)) {
    return aiUnavailableMessage;
  }
  if (/rate[\s-]?limit|too many requests|overloaded|service unavailable|bad gateway/i.test(message)) {
    return aiBusyMessage;
  }
  if (/ánh xạ|\b(?:binding|placeholder)\b/i.test(message)) {
    return "Chưa thể điền dữ liệu vào mẫu tài liệu đã chọn. Hãy kiểm tra lại mẫu hoặc dùng mẫu mặc định.";
  }
  if (/\btimeout\b|timed?\s*out|quá thời gian chờ|(?:xử lý|AI|đọc mẫu|tạo file)[^.\n]{0,90}quá (?:thời gian|lâu)/i.test(message)) {
    return "Hệ thống xử lý lâu hơn dự kiến do đang bận. Vui lòng thử lại sau ít phút.";
  }
  if (/failed to fetch|fetch failed|network(?:error| request)|\b(?:ECONN\w*|ENOTFOUND|EAI_AGAIN)\b/i.test(message)) {
    return "Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.";
  }
  if (/cookie|https?\s+trên máy chủ/i.test(message)) {
    return "Phiên đăng nhập chưa được lưu. Vui lòng đăng nhập lại.";
  }
  if (genericPlaceholderPattern.test(message)) {
    return messageForStatus(status, fallback);
  }
  if (/\b(?:XML|JSON|OpenXML|namespace|schema|Traceback|TypeError|SyntaxError|ReferenceError|Mongo\w*|ENOENT|EPERM|EACCES|E11000|stderr|stdout|sandbox|container_id|bodyKeys|shellCalls)\b|HTTP\s*[=:]?\s*\d{3}|\.env\b|\b(?:API[ _-]?key|api_secret)\b|(?:[A-Z]:\\|\/workspace\/|\/home\/|\/api\/|node_modules[\\/])|https?:\/\/|\bat\s+\S+\s*\([^\n]+:\d+:\d+\)|\b(?:contentType|bodyBytes|requestId|statusCode|response)\s*[=:]/i.test(message)) {
    return messageForStatus(status, fallback);
  }
  if (!/[^\p{ASCII}]/u.test(message)) {
    return messageForStatus(status, fallback);
  }
  return message;
}
