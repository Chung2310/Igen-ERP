// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Pagination as StudentPagination } from './Pagination';
import { Pagination as CommonPagination } from '../../../../components/common/Pagination';

afterEach(cleanup);

describe('Student Pagination page-size selector', () => {
  it('offers 50/100/200/Hiển thị hết options and resets to page 1 on change', () => {
    const onPageChange = vi.fn();
    const onPageSizeChange = vi.fn();

    render(
      <StudentPagination
        currentPage={2}
        totalPages={3}
        totalItems={120}
        pageSize={50}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        itemName="học viên"
      />
    );

    expect(screen.getByText('Hiển thị 51 - 100 của 120 học viên')).toBeTruthy();

    const trigger = screen.getByRole('button', { name: 'Số lượng hiển thị mỗi trang' });
    fireEvent.click(trigger);

    expect(screen.getByRole('option', { name: '50 dòng' })).toBeTruthy();
    expect(screen.getByRole('option', { name: '100 dòng' })).toBeTruthy();
    expect(screen.getByRole('option', { name: '200 dòng' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Hiển thị hết' })).toBeTruthy();

    fireEvent.click(screen.getByRole('option', { name: '100 dòng' }));
    expect(onPageSizeChange).toHaveBeenCalledWith(100);
    expect(onPageChange).toHaveBeenCalledWith(1);
  });

  it('keeps the selector visible when Hiển thị hết is active and hides page buttons', () => {
    const onPageChange = vi.fn();
    const onPageSizeChange = vi.fn();

    render(
      <StudentPagination
        currentPage={1}
        totalPages={1}
        totalItems={52}
        pageSize={1000}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        itemName="học viên"
      />
    );

    expect(screen.getByText('Hiển thị 1 - 52 của 52 học viên')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Số lượng hiển thị mỗi trang' }).textContent).toContain('Hiển thị hết');
    expect(screen.queryByRole('button', { name: 'Đi' })).toBeNull();
  });
});

describe('Common Pagination page-size selector', () => {
  it('supports 50/100/200/Hiển thị hết selection and switches to show all', () => {
    const onPageChange = vi.fn();
    const onPageSizeChange = vi.fn();

    render(
      <CommonPagination
        currentPage={1}
        totalPages={3}
        pageSize={20}
        totalItems={55}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        itemLabel="hóa đơn"
      />
    );

    const trigger = screen.getByRole('button', { name: 'Số lượng hiển thị mỗi trang' });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: 'Hiển thị hết' }));

    expect(onPageSizeChange).toHaveBeenCalledWith(1000);
    expect(onPageChange).toHaveBeenCalledWith(1);
  });
});
