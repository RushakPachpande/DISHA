import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { Home, Trophy, UserRound, ClipboardList, LogOut, PenLine } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { BrandMark } from '@/components/brand';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';

const tabs = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/quiz', label: 'BrainPulses', icon: ClipboardList },
  { to: '/reflection', label: 'Reflection', icon: PenLine },
  { to: '/leaderboard', label: 'Ranks', icon: Trophy },
  { to: '/profile', label: 'Profile', icon: UserRound },
];

function TabLinks({ className }: { className?: string }) {
  return (
    <nav className={className}>
      {tabs.map((t) => {
        const Icon = t.icon;
        return (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              cn(
                'relative flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150',
                isActive ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent',
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon className="size-4" />
                {t.label}
                {isActive ? (
                  <span className="absolute inset-x-3 -bottom-0.5 h-0.5 rounded-full bg-brand-green md:hidden" />
                ) : null}
              </>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
}

export function StudentShell() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [logoutOpen, setLogoutOpen] = useState(false);

  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-20 border-b-[3px] border-b-brand-green bg-card/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl items-center gap-3 px-4 py-3 md:px-6">
          <BrandMark className="min-w-0 flex-1 text-left md:flex-none" />
          <TabLinks className="hidden flex-1 items-center justify-center gap-1 md:flex" />
          <div className="ml-auto flex shrink-0 items-center">
            <ThemeToggle />
            <Button
              variant="ghost"
              size="icon"
              className="size-11 shrink-0"
              aria-label="Logout"
              onClick={() => setLogoutOpen(true)}
            >
              <LogOut className="size-5" />
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-6 md:pb-8">
        <Outlet />
      </main>
      <nav className="fixed inset-x-0 bottom-0 flex border-t bg-card pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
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
