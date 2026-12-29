import { normalizeLegal } from "./legal-research";

export function clarificationFor(query: string) {
  const text = normalizeLegal(query);
  // A subject alone does not identify a punishable act. Only intercept
  // explicit statements of a general concern, never a concrete follow-up.
  if (
    /^(?:em|toi|minh|ben em|cong ty toi) (?:co (?:viec|chuyen|van de)|dang thac mac|muon hoi|can tu van) (?:lien quan den|ve) .+ (?:nhu (?:em|toi|minh) |vay )?(?:thi )?(?:co )?bi (?:xu )?phat(?: bao nhieu| khong| ko| k| a)*$/.test(
      text,
    ) &&
    !/\b(?:cau hoi tiep|da|chua|dang lam|khong \w+|tre han|qua han|vuot|thieu|vi pham|tu y|trai phep|bi cam|\d+)\b/.test(
      text,
    )
  )
    return "Bạn lo bị phạt vì hành vi cụ thể nào? Cho mình biết ai đã làm gì và trong hoàn cảnh nào để đối chiếu đúng quy định.";
  if (
    /^(?:(?:cho (?:toi|minh|em) hoi|xin hoi) )?(?:(?:toi|minh|em|nhu vay|the|vay|truong hop nay) )*(?:co )?(?:duoc|dc|bi phat|hop phap|vi pham|dung luat|phai lam gi|lam sao)(?: (?:khong|ko|k|a|ha))*$/.test(
      text,
    )
  )
    return "Bạn muốn hỏi về việc gì? Hãy cho biết ai đang làm hoặc dự định làm gì để mình tra đúng quy định.";
}

export function situationGuidance(query: string) {
  const text = normalizeLegal(query);
  const tasks: string[] = [];
  if (
    /\b\d+(?: \d+)* (?:tuoi|ngay|tuan|thang|nam|gio|tieng|phut|dong|nghin|trieu|ty|met|tang|lan)\b/.test(
      text,
    )
  )
    tasks.push(
      "Tách con số của người hỏi khỏi ngưỡng trong luật. Chỉ so sánh khi cùng đơn vị, đúng kỳ tính và rõ mốc bắt đầu. Chú ý đúng bằng ngưỡng.",
    );
  if (
    /\b(?:chua|khong|ko|k|khong con|da tung|tru khi|ngoai tru|thay vi)\b (?!a$)\w/.test(
      text,
    )
  )
    tasks.push(
      "Giữ đúng điều bị phủ định và phân biệt chưa xảy ra với không được phép. Không coi dữ kiện chưa nói là không có.",
    );
  if (
    /\b(?:ben mua|ben ban|nguoi lao dong|chu nha|nguoi thue|cong ty|cty|chong|vo|bo me|nguoi su dung lao dong)\b/.test(
      text,
    )
  )
    tasks.push(
      "Xác định bên đang hỏi và bên có nghĩa vụ. Gắn từng quyền, nghĩa vụ với đúng chủ thể.",
    );
  if (/\b(?:neu|gia su|con neu|trong khi|nhung|cau hoi tiep)\b/.test(text))
    tasks.push(
      "Tách giả định khỏi sự kiện đã xảy ra. Nếu người hỏi sửa một dữ kiện, dùng dữ kiện đã sửa và giữ các điều kiện còn lại.",
    );
  return tasks.join(" ");
}
