import { useState } from 'react';
import { StyledSelect } from '../../../../../components/common/StyledSelect';
import { marketingCampaignService } from '../../services/marketingCampaignService';

type Kind = 'image' | 'video';
export type SetupPrompts = Record<string, Partial<Record<Kind, string>>>;
const button = 'min-h-9 rounded-lg border border-outline-variant px-3 text-xs font-medium hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50';
const field = 'mt-1 block resize-y font-normal w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60';

export function setupPrompt(brief: string, post: number, platform: string, kind: Kind) {
  const angle = ['Giới thiệu chủ đề', 'Minh họa tình huống thực tế', 'Làm nổi bật chi tiết chính', 'Gợi mở cách sử dụng'][post % 4];
  const direction = kind === 'image'
    ? 'Tạo ảnh với chủ thể nổi bật, bố cục rõ ràng, ánh sáng tự nhiên và màu sắc đồng nhất với thương hiệu.'
    : 'Tạo video ' + (platform === 'TikTok' ? 'dọc 9:16 ' : '') + 'với cảnh mở thu hút, máy quay chuyển động nhẹ và kết bằng cận cảnh chủ thể.';
  return (direction + ' ' + angle + ' cho ' + platform + '.\n' + brief.trim()).slice(0, kind === 'image' ? 2000 : 10000);
}

export function serializePrompts(posts: string[], prompts: SetupPrompts) {
  return posts.flatMap((label, index) => {
    const image = prompts[label]?.image?.trim() || undefined;
    const video = prompts[label]?.video?.trim() || undefined;
    return image || video ? [{ post: index + 1, image, video }] : [];
  });
}

type Props = {
  posts: string[]; platforms: string[]; brief: string; prompts: SetupPrompts;
  change: (value: SetupPrompts) => void; disabled?: boolean;
};

export function CampaignSetupPrompts(props: Props & { index?: number; kind?: Kind }) {
  const [selected, setSelected] = useState(0);
  const index = props.index ?? Math.min(selected, props.posts.length - 1);
  const label = props.posts[index];
  const platform = props.platforms[index % props.platforms.length];
  if (!label || !platform) return null;
  const current = props.prompts[label];
  const kinds: Kind[] = platform === 'Zalo' ? ['image'] : platform === 'TikTok' ? ['video'] : ['image', 'video'];
  function renderField(kind: Kind) {
    return <PromptField key={label + kind} kind={kind} post={index + 1} rows={props.kind && props.posts.length > 1 ? 16 : 3} disabled={props.disabled}
      value={current?.[kind]} suggestion={setupPrompt(props.brief, index, platform, kind)}
      change={value => props.change({ ...props.prompts, [label]: { ...current, [kind]: value } })} />;
  }
  if (props.kind) return renderField(props.kind);
  return <details className="w-full min-w-0 rounded-lg border border-outline-variant bg-surface-container-lowest text-sm text-on-surface">
    <summary className="cursor-pointer rounded-lg px-3 py-2 font-medium hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary">
      Prompt AI cho từng bài
      {kinds.some(kind => current?.[kind]?.trim()) && <span className="ml-2 text-xs text-on-surface-variant">Đã chỉnh</span>}
    </summary>
    <div className="space-y-3 border-t border-outline-variant p-3">
      {props.index === undefined && props.posts.length > 1 && <StyledSelect
        ariaLabel="Chọn bài để sửa prompt" value={String(index)} disabled={props.disabled}
        options={props.posts.map((post, i) => ({ value: String(i), label: 'Bài ' + (i + 1) + ' · ' + post }))}
        onChange={value => setSelected(Number(value))} searchable={props.posts.length > 8} />}
      <p className="text-pretty text-xs text-on-surface-variant">AI sẽ viết prompt theo từng bài khi lập kế hoạch và giữ nguyên prompt bạn đã chỉnh. Tối ưu prompt có thể dùng lượt AI.</p>
      {kinds.map(renderField)}
    </div>
  </details>;
}

function PromptField({ kind, post, rows, disabled, value, suggestion, change }: {
  kind: Kind; post: number; rows: number; disabled?: boolean; value?: string; suggestion: string; change: (text?: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [proposal, setProposal] = useState('');
  const text = value ?? suggestion;
  const media = kind === 'image' ? 'ảnh' : 'video';
  const limit = kind === 'image' ? 2000 : 10000;
  async function optimize() {
    setBusy(true);
    setError('');
    try {
      const result = await marketingCampaignService.optimizeStudioPrompt(kind, text.trim());
      if (!result?.prompt?.trim()) throw new Error('AI chưa trả về prompt.');
      setProposal(result.prompt.trim().slice(0, limit));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tối ưu được prompt.');
    } finally {
      setBusy(false);
    }
  }
  return <div className="space-y-2">
    <label className="block font-medium">Prompt tạo {media} · Bài {post}
      <textarea className={field} rows={rows} maxLength={limit} value={text} disabled={disabled || busy}
        onChange={event => { change(event.target.value); setProposal(''); setError(''); }} />
    </label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={disabled || busy || text.trim().length < 3}
        onClick={() => void optimize()}>{busy ? 'Đang tối ưu…' : 'AI tối ưu prompt ' + media}</button>
      {value !== undefined && <button type="button" className={button} disabled={disabled || busy}
        onClick={() => { change(); setProposal(''); setError(''); }}>Dùng gợi ý tự động</button>}
    </div>
    {error && <p role="alert" className="text-sm text-error">{error}</p>}
    {proposal && <div className="space-y-2 rounded-lg bg-surface-container-low p-3">
      <p role="status" className="whitespace-pre-wrap break-words text-pretty">{proposal}</p>
      <button type="button" className={button} disabled={disabled || busy} onClick={() => { change(proposal); setProposal(''); }}>Dùng prompt này</button>
    </div>}
  </div>;
}
