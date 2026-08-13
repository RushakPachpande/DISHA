import { NavLink, Outlet, useNavigate } from 'react-router';
import { Home, Trophy, UserRound, ClipboardList, LogOut } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { BrandMark } from '@/components/brand';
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
  return (
    <div className="mx-auto flex min-h-svh max-w-lg flex-col">
      <header className="flex items-center justify-between gap-2 border-b bg-card px-4 py-3">
        <BrandMark />
        <Button
          variant="ghost"
          size="icon"
          className="size-11 shrink-0"
          aria-label="Logout"
          onClick={async () => {
            await logout();
            navigate('/login');
          }}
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
                  'flex flex-1 flex-col items-center gap-1 py-3 text-xs',
                  isActive ? 'text-primary' : 'text-muted-foreground',
                )
              }
            >
              <Icon className="size-5" />
              {t.label}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
