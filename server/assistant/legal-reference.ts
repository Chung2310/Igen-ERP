import { customerText, sourceFollowUp, wantsReferences } from "../modules/legal-reference/services/legal-consultation";
import { compoundFollowUp } from "../modules/legal-reference/services/legal-compound-context";
import { complexSituation, isLegalSituation, isSituationQuestion } from "../modules/legal-reference/services/legal-narrative";

import type { AssistantReply, AssistantValue } from "../../src/shared/assistant-workflow";
import { formatAssistantResultTable } from "../../src/shared/assistant-result-table";
import { formatAssistantTemporalValue } from "../../src/shared/assistant-date";
import { safeAssistantHttpUrl } from "../../src/components/common/assistant-link-utils";

const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
const legalTopic = /\b(?:phap luat|phap ly|bo luat|luat\s+\S+|nghi dinh|thong tu|van ban quy pham|thu vien phap luat|kho van ban|rag|quy dinh ve|theo luat|dieu\s+\d+|khoan\s+\d+)\b/;
const legalSubject = /\b(?:nghi phep|thai san|bao hiem xa hoi|bhxh|bao hiem that nghiep|thue\s+(?:vat|gtgt|tncn|tndn|thu nhap|gia tri gia tang)|luong toi thieu|xu phat|boi thuong|cham dut hop dong|thu viec)\b/;
const knowledgeQuestion = /\b(?:bao nhieu|the nao|duoc khong|co duoc|khi nao|dieu kien|quy dinh|muc phat|thoi han|thoi gian|ty le|quyen loi)\b/;
const isLegalQuestion = (text: string) => legalTopic.test(text) || (legalSubject.test(text) && knowledgeQuestion.test(text)) || isLegalSituation(text) ||
  (complexSituation(text) && /\b(?:tranh chap|quyen|khoi kien|kien duoc|boi thuong|phap luat|dung luat|trai luat|hop phap|thoi hieu|hop dong|tien coc)\b/.test(text));
const mutation = /^(?:(?:hay|giup toi|giup minh|vui long)\s+)*(?:tao|them|sua|cap nhat|xoa|dong bo|tai len|duyet|nhap|xuat|lap)\b/;
const applicationDate = /\b(?:tai ngay|vao ngay|ngay ap dung|ap dung ngay|tinh den ngay)\s+(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[/-](\d{1,2})[/-](\d{4}))\b/;

type LegalMessage = {role:string;content:string};
const queryLimitError=(message?:LegalMessage)=>message?.role==="assistant" &&
  /Nội dung cần tra cứu:\s*tối đa [\d.]+ ký tự\./u.test(message.content);

// Walk only the current chain of clarification turns. An old length error
// is not a new subject. A spelling correction supersedes the prior wording.
function caseContinuation(question:string,messages:LegalMessage[],lastLink?:string) {
  const last=messages.at(-1);
  if(lastLink!=="/van-ban-phap-luat" && !queryLimitError(last)) return;
  const key=(s:string)=>normalize(s).trim().replace(/[.!]+$/,"");
  const text=key(question);
  if(isLegalQuestion(text) || mutation.test(text) || question.includes("?") ||
    /^(?:cau hoi khac|doi chu de|chuyen sang|bo qua|huy|cam on|xin chao|luat |nghi dinh |thong tu )\b/.test(text)) return;
  const facts=[question];
  let inferredRoot:{query:string}|undefined;
  const casePrompt=(m?:LegalMessage)=>m?.role==="assistant" &&
    m.content.startsWith("Mình chưa xác minh được đủ căn cứ để kết luận cho trường hợp này.");
  const clarificationTurn=(m?:LegalMessage)=>casePrompt(m) || queryLimitError(m) ||
    (m?.role==="assistant" && m.content.startsWith("Mình chưa thể kết luận về ") && m.content.trim().endsWith("?"));
  for(let i=messages.length-1;i>0;i-=2) {
    const reply=messages[i], user=messages[i-1];
    if(reply.role!=="assistant" || user.role!=="user") break;
    const correction=i===messages.length-1 && key(user.content)===text;
    if(!queryLimitError(reply) && !reply.content.trim().endsWith("?") && !correction) break;
    // Repeated prompts are not case boundaries. Keep walking past short
    // replies until we reach the incident that triggered the first prompt.
    if(complexSituation(normalize(user.content)) || casePrompt(reply)) {
      if(!correction) {
        inferredRoot={query:"Câu hỏi trước: "+user.content+"\nCâu hỏi tiếp: "+facts.join("\n")};
        if(complexSituation(normalize(user.content)) || !clarificationTurn(messages[i-2])) return inferredRoot;
      }
    }
    if(isLegalQuestion(key(user.content)) || user.content.includes("?")) break;
    if(!facts.some(f=>key(f)===key(user.content))) facts.unshift(user.content);
  }
  return inferredRoot;
}

/** Route knowledge questions only; record changes remain in the ERP interpreter. */
export function legalQuestionValues(question: string, messages: Array<{ role: string; content: string }> = [], lastLink?: string, pendingLegalDate = false, explicitLegalMode = false): Record<string, AssistantValue> | null {
  const text = normalize(question).trim();
  const task = text.replace(/^trong [^,]{1,100},\s*/, '');
  const repositoryStatus = /\b(?:xem|kiem tra|tra cuu|thong ke)\b.{0,50}\b(?:tinh trang|trang thai|suc khoe|so luong)\b.{0,40}\bkho van ban\b/.test(task);
  if (!text || (!explicitLegalMode && (mutation.test(task) || repositoryStatus))) return null;
  if (lastLink === "/van-ban-phap-luat" && sourceFollowUp(question)) {
    const prior = [...messages].reverse().find(m=>m.role==="user" && !sourceFollowUp(m.content));
    if (prior) return legalQuestionValues(prior.content, messages.slice(0,messages.lastIndexOf(prior)), lastLink, false, true);
  }
  const context: string[] = [];
  if (lastLink === "/van-ban-phap-luat" && !isLegalQuestion(text) && !/^(?:huy|bo qua|cau hoi khac|xem|liet ke|tim kiem|bao cao)\b/.test(task)) {
    for (let i = messages.length - 1; i > 0; i -= 2) {
      const prompt = messages[i];
      const previous = messages[i - 1];
      if (prompt.role !== "assistant" || !isSituationQuestion(prompt.content) || previous.role !== "user") break;
      context.unshift(previous.content, prompt.content.split("\n")[0]);
    }
  }
  const dateCorrection = pendingLegalDate && /^ngay\s+\d{1,4}[/-]\d{1,2}[/-]\d{1,4}$/.test(text);
  const detail = /^(?:\d+(?:[.,]\d+)? (?:ngay|thang|nam|tuoi|tuan|gio|trieu|ty|met|m2)\b|(?:toi |minh )?(?:da|chua|khong|co)(?: (?:ky|dang ky|dong|nhan|nop|lam|du|tham gia|duoc cap)\b|[.!]?$)|(?:la )?(?:ca nhan|to chuc|doanh nghiep|nguoi lao dong|nguoi su dung lao dong)[.!]?$|o |tai |toi xay |nha (?:toi |co )?\d+ tang|\d+ tang|dien tich |dat (?:o|tho cu)\b)/;
  // A short answer can complete the previous fact pattern. Require the legal
  // conversation and an entire factual phrase, not just a pronoun or number.
  const factReply = /^(?:(?:em|minh|toi|nha em|nha toi) )?(?:(?:o|thue|lam|lam viec|dong|tham gia|duoc|da o|da lam|o duoc|o tam|dinh o|moi o|moi lam) )?(?:(?:tam|khoang|hon|gan|duoc) )?\d+(?:[.,]\d+)? (?:ngay|hom|tuan|thang|nam|tieng|gio|tuoi)(?: (?:roi|thoi|a|moi ngay|mot ngay|nay)){0,2}[.!]?$/;
  const clarification = messages.at(-1);
  if(explicitLegalMode && lastLink==="/van-ban-phap-luat") {
    const continued=compoundFollowUp(question,messages);
    if(continued) return {query:continued};
  }
  const choice = text.replace(/[.!?]+$/, "").trim().replace(/^(?:toi|minh|em) (?:chon|muon hoi ve|muon biet ve) /,"");
  const offered = clarification?.content.trim().match(/Bạn muốn tìm hiểu kỹ hơn về ([^?\n]+)\?$/u)?.[1];
  const choseTopic = lastLink === "/van-ban-phap-luat" && clarification?.role === "assistant" &&
    offered && choice.length >= 3 && choice.length < 100 && /^[a-z ]+$/.test(choice) &&
    normalize(offered).split(/, | hay /).some(label=>(" "+label+" ").includes(" "+choice+" "));
  const previousQuestion=messages.at(-2);
  const narrowsOverview=explicitLegalMode && lastLink==="/van-ban-phap-luat" &&
    clarification?.role==="assistant" && previousQuestion?.role==="user" &&
    /^(?:bo )?luat [a-z ]+ moi nhat(?: nam)?(?: \d{4})?[?.]?$/.test(normalize(previousQuestion.content).trim()) &&
    /^[a-z ]{4,80}$/.test(choice) && !/^(?:luat|bo luat|nghi dinh|thong tu|toi|minh|em|cho|hay|cam on|huy|bo qua|xin chao)\b/.test(choice) &&
    !knowledgeQuestion.test(choice) &&
    choice.split(" ").filter(word=>word.length>1 && (" "+normalize(previousQuestion.content+" "+clarification.content).replace(/[^a-z]+/g," ")+" ").includes(" "+word+" ")).length>=2;
  if (choseTopic || narrowsOverview) {
    const previous = [...messages].reverse().find(message=>message.role==="user" && !sourceFollowUp(message.content));
    if (previous) {
      const selected = question.trim().replace(/[.!?]+$/,"").replace(/^(?:tôi|mình|em|toi|minh) (?:chọn|chon|muốn hỏi về|muon hoi ve|muốn biết về|muon biet ve) /iu,"");
      return {query:"Câu hỏi trước: "+previous.content+"\nChủ đề đã chọn: "+selected};
    }
  }
  // A narrative after our invitation supplies facts for the selected topic.
  const invited = clarification?.role === "assistant" && /(?:Bạn đang gặp tình huống gì và muốn biết mình có thể làm gì tiếp theo|Bạn có thể kể ngắn gọn tình huống bạn đang gặp không|Bạn định thực hiện việc này trong hoàn cảnh nào|Bạn cho mình biết thêm về [^?\n]+)\?$/.test(clarification.content.trim());
  const continued=caseContinuation(question,messages,lastLink);
  if(continued) return continued;
  if (explicitLegalMode && lastLink === "/van-ban-phap-luat" && invited &&
      !/^(?:cau hoi khac|doi chu de|bo qua|huy|luat |bo luat |nghi dinh |thong tu )/.test(text) &&
      (/^(?:toi|minh|em|gia dinh|nha toi|cong ty toi|ben toi|chung toi|du kien|dang|chuan bi|o|tai|\d+)\b/.test(text) || !isLegalQuestion(text) && !text.includes("?")) && !/\b(?:hoi ve|chuyen sang|hoi chuyen khac)\b/.test(text)) {
    const history = [...messages].reverse().filter(m=>m.role==="user").slice(0,4);
    const topic = clarification.content.match(/(?:chắc chắn về|chưa thể kết luận về|điều kiện về) ([\p{L}\p{M} ]{3,100})\. Bạn/u)?.[1];
    const start = !topic && history[0] && /^[\p{L}\p{M} ]{3,100}$/u.test(history[0].content) ? 0 : topic ? history.findIndex(m=>normalize(m.content).includes(normalize(topic))) : history.findIndex(m=>/^[\p{L}\p{M} ]{3,100}$/u.test(m.content) &&
      messages[messages.indexOf(m)-1]?.content.includes("Bạn muốn tìm hiểu kỹ hơn về"));
    if (start >= 0 && history[start]) {
      const subject=topic ?? history[start].content;
      const facts=[...history.slice(0,start).reverse().map(m=>m.content),question].join("\n");
      return {query:"Câu hỏi trước: "+subject+"\nCâu hỏi tiếp: "+facts};
    }
  }
  const continuation = (value: string) => detail.test(value) || factReply.test(value)
    || /^(?:(?:em|minh|toi) )?(?:chua|roi|chua co|co roi|chua lam|chua nop|chua dang ky|da dang ky|khong co|ko co|k co)(?: a)?[.!]?$/.test(value);
  const followUp = context.length > 0 || dateCorrection || explicitLegalMode && lastLink === "/van-ban-phap-luat" && continuation(text) || lastLink === "/van-ban-phap-luat"
    && /^(?:ban hanh ngay\b|ngay ban hanh\b|ten van ban\b|nguon\s*:\s*https?:\/\/|con\b|vay\b|the\b|neu\b|truong hop\b|giai thich\b|noi ro\b|chi tiet\b|ap dung\b|tai ngay\b|vao ngay\b)/.test(text);
  if (!explicitLegalMode && !isLegalQuestion(text) && !followUp) return null;
  let prior = followUp ? [...messages].reverse().find(message => message.role === "user" && (explicitLegalMode || isLegalQuestion(normalize(message.content))))?.content : undefined;
  if (followUp && explicitLegalMode) {
    const history:string[]=[];
    for (const m of [...messages].reverse()) {
      if (m.role !== "user") continue;
      history.unshift(m.content);
      const normalized=normalize(m.content).trim();
      if (history.length>=5 || (!continuation(normalized) && !/^(?:con|neu|vay|the|truong hop|giai thich|noi ro|chi tiet|ap dung|ngay ban hanh)\b/.test(normalized))) break;
    }
    if(history.length) prior=history.join("\n");
  }
  const query = context.length ? [...context, question].join("\n") : prior ? `Câu hỏi trước: ${prior}\nCâu hỏi tiếp: ${question}` : question;
  // Do not silently truncate the user's question or its legal conditions.
  const values: Record<string, AssistantValue> = { query };
  const priorUserMessages = followUp ? [...messages].reverse().filter(message => message.role === "user") : [];
  const topicIndex = explicitLegalMode && prior ? prior.split("\n").length-1 : priorUserMessages.findIndex(message => explicitLegalMode || isLegalQuestion(normalize(message.content)));
  const date = (dateCorrection ? "tai " + text : text).match(applicationDate) || context.slice().reverse().map(value => normalize(value).match(applicationDate)).find(Boolean) || (topicIndex >= 0
    ? priorUserMessages.slice(0, topicIndex + 1).map(message => normalize(message.content).match(applicationDate)).find(Boolean)
    : null);
  const comparison=/\b(?:so sanh|doi chieu|thay doi|khac nhau)\b/.test(normalize(query)) &&
    (query.match(/\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{4}|\d{4}-\d{2}-\d{2})\b/g)?.length ?? 0)>=2;
  if (date && !comparison) values.asOf = `${date[1] ?? date[6]}-${date[2] ?? date[5].padStart(2, "0")}-${date[3] ?? date[4].padStart(2, "0")}`;
  return values;
}

function withPointSources(text:string,data:Record<string,unknown>,query:string) {
  const plain=customerText(text);
  if(/\b(?:khong can|dung|bo qua|an) (?:nguon|trich|can cu)\b/.test(normalize(query))) return plain;
  const sources=Array.isArray(data.sources) ? data.sources : [];
  const points=Array.isArray(data.pointSources) ? data.pointSources : [];
  const blocks=text.split(/\n+(?:Bản trích \d{2}\/|Có sử dụng bản trích ngày |Phạm vi tra cứu trong kho hiện có|Ngày tra cứu:)/u)[0].split(/\n{2,}/);
  if(!points.length && !plain.startsWith("• ") && blocks.filter(block=>/\[\d+\]/.test(block)).length<2) return plain;
  return blocks.map((block,index)=>{
    const body=customerText(block);
    const refs=new Set<string>();
    for(const [citation] of block.matchAll(/\[\d+\]/g)) {
      const source=sources.find(row=>row?.citation===citation);
      if(!source) continue;
      const url=typeof source.sourceUrl==="string" && safeAssistantHttpUrl(source.sourceUrl);
      const point=points[index];
      const local=[source.point && "điểm "+source.point,source.clause && "khoản "+source.clause,source.article,source.symbol].filter(Boolean).join(" · ");
      const label=point?.citation===citation ? point.label : local;
      const safe=typeof label==="string" && /^[\p{L}\p{M}\d ./·-]{2,120}$/u.test(label) ? label : "";
      const title=typeof source.title==="string" ? source.title.replace(/[\[\]<>*\x60\r\n]/g," ").replace(/\s+/g," ").trim().slice(0,160) : "";
      if(url) refs.add("["+(safe || title || "Xem nguồn")+"]("+url.replace(/\(/g,"%28").replace(/\)/g,"%29")+")");
      else if(safe) refs.add(safe);
    }
    return refs.size ? body+"\n"+(points[index] && !points[index].label ? "Nguồn tham khảo — " : "Căn cứ — ")+[...refs].join(", ") : body;
  }).join("\n\n");
}

export function legalAnswerReply(result: unknown, question?:string): AssistantReply {
  const envelope = result && typeof result === "object" && !Array.isArray(result) ? result as Record<string, unknown> : {};
  const data = envelope.data && typeof envelope.data === "object" && !Array.isArray(envelope.data) ? envelope.data as Record<string, unknown> : envelope;
  // Keep numbered explanations from being mistaken for rows by the shared table parser.
  const answer = typeof data.answer === "string" ? data.answer.trim().replace(/^(\s*\d+)\.\s+/gm, "$1) ") : "";
  if (!answer) return { status: "failed", reply: "Chưa nhận được câu trả lời từ kho văn bản pháp luật. Bạn thử lại nhé." };
  const query = question ?? (typeof data.query === "string" ? data.query : "");
  if (!wantsReferences(query) && !sourceFollowUp(query)) {
    const plain = typeof data.customerAnswer === "string" ? data.customerAnswer : answer;
    return {status:"completed",reply:withPointSources(plain,data,query) || "Bạn muốn mình làm rõ vấn đề cụ thể nào?",link:"/van-ban-phap-luat"};
  }
  const asOf = typeof data.asOf === "string" ? formatAssistantTemporalValue(data.asOf) : undefined;
  const datedAnswer = asOf ? `${answer}\nNgày tra cứu: ${asOf}` : answer;
  const records = (Array.isArray(data.sources) ? data.sources : []).filter(source => source && typeof source === "object").map(source => {
    const value = (key: string) => typeof source[key] === "string" ? source[key] : "";
    const url = safeAssistantHttpUrl(value("sourceUrl"));
    return {
      "Trích dẫn": value("citation"),
      "Văn bản": [value("symbol"), value("title")].filter(Boolean).join(" — "),
      "Điều khoản": [value("article"), value("clause") && `Khoản ${value("clause")}`, value("point") && `Điểm ${value("point")}`].filter(Boolean).join(" / "),
      "Cơ quan ban hành": value("issuingAuthority"),
      ...(url ? { "Nguồn": url } : {}),
    };
  });
  return {
    status: "completed",
    reply: records.length ? `${datedAnswer}\n\n${formatAssistantResultTable("Nguồn văn bản pháp luật", records)}` : datedAnswer,
    link: "/van-ban-phap-luat",
  };
}
