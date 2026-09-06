import { useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api';

export function FormatExportMenu({
  ariaLabel,
  disabled,
  disabledHint,
  onExport,
  trigger,
}: {
  ariaLabel: string;
  disabled?: boolean;
  disabledHint?: string;
  onExport: (format: 'xlsx' | 'csv') => Promise<void>;
  trigger?: ReactNode;
}) {
  const [exporting, setExporting] = useState(false);

  async function download(format: 'xlsx' | 'csv') {
    setExporting(true);
    try {
      await onExport(format);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export');
    } finally {
      setExporting(false);
    }
  }

  const button = trigger ?? (
    <Button size="icon" variant="outline" disabled={disabled || exporting} aria-label={ariaLabel}>
      {exporting ? <Spinner /> : <Download />}
    </Button>
  );

  if (disabled) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">{button}</span>
        </TooltipTrigger>
        {disabledHint ? <TooltipContent>{disabledHint}</TooltipContent> : null}
      </Tooltip>
    );
  }

  return (
    <Popover>
      <PopoverTrigger asChild>{button}</PopoverTrigger>
      <PopoverContent className="w-40 p-1" align="end">
        <Button
          variant="ghost"
          className="w-full justify-start"
          onClick={() => void download('xlsx')}
        >
          Excel
        </Button>
        <Button
          variant="ghost"
          className="w-full justify-start"
          onClick={() => void download('csv')}
        >
          CSV
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export function FormatExportButtons({
  onExport,
  disabled,
}: {
  onExport: (format: 'xlsx' | 'csv') => Promise<void>;
  disabled?: boolean;
}) {
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);

  async function download(format: 'xlsx' | 'csv') {
    setExporting(format);
    try {
      await onExport(format);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export');
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        disabled={disabled || exporting !== null}
        onClick={() => void download('xlsx')}
      >
        {exporting === 'xlsx' ? <Spinner data-icon="inline-start" /> : null}
        Excel
      </Button>
      <Button
        variant="outline"
        disabled={disabled || exporting !== null}
        onClick={() => void download('csv')}
      >
        {exporting === 'csv' ? <Spinner data-icon="inline-start" /> : null}
        CSV
      </Button>
    </div>
  );
}
