import { Calendar, Trophy, Users } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { BentoCell, BentoGrid } from '@/components/bento-grid';
import { cn } from '@/lib/utils';
import { formatDisplayDate } from '@/lib/format-datetime';

export function ProgramHero({
  name,
  programLabel = 'DISHA Induction',
  groupName,
  individualRank,
  groupRank,
  showRanks = true,
  showGroupRank = true,
  inductionStart,
  inductionEnd,
}: {
  name: string;
  programLabel?: string;
  groupName?: string | null;
  individualRank?: number | null;
  groupRank?: number | null;
  showRanks?: boolean;
  showGroupRank?: boolean;
  inductionStart?: string | null;
  inductionEnd?: string | null;
}) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const inductionLabel =
    inductionStart && inductionEnd
      ? `${formatDisplayDate(inductionStart)} – ${formatDisplayDate(inductionEnd)}`
      : null;

  return (
    <Card className="hero-mesh overflow-hidden border-primary/15">
      <CardContent className="relative flex flex-col gap-6 pt-6 md:pt-8">
        <div>
          <p className="font-display text-sm font-extrabold tracking-[0.12em] text-brand-green uppercase md:text-base">
            {programLabel}
          </p>
          <h1 className="font-display mt-2 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl">
            {greeting}, {name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Ready for today’s challenge?</p>
          {inductionLabel ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Calendar className="size-3.5 shrink-0 text-primary" />
              Induction: {inductionLabel}
            </p>
          ) : null}
        </div>
        {showRanks ? (
          <BentoGrid className="sm:grid-cols-2">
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
        {groupName ? <p className="text-muted-foreground">Squad {groupName}</p> : null}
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
    <div className="lift-card hover-glow rounded-xl border bg-card/80 px-3 py-3 backdrop-blur-sm">
      <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        <Icon className="size-3.5" />
        {label}
      </p>
      <p className={cn('font-display mt-1 text-3xl font-extrabold tabular-nums text-foreground')}>
        {value}
      </p>
    </div>
  );
}
