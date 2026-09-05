import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { HighlightRow } from '@/lib/leaderboard-highlights';
import { cn } from '@/lib/utils';

type Kind = 'individual' | 'group';
type Tone = 'top' | 'bottom';

function rankChipClass(rank: number) {
  if (rank === 1) return 'bg-medal-gold text-medal-gold-foreground';
  if (rank === 2) return 'bg-medal-silver text-medal-silver-foreground';
  if (rank === 3) return 'bg-medal-bronze text-medal-bronze-foreground';
  return 'bg-muted text-muted-foreground';
}

function RankBadge({ rank }: { rank: number }) {
  return (
    <span
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
        rankChipClass(rank),
      )}
    >
      {rank}
    </span>
  );
}

function toneClasses(tone: Tone) {
  if (tone === 'top') {
    return {
      card: 'border-brand-green/35 bg-brand-green/10 shadow-none',
      title: 'text-deep-green',
      empty: 'text-deep-green/80',
    };
  }
  return {
    card: 'border-[#F97316]/40 bg-[#FFF4E5] shadow-none dark:border-[#F97316]/40 dark:bg-[#3B2410]',
    title: 'text-[#9A3412] dark:text-[#FED7AA]',
    empty: 'text-[#9A3412]/80 dark:text-[#FED7AA]/80',
  };
}

function HighlightTable({
  title,
  rows,
  kind,
  tone,
  emptyLabel,
  rowBadge,
}: {
  title: string;
  rows: HighlightRow[];
  kind: Kind;
  tone: Tone;
  emptyLabel: string;
  rowBadge?: (row: HighlightRow) => string | null;
}) {
  const colors = toneClasses(tone);
  const showGroup = kind === 'individual';

  return (
    <Card className={cn('min-w-0', colors.card)}>
      <CardHeader>
        <CardTitle className={colors.title}>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className={cn('text-sm', colors.empty)}>{emptyLabel}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-black/10 bg-white/70 p-3 dark:border-white/10 dark:bg-black/20">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Rank</TableHead>
                  <TableHead align="start" wrap>
                    {kind === 'individual' ? 'Student' : 'Group'}
                  </TableHead>
                  {showGroup ? (
                    <TableHead align="start" wrap>
                      Group
                    </TableHead>
                  ) : null}
                  <TableHead align="end">Total</TableHead>
                  <TableHead align="end">Score</TableHead>
                  <TableHead align="end">Percentage</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const badge = rowBadge?.(row);
                  return (
                    <TableRow key={row.id} className="hover:bg-black/5 dark:hover:bg-white/5">
                      <TableCell>
                        <RankBadge rank={row.rank} />
                      </TableCell>
                      <TableCell align="start" wrap className="font-medium">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{row.name}</span>
                          {badge ? (
                            <Badge variant="secondary" className="text-[10px]">
                              {badge}
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      {showGroup ? (
                        <TableCell align="start" wrap className="text-muted-foreground">
                          {row.groupName ?? '—'}
                        </TableCell>
                      ) : null}
                      <TableCell align="end" className="tabular-nums">
                        {row.total ?? '—'}
                      </TableCell>
                      <TableCell align="end" className="font-semibold tabular-nums">
                        {row.score}
                      </TableCell>
                      <TableCell align="end" className="font-medium tabular-nums">
                        {row.percentage == null ? '—' : `${row.percentage}%`}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function RankHighlights({
  kind,
  top,
  bottom,
  emptyLabel,
  rowBadge,
}: {
  kind: Kind;
  top: HighlightRow[];
  bottom: HighlightRow[];
  emptyLabel: string;
  rowBadge?: (row: HighlightRow) => string | null;
}) {
  const bottomEmpty = top.length === 0 ? emptyLabel : 'Not enough attempts to fill Bottom 5.';

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      <HighlightTable
        title="Top 5"
        rows={top}
        kind={kind}
        tone="top"
        emptyLabel={emptyLabel}
        rowBadge={rowBadge}
      />
      <HighlightTable
        title="Bottom 5"
        rows={bottom}
        kind={kind}
        tone="bottom"
        emptyLabel={bottomEmpty}
        rowBadge={rowBadge}
      />
    </div>
  );
}
