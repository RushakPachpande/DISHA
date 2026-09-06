import { Spinner } from '@/components/ui/spinner';
import { useProgramScope } from '@/hooks/use-program-scope';

export function ScopeTransitionOverlay() {
  const { scopeTransitioning } = useProgramScope();
  if (!scopeTransitioning) return null;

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
