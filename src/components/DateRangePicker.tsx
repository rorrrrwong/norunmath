import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface DateRangePickerProps {
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  onChange: (startDate: string | undefined, endDate: string | undefined) => void;
  placeholder?: string;
  startLabel?: string;
  endLabel?: string;
  allowClear?: boolean;
  triggerClassName?: string;
  triggerId?: string;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function toIsoDate(year: number, monthIdx: number, day: number): string {
  const m = String(monthIdx + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function parseIsoMonth(iso?: string): { year: number; month: number } {
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m] = iso.split('-').map(Number);
    return { year: y, month: m - 1 };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

function getTodayIso(): string {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function buildCalendarDays(year: number, month: number): Array<{ iso: string; day: number; outside: boolean }> {
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const cells: Array<{ iso: string; day: number; outside: boolean }> = [];

  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const prevDate = new Date(year, month - 1, d);
    cells.push({
      iso: toIsoDate(prevDate.getFullYear(), prevDate.getMonth(), prevDate.getDate()),
      day: d,
      outside: true,
    });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      iso: toIsoDate(year, month, d),
      day: d,
      outside: false,
    });
  }

  const remaining = 42 - cells.length;
  for (let d = 1; d <= remaining; d++) {
    const nextDate = new Date(year, month + 1, d);
    cells.push({
      iso: toIsoDate(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate()),
      day: d,
      outside: true,
    });
  }

  return cells;
}

export const DateRangePicker: React.FC<DateRangePickerProps> = ({
  startDate,
  endDate,
  onChange,
  placeholder = 'Select date range',
  startLabel = 'start',
  endLabel = 'end',
  allowClear = false,
  triggerClassName = 'input mono',
  triggerId,
}) => {
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState<string | undefined>(startDate);
  const [draftEnd, setDraftEnd] = useState<string | undefined>(endDate);
  const [hoverIso, setHoverIso] = useState<string | null>(null);
  const [view, setView] = useState<{ year: number; month: number }>(() =>
    parseIsoMonth(startDate || endDate)
  );
  const wrapperRef = useRef<HTMLDivElement>(null);

  const todayIso = useMemo(() => getTodayIso(), []);
  const cells = useMemo(() => buildCalendarDays(view.year, view.month), [view.year, view.month]);

  const monthLabel = useMemo(() => {
    return new Intl.DateTimeFormat('en-US', {
      month: 'long',
      year: 'numeric',
    }).format(new Date(view.year, view.month, 1));
  }, [view.year, view.month]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  function handleOpen() {
    setDraftStart(startDate);
    setDraftEnd(endDate);
    setHoverIso(null);
    setView(parseIsoMonth(startDate || endDate));
    setOpen(true);
  }

  function handleDayClick(iso: string) {
    if (!draftStart || (draftStart && draftEnd)) {
      setDraftStart(iso);
      setDraftEnd(undefined);
    } else if (iso < draftStart) {
      setDraftEnd(draftStart);
      setDraftStart(iso);
    } else {
      setDraftEnd(iso);
    }
  }

  function shiftMonth(delta: number) {
    setView((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  function handleApply() {
    if (draftStart && !draftEnd) {
      onChange(draftStart, draftStart);
    } else {
      onChange(draftStart, draftEnd);
    }
    setOpen(false);
  }

  function handleClear() {
    setDraftStart(undefined);
    setDraftEnd(undefined);
    onChange(undefined, undefined);
    setOpen(false);
  }

  const previewStart =
    draftStart && !draftEnd && hoverIso
      ? hoverIso < draftStart
        ? hoverIso
        : draftStart
      : draftStart;
  const previewEnd =
    draftStart && !draftEnd && hoverIso
      ? hoverIso < draftStart
        ? draftStart
        : hoverIso
      : draftEnd;

  const hasValue = Boolean(startDate || endDate);

  return (
    <div className="drp-wrapper" ref={wrapperRef}>
      <button
        id={triggerId}
        type="button"
        className={triggerClassName}
        onClick={handleOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span aria-hidden="true">📅</span>
        {hasValue ? (
          <span className="mono">
            {startDate || '—'} → {endDate || '—'}
          </span>
        ) : (
          <span>{placeholder}</span>
        )}
      </button>

      {open && (
        <>
          <div
            className="drp-backdrop"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            className="drp-popover"
            role="dialog"
            aria-modal="true"
            aria-label="Choose date range"
          >
            <div className="drp-header">
              <button
                type="button"
                className="drp-nav-btn"
                onClick={() => shiftMonth(-1)}
                aria-label="Previous month"
              >
                ‹
              </button>
              <span className="drp-month-label">{monthLabel}</span>
              <button
                type="button"
                className="drp-nav-btn"
                onClick={() => shiftMonth(1)}
                aria-label="Next month"
              >
                ›
              </button>
            </div>

            <div className="drp-hint">
              {!draftStart
                ? `Select ${startLabel} date`
                : !draftEnd
                ? `Select ${endLabel} date (from ${draftStart})`
                : `${draftStart} → ${draftEnd}`}
            </div>

            <div className="drp-weekdays" aria-hidden="true">
              {WEEKDAYS.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>

            <div className="drp-grid" onMouseLeave={() => setHoverIso(null)}>
              {cells.map((cell) => {
                const isStart = Boolean(previewStart && cell.iso === previewStart);
                const isEnd = Boolean(previewEnd && cell.iso === previewEnd);
                const inRange = Boolean(
                  previewStart &&
                    previewEnd &&
                    cell.iso > previewStart &&
                    cell.iso < previewEnd
                );
                const isToday = cell.iso === todayIso;
                const cls = [
                  'drp-day',
                  cell.outside ? 'is-outside' : '',
                  isToday ? 'is-today' : '',
                  inRange ? 'is-in-range' : '',
                  isStart ? 'is-range-start is-selected' : '',
                  isEnd ? 'is-range-end is-selected' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    className={cls}
                    onClick={() => handleDayClick(cell.iso)}
                    onMouseEnter={() => setHoverIso(cell.iso)}
                    aria-label={cell.iso}
                    aria-pressed={isStart || isEnd}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            <div className="drp-footer">
              <div>
                {allowClear && (startDate || endDate || draftStart) && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleClear}
                  >
                    Clear
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleApply}
                >
                  Apply
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
