import type { ReactNode } from 'react';
import { CircleAlert, Info, Loader2, TriangleAlert } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PasswordInput } from '@/components/password-input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

type Variant = 'default' | 'warning' | 'destructive';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: Variant;
  loading?: boolean;
  requirePassword?: boolean;
  passwordLabel?: string;
  passwordPlaceholder?: string;
  password?: string;
  onPasswordChange?: (value: string) => void;
  onConfirm: () => void | Promise<void>;
};

const tone: Record<
  Variant,
  { icon: typeof Info; wrap: string; button: 'default' | 'warning' | 'destructive' }
> = {
  default: { icon: Info, wrap: 'bg-primary/10 text-primary', button: 'default' },
  warning: {
    icon: TriangleAlert,
    wrap: 'bg-warning-muted text-warning-muted-foreground',
    button: 'warning',
  },
  destructive: {
    icon: CircleAlert,
    wrap: 'bg-destructive/10 text-destructive',
    button: 'destructive',
  },
};

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'default',
  loading = false,
  requirePassword = false,
  passwordLabel = 'Prune password',
  passwordPlaceholder = 'Enter prune password',
  password = '',
  onPasswordChange,
  onConfirm,
}: Props) {
  const t = tone[variant];
  const Icon = t.icon;
  const isDeleteConfirm = /\bdelete\b/i.test(confirmLabel);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="flex max-h-[90dvh] flex-col overflow-y-auto p-0">
        <div className={cn('flex items-start gap-3 px-6 pt-6', t.wrap)}>
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-card/80">
            <Icon className="size-5" />
          </span>
          <AlertDialogHeader className="flex-1 pb-4">
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription className="text-current/80">
              {description}
            </AlertDialogDescription>
          </AlertDialogHeader>
        </div>
        <AlertDialogFooter
          className={cn('px-6 pb-6', requirePassword && 'flex-col items-stretch sm:flex-col')}
        >
          {requirePassword ? (
            <form
              className="flex w-full flex-col gap-2"
              autoComplete="off"
              onSubmit={(e) => e.preventDefault()}
            >
              <input
                type="text"
                tabIndex={-1}
                aria-hidden="true"
                autoComplete="off"
                name="prevent-username-autofill"
                defaultValue=""
                className="pointer-events-none absolute h-0 w-0 opacity-0"
              />
              <Label htmlFor="induction-confirm-reauth">{passwordLabel}</Label>
              <PasswordInput
                id="induction-confirm-reauth"
                name="admin-confirm-reauth"
                value={password}
                onChange={(e) => onPasswordChange?.(e.target.value)}
                disableAutofill
                placeholder={passwordPlaceholder}
                disabled={loading}
              />
            </form>
          ) : null}
          <div
            className={cn(
              'flex gap-2',
              isDeleteConfirm ? 'w-full flex-row-reverse justify-between' : 'justify-end',
            )}
          >
            <AlertDialogCancel disabled={loading}>{cancelLabel}</AlertDialogCancel>
            <AlertDialogAction
              variant={t.button}
              disabled={loading || (requirePassword && !password.trim())}
              onClick={(e) => {
                e.preventDefault();
                void Promise.resolve(onConfirm());
              }}
            >
              {loading ? <Loader2 className="size-4 animate-spin" /> : null}
              {confirmLabel}
            </AlertDialogAction>
          </div>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
