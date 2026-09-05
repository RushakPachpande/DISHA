import { useEffect, useState } from 'react';
import { type DateRange } from 'react-day-picker';
import { CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { formatDisplayDate, shiftYmd, todayYmd } from '@/lib/format-datetime';
import {
  clampRange,
  filterDateBounds,
  useProgramWindow,
  type ProgramWindow,
} from '@/lib/program-window';
import { cn } from '@/lib/utils';

export const MAX_PERFORMANCE_SPAN_DAYS = 92;

export type PerformanceRangePreset = 'last7' | 'custom';

export type PerformanceRange = {
  preset: PerformanceRangePreset;
  from: string;
  to: string;
};

export function calendarLast7Range(window?: ProgramWindow): PerformanceRange {
  const today = todayYmd();
  const clamped = clampRange(shiftYmd(today, -6), today, window);
  if (!clamped.hasReportableDays) {
    return { preset: 'last7', from: today, to: today };
  }
  return { preset: 'last7', from: clamped.from, to: clamped.to };
}

export function trendDefaultRange(): PerformanceRange {
  return { preset: 'last7', from: '', to: '' };
}

export function ymdFromPicker(day: Date) {
  const y = day.getFullYear();
  const m = String(day.getMonth() + 1).padStart(2, '0');
  const d = String(day.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function pickerDate(ymd: string) {
  return new Date(`${ymd}T12:00:00`);
}

function daysInclusive(from: string, to: string) {
  const start = new Date(`${from}T00:00:00.000Z`).getTime();
  const end = new Date(`${to}T00:00:00.000Z`).getTime();
  return Math.round((end - start) / 86_400_000) + 1;
}

export function customRangeValid(
  from: string,
  to: string,
  minFrom: string,
  maxTo: string,
  programLocked: boolean,
) {
  if (!from || !to) return false;
  if (from >= to) return false;
  if (to > maxTo) return false;
  if (from < minFrom) return false;
  if (!programLocked && daysInclusive(from, to) > MAX_PERFORMANCE_SPAN_DAYS) return false;
  return true;
}

export function performanceRangeLabel(value: PerformanceRange) {
  if (value.preset === 'last7') return 'Last 7 Days';
  if (!value.from || !value.to) return 'Last 7 Days';
  return `${formatDisplayDate(value.from)} – ${formatDisplayDate(value.to)}`;
}

export function PerformanceRangeFilter({
  value,
  onApply,
  title,
  resetRange,
  clampOnWindowChange = true,
}: {
  value: PerformanceRange;
  onApply: (next: PerformanceRange) => void;
  title: string;
  resetRange: (window?: ProgramWindow) => PerformanceRange;
  clampOnWindowChange?: boolean;
}) {
  const windowQ = useProgramWindow();
  const bounds = filterDateBounds(windowQ.data);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    if (
      !clampOnWindowChange ||
      !windowQ.isSuccess ||
      value.preset !== 'last7' ||
      !value.from ||
      !value.to
    )
      return;
    const next = clampRange(value.from, value.to, windowQ.data);
    if (!next.hasReportableDays) return;
    if (next.from !== value.from || next.to !== value.to) {
      onApply({ ...value, from: next.from, to: next.to });
    }
  }, [clampOnWindowChange, windowQ.isSuccess, windowQ.data, value, onApply]);

  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  const applyEnabled =
    draft.preset !== 'custom' ||
    customRangeValid(draft.from, draft.to, bounds.minFrom, bounds.maxTo, bounds.programLocked);

  function customRange(current: PerformanceRange): DateRange | undefined {
    if (!current.from) return undefined;
    return {
      from: pickerDate(current.from),
      to: current.to ? pickerDate(current.to) : pickerDate(current.from),
    };
  }

  function applyCustomRange(range: DateRange | undefined) {
    if (!range?.from) {
      setDraft((current) => ({ ...current, from: '', to: '' }));
      return;
    }
    const from = ymdFromPicker(range.from);
    const to = range.to ? ymdFromPicker(range.to) : from;
    setDraft({ preset: 'custom', from, to });
  }

  function selectPreset(preset: PerformanceRangePreset) {
    if (preset === 'custom') {
      setDraft((current) => ({ ...current, preset: 'custom' }));
      return;
    }
    setDraft(resetRange(windowQ.data));
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="w-full justify-start text-left font-normal sm:w-56"
        >
          <CalendarIcon className="size-4" />
          <span className="truncate">{performanceRangeLabel(value)}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className={cn('p-0', draft.preset === 'custom' ? 'w-auto' : 'w-85')}
      >
        <div className="border-b bg-muted/40 px-4 py-2.5">
          <p className="text-center text-sm font-medium">{title}</p>
        </div>
        <div className="flex flex-col gap-3 px-4 py-3">
          <RadioGroup
            value={draft.preset}
            onValueChange={(next) => selectPreset(next as PerformanceRangePreset)}
            className="gap-2.5"
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem value="last7" id="performance-last7" />
              <Label htmlFor="performance-last7" className="font-normal">
                Last 7 Days
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="custom" id="performance-custom" />
              <Label htmlFor="performance-custom" className="font-normal">
                Custom Date Range
              </Label>
            </div>
          </RadioGroup>
          {draft.preset === 'custom' ? (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">
                {bounds.programLocked
                  ? 'Choose at least two days within the induction start and end dates.'
                  : 'Choose at least two days. Maximum span is 92 days, and the end date cannot be in the future.'}
              </p>
              <Calendar
                mode="range"
                numberOfMonths={2}
                defaultMonth={draft.from ? pickerDate(draft.from) : pickerDate(bounds.maxTo)}
                selected={customRange(draft)}
                onSelect={(range) => applyCustomRange(range)}
                disabled={{
                  after: pickerDate(bounds.maxTo),
                  before: pickerDate(bounds.minFrom),
                }}
                className="rounded-lg border"
              />
            </div>
          ) : null}
        </div>
        <div className="flex justify-end gap-2 border-t px-4 py-3">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setDraft(resetRange(windowQ.data))}
          >
            Reset
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (!applyEnabled) return;
              onApply(draft);
              setOpen(false);
            }}
            disabled={!applyEnabled}
          >
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
