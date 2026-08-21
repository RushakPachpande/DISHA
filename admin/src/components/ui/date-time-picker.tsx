import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { CalendarIcon, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type PickerProps = {
  value?: Date | null;
  onChange: (value: Date | undefined) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  formatStr?: string;
  'aria-invalid'?: boolean;
};

function pad(n: number) {
  return String(n).padStart(2, '0');
}

export function DatePicker({
  value,
  onChange,
  placeholder = 'Pick a date',
  className,
  disabled,
  formatStr = 'd MMM yyyy',
  'aria-invalid': ariaInvalid,
}: PickerProps) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          aria-invalid={ariaInvalid}
          className={cn(
            'w-full min-w-0 justify-start overflow-hidden text-left font-normal',
            !value && 'text-muted-foreground',
            className,
          )}
        >
          <CalendarIcon className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{value ? format(value, formatStr) : placeholder}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="z-60 w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={value ?? undefined}
          onSelect={(day) => {
            if (!day) return;
            onChange(day);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export function TimePicker({
  value,
  onChange,
  placeholder = 'Pick a time',
  className,
  disabled,
  'aria-invalid': ariaInvalid,
}: PickerProps) {
  const [open, setOpen] = useState(false);
  const hours = value ? value.getHours() : 10;
  const minutes = value ? value.getMinutes() : 0;

  const hourOptions = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);
  const minuteOptions = useMemo(() => [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55], []);

  function setTimePart(nextHours: number, nextMinutes: number) {
    const base = value ? new Date(value) : new Date();
    base.setHours(nextHours, nextMinutes, 0, 0);
    onChange(base);
  }

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          aria-invalid={ariaInvalid}
          className={cn(
            'w-full justify-start text-left font-normal',
            !value && 'text-muted-foreground',
            className,
          )}
        >
          <Clock className="size-4" />
          {value ? format(value, 'p') : <span>{placeholder}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="z-60 w-auto p-3"
        align="start"
        onPointerDownOutside={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('[role="listbox"]')) e.preventDefault();
        }}
        onFocusOutside={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('[role="listbox"]')) e.preventDefault();
        }}
      >
        <div className="flex items-end gap-3">
          <div className="flex flex-col gap-1">
            <Label className="text-xs">Hour</Label>
            <Select value={String(hours)} onValueChange={(v) => setTimePart(Number(v), minutes)}>
              <SelectTrigger className="h-8 w-18">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="z-70">
                <SelectGroup>
                  {hourOptions.map((h) => (
                    <SelectItem key={h} value={String(h)}>
                      {pad(h)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs">Minute</Label>
            <Select
              value={String(minutes - (minutes % 5))}
              onValueChange={(v) => setTimePart(hours, Number(v))}
            >
              <SelectTrigger className="h-8 w-18">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="z-70">
                <SelectGroup>
                  {minuteOptions.map((m) => (
                    <SelectItem key={m} value={String(m)}>
                      {pad(m)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <Button type="button" size="sm" onClick={() => setOpen(false)}>
            Done
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
