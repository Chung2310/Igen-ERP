export const unclearMeetingSpeech = "Không đủ lời nói đáng tin cậy để lập biên bản.";

// For other channels only flag a standalone promotion.
const promotion = /^(?:hay |cac ban hay )?(?:subscribe|dang k[iy]) (?:cho )?kenh [a-z0-9 ]{1,80} de khong bo lo nhung video hap dan(?: xin chao tam biet)?$/;
const farewell = /^(?:xin chao tam biet|chao tam biet|tam biet|hen gap lai|xin chao va hen gap lai)$/;
const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
  .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();

// A known hallucinated channel or YouTube subscribe promo invalidates the whole sentence.
// Match across segment boundaries when the recognizer splits the name or promo.
const channelName = /\b(?:ghien *mi *go|la *la *school|nho *lop *truong|fap *tv)\b/;
const genericPromo = /\b(?:cac ban )?(?:hay |dung quen )?(?:subscribe|dang k[iy])(?: cho)? kenh\b.*?\bde khong bo lo(?: nhung)? video(?: hap dan| moi nhat| thu vi| tiep theo)?\b/;
const genericPromoStart = /\b(?:cac ban )?(?:hay |dung quen )?(?:subscribe|dang k[iy])(?: cho)? kenh\b/;
const standaloneVideoHook = /^de khong bo lo(?: nhung)? video(?: hap dan| moi nhat| thu vi| tiep theo)?$/;
const knownHallucination = /^(?:toi xin ket thuc tu nhien|cam on cac ban da xem video(?: nay)?|(?:phu de|sub)(?: duoc)?(?: thuc hien| lam)? boi\b.*|(?:nguoi dich|bien dich)\b.*)$/;
const promoLead = /^(?:cac ban )?(?:hay )?(?:subscribe|dang k[iy])(?: cho)?(?: kenh)?$/;
const promoTail = /^(?:de khong bo lo(?: nhung)? video(?: hap dan| moi nhat| thu vi| tiep theo)?(?: |$))?(?:(?:xin )?cam on cac ban da theo doi(?: va)?(?: hen gap lai(?: cac ban)?)?)?$/;

export function stripMeetingPromotion(transcript: string): string {
  const sentences = transcript.trim().split(/(?<=[.!?…]["”’]?)\s+|\n+/u);
  const lines = sentences.map(normalize);
  const removed = new Set<number>();
  for (let i = 0; i < lines.length; i++) {
    let end = i;
    if (channelName.test(lines[i]) || genericPromo.test(lines[i]) || standaloneVideoHook.test(lines[i]) || knownHallucination.test(lines[i])) {
      // Matched single sentence.
    } else if (genericPromoStart.test(lines[i]) && /^de khong bo lo(?: nhung)? video\b/.test(lines[i + 1] ?? "")) {
      end++;
    } else if (/\bghien *mi$/.test(lines[i]) && /^go\b/.test(lines[i + 1] ?? "")) {
      end++;
    } else if (/\bghien$/.test(lines[i]) && /^mi *go\b/.test(lines[i + 1] ?? "")) {
      end++;
    } else if (/\bghien$/.test(lines[i]) && lines[i + 1] === "mi" && /^go\b/.test(lines[i + 2] ?? "")) {
      end += 2;
    } else {
      continue;
    }
    if (i > 0 && promoLead.test(lines[i - 1])) removed.add(i - 1);
    for (let j = i; j <= end; j++) removed.add(j);
    while (end + 1 < lines.length && promoTail.test(lines[end + 1])) removed.add(++end);
    i = end;
  }
  return removed.size ? sentences.filter((_, i) => !removed.has(i)).join("\n").trim() : transcript;
}

export function reviewMeetingTranscript(transcript: string) {
  const cleaned = stripMeetingPromotion(transcript);
  const lines = cleaned.trim().split(/(?<=[.!?…])\s+|\n+/u).map(text => ({
    text, normalized: normalize(text),
    // Keep punctuation and signs when comparing amounts, dates and codes.
    key: text.trim().normalize("NFC").replace(/\s+/g, " "),
  }));
  const kept: string[] = [];
  const flagged: string[] = cleaned === transcript ? [] : ["Lời quảng bá kênh"];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    const closing = farewell.test(line.normalized);
    let end = i + 1;
    while (end < lines.length && (closing ? farewell.test(lines[end].normalized) : lines[end].key === line.key)) end++;
    if ((promotion.test(line.normalized) && !/["“”]/u.test(line.text)) || (closing && end - i >= 2)) {
      flagged.push(line.text);
    } else {
      kept.push(line.text);
      if (end - i >= 3 && line.key.length >= 8) flagged.push(line.text);
      else for (let j = i + 1; j < end; j++) kept.push(lines[j].text);
    }
    i = end;
  }
  return { text: flagged.length ? kept.join("\n").trim() : transcript, flagged };
}
