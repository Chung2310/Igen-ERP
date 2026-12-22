// Vietnamese syllables are usually separated by spaces. Split near punctuation
// while reserving enough capacity for the rest of the narration.
export const maxVideoParts = 8;
export const secondsPerPart = 15;
const wordsPerSecond = 3;

export function videoParts(script: string, multipleVideoRefs = false) {
  const words = script.trim().split(/\s+/u).filter(Boolean);
  const firstLimit = multipleVideoRefs ? 10 : secondsPerPart;
  const limit = (firstLimit + (maxVideoParts - 1) * secondsPerPart) * wordsPerSecond;
  if (words.length > limit) throw new Error("Kịch bản vượt quá 8 đoạn video. Hãy rút gọn lời thoại trước khi tạo.");
  const parts: { text: string; duration: number }[] = [];
  let start = 0;
  while (start < words.length) {
    const capacity = (parts.length ? secondsPerPart : firstLimit) * wordsPerSecond;
    let end = Math.min(words.length, start + capacity);
    if (end < words.length) {
      const reserve = (maxVideoParts - parts.length - 1) * secondsPerPart * wordsPerSecond;
      const earliest = Math.max(start + Math.floor(capacity * 0.65), words.length - reserve);
      const latest = Math.max(earliest, Math.min(end, words.length - 3 * wordsPerSecond));
      end = latest;
      for (let i = latest; i >= earliest; i--) {
        if (/[.!?…,:;][”"']?$/u.test(words[i - 1])) { end = i; break; }
      }
    }
    parts.push({ text: words.slice(start, end).join(" "), duration: Math.max(3, Math.ceil((end - start) / wordsPerSecond)) });
    start = end;
  }
  return parts;
}
