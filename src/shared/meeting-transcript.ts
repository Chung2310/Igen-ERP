export const unclearMeetingSpeech = "Không đủ lời nói đáng tin cậy để lập biên bản.";

// Only match a standalone call to subscribe. A discussion about a channel,
// a quoted example, or a single goodbye is valid meeting content.
const promotion = /^(?:hay |cac ban hay )?(?:subscribe|dang ky) (?:cho )?kenh (?:ghien mi go|[a-z0-9 ]{1,80} de khong bo lo nhung video hap dan)(?: xin chao tam biet)?$/;
const farewell = /^(?:xin chao tam biet|chao tam biet|tam biet|hen gap lai|xin chao va hen gap lai)$/;
const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
  .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();

export function reviewMeetingTranscript(transcript: string) {
  const lines = transcript.trim().split(/(?<=[.!?…])\s+|\n+/u).map(text => ({
    text, normalized: normalize(text),
    // Keep punctuation and signs when comparing amounts, dates and codes.
    key: text.trim().normalize("NFC").replace(/\s+/g, " "),
  }));
  const kept: string[] = [];
  const flagged: string[] = [];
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
