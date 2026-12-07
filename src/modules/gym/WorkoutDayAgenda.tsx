import { Pencil, Plus, Trash2 } from "lucide-react";
import { HrEmptyIllustration } from "../../components/hr/HrEmptyIllustration";
import { primary, secondary } from "./ui";

export type AgendaItem = {
  key: string;
  name: string;
  muscleGroup?: string;
  trackingType: string;
  durationMinutes: number;
  startMinute?: number;
  prescription: Record<string, string | number>;
};

const clock = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

const trackingLabel: Record<string, string> = {
  STRENGTH: "Tạ / Kháng lực",
  BODYWEIGHT: "Bodyweight",
  CARDIO: "Cardio",
  INTERVAL: "Interval",
  MOBILITY: "Giãn cơ",
};

const formatReps = (raw: string | number) => {
  const text = String(raw).trim();
  if (!text) return "";
  const normalized = text
    .replace(/\s*giây\b/gi, "s")
    .replace(/\s*phút\b/gi, " min")
    .replace(/\s*lần\s*mỗi\s*(?:bên|hướng)\b/gi, " reps/side")
    .replace(/\s*lần\b/gi, " reps")
    .replace(/\s+/g, " ")
    .trim();
  if (/(?:reps?|s|sec|min|m|km|cal)\b/i.test(normalized)) {
    return normalized;
  }
  return `${normalized} reps`;
};

const details = (item: AgendaItem) => {
  const p = item.prescription || {};
  return [
    p.sets !== undefined && `${p.sets} hiệp`,
    p.reps !== undefined && formatReps(p.reps),
    (p.targetWeight ?? p.addedWeight) !== undefined && `${p.targetWeight ?? p.addedWeight} kg`,
    p.restSeconds !== undefined && `Nghỉ ${p.restSeconds}s`,
    p.targetRpe !== undefined && `RPE ${p.targetRpe}`,
    p.targetRir !== undefined && `RIR ${p.targetRir}`,
    p.rounds !== undefined && `${p.rounds} vòng`,
    p.workSeconds !== undefined && `Tập ${p.workSeconds}s`,
    p.durationMinutes !== undefined && item.trackingType === "CARDIO" && `${p.durationMinutes} phút`,
  ].filter(Boolean) as string[];
};

export default function WorkoutDayAgenda({
  day,
  items,
  readOnly = false,
  onAdd,
  onEdit,
  onUnschedule,
  onRemove,
}: {
  day: number;
  items: AgendaItem[];
  readOnly?: boolean;
  onAdd: () => void;
  onEdit: (item: AgendaItem) => void;
  onUnschedule: (item: AgendaItem) => void;
  onRemove: (item: AgendaItem) => void;
}) {
  if (!items.length) {
    return (
      <div className="flex min-h-60 flex-col items-center justify-center gap-3 rounded-md border border-dashed border-outline-variant bg-surface-container-lowest px-6 py-10 text-center">
        <HrEmptyIllustration kind="training" />
        <p className="text-pretty text-sm font-medium text-on-surface">
          Chưa có bài tập cho Ngày {day}
        </p>
        {!readOnly && (
          <button type="button" className={primary} onClick={onAdd}>
            <Plus className="size-4" aria-hidden="true" /> Thêm bài tập
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {[...items]
        .sort((a, b) => (a.startMinute || 0) - (b.startMinute || 0))
        .map((item) => {
          const start = item.startMinute || 0;
          const tags = details(item);
          return (
            <article
              key={item.key}
              className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface-container-lowest p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <div className="min-w-14 rounded-md bg-surface-container-low px-2 py-1.5 text-center text-xs tabular-nums">
                  <strong className="block text-on-surface">{clock(start)}</strong>
                  <span className="text-on-surface-variant">{item.durationMinutes}p</span>
                </div>
                <div className="min-w-0">
                  <p className="flex flex-wrap gap-1.5 text-xs text-on-surface-variant tabular-nums">
                    <span>{trackingLabel[item.trackingType] || item.trackingType}</span>
                    {item.muscleGroup && <span>· {item.muscleGroup}</span>}
                    <span>
                      · {clock(start)}–{clock(start + item.durationMinutes)}
                    </span>
                  </p>
                  <h3 className="truncate text-sm font-semibold text-on-surface">{item.name}</h3>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {tags.length ? (
                      tags.map((value, index) => (
                        <span
                          key={index}
                          className="rounded border border-outline-variant bg-surface-container-low px-1.5 py-0.5 text-xs text-on-surface-variant tabular-nums"
                        >
                          {value}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-on-surface-variant">
                        Chưa cài đặt thông số hiệp/lần
                      </span>
                    )}
                  </div>
                </div>
              </div>
              {!readOnly && (
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => onEdit(item)}
                    aria-label={`Sửa ${item.name}`}
                  >
                    <Pencil className="size-4" aria-hidden="true" /> Sửa
                  </button>
                  <button type="button" className={secondary} onClick={() => onUnschedule(item)}>
                    Chưa xếp
                  </button>
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => onRemove(item)}
                    aria-label={`Xóa ${item.name}`}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </article>
          );
        })}
    </div>
  );
}
