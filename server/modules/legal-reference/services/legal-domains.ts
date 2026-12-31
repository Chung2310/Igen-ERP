/** Retrieval hints only. Never write inferred labels to the official metadata. */
const domains: Record<string,string> = {
  "Lao động": "lao động|tiền lương|việc làm|làm thêm giờ|nghỉ phép|nghỉ việc|sa thải|tăng ca|thử việc|công đoàn",
  "Bảo hiểm": "bảo hiểm|bhxh|bhyt|thai sản|hưu trí|lương hưu",
  "Cư trú": "cư trú|thường trú|tạm trú|hộ khẩu|lưu trú",
  "Đất đai": "đất đai|quyền sử dụng đất|giá đất|thu hồi đất|giao đất|thuê đất|sổ đỏ|sổ hồng|địa chính",
  "Xây dựng": "luật xây dựng|giấy phép xây dựng|hoạt động xây dựng|công trình xây dựng|xây nhà|trật tự xây dựng|quy hoạch xây dựng|kiến trúc",
  "Nhà ở": "nhà ở|chung cư|bất động sản|nhà đất",
  "Thuế": "thuế|lệ phí|hóa đơn|hoá đơn",
  "Tài chính": "ngân sách|tài chính|kế toán|kiểm toán|tài sản công|chứng khoán|quản lý giá",
  "Ngân hàng": "ngân hàng|tín dụng|tiền tệ|ngoại hối",
  "Doanh nghiệp": "doanh nghiệp|đăng ký kinh doanh|hộ kinh doanh|công ty cổ phần|công ty trách nhiệm hữu hạn|phá sản|hợp tác xã",
  "Đầu tư": "đầu tư|đấu thầu|mời thầu",
  "Thương mại": "thương mại|xuất nhập khẩu|xuất khẩu|nhập khẩu|hải quan|bảo vệ quyền lợi người tiêu dùng",
  "Giáo dục": "giáo dục|học phí|giáo viên|học sinh|đại học|trường học|dạy nghề",
  "Y tế": "y tế|khám bệnh|chữa bệnh|bệnh viện|dược phẩm|an toàn thực phẩm|dịch bệnh",
  "Giao thông": "giao thông|vận tải|đường bộ|đường sắt|đường thủy|hàng không|hàng hải|lái xe|đăng kiểm",
  "Môi trường": "môi trường|chất thải|nước thải|khí thải|khí hậu",
  "Tài nguyên": "tài nguyên|khoáng sản|địa chất|đo đạc và bản đồ",
  "Nông nghiệp": "nông nghiệp|lâm nghiệp|thủy sản|thuỷ sản|trồng trọt|chăn nuôi|nông thôn|thủy lợi|bảo vệ rừng",
  "Quốc phòng": "quốc phòng|quân đội|nghĩa vụ quân sự|nhập ngũ|đi bộ đội|dân quân",
  "An ninh": "an ninh|công an|phòng cháy|căn cước|xuất cảnh|nhập cảnh",
  "Dân sự": "dân sự|thừa kế|di chúc|bồi thường thiệt hại|hợp đồng vay",
  "Hình sự": "hình sự|tội phạm|truy cứu trách nhiệm hình sự|khởi tố",
  "Hôn nhân và gia đình": "hôn nhân|gia đình|ly hôn|kết hôn|nuôi con|cấp dưỡng",
  "Hộ tịch": "hộ tịch|khai sinh|khai tử|quốc tịch",
  "Tư pháp": "thi hành án|tố tụng|tòa án|toà án|luật sư|công chứng|trợ giúp pháp lý",
  "Hành chính": "hành chính|công chức|viên chức|biên chế|chính quyền địa phương|thi đua|khen thưởng|phân cấp|tổ chức bộ máy",
  "Công nghệ thông tin": "công nghệ thông tin|dữ liệu cá nhân|chuyển đổi số|giao dịch điện tử|an toàn thông tin|viễn thông",
  "Khoa học và công nghệ": "khoa học|sở hữu trí tuệ|chuyển giao công nghệ|đổi mới sáng tạo",
  "Văn hóa": "văn hóa|văn hoá|du lịch|thể thao|di sản|lễ hội|nghệ thuật",
  "Công thương": "điện lực|điện năng|công nghiệp|xăng dầu|năng lượng",
  "An sinh xã hội": "bảo trợ xã hội|người có công|người khuyết tật|hộ nghèo|giảm nghèo",
  "Tổ chức bộ máy": "chức năng nhiệm vụ|nhiệm vụ quyền hạn|cơ cấu tổ chức|tổ chức lại|tổ chức và hoạt động|quy chế làm việc|quy chế phối hợp|tổ chức các cơ quan chuyên môn",
  "Thanh tra": "thanh tra|khiếu nại|tố cáo|phòng chống tham nhũng",
  "Pháp chế": "xây dựng văn bản|ban hành văn bản quy phạm pháp luật|rà soát văn bản|hệ thống hóa|phổ biến giáo dục pháp luật|công tác pháp chế",
  "Thông tin và truyền thông": "báo chí|công báo|phát thanh|truyền hình|xuất bản|bưu chính|thông tin và truyền thông",
  "Quy hoạch": "quy hoạch|phát triển đô thị|quản lý đô thị",
  "Dân tộc và tôn giáo": "dân tộc thiểu số|tín ngưỡng|tôn giáo",
  "Phòng chống thiên tai": "phòng chống thiên tai|phòng chống lụt bão|phòng chống hạn hán|cứu nạn",
  "Đối ngoại": "đối ngoại|ngoại giao|điều ước quốc tế|hợp tác quốc tế",
};
const words = (s:string)=>" "+s.normalize("NFC").toLowerCase().replace(/[^\p{L}\d]+/gu," ").trim()+" ";
const rules=Object.entries(domains).map(([label,terms])=>({label,terms:terms.split("|").map(words)}));
export function inferDomains(title:string) {
  const text=words(title);
  return rules.filter(r=>r.terms.some(term=>text.includes(term))).map(r=>r.label);
}
type Doc={title:string;field?:string|null};
const cache=new WeakMap<Doc,string[]>();
export function seedDomains(doc:Doc,labels:string[]) {
  cache.set(doc,labels);
}
export function searchDomains(doc:Doc) {
  let labels=cache.get(doc);
  if(!labels) {
    labels=inferDomains(doc.title);
    if(doc.field && doc.field!=="Chưa phân loại")
      labels=[...new Set([...labels,...inferDomains(doc.field)])];
    cache.set(doc,labels);
  }
  return labels;
}
export function domainOverlap(wanted:string[],doc:Doc) {
  return wanted.length && searchDomains(doc).some(label=>wanted.includes(label)) ? 0.3 : 0;
}

const unaccent=(value:string)=>value.normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/g,"d");
export function matchesField(doc:Doc,field?:string) {
  if(!field) return true;
  const query=field.trim().normalize("NFC").toLowerCase();
  const plain=query===unaccent(query);
  const matches=(label:string)=>{
    const value=label.normalize("NFC").toLowerCase();
    return value.includes(query) || (plain && unaccent(value).includes(query));
  };
  return matches(doc.field || "") || searchDomains(doc).some(matches);
}
