import { useEffect, useState } from 'react';
import { type DateRange } from 'react-day-picker';
import { CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { formatDisplayDate, shiftYmd, todayYmd } from '@/lib/format-datetime';
import { clampRange, clampYmd, filterDateBounds, useProgramWindow } from '@/lib/program-window';
import { cn } from '@/lib/utils';

const MAX_SPAN_DAYS = 92;

export type TimelinePreset = 'today' | 'yesterday' | 'custom';

export type TimelineValue = {
  preset: TimelinePreset;
  from: string;
  to: string;
};

const OPTIONS: { value: TimelinePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'custom', label: 'Custom' },
];

export function todayRange(today = todayYmd()): TimelineValue {
  return { preset: 'today', from: today, to: today };
}

function rangeForPreset(
  preset: Exclude<TimelinePreset, 'custom'>,
  today = todayYmd(),
  minFrom?: string,
  maxTo?: string,
): TimelineValue {
  let ymd = preset === 'yesterday' ? shiftYmd(today, -1) : today;
  // Only clamp when the program window already has reportable days (minFrom <= maxTo).
  if (minFrom && maxTo && minFrom <= maxTo) ymd = clampYmd(ymd, minFrom, maxTo);
  return { preset, from: ymd, to: ymd };
}

function ymdFromPicker(day: Date) {
  const y = day.getFullYear();
  const m = String(day.getMonth() + 1).padStart(2, '0');
  const d = String(day.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function pickerDate(ymd: string) {
  return new Date(`${ymd}T12:00:00`);
}

function daysInclusive(from: string, to: string) {
  const start = new Date(`${from}T00:00:00.000Z`).getTime();
  const end = new Date(`${to}T00:00:00.000Z`).getTime();
  return Math.round((end - start) / 86_400_000) + 1;
}

export function timelineLabel(value: TimelineValue, displayDates = false) {
  if (!displayDates) {
    if (value.preset === 'today') return 'Today';
    if (value.preset === 'yesterday') return 'Yesterday';
  }
  if (value.from === value.to) return formatDisplayDate(value.from);
  return `${formatDisplayDate(value.from)} – ${formatDisplayDate(value.to)}`;
}

function customValid(
  from: string,
  to: string,
  minFrom: string,
  maxTo: string,
  programLocked: boolean,
) {
  if (!from || !to) return false;
  if (from > to) return false;
  if (to > maxTo) return false;
  if (from < minFrom) return false;
  if (!programLocked && daysInclusive(from, to) > MAX_SPAN_DAYS) return false;
  return true;
}

export function FilterTimeline({
  value,
  onApply,
  className,
  displayDates = false,
}: {
  value: TimelineValue;
  onApply: (next: TimelineValue) => void;
  className?: string;
  displayDates?: boolean;
}) {
  const windowQ = useProgramWindow();
  const bounds = filterDateBounds(windowQ.data);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    if (!windowQ.isSuccess) return;
    const next = clampRange(value.from, value.to, windowQ.data);
    // Skip when induction has not started — clamping would push dates into the future.
    if (!next.hasReportableDays) return;
    if (next.from !== value.from || next.to !== value.to) {
      onApply({ ...value, from: next.from, to: next.to });
    }
  }, [windowQ.isSuccess, windowQ.data, value, onApply]);

  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  const applyEnabled =
    draft.preset !== 'custom' ||
    customValid(draft.from, draft.to, bounds.minFrom, bounds.maxTo, bounds.programLocked);

  function customRange(current: TimelineValue): DateRange | undefined {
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

  function selectPreset(preset: TimelinePreset) {
    if (preset === 'custom') {
      setDraft((current) => ({ ...current, preset: 'custom' }));
      return;
    }
    setDraft(rangeForPreset(preset, todayYmd(), bounds.minFrom, bounds.maxTo));
  }

  function apply() {
    if (!applyEnabled) return;
    onApply(draft);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn('w-full justify-start text-left font-normal sm:w-56', className)}
        >
          <CalendarIcon className="size-4" />
          <span className="truncate">{timelineLabel(value, displayDates)}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className={cn('p-0', draft.preset === 'custom' ? 'w-auto' : 'w-85')}
      >
        <div className="border-b bg-muted/40 px-4 py-2.5">
          <p className="text-center text-sm font-medium">Filter Timeline</p>
        </div>
        <div className="flex flex-col gap-3 px-4 py-3">
          <RadioGroup
            value={draft.preset}
            onValueChange={(next) => selectPreset(next as TimelinePreset)}
            className="gap-2.5"
          >
            {OPTIONS.map((option) => (
              <div key={option.value} className="flex items-center gap-2">
                <RadioGroupItem value={option.value} id={`timeline-${option.value}`} />
                <Label htmlFor={`timeline-${option.value}`} className="font-normal">
                  {option.label}
                </Label>
              </div>
            ))}
          </RadioGroup>
          {draft.preset === 'custom' ? (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">
                {bounds.programLocked
                  ? 'Custom range is limited to the induction start and end dates.'
                  : 'Note: In custom timeline, you can access data for last 3 months'}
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
            onClick={() =>
              setDraft(rangeForPreset('today', todayYmd(), bounds.minFrom, bounds.maxTo))
            }
          >
            Reset
          </Button>
          <Button type="button" onClick={apply} disabled={!applyEnabled}>
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
