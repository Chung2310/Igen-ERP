function replyPhrase(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/đ/g, "d").replace(/[,.!;]+/g, " ").trim().replace(/\s+/g, " ")
    .replace(/^(?:toi|minh|em) /, "").replace(/ (?:nhe|nha|a)$/, "");
}

export function confirmsPreview(text: string, title: string): boolean {
  if (/(?:dừng|đừng)/iu.test(text.normalize("NFC"))) return false;
  const phrase = replyPhrase(text);
  if (/^(?:dung roi|chinh xac(?: roi)?|chuan(?: roi)?|xac nhan(?: thuc hien)?|dong y(?: thuc hien)?|nhat tri|ok(?:ay|e)?)$/.test(phrase)) return true;
  if (!/^(?:lap|tao) (?:moi )?bao gia\b/.test(replyPhrase(title))) return false;

  const command = phrase.replace(/^(?:da )?(?:du(?: san pham| thong tin)?|chon xong|xong)(?: roi)?(?: day)? /, "");
  return /^(?:cu )?(?:tao(?: bao gia)?|lap bao gia)(?: luon)?(?: di| giup (?:toi|minh|em))?$/.test(command);
}

export function choiceReplyIntent(text: string): "continue" | "pause" | undefined {
  if (/[?？]/u.test(text)) return;
  const phrase = replyPhrase(text.replace(/[\u200B-\u200D\uFEFF]/gu, "").replace(/[\s.!…,;✅👍✔\uFE0F]+$/gu, ""))
    .replace(/^(?:anh|chi) /, "");

  if (/^(?:(?:van )?chua (?:(?:chon|tich|nhap) xong|xong|du(?: san pham)?)|(?:khoan|dung|chua) (?:tao|gui|tiep tuc)|doi (?:toi|minh) (?:ti|chut))$/.test(phrase)) return "pause";
  if (/^(?:dong y|ok(?:ay|e)?|tiep tuc|duoc|nhat tri)(?: di)?$/.test(phrase)) return "continue";

  // Match a completed selection, optionally followed by a request to proceed.
  const selection = phrase.replace(/ (?:(?:tao|lap)(?: bao gia| du toan)?|tiep tuc|sang buoc tiep theo)(?: di| luon| giup (?:toi|minh))?$/, "");
  const completed = selection.replace(/ (?:day|do|ne|nhe|nha)$/, "").replace(/ roi$/, "").replace(/^da /, "");
  if (/^(?:da )?du roi(?: day| do| ne)?$/.test(selection)) return "continue";
  if (/^(?:xong(?: het| xuoi)?|du san pham)$/.test(completed)) return "continue";
  if (/^(?:chon|tich|nhap|dien) (?:xong(?: het)?(?: san pham| sp| mau| thong tin)?|(?:san pham|sp|mau|thong tin) xong|du(?: san pham| sp)?)$/.test(completed)) return "continue";
  if (/^(?:da (?:chon|tich)(?: roi)?|(?:chon|tich) roi)(?: day| do| ne)?$/.test(selection)) return "continue";
}

type TemplateOption = { value: string; label: string; aliases?: string[] };

function templateKey(name: string) {
  return replyPhrase(name.replace(/\.(?:xlsx?|xlsm|docx?|pdf)$/i, "")).replace(/[^a-z0-9]/g, "");
}

// Keep the selected products in the form while resolving the template clause.
export function productTemplateReply(text: string, options: TemplateOption[]) {
  if (/[?？]/u.test(text)) return;
  const phrase = replyPhrase(text);
  const match = /^(?:(.*?) )??(?:(?:con|va) )?(?:(?:chon|lay|dung|su dung) )?mau (?:du toan |bao gia )?(?:thi )?(?:(?:chon|lay|dung) )?(.+)$/.exec(phrase);
  if (!match) return;
  const before = match[1]?.replace(/ (?:va|con)$/, "");
  if (before && choiceReplyIntent(before) !== "continue") return;
  let query = match[2].replace(/ (?:di|giup (?:toi|minh))$/, "");
  const tail = query.match(/ (?:va |roi )?((?:da )?(?:chon xong|xong roi|du roi|tiep tuc)\b.*)$/);
  if (tail && choiceReplyIntent(tail[1]) === "continue") query = query.slice(0, tail.index);
  if (/^(?:ngau nhien|random|bat k[iy]|nao cung (?:duoc|ok)|tuy (?:ban|y))$/.test(query)) {
    const index = /^(?:ngau nhien|random)$/.test(query) ? Math.floor(Math.random() * options.length) : 0;
    return { value: options[index]?.value, delegated: true };
  }
  const key = templateKey(query.replace(/ (?:xlsx?|xlsm|docx?|pdf)$/, ""));
  const matches = options.filter(option => [option.label, option.value, ...(option.aliases || [])]
    .some(name => name.split(" · ").some(part => templateKey(part) === key)));
  if (!matches.length && !before && !/^(?:dung|chon|lay|su dung) mau /.test(phrase)) return;
  return { value: matches.length === 1 ? matches[0].value : undefined, delegated: false };
}
