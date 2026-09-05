import { Check, Circle } from 'lucide-react';
import { cn } from '@/lib/utils';

type Props = {
  password: string;
  confirmPassword?: string;
};

export function PasswordRequirements({ password, confirmPassword }: Props) {
  const longEnough = password.length >= 8;
  const match =
    confirmPassword === undefined ? true : password.length > 0 && password === confirmPassword;

  return (
    <ul className="flex flex-col gap-1 text-xs">
      <li
        className={cn(
          'flex items-center gap-1.5',
          longEnough ? 'text-brand-green' : 'text-muted-foreground',
        )}
      >
        {longEnough ? <Check className="size-3.5" /> : <Circle className="size-3.5" />}
        At least 8 characters
      </li>
      {confirmPassword !== undefined ? (
        <li
          className={cn(
            'flex items-center gap-1.5',
            match ? 'text-brand-green' : 'text-muted-foreground',
          )}
        >
          {match ? <Check className="size-3.5" /> : <Circle className="size-3.5" />}
          Passwords match
        </li>
      ) : null}
    </ul>
  );
}
