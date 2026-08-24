import { useEffect, useState } from 'react';
import { type DateRange } from 'react-day-picker';
import { useQuery } from '@tanstack/react-query';
import { CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDisplayDate, shiftYmd, todayYmd } from '@/lib/format-datetime';
import { clampRange, filterDateBounds, useProgramWindow, type ProgramWindow } from '@/lib/program-window';
import { cn } from '@/lib/utils';

const MAX_SPAN_DAYS = 92;

type HeatmapPreset = 'last7' | 'custom';

type HeatmapRange = {
  preset: HeatmapPreset;
  from: string;
  to: string;
};

type HeatmapWeights = {
  quiz: number;
  attendance: number;
  activity: number;
  reflection: number;
};

type HeatmapComponents = {
  quiz: number | null;
  attendance: number | null;
  activity: number | null;
  reflection: number | null;
};

type HeatmapCell = {
  ymd: string;
  dailyScore: number | null;
  activityApplicable: boolean;
  components: HeatmapComponents;
  weights: HeatmapWeights;
};

type HeatmapDay = {
  ymd: string;
  offsetLabel: string;
  displayDate: string;
  activityApplicable: boolean;
};

type HeatmapGroup = {
  groupId: string;
  groupName: string;
  overall: number | null;
  cells: HeatmapCell[];
};

type HeatmapPayload = {
  from: string;
  to: string;
  days: HeatmapDay[];
  groups: HeatmapGroup[];
};

type Breakdown = {
  groupName: string;
  day: HeatmapDay;
  cell: HeatmapCell;
};

function last7Range(window?: ProgramWindow): HeatmapRange {
  const today = todayYmd();
  const clamped = clampRange(shiftYmd(today, -6), today, window);
  return { preset: 'last7', from: clamped.from, to: clamped.to };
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

function customValid(from: string, to: string, minFrom: string, maxTo: string, programLocked: boolean) {
  if (!from || !to) return false;
  if (from >= to) return false;
  if (to > maxTo) return false;
  if (from < minFrom) return false;
  if (!programLocked && daysInclusive(from, to) > MAX_SPAN_DAYS) return false;
  return true;
}

function rangeLabel(value: HeatmapRange) {
  if (value.preset === 'last7') return 'Last 7 Days';
  return `${formatDisplayDate(value.from)} – ${formatDisplayDate(value.to)}`;
}

function shortDayLabel(ymd: string) {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(d);
}

function formatWeight(weight: number) {
  if (Math.abs(weight - 100 / 3) < 1e-9) return '33⅓%';
  const rounded = Number(weight.toFixed(2));
  return `${rounded}%`;
}

function formatPct(value: number) {
  return `${value.toFixed(1)}%`;
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function contribution(score: number, weight: number) {
  return round1((score * weight) / 100);
}

function cellTone(score: number | null) {
  if (score == null) return 'bg-muted text-muted-foreground';
  if (score >= 70) return 'bg-brand-green/25 text-brand-green';
  if (score >= 50) return 'bg-warning-muted text-warning-muted-foreground';
  return 'bg-destructive/15 text-destructive';
}

function HeatmapRangeFilter({
  value,
  onApply,
}: {
  value: HeatmapRange;
  onApply: (next: HeatmapRange) => void;
}) {
  const windowQ = useProgramWindow();
  const bounds = filterDateBounds(windowQ.data);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    if (!windowQ.isSuccess) return;
    const next = clampRange(value.from, value.to, windowQ.data);
    if (next.from !== value.from || next.to !== value.to) {
      onApply({ ...value, from: next.from, to: next.to });
    }
  }, [windowQ.isSuccess, windowQ.data, value, onApply]);

  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  const applyEnabled = draft.preset !== 'custom' || customValid(draft.from, draft.to, bounds.minFrom, bounds.maxTo, bounds.programLocked);

  function customRange(current: HeatmapRange): DateRange | undefined {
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

  function selectPreset(preset: HeatmapPreset) {
    if (preset === 'custom') {
      setDraft((current) => ({ ...current, preset: 'custom' }));
      return;
    }
    setDraft(last7Range(windowQ.data));
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className="w-full justify-start text-left font-normal sm:w-56">
          <CalendarIcon className="size-4" />
          <span className="truncate">{rangeLabel(value)}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className={cn('p-0', draft.preset === 'custom' ? 'w-auto' : 'w-85')}>
        <div className="border-b bg-muted/40 px-4 py-2.5">
          <p className="text-center text-sm font-medium">Heatmap range</p>
        </div>
        <div className="flex flex-col gap-3 px-4 py-3">
          <RadioGroup value={draft.preset} onValueChange={(next) => selectPreset(next as HeatmapPreset)} className="gap-2.5">
            <div className="flex items-center gap-2">
              <RadioGroupItem value="last7" id="heatmap-last7" />
              <Label htmlFor="heatmap-last7" className="font-normal">
                Last 7 Days
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="custom" id="heatmap-custom" />
              <Label htmlFor="heatmap-custom" className="font-normal">
                Custom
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
          <Button type="button" variant="secondary" onClick={() => setDraft(last7Range(windowQ.data))}>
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

function BreakdownDialog({
  breakdown,
  onClose,
}: {
  breakdown: Breakdown | null;
  onClose: () => void;
}) {
  const cell = breakdown?.cell;
  const lines = cell
    ? [
        { key: 'quiz', label: 'Quiz', score: cell.components.quiz, weight: cell.weights.quiz },
        { key: 'attendance', label: 'Attendance', score: cell.components.attendance, weight: cell.weights.attendance },
        { key: 'activity', label: 'Activity', score: cell.components.activity, weight: cell.weights.activity },
        { key: 'reflection', label: 'Reflection', score: cell.components.reflection, weight: cell.weights.reflection },
      ]
    : [];

  function scoreLabel(line: (typeof lines)[number]) {
    if (line.score != null) return formatPct(line.score);
    if (line.key === 'activity' && cell?.activityApplicable) return 'Pending';
    return 'N/A';
  }

  function pointsLabel(line: (typeof lines)[number]) {
    if (line.score == null) return line.key === 'activity' && cell?.activityApplicable ? 'Pending' : 'N/A';
    return `${contribution(line.score, line.weight).toFixed(1)} pts`;
  }

  return (
    <Dialog open={breakdown != null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{breakdown ? `${breakdown.groupName} · ${shortDayLabel(breakdown.day.ymd)}` : 'Breakdown'}</DialogTitle>
          <DialogDescription>
            {breakdown ? (breakdown.day.activityApplicable ? 'Activity day' : 'Component scores for this day') : ''}
          </DialogDescription>
        </DialogHeader>
        {cell ? (
          <div className="flex flex-col gap-2 text-sm">
            {lines.map((line) => (
              <div key={line.key} className="flex items-center justify-between gap-3 rounded-md border bg-muted/30 px-3 py-2">
                <div>
                  <p className="font-medium">{line.label}</p>
                  <p className="text-xs text-muted-foreground">Weight {formatWeight(line.weight)}</p>
                </div>
                <div className="text-right">
                  <p className="font-medium">{scoreLabel(line)}</p>
                  <p className="text-xs text-muted-foreground">{pointsLabel(line)}</p>
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between px-1 pt-1 font-medium">
              <span>Daily total</span>
              <span>{cell.dailyScore == null ? 'Pending' : formatPct(cell.dailyScore)}</span>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function GroupPerformanceHeatmap() {
  const [range, setRange] = useState<HeatmapRange>(last7Range);
  const [breakdown, setBreakdown] = useState<Breakdown | null>(null);

  const q = useQuery({
    queryKey: ['dashboard-group-performance', range.from, range.to],
    queryFn: () =>
      api<HeatmapPayload>(`/api/reports/dashboard/group-performance?from=${range.from}&to=${range.to}`),
    refetchInterval: 30_000,
  });

  const data = q.data;

  return (
    <Card className="lift-card">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>Day-wise Group Performance</CardTitle>
          <p className="text-xs text-muted-foreground">Live scores for the selected range. Newest day is on the left.</p>
        </div>
        <HeatmapRangeFilter value={range} onApply={setRange} />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-brand-green/60" /> Good ≥ 70%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-warning-muted" /> Caution 50–69.9%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-destructive/40" /> Lagging &lt; 50%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-muted" /> Blank — N/A or Pending
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="flex size-4 items-center justify-center rounded-full bg-info/20 text-[10px] font-semibold text-info">
              A
            </span>
            Activity day
          </span>
        </div>

        {q.isPending && !data ? <Skeleton className="h-48" /> : null}
        {q.isError && !data ? (
          <p className="text-sm text-destructive">{q.error instanceof Error ? q.error.message : 'Could not load group performance.'}</p>
        ) : null}
        {data && data.groups.length === 0 ? <p className="text-sm text-muted-foreground">No active groups.</p> : null}

        {data && data.groups.length > 0 ? (
          <Table className="min-w-max border-separate border-spacing-0">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="sticky left-0 z-20 min-w-36 bg-card">Group</TableHead>
                {data.days.map((day) => (
                  <TableHead key={day.ymd} className="min-w-18 px-1 text-center">
                    <div className="inline-flex items-center justify-center gap-1 text-foreground">
                      <span>{shortDayLabel(day.ymd)}</span>
                      {day.activityApplicable ? (
                        <span className="flex size-4 items-center justify-center rounded-full bg-info/20 text-[10px] font-semibold text-info">
                          A
                        </span>
                      ) : null}
                    </div>
                  </TableHead>
                ))}
                <TableHead className="sticky right-0 z-20 min-w-24 bg-card text-center">Overall (Avg.)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.groups.map((group) => (
                <TableRow key={group.groupId} className="hover:bg-transparent">
                  <TableCell className="sticky left-0 z-10 bg-card font-medium">{group.groupName}</TableCell>
                  {group.cells.map((cell, index) => {
                    const day = data.days[index];
                    const clickable = Boolean(day);
                    return (
                      <TableCell key={cell.ymd} className="p-1 text-center">
                        <button
                          type="button"
                          disabled={!clickable}
                          onClick={() => {
                            if (!clickable || !day) return;
                            setBreakdown({ groupName: group.groupName, day, cell });
                          }}
                          className={cn(
                            'relative mx-auto flex h-11 w-full min-w-16 items-center justify-center rounded-md text-sm font-semibold',
                            cellTone(cell.dailyScore),
                            clickable ? 'cursor-pointer hover:ring-2 hover:ring-ring/40' : 'cursor-default',
                          )}
                        >
                          {cell.dailyScore == null ? '' : cell.dailyScore.toFixed(1)}
                          {cell.activityApplicable ? (
                            <span className="absolute top-0.5 right-0.5 flex size-3.5 items-center justify-center rounded-full bg-info/25 text-[8px] font-bold text-info">
                              A
                            </span>
                          ) : null}
                        </button>
                      </TableCell>
                    );
                  })}
                  <TableCell className={cn('sticky right-0 z-10 p-1 text-center', 'bg-card')}>
                    <div
                      className={cn(
                        'mx-auto flex h-11 w-full min-w-20 items-center justify-center rounded-md text-sm font-semibold',
                        cellTone(group.overall),
                      )}
                    >
                      {group.overall == null ? '' : group.overall.toFixed(1)}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
      </CardContent>
      <BreakdownDialog breakdown={breakdown} onClose={() => setBreakdown(null)} />
    </Card>
  );
}
