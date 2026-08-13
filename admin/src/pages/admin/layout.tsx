import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import {
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  Settings,
  Trophy,
  Users,
  BookOpenCheck,
  Video,
  Layers,
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { BrandLoading, BrandMark } from '@/components/brand';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';

const links = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/students', label: 'Students', icon: Users },
  { to: '/admin/groups', label: 'Groups', icon: Layers },
  { to: '/admin/specializations', label: 'Specializations', icon: BookOpenCheck },
  { to: '/admin/attendance', label: 'Attendance', icon: QrCode },
  { to: '/admin/quizzes', label: 'Quizzes', icon: ClipboardList },
  { to: '/admin/chairman', label: 'Chairman', icon: Video },
  { to: '/admin/leaderboards', label: 'Leaderboards', icon: Trophy },
  { to: '/admin/reattempt', label: 'Re-attempt', icon: BookOpenCheck },
  { to: '/admin/reports', label: 'Reports', icon: ClipboardList },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
];

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  const loc = useLocation();
  return (
    <nav className="flex flex-col gap-1">
      {links.map((l) => {
        const Icon = l.icon;
        const active = l.end ? loc.pathname === l.to : loc.pathname.startsWith(l.to);
        return (
          <Link
            key={l.to}
            to={l.to}
            onClick={onNavigate}
            className={cn(
              'relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150',
              active
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-accent',
            )}
          >
            {active ? (
              <span className="absolute inset-y-1.5 left-0 w-1 rounded-full bg-brand-green" />
            ) : null}
            <Icon className="size-4" />
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function AdminLayout() {
  const { user, ready, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/admin/login" replace />;

  async function onLogout() {
    await logout();
    navigate('/admin/login');
  }

  return (
    <div className="flex min-h-svh md:border-t-[3px] md:border-t-brand-green">
      <aside className="hidden w-72 border-r bg-card p-4 md:flex md:flex-col">
        <BrandMark subtitle={user.name} />
        <Separator className="my-4" />
        <div className="flex-1">
          <Nav />
        </div>
        <Separator className="my-3" />
        <div className="flex flex-col gap-1">
          <ThemeToggle showLabel className="h-10 w-full justify-start gap-3 px-3" />
          <Button variant="ghost" className="h-10 w-full justify-start gap-3 px-3" onClick={() => setLogoutOpen(true)}>
            <LogOut className="size-4" /> Logout
          </Button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-2 border-b-[3px] border-b-brand-green bg-card px-4 py-3 md:hidden">
          <BrandMark />
          <div className="flex shrink-0 items-center">
            <ThemeToggle />
            <Button
              variant="ghost"
              size="icon"
              className="size-11 shrink-0"
              aria-label="Open menu"
              onClick={() => setOpen(true)}
            >
              <Menu className="size-5" />
            </Button>
          </div>
        </header>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="left" className="pb-[env(safe-area-inset-bottom)]">
            <SheetHeader>
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <BrandMark subtitle={user.name} />
            </SheetHeader>
            <Separator />
            <SheetBody>
              <Nav onNavigate={() => setOpen(false)} />
            </SheetBody>
            <div className="flex flex-col gap-1 border-t p-4">
              <ThemeToggle showLabel className="h-10 w-full justify-start gap-3 px-3" />
              <Button
                variant="ghost"
                className="h-10 w-full justify-start gap-3 px-3"
                onClick={() => {
                  setOpen(false);
                  setLogoutOpen(true);
                }}
              >
                <LogOut className="size-4" /> Logout
              </Button>
            </div>
          </SheetContent>
        </Sheet>
        <main className="flex-1 overflow-auto p-4 md:p-6">
          <Outlet />
        </main>
      </div>
      <ConfirmDialog
        open={logoutOpen}
        onOpenChange={setLogoutOpen}
        title="Sign out?"
        description="You will need to sign in again to continue."
        confirmLabel="Sign out"
        variant="warning"
        onConfirm={() => void onLogout()}
      />
    </div>
  );
}
