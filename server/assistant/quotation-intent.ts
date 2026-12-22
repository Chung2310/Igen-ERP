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
  const copying = /\b(?:clone|nhan ban|sao chep|copy|tao ban sao|lam ban sao)\b/.test(t)
    || /\b(?:bao gia|du toan) (?:giong|tuong tu|nhu|y nhu) (?:cua )?\S+/.test(t)
    || /\blay (?:bao gia|du toan) (?:gan|moi) nhat .+ cho (?:anh|chi|khach|cong ty)\b/.test(t);
  if (copying && !/\b(?:hop dong|nghiem thu|mau bao gia|mau du toan|(?:copy|clone|nhan ban|sao chep) (?:bang gia|mau))\b/.test(t)) {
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

type CloneFields = Record<string, unknown>;

export function mergeCloneChanges(previous: CloneFields, changes: CloneFields): CloneFields {
  const next = { ...previous, ...changes };
  if (changes.shippingFee !== undefined) delete next.keepShippingFee;
  else if (changes.keepShippingFee === true) delete next.shippingFee;
  if (!previous.productEdits || !changes.productEdits) return next;
  try {
    const edits: CloneFields[] = JSON.parse(String(previous.productEdits));
    for (const change of JSON.parse(String(changes.productEdits)) as CloneFields[]) {
      const match = edits.find(edit => foldQuotationText(String(edit.product)) === foldQuotationText(String(change.product)));
      if (!match) edits.push(change);
      else {
        if (change.quantity !== undefined) delete match.quantityDelta;
        if (change.quantityDelta !== undefined) delete match.quantity;
        Object.assign(match, change);
      }
    }
    next.productEdits = JSON.stringify(edits);
  } catch {
    // Keep invalid input intact for structured field validation.
  }
  return next;
}

// Only fill unambiguous modifiers. Names and free-form details still come from the interpreter.
export function cloneModifiers(text: string, interpreted: CloneFields = {}) {
  const t = foldQuotationText(text);
  const result: Record<string, string | number | boolean> = {};
  if (/[?"]|\b(?:khong|ko|k|khoan|chua|nham|thay vi|tru khi|neu|hoac)\b/.test(t)) return interpreted;
  if (/\b(?:gan|moi) nhat\b/.test(t)) result.latestForCustomer = true;
  if (/\b(?:cap nhat (?:don )?gia|dung (?:don )?gia (?:moi|hien hanh)|theo bang gia moi)\b/.test(t)) result.useCurrentPrices = true;
  if (/\bgiu (?:nguyen )?(?:phi|cuoc)(?: van chuyen| ship)? cu\b/.test(t)) result.keepShippingFee = true;
  if (/\b(?:mien phi van chuyen|mien ship|free ship)\b/.test(t)) result.shippingFee = 0;
  const number = (s: string) => Number(s.replace(",", "."));
  const edits = new Map<string, Record<string, number>>();
  const selection = { keepProducts: new Set<string>(), removeProducts: new Set<string>() };
  for (const part of t.split(/[,;.\n]\s*(?=[a-z])|\s+va\s+(?=(?:giam|tang|bo|xoa|chi giu|doi|sua|dong \d+ (?:so luong|gia|don gia|giam|tang))\b)/)) {
    const list = /\b(chi (?:lay|giu|chon|sao chep)|bo|xoa|loai)(?: cac)? (?:dong|san pham|muc) (?:(?:thu|so) )?(\d+(?:\s*(?:,|va|den|-)\s*(?:dong )?\d+)*|dau(?: tien)?|cuoi(?: cung)?)[.! ]*$/.exec(part);
    if (list) {
      const rows = selection[list[1].startsWith("chi ") ? "keepProducts" : "removeProducts"];
      const range = /^(\d+)\s*(?:den|-)\s*(\d+)$/.exec(list[2]);
      if (range && +range[2] >= +range[1] && +range[2] - +range[1] < 100 && +range[2] <= 1e6) {
        for (let i = +range[1]; i <= +range[2]; i++) rows.add("dòng " + i);
      } else if (!/den|-/.test(list[2])) {
        for (const idx of list[2].match(/\d+/g) ?? [list[2]]) rows.add("dòng " + idx);
      }
      continue;
    }
    const row = /\b(?:dong|san pham|muc) (?:(?:thu|so) )?(\d+|dau(?: tien)?|cuoi(?: cung)?)\b/.exec(part);
    const discount = /\b(?:giam(?: gia)?|chiet khau)(?: toan bo)?\s+(\d+(?:[.,]\d+)?)\s*%/.exec(part);
    if (row) {
      const product = "dòng " + row[1];
      const edit = edits.get(product) ?? {};
      const tail = part.slice(row.index + row[0].length);
      const qty = /\b(?:so luong|sl)(?: thanh| la| len| con)?\s+(\d+(?:[.,]\d+)?)\b(?!\s*%)/.exec(tail);
      const delta = /^\s*(?:(?:so luong )?(tang|giam)(?: them| di)?|them|bot)\s+(\d+(?:[.,]\d+)?)\s*(?:bo|cai|chiec|sp)?[.! ]*$/.exec(tail);
      const price = /\b(?:don gia|gia)(?: thanh| la)?\s+(\d+(?:\.\d{3})+|\d+(?:[.,]\d+)?)\s*(trieu|tr|k|nghin|ngan)?\b(?!\s*%)/.exec(tail);
      if (qty) edit.quantity = number(qty[1]);
      if (delta) edit.quantityDelta = (/giam|bot/.test(delta[0]) ? -1 : 1) * number(delta[2]);
      if (discount) edit.discountPercent = number(discount[1]);
      if (price && !discount) edit.unitPrice = number(price[1].replace(/\.(?=\d{3}\b)/g, "")) *
        (price[2]?.startsWith("tr") ? 1e6 : price[2] ? 1000 : 1);
      if (Object.keys(edit).length) edits.set(product, edit);
    } else if (!/\b(?:rieng|cho|cua|san pham|mat hang|dong|muc)\b/.test(part) || /\btoan bo\b/.test(part)) {
      if (discount) result.discountPercent = number(discount[1]);
      const multiplier = /\bgap (doi|ba|\d+(?:[.,]\d+)?)\b/.exec(part);
      if (multiplier && /\bso luong\b/.test(part)) result.quantityMultiplier = multiplier[1] === "doi" ? 2 : multiplier[1] === "ba" ? 3 : number(multiplier[1]);
    }
  }
  for (const [key, products] of Object.entries(selection)) {
    if (products.size) result[key] = JSON.stringify([...products].map(product => ({ product })));
  }
  if (edits.size) result.productEdits = JSON.stringify([...edits].map(([product, fields]) => ({ product, ...fields })));
  const combined = { ...result, ...interpreted };
  // A single percentage tied to a row cannot also be a document discount.
  if (result.discountPercent === undefined && t.split("%").length === 2 &&
    [...edits.values()].some(edit => edit.discountPercent !== undefined)) delete combined.discountPercent;
  return combined;
}

// Expand explicit per-customer copies without treating a company name containing "và" as a list.
export function perCustomerCopies(text: string): string[] {
  const original = text.trim().normalize("NFC");
  const folded = foldQuotationText(original);
  if (original.length !== folded.length || !quotationIntent(original).actionId?.endsWith(".clone")
    || /[?;"“”\n]|\b(?:neu|hoac|khong|tru khi|nham|khoan|chua)\b/.test(folded)) return [];
  const match = /\bcho\s+(.+?)\s*,?\s*moi (?:nguoi|khach) (?:mot|1)\s+/.exec(folded)
    ?? /^(?:clone|nhan ban|sao chep|copy) (?:du toan|bao gia) .+? cho (.+)$/.exec(folded);
  if (!match) return [];
  const names = match[1].replace(/,$/, "");
  const start = match.index + match[0].lastIndexOf(match[1]);
  const list = original.slice(start, start + names.length);
  const recipients = list.split(/\s*(?:,|\s+(?:và|va))\s*/iu);
  if (recipients.length < 2 || recipients.length > 40 || new Set(recipients.map(foldQuotationText)).size !== recipients.length
    || recipients.some(name => !/^(?:anh|chi|ong|ba|khach|a|c) [a-z0-9 .-]{1,80}$/.test(foldQuotationText(name)))) return [];
  return recipients.map(name => original.slice(0, start) + name + " " + original.slice(match.index + match[0].length)).map(request => request.trim());
}

// Only split executable clauses. Product lists, field values, corrections and
// conditional instructions need the full sentence for interpretation.
export function quotationSteps(text: string): string[] {
  const copies = perCustomerCopies(text);
  if (copies.length) return copies;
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
    if (!independent && quotationIntent(before).actionId?.endsWith(".clone") && /^(?:xoa|bo|sua|cap nhat|chinh|doi|them) /.test(after)) continue;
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
