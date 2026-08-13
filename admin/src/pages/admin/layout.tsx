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
import { Button } from '@/components/ui/button';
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
              'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium',
              active
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-accent',
            )}
          >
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
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/admin/login" replace />;

  async function onLogout() {
    await logout();
    navigate('/admin/login');
  }

  return (
    <div className="flex min-h-svh">
      <aside className="hidden w-64 border-r bg-card p-4 md:flex md:flex-col">
        <BrandMark subtitle={user.name} />
        <div className="mt-6 flex-1">
          <Nav />
        </div>
        <Button variant="ghost" onClick={() => void onLogout()}>
          <LogOut className="size-4" /> Logout
        </Button>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-2 border-b bg-card px-4 py-3 md:hidden">
          <BrandMark />
          <Button
            variant="ghost"
            size="icon"
            className="size-11 shrink-0"
            aria-label="Open menu"
            onClick={() => setOpen(true)}
          >
            <Menu className="size-5" />
          </Button>
        </header>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="left" className="pb-[env(safe-area-inset-bottom)]">
            <SheetHeader>
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <BrandMark subtitle={user.name} />
            </SheetHeader>
            <SheetBody>
              <Nav onNavigate={() => setOpen(false)} />
            </SheetBody>
            <div className="border-t p-4">
              <Button
                variant="ghost"
                className="w-full justify-start"
                onClick={() => {
                  setOpen(false);
                  void onLogout();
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
    </div>
  );
}
