import { useEffect, useState } from 'react';
import { type DateRange } from 'react-day-picker';
import { CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { PerformanceRange, PerformanceRangePreset } from '@/lib/performance-range-types';
import {
  customRangeValid,
  performanceRangeLabel,
  pickerDate,
  ymdFromPicker,
} from '@/lib/performance-range-utils';
import {
  clampRange,
  filterDateBounds,
  useProgramWindow,
  type ProgramWindow,
} from '@/lib/program-window';
import { cn } from '@/lib/utils';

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
      onApply({ preset: 'last7', from: next.from, to: next.to });
    }
  }, [
    clampOnWindowChange,
    windowQ.isSuccess,
    windowQ.data,
    value.preset,
    value.from,
    value.to,
    onApply,
  ]);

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
