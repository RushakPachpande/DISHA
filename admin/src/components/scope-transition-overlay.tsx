import { Spinner } from '@/components/ui/spinner';
import { useProgramFilter } from '@/hooks/use-program-filter';

export function ScopeTransitionOverlay() {
  const { filterTransitioning } = useProgramFilter();
  if (!filterTransitioning) return null;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-background/60 backdrop-blur-[2px]"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="fade-slide-in flex flex-col items-center gap-3 rounded-xl border bg-card px-6 py-5 shadow-elevated">
        <Spinner className="size-6" />
        <p className="text-sm font-medium text-foreground">Switching program…</p>
      </div>
    </div>
  );
}
