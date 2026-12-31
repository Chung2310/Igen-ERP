import { normalizeLegal } from "./legal-research";

export function wantsReferences(query:string) {
  const text=normalizeLegal(query);
  return !/\b(?:khong can|dung|bo qua) (?:nguon|trich|can cu)\b/.test(text) &&
    /\b(?:dan nguon|kem nguon|nguon(?: goc van ban| tham khao| van ban| phap luat| nao| dau|$)|trich dan|trich nguyen|nguyen van|toan van|can cu phap ly|can cu nao|dieu nao|khoan nao|van ban nao|luat nao|so hieu|duong dan|link van ban)\b/.test(text);
}

export function sourceFollowUp(query:string) {
  return /^(?:(?:xem giup|cho (?:minh|toi|em)|gui|xem|xin|cho xem|co|lay|them|hay cho toi) )*(?:nguon|dan nguon|trich dan|can cu phap ly|can cu nao|dieu nao|khoan nao|van ban nao)(?: (?:dau|nao|khong|voi|di|a|nhe|giup toi|giup minh|cua cau tren|cho cau tren|phap luat|tham khao))*$/.test(normalizeLegal(query));
}

export const consultationInstructions = [
  "Hãy trả lời như khi trò chuyện với người chưa học luật. Câu đầu trả lời thẳng điều người hỏi muốn biết. Dùng bạn, gọi đúng vai trò đã biết, không đoán hoàn cảnh.",
  "Khi khách hỏi chung, ưu tiên quy định áp dụng chung. Không dùng quy định chỉ dành cho một nghề, đối tượng hay địa phương cụ thể nếu khách chưa nêu bối cảnh đó. Nếu chỉ có trường hợp đặc thù, hỏi để xác định đối tượng thay vì liệt kê chúng. Không nhận xét về đoạn trích hoặc kho dữ liệu.",
  "Với câu hỏi rộng, nhóm theo quyết định người đọc cần đưa ra. Mỗi ý giải thích ai bị ảnh hưởng, điều kiện quan trọng, hệ quả và bước nên làm nếu có căn cứ. Nêu cụ thể người đọc cần kiểm tra gì. Không viết những câu lặp lại yêu cầu như cần đáp ứng các điều kiện mà không nói điều kiện nào. Nếu có nhiều điều kiện đồng thời thì tách chúng để dễ đọc, giữ nguyên các quan hệ và, hoặc, trừ khi. Chỉ thêm ví dụ ngắn khi không làm thay đổi quy tắc.",
  "Với câu hỏi mới nhất, phân biệt điều đang áp dụng với thay đổi đã chứng minh được. Không gọi quy định cũ là điểm mới. Với tổng quan, chỉ viết những gì đã xác minh, hệ thống tự nối câu lưu ý về giới hạn. Không viết lời dẫn về nguồn hoặc kho.",
  "Không mở đầu bằng tên luật. Không liệt kê số văn bản, điều khoản, trạng thái hiệu lực, ngày tra cứu hay mô tả kho dữ liệu. Chỉ nói về thời điểm khi ảnh hưởng trực tiếp đến câu trả lời hoặc người dùng hỏi.",
  "Mã [n] cuối từng nhận định chỉ dùng nội bộ để kiểm chứng. Không chép văn bản. Không lặp dữ kiện khách đã cung cấp. Khi cần, kết thúc bằng một câu hỏi cụ thể về điều có thể thay đổi hướng tư vấn.",
].join(" ");

// Strip only display references after review. Never reconstruct a rejected draft.
export function customerText(text:string) {
  return text.split(/\n+(?:Bản trích \d{2}\/|Có sử dụng bản trích ngày |Phạm vi tra cứu trong kho hiện có|Ngày tra cứu:)/u)[0]
    .replace(/[ \t]*\[\d+\]/g,"").replace(/[ \t]+([.,!?])/g,"$1").trim();
}

export function focusQuestion(options:string[]) {
  const labels = [...new Set(options.map(s=>s.trim().toLocaleLowerCase("vi")))]
    .filter(s=>/^[\p{L}\p{M} ]{3,52}$/u.test(s) && !/\b(?:nguon|van ban|dieu khoan|tong quan|tong hop|nghi dinh|thong tu|hieu luc|sua doi|huong dan|cap nhat|nam|bo qua|mat khau|ma otp|chi thi|he thong)\b/.test(normalizeLegal(s))).slice(0,3);
  if (labels.length<2) return "Bạn đang gặp tình huống gì và muốn biết mình có thể làm gì tiếp theo?";
  return "Bạn muốn tìm hiểu kỹ hơn về " + labels.slice(0,-1).join(", ") + " hay " + labels.at(-1) + "?";
}

export function incompleteConsultation(query:string, options:string[] = [], activity=false) {
  if(activity) {
    const topics=focusQuestion(options);
    return "Mình chưa xác minh được đầy đủ các điều kiện áp dụng. " + (topics.startsWith("Bạn muốn tìm hiểu") ? topics : "Bạn đang chuẩn bị thực hiện hay đã bắt đầu rồi?");
  }
  const text = normalizeLegal(query);
  const limit = /\b(?:moi nhat|diem moi|cap nhat|thay doi|co gi moi)\b/.test(text)
    ? "Mình chưa xác nhận được những thay đổi mới nhất liên quan đến câu hỏi của bạn."
    : "Mình chưa đủ thông tin để trả lời chắc chắn trường hợp này.";
  return limit + "\n\n" + focusQuestion(options);
}

const weights = {relevance:25,accuracy:25,coverage:20,clarity:15,usefulness:15};
export function consultationScore(scores:unknown) {
  if (!scores || typeof scores !== "object") return 0;
  let total = 0;
  for (const [key,weight] of Object.entries(weights)) {
    const value=(scores as Record<string,unknown>)[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value<0 || value>100) return 0;
    total += value*weight;
  }
  return total/100;
}

/** This note describes the limits of the answer, never the legal status of a document. */
export function updateNotice(answer:string, day:string, changeVerified?:boolean) {
  const note=changeVerified !== false
    ? "Mình chưa xác nhận được tất cả thay đổi đến thời điểm bạn hỏi."
    : "Mình chưa xác định được điểm nào mới trong năm "+day.slice(0,4)+".";
  const body=answer.trim();
  return body.endsWith("?") ? note+"\n\n"+body : body+"\n\n"+note;
}

type SubjectGroup = {topic:string; coverage:string; references:{citation:string;role:string}[]};
export function coveredSubject(groups:SubjectGroup[], topics:string[]) {
  const candidates=groups.filter(g=>g.coverage==="có căn cứ" && topics.includes(g.topic) &&
    g.references.length && /^[\p{L}\p{M} ]{3,85}$/u.test(g.topic));
  const weight=(g:SubjectGroup)=>g.references.reduce((n,r)=>
    n+(["điều kiện","ngoại lệ","tác động","thủ tục","sửa đổi"].includes(r.role)?2:1),0);
  return candidates.sort((a,b)=>weight(b)-weight(a)).at(0);
}
