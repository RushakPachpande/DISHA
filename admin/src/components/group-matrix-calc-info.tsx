import { useState } from 'react';
import { Info } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

export type MetricCell = {
  kind: 'na' | 'pending' | 'value';
  value: number | null;
};

export type ScoreStatus = 'good' | 'caution' | 'lagging' | 'pending';

const SCENARIOS = [
  {
    title: 'Quiz, attendance, and reflection',
    weights: ['Quiz 40%', 'Attendance 30%', 'Reflection 30%'],
  },
  {
    title: 'Quiz, attendance, activity, and reflection',
    weights: ['Quiz 40%', 'Attendance 20%', 'Activity 20%', 'Reflection 20%'],
  },
  {
    title: 'No quiz — attendance, activity, and reflection',
    weights: ['Attendance 40%', 'Activity 30%', 'Reflection 30%'],
  },
  {
    title: 'No quiz and no activity',
    weights: ['Attendance 50%', 'Reflection 50%'],
  },
] as const;

export function formatMetric(cell: MetricCell) {
  if (cell.kind === 'na') return 'N/A';
  if (cell.kind === 'pending') return 'Pending';
  if (cell.value == null) return '—';
  return `${Math.round(cell.value)}%`;
}

export function StatusBadge({ status }: { status: ScoreStatus }) {
  if (status === 'good') return <Badge variant="success">Good</Badge>;
  if (status === 'caution') return <Badge variant="warning">Caution</Badge>;
  if (status === 'lagging') {
    return (
      <Badge
        className="border-destructive/40 bg-destructive/15 text-destructive capitalize"
        variant="outline"
      >
        Lagging
      </Badge>
    );
  }
  return <Badge variant="outline">Pending</Badge>;
}

export function GroupMatrixCalcInfo() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button type="button" variant="outline" className="shrink-0" onClick={() => setOpen(true)}>
        <Info data-icon="inline-start" />
        Calculation logic
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-[min(100%,28rem)] sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Calculation logic</SheetTitle>
            <SheetDescription>How the daily group total is weighted.</SheetDescription>
          </SheetHeader>
          <SheetBody className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              {SCENARIOS.map((scenario) => (
                <div
                  key={scenario.title}
                  className="flex flex-col gap-2 rounded-lg border bg-muted/30 px-3 py-2.5"
                >
                  <p className="text-sm font-medium text-foreground">{scenario.title}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {scenario.weights.map((weight) => (
                      <Badge key={weight} className="normal-case" variant="outline">
                        {weight}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-2 text-sm text-muted-foreground">
              <p>
                Components not conducted that day are{' '}
                <span className="font-medium text-foreground">N/A</span> and are left out of the
                total.
              </p>
              <p>
                Missing activity or reflection points are{' '}
                <span className="font-medium text-foreground">Pending</span> and are never treated
                as 0%.
              </p>
              <p>
                Reflection scores use admin-assigned points out of each reflection&apos;s max
                points.
              </p>
              <p>
                Status is <span className="font-medium text-foreground">Good</span> at 70%+,{' '}
                <span className="font-medium text-foreground">Caution</span> from 50–69.9%, and{' '}
                <span className="font-medium text-foreground">Lagging</span> below 50%.
              </p>
            </div>
          </SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}
