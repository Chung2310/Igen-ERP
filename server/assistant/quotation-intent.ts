/** Extract a clearly labelled quote brief without splitting product lists, email addresses or filenames. */
export function customerQuoteBrief(text: string): Record<string, string> | undefined {
  const fold = (value: string) => value.normalize("NFC").normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d").toLowerCase();
  const source = text.normalize("NFC").trim();
  const normalized = fold(source);
  // Vietnamese NFC letters fold to one character each, so offsets refer to the original spelling.
  if (normalized.length !== source.length || /\b(?:sau do|tiep theo|roi (?:gui|xuat|tao|xoa)|tu chon san pham)\b/.test(normalized)) return;
  const header = /(?:^|\s*[,;.!\n]\s*|\s+va\s+)(?:(?:tao|lap|len|lam|soan)\s+bao gia(?: khach hang)?\s+cho|ten khach(?: hang)?|khach hang|(?:yeu cau|nhu cau)(?: khach hang)?|(?:so dien thoai|dien thoai|sdt|email)(?: khach hang)?|(?:dung |chon |su dung )?mau(?: bao gia)?)(?=\s|:)/g;
  const matches = [...normalized.matchAll(header)];
  if (matches.length < 2 || matches[0].index !== 0) return;
  const values: Record<string, string> = {};
  for (const [index, match] of matches.entries()) {
    const label = match[0].trim().replace(/^[,;.!]\s*|^va\s+/, "");
    let value = source.slice(match.index + match[0].length, matches[index + 1]?.index)
      .trim().replace(/^(?:(?:là|la)\s+|:\s*)/iu, "").trim();
    const key = /^(?:yeu cau|nhu cau)/.test(label) ? "sourceRequirements"
      : /^(?:so dien thoai|dien thoai|sdt)/.test(label) ? "customerPhone"
      : label.startsWith("email") ? "customerEmail" : /\bmau\b/.test(label) ? "templateId" : "customerName";
    if (key === "customerName") value = value.replace(/\s+(?:giúp|giup|cho)\s+(?:tôi|toi|mình|minh)$/iu, "");
    if (!value || (key !== "sourceRequirements" && values[key])) return;
    if (key === "customerName" && (!/^[\p{L}\p{M}\d '&-]{1,100}$/u.test(value) || /\b(?:can nha|he thong|camera|wifi|cong trinh|giup toi)\b/.test(fold(value)))) return;
    if (key === "customerEmail" && !/^[^\s@]+@[^\s@]+\.[^\s@,;]+$/.test(value)) return;
    if (key === "customerPhone" && !/^\+?\d[\d .()-]{5,20}\d$/.test(value)) return;
    if (key === "templateId" && /\b(?:bat ki|bat ky|tuy y|nao cung duoc)\b/.test(fold(value))) return;
    values[key] = values[key] ? `${values[key]}; ${value}` : value;
  }
  return values.sourceRequirements ? values : undefined;
}

export function explicitlyRequestsBudgetCreation(text: string): boolean {
  const t = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ");
  const positive = t.replace(/\b(?:khong|dung|chua)\s+(?:can\s+|muon\s+)?(?:tao|lap|len|lam|de xuat)\s+(?:phuong an\s+)?ngan sach\b/g, "");
  return /\b(?:tao|lap|len|lam|de xuat|goi y)\s+(?:(?:giup|cho)\s+(?:toi|minh)\s+)?(?:(?:mot|ban)\s+)?(?:ngan sach|phuong an)\b/.test(positive);
}

export function quotationIntent(text: string): { domain: boolean; actionId?: string } {
  const t = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
  if (/\b(?:sua chua|bao hanh|phieu sua|pos|ca ban hang|don ban le|lao dong|nhan su)\b/.test(t)) return { domain: false };
  const domain = /\bhop dong\b/.test(t) && /\b(?:ben a|ben b|ben ban|khach hang|cong trinh|du an|ten khach)\b/.test(t) || /\bhd-[\w-]+|\bhop dong (?:bao gia|thi cong|dich vu)\b/.test(t) || /\b(?:bao gia|du toan|bang gia|nghiem thu|quyet toan)\b/.test(t) || /\b(?:bg|dt|nt)-[\w-]+/i.test(t);
  if (!domain || /\b(?:la gi|huong dan|cach (?:tao|lap|su dung))\b/.test(t)) return { domain: false };
  if (/\b(?:clone|nhan ban|sao chep|copy|tao ban sao|lam ban sao)\b/.test(t)
    && !/\b(?:hop dong|nghiem thu|bang gia|mau bao gia|mau du toan)\b/.test(t)) {
    if (/\bdu toan\b/.test(t)) return { domain: true, actionId: "quotation.estimate.clone" };
    if (/\bbao gia\b/.test(t)) return { domain: true, actionId: "quotation.customer-quote.clone" };
  }
  const create = /\b(?:tao|lap|them|nhap moi|len|soan|lam)\b/.test(t) || /\b(?:can|muon)\s+(?:mot\s+|ban\s+)?du toan\b/.test(t);
  const explicitEstimate = create && /\bdu toan\b/.test(t) && !explicitlyRequestsBudgetCreation(text);
  const estimateFromQuote = /\b(?:(?:tu|theo|dua tren|dua vao|can cu(?: vao)?)\s+(?:bao gia|bg-[\w-]+))\b/.test(t);
  const estimateFromAnalyzedRequest = /\byeu cau da (?:duoc )?phan tich\b/.test(t);
  const update = /\b(?:cap nhat|sua|chinh sua|chinh|bo sung|thay doi|doi|dieu chinh)\b/.test(t);
  const remove = /\b(?:xoa|go bo)\b/.test(t);
  const quoteTarget = /\b(?:bao gia|du toan|(?:bg|dt)-[\w-]+)\b/.test(t);
  const productChange = /\b(?:san pham|mat hang|hang muc|dong|don gia|so luong|quy cach|don vi tinh|ghi chu|hang hoa)\b/.test(t)
    || /\b(?:them|xoa|bo|go|sua) .+ (?:vao|khoi|trong|tren) (?:bao gia|du toan|bg-|dt-)/.test(t);
  if (quoteTarget && !/\b(?:vao|trong|khoi|tren) bang gia\b/.test(t) && !/\b(?:hop dong|nghiem thu|phuong an|yeu cau lap)\b/.test(t)
    && (productChange || /\b(?:ten khach|email|sdt|dien thoai|thong tin khach)\b/.test(t))
    && (update || remove || /\b(?:them|bo|go)\b/.test(t)) && !/\b(?:tao|lap) (?:bao gia|du toan)\b/.test(t)) {
    return { domain: true, actionId: "quotation.quote.update" };
  }
  if (update && /\b(?:nghiem thu|nt-[\w-]+)\b/.test(t)) return { domain: true, actionId: "quotation.acceptance.update" };
  if (update && /\b(?:hop dong|hd-[\w-]+)\b/.test(t)) return { domain: true, actionId: "quotation.contract.update" };
  const exportIntent = t.replace(/\b(?:chua|khoan|dung|khong)\s+(?:can\s+)?(?:xuat|tai|tao)\s+(?:file|tep)\b/g, "");
  const exportFile = /\b(?:xuat|tai|download)\b/.test(exportIntent) && /\b(?:file|tep|excel|xlsx|word|docx|pdf|tai lieu|quyet toan|bao gia|du toan|hop dong|nghiem thu|phuong an)\b/.test(t);
  const createEstimate = /\b(?:tao|lap|them|nhap moi|len|soan|lam|can|muon)\s+(?:(?:giup|cho) (?:toi|minh) )?(?:mot )?(?:ban |bang |phieu )?du toan\b/.test(t);
  if (explicitEstimate && createEstimate && !/\b(?:yeu cau lap du toan|tao yeu cau|hop dong|nghiem thu)\b/.test(t)
    && !estimateFromQuote && !estimateFromAnalyzedRequest) return { domain: true, actionId: "quotation.estimate.direct" };
  let id: string | undefined;
  if (create && /\bbao gia\b/.test(t) && /\bngan sach\b/.test(t) && !/\b(?:du toan|hop dong|nghiem thu)\b/.test(t) && !explicitlyRequestsBudgetCreation(text)) return { domain: true, actionId: "quotation.customer-quote.create" };
  if (/\b(?:mau|template)\b/.test(t) && !create && !/\b(?:duyet|lap|tinh lai|theo mau|dung mau)\b/.test(t)) {
    id = remove ? "template.delete" : update && /\b(?:loai|chuyen)\b/.test(t) ? "template.update" : exportFile ? "template.download" : !update ? "template.list" : undefined;
  } else if (/\bbang gia\b/.test(t) && !/\b(?:lap|tao) (?:bao gia|du toan)\b/.test(t)) {
    id = /\b(?:file|tep)\b/.test(t) && /\b(?:danh sach|liet ke|tra cuu|tim|xem)\b/.test(t) ? "price-list.list"
      : /\b(?:nhap|import)\b/.test(t) && /\b(?:excel|csv|tep|file)\b/.test(t) ? "catalog.import"
      : /\b(?:hang loat|tang gia|giam gia)\b/.test(t) ? "catalog.bulk"
      : /\bkhoi phuc\b/.test(t) ? "catalog.restore" : /\b(?:nhan ban|sao chep)\b/.test(t) ? "catalog.duplicate" : remove ? "catalog.delete" : update ? "catalog.update" : create ? "catalog.create" : "catalog.list";
  } else if (/\b(?:ben ban|thong tin doanh nghiep)\b/.test(t)) id = update ? "settings.update" : "settings.list";
  else if (/\b(?:han muc|luot ai)\b/.test(t)) id = "usage";
  else if (/\b(?:tong quan|thong ke)\b/.test(t)) id = "overview";
  else if (/\b(?:tien do|file moi nhat)\b/.test(t)) id = "export.latest";
  else if (/\b(?:file|tep)\b/.test(t) && /\b(?:danh sach|liet ke|tra cuu|tim|xem)\b/.test(t) && !/\bchi tiet\b/.test(t)) id = "file.list";
  else if (/\b(?:tai|download)\b/.test(t) && /\b(?:file|tep)\b/.test(t)) id = "file.download";
  else if (/\b(?:nghiem thu|quyet toan)\b/.test(t)) id = exportFile ? /\bquyet toan\b/.test(t) ? "acceptance.settlement" : "acceptance.export" : /\b(?:hoan tat|hoan thanh)\b/.test(t) ? "acceptance.complete" : update ? "acceptance.update" : create ? "acceptance.create" : /\bchi tiet\b/.test(t) ? "acceptance.detail" : "acceptance.list";
  else if (/\bhop dong\b/.test(t)) id = /\b(?:da ky|xac nhan ky|xac nhan.*ky)\b/.test(t) ? "contract.sign" : exportFile ? "contract.export" : update ? "contract.update" : create ? "contract.create" : /\bchi tiet\b/.test(t) ? "contract.detail" : "contract.list";
  else if (/\b(?:ngan sach|phuong an)\b/.test(t) && !explicitEstimate) id = exportFile ? "budget.export" : /\btinh lai\b/.test(t) ? "budget.recalculate" : /\bgia dinh\b/.test(t) && update ? "budget.assumption" : /\b(?:tra loi|cau hoi)\b/.test(t) && update ? "budget.answer" : /\bso luong\b/.test(t) && update ? "budget.quantity" : /\bhang muc.*thieu\b/.test(t) && update ? "budget.missing" : create || /\bde xuat\b/.test(t) ? "budget.create" : "budget.list";
  else if (/\byeu cau\b/.test(t) && !/\bda phan tich\b/.test(t) && /\b(?:phan tich|yeu cau lap du toan|yeu cau du toan)\b/.test(t)) id = /\bphan tich\b/.test(t) ? "request.analyze" : create ? "request.create" : "request.list";
  else if (/\b(?:huy|bo|go|thu hoi|hoan tac) (?:phe )?duyet\b/.test(t)
    || /\b(?:chuyen|dua|tra|quay|dat|cho)\b.*\b(?:ve|lai|sang) (?:trang thai )?(?:ban )?nhap\b/.test(t)) id = "quote.return-to-draft";
  else if (/\bgui duyet\b/.test(t)) id = "quote.submit-review";
  else if (/\b(?:tra lai|tu choi)\b/.test(t)) id = "quote.reject";
  else if (/\bduyet\b/.test(t)) id = "quote.approve";
  else if (/\b(?:thu lai|tao lai file)\b/.test(t)) id = "quote.export-retry";
  else if (/\btinh lai\b/.test(t)) id = "quote.recalculate";
  else if (exportFile) id = /\bpdf\b/.test(t) ? "quote.pdf" : "quote.export";
  else if (remove) id = /\b(?:xoa|go bo) (?:giup (?:toi|minh) )?(?:(?:ban|phieu|ho so) )?(?:bao gia|du toan|bg-|dt-)\b/.test(t) ? "quote.delete" : "quote.update";
  else if (update) id = "quote.update";
  else if (create) id = /\bdu toan\b/.test(t) ? estimateFromQuote ? "estimate.from-customer" : estimateFromAnalyzedRequest ? "estimate.create" : "request.create" : "customer-quote.create";
  else if (/\b(?:de xuat|goi y)\b/.test(t)) id = "customer-quote.suggest";
  else if (/\b(?:chi tiet|thong tin)\b/.test(t)) id = "quote.detail";
  else if (/\b(?:xem|tra cuu|danh sach|liet ke|tim)\b/.test(t)) id = "quote.list";
  return { domain: true, ...(id ? { actionId: `quotation.${id}` } : {}) };
}

const foldQuotationText = (value: string) => value.normalize("NFC").normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d").toLowerCase();
const documentCode = /\b(?:dt|bg|hd|nt)-[a-z0-9]+(?:-[a-z0-9]+)*\b/;
const documentWord = /\b(?:du toan|bao gia|hop dong|nghiem thu|quyet toan)\b/;
const actionStart = /^(?:(?:giup|cho) (?:toi|minh|em|anh|chi) )?(?:sua|chinh|cap nhat|doi|thay doi|dieu chinh|them|bo sung|xoa|go bo|bo dong|xem|tra cuu|liet ke|tao|lap|chuyen|dua|tra|cho|quay|bo duyet|go duyet|huy duyet|thu hoi|duyet|gui duyet|xuat|tai file|xac nhan ky|hoan tat)\b/;

// Only split executable clauses. Product lists, field values, corrections and
// conditional instructions need the full sentence for interpretation.
export function quotationSteps(text: string): string[] {
  const source = text.normalize("NFC").trim();
  const folded = foldQuotationText(source);
  if (folded.length !== source.length || /["“”‘’?\x60]/.test(source)
    || /\b(?:neu|tru khi|voi dieu kien|chi khi|(?<!dong )thoi|nham|y toi|y minh|dung|khoan|chua|khong|ko|k|hoac|thay vi|nhung|ghi chu|noi dung|mo ta|yeu cau la|loai tru|ngoai tru|chi can|chung nao|truoc khi)\b/.test(folded)) return [text];
  // Multiple positions on one estimate must refer to its original line order.
  const codes = new Set(folded.match(/\b(?:dt|bg|hd|nt)-[a-z0-9-]+/g));
  if (codes.size <= 1 && /\b(?:xoa|bo|go)\b/.test(folded) && (folded.match(/\bdong (?:so )?\d+/g)?.length ?? 0) > 1) return [text];
  const parts: string[] = [];
  let start = 0;
  for (const separator of folded.matchAll(/(?:\s*[,;.\n]\s*|\s+)(?:(?:va roi|roi|sau do|tiep theo|dong thoi|xong|va)\s+)?/g)) {
    const end = separator.index!;
    const next = end + separator[0].length;
    if ((!separator[0].trim() && !separator[0].includes("\n")) || !actionStart.test(folded.slice(next))) continue;
    const before = folded.slice(start, end);
    if (!parts.length && (!quotationIntent(before).actionId || !actionStart.test(before.replace(/^(?:(?:toi|minh|em|anh|chi) )?(?:muon |can |nho |hay )?/, "")))) continue;
    const after = folded.slice(next).split(/[,;.\n]|\s+(?:roi|sau do|tiep theo|dong thoi|va)\s+/)[0];
    const independent = documentWord.test(after) || documentCode.test(after);
    const sequential = /\b(?:roi|xong|sau do|tiep theo)\b|[;\n]/.test(separator[0]);
    const sameDocumentAction = /^(?:xuat|gui duyet|duyet|xac nhan ky|hoan tat|tai file|xoa dong|them san pham)\b/.test(after);
    if (!independent && !sequential && !sameDocumentAction) continue;
    if (/^(?:tao|lap)\b/.test(before) && !independent && !sequential) continue;
    if (!independent && !sameDocumentAction && !/\b(?:dong|san pham|don gia|khach|so luong|hang muc|lien he|email|sdt|ben a|ben b|cong trinh)\b/.test(after)) continue;
    parts.push(source.slice(start, end).trim());
    start = next;
  }
  parts.push(source.slice(start).trim());
  if (parts.length > 41 || parts.some(part => !part || part.length > 2000) || new Set(parts.map(foldQuotationText)).size !== parts.length) return [text];
  return parts;
}
