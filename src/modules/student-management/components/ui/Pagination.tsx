import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Dropdown } from '../../../../components/common/Dropdown';
import { STANDARD_PAGE_SIZE_OPTIONS } from '../../../../components/common/TablePagination';

const SHOW_ALL_OPTION_VALUE = -1;

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  totalItems: number;
  pageSize: number;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  showAllOption?: boolean;
  itemName?: string;
  className?: string;
}

export function Pagination({
  currentPage,
  totalPages,
  onPageChange,
  totalItems,
  pageSize,
  onPageSizeChange,
  pageSizeOptions,
  showAllOption = true,
  itemName = 'học viên',
  className
}: PaginationProps) {
  const pageInputRef = React.useRef<HTMLInputElement>(null);

  if (totalItems === 0) return null;
  if (!onPageSizeChange && totalPages <= 1) return null;

  const baseNumericOptions = Array.from(
    new Set([
      ...(pageSizeOptions ?? STANDARD_PAGE_SIZE_OPTIONS),
      ...(pageSize > 0 && pageSize < 50 ? [pageSize] : []),
    ])
  ).sort((a, b) => a - b);
  const isShowingAll = showAllOption && pageSize >= Math.max(totalItems, 1000) && !baseNumericOptions.includes(pageSize);
  const selectedDropdownValue = isShowingAll ? SHOW_ALL_OPTION_VALUE : pageSize;
  const safeTotalPages = isShowingAll ? 1 : Math.max(1, totalPages);

  const startItem = ((currentPage - 1) * pageSize) + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);
  const visiblePages = getVisiblePages(currentPage, safeTotalPages);

  const dropdownOptions = [
    ...baseNumericOptions.map((opt) => ({
      value: opt,
      label: `${opt} dòng`,
    })),
    ...(showAllOption ? [{ value: SHOW_ALL_OPTION_VALUE, label: 'Hiển thị hết' }] : []),
  ];

  const changePage = (page: number) => {
    const nextPage = Math.min(Math.max(page, 1), safeTotalPages);
    onPageChange(nextPage);
    if (pageInputRef.current) {
      pageInputRef.current.value = String(nextPage);
    }
  };

  const handleJumpToPage = () => {
    const parsedPage = Number.parseInt(pageInputRef.current?.value || '', 10);
    if (Number.isNaN(parsedPage)) {
      if (pageInputRef.current) {
        pageInputRef.current.value = String(currentPage);
      }
      return;
    }

    changePage(parsedPage);
  };

  return (
    <div className={cn(
      "flex flex-col sm:flex-row items-center justify-between px-4 sm:px-6 py-3.5 bg-slate-50/50 border-t border-slate-100 gap-3 no-print",
      className
    )}>
      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 text-xs font-medium text-slate-500 order-2 sm:order-1">
        <span>Hiển thị {startItem} - {endItem} của {totalItems} {itemName}</span>
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5">
            <span className="text-slate-300" aria-hidden="true">|</span>
            <span className="text-slate-500">Mỗi trang:</span>
            <Dropdown<number>
              aria-label="Số lượng hiển thị mỗi trang"
              value={selectedDropdownValue}
              onChange={(val) => {
                onPageSizeChange(val === SHOW_ALL_OPTION_VALUE ? Math.max(totalItems, 1000) : val);
                onPageChange(1);
              }}
              options={dropdownOptions}
              variant="default"
              size="xs"
              direction="up"
            />
          </div>
        )}
      </div>
      {safeTotalPages > 1 && <div className="flex flex-wrap items-center justify-center gap-3 order-1 sm:order-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => changePage(currentPage - 1)}
            disabled={currentPage === 1}
            title="Trang trước"
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-400 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="hidden sm:flex items-center gap-1">
            {visiblePages.map((page, index) => (
              page === 'ellipsis' ? (
                <span key={`ellipsis-${index}`} className="px-1 text-slate-400">
                  ...
                </span>
              ) : (
                <button
                  key={page}
                  type="button"
                  onClick={() => changePage(page)}
                  className={cn(
                    "w-8 h-8 rounded-lg text-xs font-bold transition-all",
                    currentPage === page
                      ? "bg-cyan-600 text-white shadow-md shadow-cyan-100"
                      : "bg-white border border-slate-200 text-slate-600 hover:border-cyan-600 hover:text-cyan-600"
                  )}
                >
                  {page}
                </button>
              )
            ))}
          </div>

          <span className="sm:hidden text-xs font-bold text-slate-600 px-3">
            Trang {currentPage} / {safeTotalPages}
          </span>

          <button
            type="button"
            onClick={() => changePage(currentPage + 1)}
            disabled={currentPage === safeTotalPages}
            title="Trang sau"
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-400 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline text-xs font-medium text-slate-500">Đến trang</span>
          <input
            key={currentPage}
            ref={pageInputRef}
            type="number"
            min={1}
            max={safeTotalPages}
            defaultValue={currentPage}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleJumpToPage();
              }
            }}
            className="h-8 w-16 rounded-lg border border-slate-200 bg-white px-2 text-center text-xs font-semibold text-slate-700 outline-none transition-all focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
            aria-label="Nhập số trang"
          />
          <button
            type="button"
            onClick={handleJumpToPage}
            className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition-all hover:border-cyan-600 hover:text-cyan-600"
          >
            Đi
          </button>
        </div>
      </div>}
    </div>
  );
}

function getVisiblePages(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  if (currentPage <= 3) {
    return [1, 2, 3, 4, 'ellipsis', totalPages];
  }

  if (currentPage >= totalPages - 2) {
    return [1, 'ellipsis', totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }

  return [1, 'ellipsis', currentPage - 1, currentPage, currentPage + 1, 'ellipsis', totalPages];
}
