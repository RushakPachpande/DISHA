import { Trophy, Users } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { BentoCell, BentoGrid } from '@/components/bento-grid';
import { cn } from '@/lib/utils';

export function inductionProgramLabel(courseName?: string | null) {
  const name = courseName?.trim();
  return name ? `${name} Induction` : 'DISHA Induction';
}

export function ProgramHero({
  name,
  programLabel = 'DISHA Induction',
  groupName,
  individualRank,
  groupRank,
  showRanks = true,
  showGroupRank = true,
}: {
  name: string;
  programLabel?: string;
  groupName?: string | null;
  individualRank?: number | null;
  groupRank?: number | null;
  showRanks?: boolean;
  showGroupRank?: boolean;
}) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <Card className="program-hero relative overflow-hidden border-primary/20 shadow-card">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-1 h-1 bg-linear-to-r from-brand-green via-primary to-brand-green/70"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -top-24 -right-16 size-56 rounded-full bg-primary/10 blur-3xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-28 -left-20 size-64 rounded-full bg-brand-green/10 blur-3xl"
        aria-hidden
      />

      <CardContent className="relative z-1 flex flex-col gap-6 pt-6 md:pt-8">
        <div>
          <p className="font-display text-sm font-extrabold tracking-[0.14em] text-brand-green uppercase md:text-base">
            {programLabel}
          </p>
          <h1 className="font-display mt-2 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl">
            {greeting}, {name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Ready for today’s challenge?</p>
        </div>
        {showRanks ? (
          <BentoGrid
            className={cn(
              'gap-2 sm:gap-4',
              showGroupRank ? 'grid-cols-2' : 'grid-cols-1',
            )}
          >
            <BentoCell>
              <RankStat
                icon={Trophy}
                label="Your rank"
                value={individualRank ? `#${individualRank}` : '—'}
              />
            </BentoCell>
            {showGroupRank ? (
              <BentoCell>
                <RankStat
                  icon={Users}
                  label="Group rank"
                  value={groupRank ? `#${groupRank}` : '—'}
                />
              </BentoCell>
            ) : null}
          </BentoGrid>
        ) : null}
        {groupName ? (
          <p className="text-sm font-medium text-muted-foreground">
            Squad <span className="text-foreground">{groupName}</span>
          </p>
        ) : null}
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
    <div className="rounded-xl border border-border/70 bg-background/70 px-2.5 py-3 shadow-sm backdrop-blur-sm sm:px-3">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
        <Icon className="size-3.5 shrink-0 text-primary" />
        <span className="truncate">{label}</span>
      </p>
      <p className={cn('font-display mt-1 text-2xl font-extrabold tabular-nums text-foreground sm:text-3xl')}>
        {value}
      </p>
    </div>
  );
}
