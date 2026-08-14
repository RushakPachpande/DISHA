import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import {
  BookOpenCheck,
  ClipboardList,
  LayoutDashboard,
  Layers,
  LogOut,
  QrCode,
  RotateCcw,
  Settings,
  Trophy,
  Users,
  Video,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { BrandLoading, BrandMark } from '@/components/brand';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ThemeToggle } from '@/components/theme-toggle';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { useAuth } from '@/lib/auth';

const groups = [
  {
    label: 'Main',
    items: [
      { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/admin/students', label: 'Students', icon: Users },
      { to: '/admin/groups', label: 'Groups', icon: Layers },
      { to: '/admin/attendance', label: 'Attendance', icon: QrCode },
      { to: '/admin/quizzes', label: 'Quizzes', icon: ClipboardList },
      { to: '/admin/leaderboards', label: 'Leaderboards', icon: Trophy },
    ],
  },
  {
    label: 'Management',
    items: [
      { to: '/admin/specializations', label: 'Specializations', icon: BookOpenCheck },
      { to: '/admin/chairman', label: 'Chairman', icon: Video },
      { to: '/admin/reports', label: 'Reports', icon: ClipboardList },
      { to: '/admin/reattempt', label: 'Re-attempt', icon: RotateCcw },
    ],
  },
  {
    label: 'System',
    items: [
      { to: '/admin/settings', label: 'Settings', icon: Settings },
      ...(import.meta.env.DEV ? [{ to: '/admin/dev-tools', label: 'Dev Tools', icon: Wrench }] : []),
    ],
  },
];

function Nav() {
  const loc = useLocation();
  return (
    <>
      {groups.map((g) => (
        <SidebarGroup key={g.label}>
          <SidebarGroupLabel>{g.label}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {g.items.map((item) => {
                const Icon = item.icon;
                const active = item.end ? loc.pathname === item.to : loc.pathname.startsWith(item.to);
                return (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton asChild isActive={active} className="relative">
                      <Link to={item.to}>
                        {active ? <span className="absolute inset-y-1.5 left-0 w-1 rounded-full bg-brand-green" /> : null}
                        <Icon />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </>
  );
}

export function AdminLayout() {
  const { user, ready, logout } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [logoutOpen, setLogoutOpen] = useState(false);
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/admin/login" replace />;

  const crumb =
    groups.flatMap((g) => g.items).find((i) => (i.end ? loc.pathname === i.to : loc.pathname.startsWith(i.to)))?.label ??
    'Admin';

  async function onLogout() {
    await logout();
    navigate('/admin/login');
  }

  return (
    <SidebarProvider>
      <Sidebar className="border-r">
        <SidebarHeader className="border-b-[3px] border-b-brand-green p-4">
          <BrandMark subtitle={user.name} />
        </SidebarHeader>
        <SidebarContent>
          <Nav />
        </SidebarContent>
        <SidebarFooter className="gap-1 p-2">
          <ThemeToggle showLabel />
          <Button variant="ghost" className="h-10 w-full justify-start gap-3 px-3" onClick={() => setLogoutOpen(true)}>
            <LogOut /> Logout
          </Button>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="flex h-14 items-center gap-2 border-b-[3px] border-b-brand-green bg-card px-4">
          <SidebarTrigger />
          <Separator orientation="vertical" className="h-4" />
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbPage>{crumb}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <div className="ml-auto md:hidden">
            <ThemeToggle />
          </div>
        </header>
        <main className="flex-1 overflow-auto p-4 md:p-6">
          <Outlet />
        </main>
      </SidebarInset>
      <ConfirmDialog
        open={logoutOpen}
        onOpenChange={setLogoutOpen}
        title="Sign out?"
        description="You will need to sign in again to continue."
        confirmLabel="Sign out"
        variant="warning"
        onConfirm={() => void onLogout()}
      />
    </SidebarProvider>
  );
}
