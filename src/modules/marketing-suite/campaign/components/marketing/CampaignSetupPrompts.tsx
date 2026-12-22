type Kind = 'image' | 'video';

export function setupPrompt(brief: string, post: number, platform: string, kind: Kind) {
  const angle = ['Giới thiệu chủ đề', 'Minh họa tình huống thực tế', 'Làm nổi bật chi tiết chính', 'Gợi mở cách sử dụng'][post % 4];
  const direction = kind === 'image'
    ? 'Tạo ảnh với chủ thể nổi bật, bố cục rõ ràng, ánh sáng tự nhiên và màu sắc đồng nhất với thương hiệu.'
    : 'Tạo video ' + (platform === 'TikTok' ? 'dọc 9:16 ' : '') + 'với cảnh mở thu hút, máy quay chuyển động nhẹ và kết bằng cận cảnh chủ thể.';
  return (direction + ' ' + angle + ' cho ' + platform + '.\n' + brief.trim()).slice(0, kind === 'image' ? 2000 : 10000);
}
