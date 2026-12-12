const consentErrorTranslations: Array<[RegExp, string]> = [
  [
    /footage does not match consent|instant avatar consent identity match failed|instant avatar group identity match failed|identity match failed/i,
    "Video avatar và video xác nhận không khớp người. Hãy để cùng một người xuất hiện trong cả hai video, quay ở nơi đủ sáng và dùng camera rõ nét.",
  ],
  [
    /no face detected in consent footage|no face detected/i,
    "Không nhận diện được khuôn mặt trong video xác nhận. Hãy để khuôn mặt luôn rõ và hướng về camera.",
  ],
  [
    /no valid audio detected in consent footage|consent video missing audio|no audio detected/i,
    "Không nghe rõ tiếng trong video xác nhận. Hãy bật micro, kiểm tra quyền sử dụng micro và quay lại ở nơi yên tĩnh.",
  ],
  [
    /code incorrect|code not detected|consent code/i,
    "Mã xác nhận chưa đúng hoặc chưa được nhận diện. Hãy đọc rõ từng ký tự theo hướng dẫn trên màn hình.",
  ],
  [
    /consent validation failed|please follow the consent script|follow the consent script/i,
    "Video xác nhận chưa đạt yêu cầu. Vui lòng xác thực lại: đọc đúng nguyên văn kịch bản, giữ khuôn mặt ổn định và đảm bảo tiếng, hình đồng bộ.",
  ],
  [
    /consent video duration is too long|consent video too long|duration is too long/i,
    "Video xác nhận quá dài. Hãy quay lại và gửi video dưới 30 giây.",
  ],
  [
    /consent video empty video stream|empty video stream|video corrupted/i,
    "Video xác nhận không có hình ảnh hợp lệ hoặc tệp bị lỗi. Hãy quay và gửi lại một video mới.",
  ],
  [
    /footage validation failed|consent footage/i,
    "Video xác nhận chưa đáp ứng yêu cầu. Hãy quay một lần liên tục, rõ mặt, đủ sáng và có âm thanh rõ ràng.",
  ],
  [
    /failed to track your face|no human face detected|face not stable|large face angle|face was not stable/i,
    "HeyGen chưa nhận diện ổn định khuôn mặt. Hãy nhìn thẳng vào camera, giữ khuôn mặt rõ trong khung hình và hạn chế xoay đầu.",
  ],
  [
    /multiple scenes detected|one continuous recording|scene changes|cuts or transitions/i,
    "Video có cảnh cắt hoặc chuyển cảnh. Hãy quay lại trong một lần liên tục, không cắt ghép.",
  ],
  [
    /video format not supported|unsupported video format/i,
    "Định dạng video chưa được hỗ trợ. Hãy quay hoặc chuyển video sang MP4, MOV hoặc WebM rồi gửi lại.",
  ],
  [
    /http download failed|download failed|url is private|url.*expired/i,
    "HeyGen không tải được video xác nhận. Hãy kiểm tra đường dẫn còn hiệu lực hoặc quay và gửi video trực tiếp.",
  ],
  [
    /audio is too short or corrupted|audio too short|audio.*corrupted/i,
    "Âm thanh trong video xác nhận quá ngắn hoặc bị lỗi. Hãy quay lại với âm thanh rõ và liên tục.",
  ],
  [
    /multiple failed attempts|three unsuccessful attempts/i,
    "Bạn đã thử xác thực nhiều lần nhưng chưa thành công. Vui lòng liên hệ Quản trị viên để được hỗ trợ trước khi thử lại.",
  ],
  [
    /server error|workflow internal error|instant avatar errored|internal error/i,
    "HeyGen gặp lỗi khi xử lý video xác nhận. Vui lòng thử lại sau; nếu lỗi tiếp tục, hãy liên hệ Quản trị viên.",
  ],
];

const genericConsentError = "Không thể xác thực video consent. Vui lòng kiểm tra lại hình ảnh, âm thanh và kịch bản rồi thử lại.";

export function localizeHeyGenConsentMessage(message: string) {
  const value = String(message || "").trim();
  if (!value) return genericConsentError;

  const translation = consentErrorTranslations.find(([pattern]) => pattern.test(value));
  if (translation) return translation[1];

  // This helper is only used for errors shown inside consent flows. Keep unknown
  // provider errors in Vietnamese instead of exposing raw English to employees.
  if (!/[\u00C0-\u024F]/.test(value)) return genericConsentError;
  return value;
}
