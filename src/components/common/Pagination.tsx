import React, { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Dropdown } from "./Dropdown";
import { STANDARD_PAGE_SIZE_OPTIONS } from "./TablePagination";
import { cn } from "../../modules/student-management/lib/utils";

const SHOW_ALL_OPTION_VALUE = -1;

type PaginationProps = {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  pageSize?: number;
  totalItems?: number;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  showAllOption?: boolean;
  itemLabel?: string;
  className?: string;
};

function buildPageItems(currentPage: number, totalPages: number) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  if (currentPage <= 4) {
    return [1, 2, 3, 4, 5, "...", totalPages];
  }

  if (currentPage >= totalPages - 3) {
    return [1, "...", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }

  return [1, "...", currentPage - 1, currentPage, currentPage + 1, "...", totalPages];
}

export function Pagination({
  currentPage,
  totalPages,
  onPageChange,
  pageSize,
  totalItems,
  onPageSizeChange,
  pageSizeOptions,
  showAllOption = true,
  itemLabel = "bản ghi",
  className = "",
}: PaginationProps) {
  const [jumpPage, setJumpPage] = useState(String(currentPage));

  if (totalItems === 0) return null;
  if (!onPageSizeChange && totalPages <= 1) return null;

  const resolvedPageSize = pageSize ?? 50;
  const baseNumericOptions = Array.from(
    new Set([
      ...(pageSizeOptions ?? STANDARD_PAGE_SIZE_OPTIONS),
      ...(resolvedPageSize > 0 && resolvedPageSize < 50 ? [resolvedPageSize] : []),
    ])
  ).sort((a, b) => a - b);
  const isShowingAll = Boolean(onPageSizeChange && showAllOption)
    && resolvedPageSize >= Math.max(totalItems ?? 0, 1000)
    && !baseNumericOptions.includes(resolvedPageSize);
  const selectedDropdownValue = isShowingAll ? SHOW_ALL_OPTION_VALUE : resolvedPageSize;
  const safeTotalPages = isShowingAll ? 1 : Math.max(1, totalPages);

  const pageItems = buildPageItems(currentPage, safeTotalPages);
  const dropdownOptions = [
    ...baseNumericOptions.map((opt) => ({
      value: opt,
      label: `${opt} dòng`,
    })),
    ...(showAllOption ? [{ value: SHOW_ALL_OPTION_VALUE, label: "Hiển thị hết" }] : []),
  ];

  const submitJump = () => {
    const nextPage = Number(jumpPage);
    if (!Number.isFinite(nextPage)) {
      setJumpPage(String(currentPage));
      return;
    }

    const normalized = Math.min(Math.max(1, Math.trunc(nextPage)), safeTotalPages);
    onPageChange(normalized);
  };

  return (
    <div className={cn("flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between", className)}>
      <div className="flex flex-wrap items-center gap-2">
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="font-medium text-on-surface-variant">Mỗi trang:</span>
            <Dropdown<number>
              aria-label="Số lượng hiển thị mỗi trang"
              value={selectedDropdownValue}
              onChange={(val) => {
                onPageSizeChange(val === SHOW_ALL_OPTION_VALUE ? Math.max(totalItems ?? 0, 1000) : val);
                onPageChange(1);
              }}
              options={dropdownOptions}
              variant="default"
              size="xs"
              direction="up"
            />
            {typeof totalItems === "number" && totalItems > 0 && (
              <span className="ml-1 text-on-surface-variant">
                ({((currentPage - 1) * resolvedPageSize) + 1} - {Math.min(currentPage * resolvedPageSize, totalItems)} / {totalItems} {itemLabel})
              </span>
            )}
          </div>
        )}

        {safeTotalPages > 1 && <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage === 1}
          className="flex size-11 items-center justify-center rounded-lg border border-outline-variant text-on-surface-variant transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 sm:size-8"
          aria-label="Trang trước"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        {pageItems.map((item, index) =>
          item === "..." ? (
            <span key={`ellipsis-${index}`} className="hidden h-8 min-w-8 items-center justify-center px-1 text-xs font-semibold text-on-surface-variant sm:flex">
              ...
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(Number(item))}
              className={cn("hidden h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:flex", currentPage === item
                ? "bg-primary text-on-primary"
                : "border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface")}
              aria-label={`Trang ${item}`}
              aria-current={currentPage === item ? "page" : undefined}
            >
              {item}
            </button>
          )
        )}

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage === safeTotalPages}
          className="flex size-11 items-center justify-center rounded-lg border border-outline-variant text-on-surface-variant transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 sm:size-8"
          aria-label="Trang sau"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        </div>}
      </div>

      {safeTotalPages > 1 && <div className="flex items-center gap-2 text-xs">
        <span className="font-medium text-on-surface-variant">Trang {currentPage}/{safeTotalPages}</span>
        <input
          type="number"
          min={1}
          max={safeTotalPages}
          value={jumpPage}
          onChange={(event) => setJumpPage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") submitJump();
          }}
          className="h-11 w-16 rounded-lg border border-outline-variant bg-surface px-2 text-center font-semibold text-on-surface outline-none focus:border-primary sm:h-8"
          aria-label="Nhập trang cần nhảy"
          key={currentPage}
        />
        <button
          type="button"
          onClick={submitJump}
          className="h-11 rounded-lg border border-outline-variant px-3 font-semibold text-on-surface transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:h-8"
        >
          Đi
        </button>
      </div>}
    </div>
  );
}
