import { DOMParser, XMLSerializer, type Element } from "@xmldom/xmldom";
import PizZip from "pizzip";
import { invalid } from "../../../finance/services/financial-calculations";

export const templateLimit = 5 * 1024 * 1024;
const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const badFile = () => invalid("Không đọc được mẫu Word. Hãy lưu lại dưới dạng .docx không mã hóa.");
const text = (nodes: Element[]) => nodes.map(n => n.textContent).join("");

// Word may split a field across multiple formatted runs. Keep the surrounding
// runs, drawings, bookmarks and table structure in place.
function splice(nodes: Element[], start: number, end: number, value: string) {
  let offset = 0;
  let inserted = false;
  for (const node of nodes) {
    const old = node.textContent || "";
    const next = offset + old.length;
    if ((next > start || start === end && next === start) && offset <= end) {
      node.textContent = old.slice(0, Math.max(0, start - offset)) + (inserted ? "" : value) + old.slice(end - offset);
      node.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
      inserted = true;
    }
    if (next >= end && inserted) break;
    offset = next;
  }
}

export function wordTemplate(bytes: Buffer, edited?: string, replace?: (field: string) => string) {
  try {
    const zip = new PizZip(bytes);
    const entries = Object.values(zip.files);
    const size = entries.reduce((n, f) => n + ((f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0), 0);
    if (bytes.length > templateLimit || entries.length > 1000 || size > 25 * 1024 * 1024)
      throw invalid("Mẫu Word quá lớn. Giới hạn 5 MB, sau giải nén tối đa 25 MB.");
    if (!zip.file("word/document.xml") || !zip.file("[Content_Types].xml")) throw badFile();
    if (entries.some(f => /vbaProject|embeddings\/|activeX\/|(^|\/)\.\.\/|^\/|\\/i.test(f.name))
      || /macroEnabled/i.test(zip.file("[Content_Types].xml")!.asText()))
      throw invalid("Mẫu Word không được chứa macro hoặc đối tượng nhúng.");
    for (const part of zip.file(/\.rels$/i)) {
      const rels = new DOMParser().parseFromString(part.asText(), "application/xml");
      for (const rel of Array.from(rels.getElementsByTagNameNS("*", "Relationship"))) {
        if (rel.getAttribute("TargetMode") === "External" && !rel.getAttribute("Type")?.endsWith("/hyperlink"))
          throw invalid("Hãy nhúng ảnh trực tiếp và bỏ liên kết tới tài liệu bên ngoài.");
      }
    }
    const changes = edited?.split("\n");
    const lines: string[] = [];
    const parts = zip.file(/^word\/(document|header\d+|footer\d+)\.xml$/).sort((a,b) => a.name.localeCompare(b.name));
    for (const part of parts) {
      const xml = part.asText();
      if (/<!DOCTYPE|<!ENTITY|<w:(?:altChunk|del|ins)\b/i.test(xml))
        throw invalid("Hãy chấp nhận hoặc từ chối các sửa đổi trong Word trước khi tải lên.");
      const doc = new DOMParser({ onError: () => { throw badFile(); } }).parseFromString(xml, "application/xml");
      for (const p of Array.from(doc.getElementsByTagNameNS(ns, "p"))) {
        const nodes = Array.from(p.getElementsByTagNameNS(ns, "t")).filter(n => {
          let parent = n.parentElement;
          while (parent && parent.localName !== "p") parent = parent.parentElement;
          return parent === p;
        });
        const old = text(nodes);
        if (!old.trim()) continue;
        const line = changes?.[lines.length] ?? old;
        if (!line.trim() || /[\u0000-\u0008\u000B-\u001F]/.test(line)) throw invalid("Mỗi đoạn Word cần có nội dung.");
        if (line !== old) {
          let left = 0, right = 0;
          while (left < old.length && old[left] === line[left]) left++;
          while (right < Math.min(old.length,line.length) - left && old.at(-1-right) === line.at(-1-right)) right++;
          splice(nodes, left, old.length - right, line.slice(left, line.length - right));
        }
        if (replace) {
          for (const match of [...line.matchAll(/\{\{[^{}]+\}\}/g)].reverse())
            splice(nodes, match.index!, match.index! + match[0].length, replace(match[0]));
        }
        lines.push(text(nodes));
      }
      if (changes || replace) zip.file(part.name, new XMLSerializer().serializeToString(doc));
    }
    if (changes && changes.length !== lines.length) throw invalid("Giữ nguyên số đoạn khi sửa mẫu Word. Để thêm hoặc xóa đoạn, sửa trong Word rồi tải lại.");
    const template = lines.join("\n");
    if (!template.trim() || template.length > 60000 && !replace) throw invalid("Mẫu cần có văn bản và tối đa 60.000 ký tự.");
    const buffer = changes || replace ? zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) : bytes;
    if (buffer.length > templateLimit) throw invalid("Mẫu Word vượt giới hạn 5 MB.");
    return { template, buffer };
  } catch (error) {
    if ((error as { status?: number }).status === 400) throw error;
    throw badFile();
  }
}
