import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { Home, Trophy, UserRound, ClipboardList, LogOut } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { BrandMark } from '@/components/brand';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';

const tabs = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/quiz', label: 'Quiz', icon: ClipboardList },
  { to: '/leaderboard', label: 'Ranks', icon: Trophy },
  { to: '/profile', label: 'Profile', icon: UserRound },
];

export function StudentShell() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [logoutOpen, setLogoutOpen] = useState(false);

  return (
    <div className="mx-auto flex min-h-svh max-w-lg flex-col">
      <header className="relative border-b-[3px] border-b-brand-green bg-card px-4 py-3">
        <BrandMark className="pr-11 md:px-11" />
        <Button
          variant="ghost"
          size="icon"
          className="absolute top-3 right-3 size-11 shrink-0"
          aria-label="Logout"
          onClick={() => setLogoutOpen(true)}
        >
          <LogOut className="size-5" />
        </Button>
      </header>
      <main className="flex-1 overflow-y-auto p-4 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        <Outlet />
      </main>
      <nav className="fixed inset-x-0 bottom-0 mx-auto flex max-w-lg border-t bg-card pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                cn(
                  'relative flex flex-1 flex-col items-center gap-1 py-3 text-xs transition-colors duration-150',
                  isActive ? 'text-primary' : 'text-muted-foreground',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className="size-5" />
                  {t.label}
                  {isActive ? (
                    <span className="absolute inset-x-5 bottom-1 h-0.5 rounded-full bg-brand-green" />
                  ) : null}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>
      <ConfirmDialog
        open={logoutOpen}
        onOpenChange={setLogoutOpen}
        title="Sign out?"
        description="You will need to sign in again to continue."
        confirmLabel="Sign out"
        variant="warning"
        onConfirm={async () => {
          await logout();
          navigate('/login');
        }}
      />
    </div>
  );
}
