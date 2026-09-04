import { Spinner } from '@/components/ui/spinner';
import { useGlobalLoading } from '@/lib/global-loading';

const MESSAGE = 'Please wait while we process your request...';

export function GlobalLoadingOverlay() {
  const isLoading = useGlobalLoading();
  if (!isLoading) return null;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-100 flex items-center justify-center bg-background/60 backdrop-blur-[2px]"
      aria-busy="true"
      aria-live="polite"
      role="alertdialog"
      aria-label={MESSAGE}
    >
      <div className="fade-slide-in flex max-w-sm flex-col items-center gap-3 rounded-xl border bg-card px-6 py-5 shadow-elevated">
        <Spinner className="size-6" />
        <p className="text-center text-sm font-medium text-foreground">{MESSAGE}</p>
      </div>
    </div>
  );
}
