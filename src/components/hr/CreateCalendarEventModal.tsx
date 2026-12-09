import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, X } from "lucide-react";
import type { UserProfile } from "../../types";
import { getAccessToken } from "../../services/authService";
import { toast } from "../../pages/Toast";
import { getApiErrorMessage } from "../../utils/errorMessage";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";
import { StyledSelect } from "../common/StyledSelect";
import { DateInput24, TimeInput24 } from "../common/TimeInput24";

type CalendarEventKind = "event" | "reminder";

interface CreateCalendarEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialDate?: Date | null;
  selectedCompanyCode: string;
  userProfile: UserProfile | null;
}

const EVENT_KIND_OPTIONS: { value: CalendarEventKind; label: string }[] = [
  { value: "event", label: "Sự kiện" },
  { value: "reminder", label: "Nhắc hẹn" },
];

function formatDateInput(date?: Date | null): string {
  const target = date || new Date();
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, "0");
  const d = String(target.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const fieldInputClass =
  "h-10 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface outline-none placeholder:text-on-surface-variant/60 focus-visible:border-primary";

export function CreateCalendarEventModal({
  isOpen,
  onClose,
  onSuccess,
  initialDate,
  selectedCompanyCode,
  userProfile,
}: CreateCalendarEventModalProps) {
  const [title, setTitle] = useState("");
  const [type, setType] = useState<CalendarEventKind>("event");
  const [startDate, setStartDate] = useState(() => formatDateInput(initialDate));
  const [endDate, setEndDate] = useState(() => formatDateInput(initialDate));
  const [isAllDay, setIsAllDay] = useState(false);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const baseDate = formatDateInput(initialDate);
    setTitle("");
    setType("event");
    setStartDate(baseDate);
    setEndDate(baseDate);
    setIsAllDay(false);
    setStartTime("09:00");
    setEndTime("10:00");
    setLocation("");
    setDescription("");
    setError("");
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    requestAnimationFrame(() => titleInputRef.current?.focus());
    return () => {
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [isOpen, initialDate]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Vui lòng nhập tên sự kiện.");
      titleInputRef.current?.focus();
      return;
    }
    if (!startDate || !endDate) {
      setError("Vui lòng chọn ngày bắt đầu và ngày kết thúc.");
      return;
    }
    if (endDate < startDate) {
      setError("Ngày kết thúc không được nhỏ hơn ngày bắt đầu.");
      return;
    }
    if (!isAllDay && startDate === endDate && startTime >= endTime) {
      setError("Giờ kết thúc phải lớn hơn giờ bắt đầu.");
      return;
    }

    setSubmitting(true);
    setError("");

    const startIso = new Date(
      isAllDay ? `${startDate}T00:00:00` : `${startDate}T${startTime}:00`,
    ).toISOString();
    const endIso = new Date(
      isAllDay ? `${endDate}T23:59:59` : `${endDate}T${endTime}:00`,
    ).toISOString();

    try {
      const res = await fetch("/api/v1/crud/hr-calendar-events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getAccessToken()}`,
        },
        body: JSON.stringify({
          companyCode: selectedCompanyCode,
          type,
          title: trimmedTitle,
          description: description.trim() || undefined,
          location: location.trim() || undefined,
          startDate: startIso,
          endDate: endIso,
          creatorId: userProfile?.uid || "",
          employeeName: userProfile?.displayName || userProfile?.email || "",
          status: "active",
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Không thể tạo sự kiện.");
      }

      toast.success(type === "reminder" ? "Đã tạo nhắc hẹn." : "Đã tạo sự kiện.");
      onSuccess();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, "Không thể tạo sự kiện."));
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      data-testid="create-calendar-event-modal"
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-calendar-event-title"
        className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest text-left text-on-surface shadow-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-outline-variant px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="h-5 w-1 shrink-0 rounded-full bg-primary" aria-hidden="true" />
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-container text-on-primary-container" aria-hidden="true">
              <CalendarDays className="size-4" />
            </span>
            <h3 id="create-calendar-event-title" className="text-balance text-sm font-medium text-on-surface">
              Tạo sự kiện
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Đóng"
            data-erp-modal-close
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden" noValidate>
          <div className="space-y-4 overflow-y-auto overscroll-contain p-5">
            {error && (
              <p role="alert" className="rounded-xl border border-error/30 bg-error/10 px-3 py-2 text-sm text-error">
                {error}
              </p>
            )}

            <div>
              <label htmlFor="calendar-event-name" className="mb-1.5 block text-sm font-normal text-on-surface">
                Tên sự kiện <span className="text-error" aria-hidden="true">*</span>
              </label>
              <input
                ref={titleInputRef}
                id="calendar-event-name"
                type="text"
                required
                aria-invalid={Boolean(error && !title.trim())}
                placeholder="Ví dụ: Họp toàn công ty, Đào tạo nội bộ..."
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (error) setError("");
                }}
                className={fieldInputClass}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-normal text-on-surface">Danh mục</label>
              <StyledSelect
                appearance="erp"
                value={type}
                onChange={(value) => setType(value as CalendarEventKind)}
                ariaLabel="Danh mục sự kiện"
                options={EVENT_KIND_OPTIONS}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-normal text-on-surface">Từ ngày</label>
                <DateInput24
                  required
                  value={startDate}
                  onChange={(value) => {
                    setStartDate(value);
                    if (endDate < value) setEndDate(value);
                  }}
                  ariaLabel="Từ ngày"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-normal text-on-surface">Đến ngày</label>
                <DateInput24
                  required
                  value={endDate}
                  onChange={setEndDate}
                  ariaLabel="Đến ngày"
                />
              </div>
            </div>

            <div className="space-y-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-on-surface">
                <input
                  type="checkbox"
                  checked={isAllDay}
                  onChange={(event) => setIsAllDay(event.target.checked)}
                  className="size-4 rounded border-outline-variant"
                />
                <span>Cả ngày</span>
              </label>

              {!isAllDay && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="mb-1.5 block text-xs text-on-surface-variant">Giờ bắt đầu</span>
                    <TimeInput24
                      ariaLabel="Giờ bắt đầu"
                      variant="compact"
                      className="w-full"
                      value={startTime}
                      onChange={setStartTime}
                    />
                  </div>
                  <div>
                    <span className="mb-1.5 block text-xs text-on-surface-variant">Giờ kết thúc</span>
                    <TimeInput24
                      ariaLabel="Giờ kết thúc"
                      variant="compact"
                      className="w-full"
                      value={endTime}
                      onChange={setEndTime}
                    />
                  </div>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="calendar-event-location" className="mb-1.5 block text-sm font-normal text-on-surface">
                Địa điểm
              </label>
              <input
                id="calendar-event-location"
                type="text"
                placeholder="Phòng họp, văn phòng hoặc link trực tuyến..."
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                className={fieldInputClass}
              />
            </div>

            <div>
              <label htmlFor="calendar-event-description" className="mb-1.5 block text-sm font-normal text-on-surface">
                Mô tả
              </label>
              <textarea
                id="calendar-event-description"
                rows={3}
                placeholder="Nội dung hoặc ghi chú cho sự kiện..."
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface outline-none placeholder:text-on-surface-variant/60 focus-visible:border-primary"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-outline-variant px-5 py-4">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-outline-variant bg-surface-container-lowest px-4 text-sm font-medium text-on-surface-variant hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={primaryCreateButtonClass}
            >
              {submitting ? "Đang lưu..." : "Tạo sự kiện"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
