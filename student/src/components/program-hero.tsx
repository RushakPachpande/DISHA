import { Trophy, Users } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export function ProgramHero({
  name,
  groupName,
  individualRank,
  groupRank,
}: {
  name: string;
  groupName?: string | null;
  individualRank?: number | null;
  groupRank?: number | null;
}) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <Card>
      <CardContent className="flex flex-col gap-6 pt-6 md:pt-8">
        <div>
          <p className="text-sm font-semibold tracking-[0.18em] text-brand-green uppercase md:text-base">PGDM Induction</p>
          <h1 className="font-display mt-2 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl">
            {greeting}, {name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Ready for today’s challenge?</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <RankStat icon={Trophy} label="Your rank" value={individualRank ? `#${individualRank}` : '—'} />
          <RankStat icon={Users} label="Group rank" value={groupRank ? `#${groupRank}` : '—'} />
        </div>
        {groupName ? <p className="text-xs text-muted-foreground">Squad {groupName}</p> : null}
      </CardContent>
    </Card>
  );
}

function RankStat({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Trophy;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border bg-muted/40 px-3 py-3">
      <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        <Icon className="size-3.5" />
        {label}
      </p>
      <p className={cn('font-display mt-1 text-3xl font-extrabold tabular-nums text-foreground')}>{value}</p>
    </div>
  );
}
