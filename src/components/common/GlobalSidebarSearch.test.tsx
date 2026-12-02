// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GlobalSidebarSearch } from './GlobalSidebarSearch';

afterEach(cleanup);

it('opens a placeholder-free ERP search and navigates from a result', () => {
  window.history.replaceState(null, '', '/nhan-su?sub=chi-nhanh');
  render(<GlobalSidebarSearch />);

  const trigger = screen.getByRole('button', { name: 'Tìm kiếm trong ERP' });
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(trigger);

  const input = screen.getByRole('searchbox', { name: 'Tìm kiếm trong ERP' });
  expect(input.getAttribute('type')).toBe('text');
  expect(input.hasAttribute('placeholder')).toBe(false);
  expect(screen.getByRole('button', { name: 'Đóng tìm kiếm' }).className).toContain('bg-surface');
  expect(trigger.getAttribute('aria-expanded')).toBe('true');

  fireEvent.change(input, { target: { value: 'so do to chuc' } });
  fireEvent.click(screen.getByRole('button', { name: /Sơ đồ tổ chức/ }));

  expect(window.location.pathname).toBe('/nhan-su');
  expect(window.location.search).toContain('sub=so-do');
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
});

it('closes with Escape and restores focus to the search button', () => {
  render(<GlobalSidebarSearch />);
  const trigger = screen.getByRole('button', { name: 'Tìm kiếm trong ERP' });
  fireEvent.click(trigger);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it('filters and selects current sidebar items when scoped items are provided', () => {
  const onSelectStudio = vi.fn();
  const onSelectNotebook = vi.fn();
  render(
    <GlobalSidebarSearch
      items={[
        { id: 'studio', label: 'AI Studio', group: 'Trợ lý AI', onSelect: onSelectStudio },
        { id: 'notebook', label: 'Notebook', group: 'Trợ lý AI', onSelect: onSelectNotebook },
      ]}
    />
  );

  fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm trong ERP' }));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm kiếm trong ERP' }), { target: { value: 'AI' } });

  expect(screen.getByRole('button', { name: /AI Studio/ })).toBeTruthy();
  expect(screen.queryByText('Dự báo AI & cảnh báo tồn kho')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /AI Studio/ }));
  expect(onSelectStudio).toHaveBeenCalledOnce();
  expect(onSelectNotebook).not.toHaveBeenCalled();
  expect(screen.queryByRole('searchbox')).toBeNull();
});
