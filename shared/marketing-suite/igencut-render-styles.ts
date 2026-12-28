export type IGenCutRenderStyle = {
  id: string;
  name: string;
  category: string;
  description: string;
  tags: string[];
  fromText?: boolean;
  openingImage?: boolean;
  imageOnly?: boolean;
  requiresClip?: boolean;
  previewFile?: string;
  posterFile?: string;
  previewUrl?: string;
  posterUrl?: string;
  noPoster?: boolean;
};

export type IGenCutDevice = {
  device: string;
  name: string;
  busy: boolean;
  online?: boolean;
  version?: string;
  styles?: IGenCutRenderStyle[];
};

export function deviceStyles(devices: IGenCutDevice[], target?: string) {
  if (target) return devices.find(item => item.device === target)?.styles ?? IGENCUT_RENDER_STYLE_LIBRARY;
  const online = devices.filter(item => item.online !== false);
  if (!online.length) return IGENCUT_RENDER_STYLE_LIBRARY;
  const unique = new Map<string,IGenCutRenderStyle>();
  for (const device of online) {
    for (const style of device.styles ?? IGENCUT_RENDER_STYLE_LIBRARY) {
      if (!unique.has(style.id) || style.openingImage) unique.set(style.id,style);
    }
  }
  return [...unique.values()];
}

/** iGenCut built-in styles plus the bundled reference style. */
export const IGENCUT_RENDER_STYLE_LIBRARY: IGenCutRenderStyle[] = [
  {
    id: "chalkboard-quiz", name: "Bảng phấn Quiz", category: "Video theo mẫu",
    description: "Tạo câu hỏi trên bảng phấn với giọng đọc, đếm ngược và giải thích đáp án.",
    tags: ["Quiz", "Trắc nghiệm", "Giáo dục"], fromText: true,
  },
  {
    id: "chinese-saying", name: "Người Trung thường nói", category: "Video theo mẫu",
    description: "Dạy câu giao tiếp tiếng Trung qua từng thẻ có chữ Hán, pinyin và giọng đọc.",
    tags: ["Tiếng Trung", "Giao tiếp"], fromText: true,
  },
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
    id: "dao-ly",
    name: "Đạo lý",
    category: "Nói trực diện",
    description: "Tắt tiếng gốc, lồng giọng AI theo lời thoại và chuyển cảnh theo nhịp kể.",
    tags: ["Đạo lý", "Giọng AI", "Tư duy"],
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
];
