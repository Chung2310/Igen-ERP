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
  if (text.includes("?")) return;
  const phrase = replyPhrase(text);

  if (/^(?:chua (?:chon xong|xong|du(?: san pham)?)|(?:khoan|dung|chua) (?:tao|gui|tiep tuc)|doi (?:toi|minh) (?:ti|chut))$/.test(phrase)) return "pause";
  if (/^(?:dong y|ok(?:ay|e)?|tiep tuc|duoc|nhat tri)(?: di)?$/.test(phrase)) return "continue";

  // Match a completed selection, optionally followed by a request to proceed.
  const selection = phrase.replace(/ (?:tao(?: bao gia)?|lap bao gia|tiep tuc|sang buoc tiep theo)(?: di| luon| giup (?:toi|minh))?$/, "");
  if (/^(?:da )?(?:chon xong(?: (?:san pham|het))?|chon du(?: san pham)?|du san pham|xong)(?: roi)?(?: day)?$/.test(selection)) return "continue";
}
