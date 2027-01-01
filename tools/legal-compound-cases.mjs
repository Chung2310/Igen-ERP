// Offline combinations. No personal data or precomputed legal conclusions.
import { writeFileSync } from "node:fs";
const domains=[
  ["Cư trú","thuê nhà ở xã khác nơi đăng ký thường trú","nghĩa vụ đăng ký tạm trú","hồ sơ đăng ký","xóa đăng ký thường trú","gia hạn tạm trú","đồng ý của chủ nhà"],
  ["Lao động","làm ca đêm theo hợp đồng lao động","giới hạn giờ làm việc","lương làm thêm","thời gian nghỉ giữa ca","nghỉ hằng tuần","quyền từ chối tăng ca"],
  ["Nhà đất","dự định xây nhà trên đất do gia đình đứng tên","chuyển mục đích sử dụng đất","giấy phép xây dựng","chứng nhận quyền sở hữu","thẩm quyền cho phép","điều kiện khởi công"],
  ["Hợp đồng","đặt cọc mua căn hộ đang thế chấp","hiệu lực hợp đồng","hoàn trả tiền cọc","yêu cầu bồi thường","nghĩa vụ thông báo","hủy hợp đồng"],
  ["Bảo hiểm","nghỉ việc khi công ty còn nợ bảo hiểm","trợ cấp thất nghiệp","trách nhiệm đóng bảo hiểm","quyền khám chữa bệnh","xác nhận quá trình đóng","khiếu nại"],
  ["Gia đình","ly hôn và có con còn nhỏ cùng tài sản chung","quyền nuôi con","nghĩa vụ cấp dưỡng","chia tài sản","quyền thăm con","nợ chung"],
  ["Kinh doanh","mở cửa hàng thực phẩm tại nhà thuê","đăng ký kinh doanh","an toàn thực phẩm","sử dụng hóa đơn","nghĩa vụ thuế","trách nhiệm với người tiêu dùng"],
  ["Dữ liệu cá nhân","bị bên bán chuyển thông tin cá nhân cho đối tác","sự đồng ý","rút lại đồng ý","yêu cầu xóa dữ liệu","khiếu nại","bồi thường thiệt hại"],
  ["Giao thông","cho người khác mượn xe rồi xảy ra va chạm","trách nhiệm chủ xe","trách nhiệm người lái","bồi thường thiệt hại","bảo hiểm bắt buộc","xử phạt hành chính"],
  ["Thừa kế","nhận di sản có cả quyền sử dụng đất và khoản vay","hiệu lực di chúc","thanh toán nghĩa vụ","từ chối nhận di sản","phân chia di sản","đăng ký biến động"],
];
const contexts=["tại Hà Nội","tại Đà Nẵng","tại khu vực nông thôn","ở địa bàn khác nơi cư trú","khi chưa có văn bản thỏa thuận","khi đã có thỏa thuận bằng văn bản","khi hai bên có tranh chấp","khi một bên đang ở nước ngoài","khi chưa đủ giấy tờ","khi có người chưa thành niên liên quan"];
const cases=[];
for(const [domain,story,...issues] of domains) for(const condition of contexts)
  for(let a=0;a<issues.length;a++) for(let b=a+1;b<issues.length;b++){
    const query="Tôi "+story+" "+condition+". Về "+issues[a]+" thì quy định thế nào? Còn "+issues[b]+" thì cần lưu ý gì?";
    cases.push({domain,condition,query,issues:[issues[a],issues[b]]});
  }
if(new Set(cases.map(r=>r.query)).size!==1000) throw Error("Invalid sample");
export default cases;
if(process.argv[1]?.endsWith("legal-compound-cases.mjs") && process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(cases,null,2));
