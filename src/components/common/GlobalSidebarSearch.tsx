import { useWorkPlan } from "../../context/WorkPlan";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import { isTabHidden } from '../../config/modules';
import { tabToPath } from '../../seo/seo-config';
import { subTabToSlug } from '../../router/subTabRoutes';
import { globalSearchIndex } from './globalSearchIndex';

export interface SidebarSearchItem {
  id: string;
  label: string;
  group?: string;
  keywords?: string;
  onSelect: () => void;
}

export interface GlobalSidebarSearchProps {
  items?: SidebarSearchItem[];
  getItems?: () => SidebarSearchItem[];
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

export function GlobalSidebarSearch({ items, getItems }: GlobalSidebarSearchProps = {}) {
  const [open, setOpen] = useState(false);
  const canUseWork = useWorkPlan();
  const [query, setQuery] = useState('');
  const [panelPosition, setPanelPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const normalizedQuery = normalizeSearchText(query);

  const scopedItems = useMemo(() => {
    if (items) return items;
    if (getItems && open) return getItems();
    return null;
  }, [items, getItems, open]);

  const results = useMemo(() => {
    if (!normalizedQuery) return [];
    if (scopedItems) {
      return scopedItems
        .filter((item) => {
          const haystack = normalizeSearchText(`${item.label} ${item.group ?? ''} ${item.keywords ?? ''}`);
          return haystack.includes(normalizedQuery);
        })
        .map((item) => ({
          key: item.id,
          label: item.label,
          subtitle: item.group ?? '',
          onSelect: item.onSelect,
        }));
    }

    return globalSearchIndex
      .filter(item => canUseWork || item.subTab !== 'Giao Việc')
      .filter((item) => !isTabHidden(item.tab) && (
        normalizeSearchText(item.label).includes(normalizedQuery)
        || normalizeSearchText(item.keywords).includes(normalizedQuery)
      ))
      .map((item) => ({
        key: `${item.tab}-${item.subTab ?? item.label}`,
        label: item.label,
        subtitle: `${item.tab}${item.subTab ? ` › ${item.subTab}` : ''}`,
        onSelect: () => {
          const url = new URL(window.location.href);
          url.pathname = tabToPath(item.tab);
          const slug = item.subTab ? subTabToSlug(item.tab, item.subTab) : '';
          if (slug) url.searchParams.set('sub', slug);
          else url.searchParams.delete('sub');
          if (url.toString() !== window.location.href) window.history.pushState(null, '', url.toString());
          window.dispatchEvent(new Event('popstate'));
        },
      }));
  }, [normalizedQuery, scopedItems, canUseWork]);

  useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const triggerRect = triggerRef.current?.getBoundingClientRect();
      if (!triggerRect) return;
      const sidebar = rootRef.current?.closest('aside, [data-module-navigation]');
      const sidebarRect = sidebar?.getBoundingClientRect();
      const viewportWidth = window.innerWidth || 1024;
      const horizontalMargin = 8;
      const desiredWidth = sidebarRect && sidebarRect.width > 0
        ? Math.max(sidebarRect.width - 16, 224)
        : 320;
      const width = Math.min(desiredWidth, Math.max(200, viewportWidth - horizontalMargin * 2));
      const rawLeft = sidebarRect && sidebarRect.width > 0
        ? sidebarRect.left + 8
        : triggerRect.left;
      const left = Math.max(horizontalMargin, Math.min(rawLeft, viewportWidth - width - horizontalMargin));
      const top = triggerRect.bottom + 8;
      setPanelPosition({ top, left, width });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus({ preventScroll: true });
    const closeOnOutsidePress = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', closeOnOutsidePress);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePress);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const handleSelect = (onSelect: () => void) => {
    onSelect();
    setQuery('');
    setOpen(false);
  };

  const panel = open ? (
    <div
      ref={panelRef}
      id={panelId}
      data-global-sidebar-search-panel
      style={panelPosition ? { top: panelPosition.top, left: panelPosition.left, width: panelPosition.width } : undefined}
      className="fixed z-[100] max-w-[calc(100vw-1rem)] overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-xl"
    >
      <div className="flex items-center gap-2 border-b border-outline-variant p-2">
        <Search className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          role="searchbox"
          inputMode="search"
          aria-label="Tìm kiếm trong ERP"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-9 min-w-0 flex-1 bg-transparent text-sm text-on-surface outline-none focus-visible:outline-2 focus-visible:outline-primary"
        />
        <button type="button" aria-label="Đóng tìm kiếm" onClick={() => { setOpen(false); triggerRef.current?.focus(); }} className="flex size-9 shrink-0 items-center justify-center rounded-lg border-0 bg-surface text-on-surface-variant hover:bg-primary/10 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      {normalizedQuery && <div aria-label="Kết quả tìm kiếm" className="max-h-80 overflow-y-auto">
        <div className="border-b border-outline-variant bg-surface px-4 py-2 text-xs font-semibold text-on-surface-variant">Kết quả tìm kiếm ({results.length})</div>
        {results.length ? results.map((item) => <button
          key={item.key}
          type="button"
          onClick={() => handleSelect(item.onSelect)}
          className="flex w-full flex-col gap-0.5 border-b border-outline-variant px-4 py-2.5 text-left last:border-0 hover:bg-surface focus-visible:outline-2 focus-visible:outline-primary"
        >
          <span className="truncate text-sm font-semibold text-on-surface">{item.label}</span>
          {item.subtitle && <span className="truncate text-xs text-on-surface-variant">{item.subtitle}</span>}
        </button>) : <p className="p-5 text-center text-sm text-on-surface-variant">Không tìm thấy phân mục phù hợp.</p>}
      </div>}
    </div>
  ) : null;

  return <div ref={rootRef} className="relative">
    <button
      ref={triggerRef}
      data-global-sidebar-search-trigger
      type="button"
      aria-label="Tìm kiếm trong ERP"
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      onClick={() => setOpen((current) => !current)}
      className="flex size-9 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <Search className="size-5" aria-hidden="true" />
    </button>
    {panel && createPortal(panel, document.body)}
  </div>;
}
