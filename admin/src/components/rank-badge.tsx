import { cn } from '@/lib/utils';

function rankChipClass(rank: number) {
  if (rank === 1) return 'bg-medal-gold text-medal-gold-foreground';
  if (rank === 2) return 'bg-medal-silver text-medal-silver-foreground';
  if (rank === 3) return 'bg-medal-bronze text-medal-bronze-foreground';
  return 'bg-muted text-muted-foreground';
}

export function RankBadge({ rank }: { rank: number }) {
  return (
    <span
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-full text-xs font-bold',
        rankChipClass(rank),
      )}
    >
      {rank}
    </span>
  );
}
