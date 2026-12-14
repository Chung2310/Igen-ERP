export type IGenCutRenderStyle = {
  id: string;
  name: string;
  category: string;
  description: string;
  tags: string[];
  imageOnly?: boolean;
  requiresClip?: boolean;
  previewFile?: string;
  posterFile?: string;
};

/** iGenCut built-in styles plus the bundled reference style. */
export const IGENCUT_RENDER_STYLE_LIBRARY: IGenCutRenderStyle[] = [
  {
    id: "ref-b018836f",
    name: "Podcast / Phỏng vấn",
    category: "Talking head",
    description: "Nền tối, từ khóa xanh chanh cỡ lớn, chữ trắng xếp lệch và đồ họa nhấn theo lời nói.",
    tags: ["Video mẫu", "Podcast", "Nói trực diện"],
    previewFile: "interview.mp4",
    posterFile: "ref-b018836f.jpg",
  },
  {
    id: "amber-talk",
    name: "Tâm sự / Vlog",
    category: "Nói trực diện",
    description: "Talking head tông ấm, phụ đề trắng gọn, từ khóa vàng kem và cảnh minh họa ngắn.",
    tags: ["Video mẫu", "Nói trực diện"],
  },
  {
    id: "clean-os",
    name: "Kỹ năng / Tips",
    category: "Nói trực diện",
    description: "Chữ trắng đậm theo lời nói, nét viết tay vàng và slide đen để nhấn ý.",
    tags: ["Chữ động", "Nói trực diện"],
  },
  {
    id: "review-bds",
    name: "Review BĐS",
    category: "Bất động sản",
    description: "Talking head, chữ tím và xanh ngọc; xen cảnh nhà, thẻ ảnh và gallery minh họa.",
    tags: ["Nhà đất", "Review"],
  },
  {
    id: "sale-promo",
    name: "Sale / Khuyến mãi",
    category: "Bán hàng",
    description: "Sticker 3D nổi bật, chữ giá và nhịp chuyển động bắt mắt cho video bán hàng.",
    tags: ["Bán hàng", "TikTok Shop"],
  },
  {
    id: "tuyen-dung-1",
    name: "Tuyển dụng 1",
    category: "Tuyển dụng",
    description: "Chữ kinetic nhiều màu cùng thẻ quyền lợi và mức lương cho video tuyển dụng.",
    tags: ["Tuyển dụng", "Nói trực diện"],
  },
  {
    id: "phong-van",
    name: "Phỏng vấn",
    category: "Phỏng vấn",
    description: "Câu hỏi trắng-vàng, câu trả lời giàu chuyển động cho video hỏi đáp và phỏng vấn.",
    tags: ["Phỏng vấn", "Giải trí"],
  },
  {
    id: "dubbing-split",
    name: "Luyện đọc",
    category: "Nói trực diện",
    description: "Bố cục ba tầng: người nói, cảnh minh họa và lời thoại cuộn trên nền tối.",
    tags: ["Luyện đọc", "Kể chuyện"],
  },
  {
    id: "pop",
    name: "Truyền cảm hứng",
    category: "Phong cách cơ bản",
    description: "Từ khóa khổ lớn phía sau người nói và các khối màu nổi bật.",
    tags: ["Năng lượng", "Màu sắc"],
  },
  { id: 'result-podcast', name: 'Podcast kể chuyện', category: 'Nói trực diện', description: 'Không khí podcast ấm với thẻ navy, ảnh polaroid và ghi chú viết tay.', tags: ['Kể chuyện', 'Ấm áp'], imageOnly: true },
  { id: 'face-result', name: 'Tâm sự chân dung', category: 'Kể chuyện', description: 'Giữ khuôn mặt trong khung hình, bố trí giấy, ảnh và chữ quanh người nói.', tags: ['Kể chuyện', 'Chân dung'], imageOnly: true },
  { id: 'caption-news', name: 'Tin nhanh phụ đề', category: 'Nói trực diện', description: 'Caption lớn theo nhịp nói, từ khóa vàng nổi bật và nhãn nguồn tin.', tags: ['Tin tức', 'Phụ đề'], imageOnly: true },
  { id: 'whiteboard', name: 'Bảng trắng vẽ tay', category: 'Nói trực diện', description: 'Bảng vẽ tay giải thích ý tưởng bên trên khuôn mặt người nói.', tags: ['Giải thích', 'Giáo dục'], imageOnly: true },
  { id: 'kinetic-doc', name: 'Phim tài liệu', category: 'Tài liệu', description: 'Chất liệu phim tài liệu đen trắng với chữ chuyển động và điểm nhấn đỏ.', tags: ['Tài liệu', 'Mạnh mẽ'], imageOnly: true },
  { id: 'step-deck', name: 'Thẻ từng bước', category: 'Nói trực diện', description: 'Biến các ý chính thành một bộ thẻ đánh số giàu nhịp điệu.', tags: ['Mẹo hay', 'Danh sách'], imageOnly: true },
  { id: 'seoul-list', name: 'Danh sách khám phá', category: 'Cảnh minh họa', description: 'Danh sách đọc lời trên chuỗi cảnh nhanh, collage và chữ lớn.', tags: ['Du lịch', 'Đời sống'], imageOnly: true, requiresClip: true },
  { id: 'data-story', name: 'Biểu đồ số liệu', category: 'Mẫu dựng sẵn', description: 'Biểu đồ nét chì kể chuyện bằng số liệu có nguồn.', tags: ['Số liệu', 'Giải thích'], imageOnly: true },
  { id: 'explainer-vector', name: 'Giải thích đồ họa', category: 'Mẫu dựng sẵn', description: 'Vẽ đường và nhãn vector theo nhịp lời dẫn trong một thế giới đồ họa nhất quán.', tags: ['Hoạt hình', 'Đồ họa'], imageOnly: true },
  { id: 'halftone-dossier', name: 'Hồ sơ điều tra', category: 'Mẫu dựng sẵn', description: 'Hồ sơ in hạt, ảnh tư liệu và nhãn chú thích.', tags: ['Tư liệu', 'In ấn'], imageOnly: true },
  { id: 'hologram-hud', name: 'Công nghệ HUD', category: 'Mẫu dựng sẵn', description: 'Lưới quét, khung mục tiêu và đồ họa dữ liệu công nghệ.', tags: ['Công nghệ', 'HUD'], imageOnly: true },
  { id: 'news-package', name: 'Bản tin truyền hình', category: 'Mẫu dựng sẵn', description: 'Người nói trong bố cục bản tin truyền hình.', tags: ['Tin tức', 'Truyền hình'], imageOnly: true },
  { id: 'pov-montage', name: 'Góc nhìn thứ nhất', category: 'Mẫu dựng sẵn', description: 'Chọn cảnh từ các video góc nhìn thứ nhất và đặt đúng câu nói trong bản dựng.', tags: ['POV', 'Cần clip quay'], imageOnly: true, requiresClip: true },
  { id: 'product-page', name: 'Giới thiệu sản phẩm', category: 'Mẫu dựng sẵn', description: 'Bố cục trang sản phẩm với ảnh thật và giao diện được dựng lại.', tags: ['Sản phẩm', 'Giao diện'], imageOnly: true },
  { id: 'stan-style', name: 'Hướng dẫn màn hình', category: 'Mẫu dựng sẵn', description: 'Video hướng dẫn công cụ với màn hình quay thật phía trên người nói.', tags: ['Hướng dẫn', 'Cần quay màn hình'], imageOnly: true, requiresClip: true },
  { id: 'swiss-grid', name: 'Bố cục lưới tạp chí', category: 'Mẫu dựng sẵn', description: 'Typography và ảnh trong lưới poster chặt chẽ với một màu nhấn.', tags: ['Chữ đẹp', 'Lưới'], imageOnly: true },
  { id: 'tactile-paper', name: 'Trang giấy thủ công', category: 'Mẫu dựng sẵn', description: 'Chữ và ảnh như in trên giấy, chuyển động với nếp gấp và vệt mực.', tags: ['Giấy', 'Thủ công'], imageOnly: true },
  { id: 'telestrator', name: 'Phân tích chú thích', category: 'Mẫu dựng sẵn', description: 'Đóng băng khung hình và vẽ chú thích như phân tích thể thao.', tags: ['Chú thích', 'Giải thích'], imageOnly: true },
  { id: 'clean', name: 'Gọn nhẹ hiện đại', category: 'Phong cách cơ bản', description: 'Caption đậm, zoom nhanh và ít thành phần phụ.', tags: ['Nhanh', 'Gọn'], imageOnly: true },
  { id: 'editorial', name: 'Tạp chí chuyên sâu', category: 'Phong cách cơ bản', description: 'Chữ mềm, nhãn nghiêng và các cảnh đồ họa có tiết tấu.', tags: ['Tạp chí', 'Hiện đại'], imageOnly: true },
  { id: 'meme', name: 'Hài hước / Reaction', category: 'Phong cách cơ bản', description: 'Reaction, emoji và âm thanh nhấn vào khoảnh khắc hài hước.', tags: ['Vui', 'Reaction'], imageOnly: true },
  { id: 'cinematic', name: 'Điện ảnh cảm xúc', category: 'Phong cách cơ bản', description: 'Cảm giác điện ảnh với grain và chữ serif phát sáng.', tags: ['Điện ảnh', 'Cảm xúc'], imageOnly: true },
  { id: 'launch', name: 'Ra mắt sản phẩm', category: 'Phong cách cơ bản', description: 'Cửa sổ UI tối, prompt đánh máy và các nhịp glitch.', tags: ['Sản phẩm', 'Công nghệ'], imageOnly: true },
  { id: 'kinetic', name: 'Chữ động toàn màn hình', category: 'Phong cách cơ bản', description: 'Chữ toàn màn hình chuyển động theo từng lời nói.', tags: ['Chữ động', 'Năng động'], imageOnly: true },
];
