import { normalizeLegal } from "./legal-research";

// Ask only for facts that change applicability. Never collect document IDs,
// full addresses or personal identifiers through the planner.
const questions = {
  place:"Việc này diễn ra ở tỉnh hoặc thành phố nào?",
  land:"Giấy chứng nhận ghi mục đích sử dụng đất là gì?",
  scale:"Công trình dự kiến có bao nhiêu tầng và diện tích sàn bao nhiêu?",
  schedule:"Công ty áp dụng lịch làm việc theo ngày hay theo tuần?",
  contract:"Bạn đã ký loại hợp đồng nào?",
  duration:"Thời gian dự kiến là bao lâu?",
  event:"Sự việc xảy ra vào thời điểm nào?",
  consent:"Chủ sở hữu đã đồng ý cho bạn đăng ký chưa?",
  age:"Người liên quan bao nhiêu tuổi?",
  role:"Bạn tham gia với tư cách nào trong việc này?",
};
const known:Record<keyof typeof questions,RegExp>={
  place:/\b(?:tinh |thanh pho |ha noi|tp hcm|ho chi minh|da nang|hai phong|can tho)\b/,
  land:/\b(?:dat o|dat tho cu|dat nong nghiep|dat trong|dat rung|dat thuong mai)\b/,
  scale:/\b\d+ tang\b.*\b\d+ (?:m2|met vuong)\b/,
  schedule:/\btheo (?:ngay|tuan)\b/,
  contract:/\b(?:hop dong (?:khong |co )?xac dinh|hop dong thu viec|hop dong lao dong)\b/,
  duration:/\b\d+ (?:ngay|thang|nam|tuan|gio)\b/,
  event:/\b(?:19|20)\d{2}\b/,
  consent:/\b(?:dong y|cho phep)\b/,
  age:/\b\d+ tuoi\b/,
  role:/\b(?:ben mua|ben ban|nguoi lao dong|chu nha|nguoi thue)\b/,
};
export function factQuestion(key:unknown,query:string) {
  if(typeof key!=="string" || !Object.hasOwn(questions,key)) return;
  const name=key as keyof typeof questions;
  if(!known[name].test(normalizeLegal(query))) return questions[name];
}
export function compoundFollowUp(question:string,messages:readonly {role:string;content:string}[]) {
  if(!question.trim() || question.length>240 || /[?？]/.test(question) ||
    /^(?:doi chu de|cau hoi khac|bo qua|huy|hoi ve|tra cuu|cho toi hoi|tim kiem|luat |bo luat |nghi dinh )/.test(normalizeLegal(question))) return;
  const context=[question.trim()];
  for(let i=messages.length-1;i>0 && context.length<5;i-=2) {
    const prompt=messages[i],previous=messages[i-1];
    const asked=Object.values(questions).find(q=>prompt.content.trim().endsWith(q));
    if(prompt.role!=="assistant" || previous.role!=="user" || !asked) break;
    context[0]=asked+" "+context[0];
    context.unshift(previous.content);
  }
  if(context.length<2) return;
  return "Câu hỏi trước: "+context[0]+"\nCâu hỏi tiếp: "+context.slice(1).join("\n");
}
