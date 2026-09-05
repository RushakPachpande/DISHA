import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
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
type Size = 'admin' | 'hall';
type Tone = 'top' | 'bottom';

function rankChipClass(rank: number) {
  if (rank === 1) return 'bg-medal-gold text-medal-gold-foreground';
  if (rank === 2) return 'bg-medal-silver text-medal-silver-foreground';
  if (rank === 3) return 'bg-medal-bronze text-medal-bronze-foreground';
  return 'bg-muted text-muted-foreground';
}

function RankBadge({ rank, size }: { rank: number; size: Size }) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full font-bold',
        rankChipClass(rank),
        size === 'hall' ? 'size-11 text-lg' : 'size-7 text-xs',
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
  size,
  emptyLabel,
}: {
  title: string;
  rows: HighlightRow[];
  kind: Kind;
  tone: Tone;
  size: Size;
  emptyLabel: string;
}) {
  const colors = toneClasses(tone);
  const hall = size === 'hall';
  const showGroup = kind === 'individual';

  return (
    <Card className={cn('min-w-0', colors.card)}>
      <CardHeader className={hall ? 'p-5 pb-2' : undefined}>
        <CardTitle
          className={cn(colors.title, hall ? 'font-display text-2xl md:text-3xl' : undefined)}
        >
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className={hall ? 'p-5 pt-2' : undefined}>
        {rows.length === 0 ? (
          <p className={cn('text-sm', colors.empty, hall && 'text-base md:text-lg')}>
            {emptyLabel}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-black/10 bg-white/70 p-3 dark:border-white/10 dark:bg-black/20">
            <Table className={hall ? 'text-lg md:text-xl' : undefined}>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className={hall ? 'h-12 px-4' : undefined}>Rank</TableHead>
                  <TableHead align="start" wrap className={hall ? 'h-12 px-4' : undefined}>
                    {kind === 'individual' ? 'Student' : 'Group'}
                  </TableHead>
                  {showGroup ? (
                    <TableHead align="start" wrap className={hall ? 'h-12 px-4' : undefined}>
                      Group
                    </TableHead>
                  ) : null}
                  <TableHead align="end" className={hall ? 'h-12 px-4' : undefined}>
                    Total
                  </TableHead>
                  <TableHead align="end" className={hall ? 'h-12 px-4' : undefined}>
                    Score
                  </TableHead>
                  <TableHead align="end" className={hall ? 'h-12 px-4' : undefined}>
                    Percentage
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id} className="hover:bg-black/5 dark:hover:bg-white/5">
                    <TableCell className={hall ? 'p-4' : undefined}>
                      <RankBadge rank={row.rank} size={size} />
                    </TableCell>
                    <TableCell
                      align="start"
                      wrap
                      className={cn('font-medium', hall && 'p-4 text-xl md:text-2xl')}
                    >
                      {row.name}
                    </TableCell>
                    {showGroup ? (
                      <TableCell
                        align="start"
                        wrap
                        className={cn('text-muted-foreground', hall && 'p-4 text-lg md:text-xl')}
                      >
                        {row.groupName ?? '—'}
                      </TableCell>
                    ) : null}
                    <TableCell
                      align="end"
                      className={cn('tabular-nums', hall && 'p-4 text-xl md:text-2xl')}
                    >
                      {row.total ?? '—'}
                    </TableCell>
                    <TableCell
                      align="end"
                      className={cn(
                        'font-semibold tabular-nums',
                        hall && 'p-4 text-xl md:text-2xl',
                      )}
                    >
                      {row.score}
                    </TableCell>
                    <TableCell
                      align="end"
                      className={cn('font-medium tabular-nums', hall && 'p-4 text-xl md:text-2xl')}
                    >
                      {row.percentage == null ? '—' : `${row.percentage}%`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SlideButton({
  direction,
  disabled,
  onClick,
  label,
}: {
  direction: 'prev' | 'next';
  disabled: boolean;
  onClick: () => void;
  label: string;
}) {
  const Icon = direction === 'next' ? ChevronRight : ChevronLeft;
  return (
    <Button
      type="button"
      variant="outline"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      className="size-14 shrink-0 rounded-full md:size-16"
    >
      <Icon className="size-8" />
    </Button>
  );
}

export function RankHighlights({
  kind,
  top,
  bottom,
  size,
  emptyLabel,
}: {
  kind: Kind;
  top: HighlightRow[];
  bottom: HighlightRow[];
  size: Size;
  emptyLabel: string;
}) {
  const hall = size === 'hall';
  const [slide, setSlide] = useState<'top' | 'bottom'>('top');
  const bottomEmpty = top.length === 0 ? emptyLabel : 'Not enough attempts to fill Bottom 5.';

  useEffect(() => {
    if (!hall) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'ArrowRight') setSlide('bottom');
      if (event.key === 'ArrowLeft') setSlide('top');
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hall]);

  if (!hall) {
    return (
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <HighlightTable
          title="Top 5"
          rows={top}
          kind={kind}
          tone="top"
          size={size}
          emptyLabel={emptyLabel}
        />
        <HighlightTable
          title="Bottom 5"
          rows={bottom}
          kind={kind}
          tone="bottom"
          size={size}
          emptyLabel={bottomEmpty}
        />
      </div>
    );
  }

  const showingTop = slide === 'top';

  return (
    <div className="flex items-center gap-3 md:gap-5">
      <SlideButton
        direction="prev"
        disabled={showingTop}
        onClick={() => setSlide('top')}
        label="Show Top 5"
      />
      <div className="min-w-0 flex-1">
        {showingTop ? (
          <HighlightTable
            title="Top 5"
            rows={top}
            kind={kind}
            tone="top"
            size={size}
            emptyLabel={emptyLabel}
          />
        ) : (
          <HighlightTable
            title="Bottom 5"
            rows={bottom}
            kind={kind}
            tone="bottom"
            size={size}
            emptyLabel={bottomEmpty}
          />
        )}
      </div>
      <SlideButton
        direction="next"
        disabled={!showingTop}
        onClick={() => setSlide('bottom')}
        label="Show Bottom 5"
      />
    </div>
  );
}
