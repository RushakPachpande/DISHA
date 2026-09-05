import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import {
  BookOpenCheck,
  ClipboardList,
  GraduationCap,
  Hexagon,
  LayoutDashboard,
  Layers,
  LogOut,
  PenLine,
  QrCode,
  RotateCcw,
  Settings,
  Shield,
  Target,
  Trophy,
  UserCircle,
  UserRound,
  Users,
  Crown,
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
import { useAuth, isAdminPortalRole, isMutatingAdminRole, isSuperAdmin } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { LiveAttendanceQrChip } from '@/components/live-attendance-qr-chip';
import {
  ProgramScopeGate,
  ProgramScopeProvider,
  ProgramScopeSelector,
} from '@/lib/program-scope';
import { ProgramFilterProvider, ProgramFilterBar } from '@/lib/program-filter';
import { ScopeTransitionOverlay } from '@/components/scope-transition-overlay';
type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
  danger?: boolean;
  superAdminOnly?: boolean;
};

const adminGroups: { label: string; items: NavItem[] }[] = [
  {
    label: 'Main',
    items: [
      { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/admin/students', label: 'Students', icon: Users },
      { to: '/admin/groups', label: 'Groups', icon: Layers },
      { to: '/admin/attendance', label: 'Attendance', icon: QrCode },
      { to: '/admin/quizzes', label: 'Quizzes', icon: ClipboardList },
      { to: '/admin/reflections', label: 'Reflections', icon: PenLine },
      { to: '/admin/assessments', label: 'Assessments', icon: Hexagon },
      { to: '/admin/activities', label: 'Activities', icon: Target },
      { to: '/admin/leaderboards', label: 'Leaderboards', icon: Trophy },
    ],
  },
  {
    label: 'Management',
    items: [
      { to: '/admin/specializations', label: 'Specializations', icon: BookOpenCheck },
      { to: '/admin/colleges', label: 'Colleges', icon: GraduationCap, superAdminOnly: true },
      { to: '/admin/reports', label: 'Reports', icon: ClipboardList },
      { to: '/admin/reattempt', label: 'Re-attempt', icon: RotateCcw },
    ],
  },
  {
    label: 'System',
    items: [
      { to: '/admin/settings', label: 'Settings', icon: Settings },
      { to: '/admin/admins', label: 'Admins', icon: Shield, superAdminOnly: true },
      { to: '/admin/mentors', label: 'Mentors', icon: UserRound },
      { to: '/admin/chairmen', label: 'Chairman', icon: Crown, superAdminOnly: true },
      { to: '/admin/profile', label: 'Profile', icon: UserCircle },
      ...(import.meta.env.DEV
        ? [{ to: '/admin/dev-tools', label: 'Dev Tools', icon: Wrench, danger: true, superAdminOnly: true }]
        : []),
    ],
  },
];

const chairmanGroups: { label: string; items: NavItem[] }[] = [
  {
    label: 'Main',
    items: [
      { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/admin/leaderboards', label: 'Leaderboards', icon: Trophy },
      { to: '/admin/assessments', label: 'Assessments', icon: Hexagon },
    ],
  },
  {
    label: 'Management',
    items: [{ to: '/admin/reports', label: 'Reports', icon: ClipboardList }],
  },
  {
    label: 'System',
    items: [{ to: '/admin/profile', label: 'Profile', icon: UserCircle }],
  },
];

function chairmanCanAccess(pathname: string) {
  if (pathname === '/admin') return true;
  return ['/admin/leaderboards', '/admin/reports', '/admin/assessments', '/admin/profile'].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}

function filterNavGroups(
  groups: { label: string; items: NavItem[] }[],
  role: string,
): { label: string; items: NavItem[] }[] {
  const allowSuper = isSuperAdmin(role);
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((item) => !item.superAdminOnly || allowSuper),
    }))
    .filter((g) => g.items.length > 0);
}

function Nav({ groups }: { groups: { label: string; items: NavItem[] }[] }) {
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
                const active = item.end
                  ? loc.pathname === item.to
                  : loc.pathname === item.to || loc.pathname.startsWith(`${item.to}/`);
                const danger = 'danger' in item && item.danger;
                return (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      className={cn(
                        'tab-highlight relative',
                        danger
                          ? 'text-destructive hover:bg-destructive/10 hover:text-destructive data-[active=true]:bg-destructive/15 data-[active=true]:text-destructive'
                          : 'data-[active=true]:bg-primary/15 data-[active=true]:text-primary dark:data-[active=true]:bg-primary/25',
                      )}
                    >
                      <Link to={item.to}>
                        {active ? (
                          <span
                            className={
                              danger
                                ? 'absolute inset-y-1.5 left-0 w-1 rounded-full bg-destructive'
                                : 'absolute inset-y-1.5 left-0 w-1 rounded-full bg-brand-green'
                            }
                          />
                        ) : null}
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

function scopeExemptPath(pathname: string) {
  return (
    pathname === '/admin/colleges' ||
    pathname.startsWith('/admin/colleges/') ||
    pathname === '/admin/admins' ||
    pathname.startsWith('/admin/admins/') ||
    pathname === '/admin/chairmen' ||
    pathname.startsWith('/admin/chairmen/') ||
    pathname === '/admin/profile' ||
    pathname.startsWith('/admin/profile/')
  );
}

function isMultiFilterPage(pathname: string) {
  if (pathname === '/admin' || pathname === '/admin/') return true;
  return ['/admin/leaderboards', '/admin/reports'].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}

function SidebarProgramControls({
  pathname,
  role,
}: {
  pathname: string;
  role: string;
}) {
  const showMultiFilter =
    (role === 'super_admin' || role === 'chairman') && isMultiFilterPage(pathname);
  if (showMultiFilter) {
    return <ProgramFilterBar className="border-0 bg-transparent p-0 sm:flex-col sm:items-stretch" />;
  }
  return <ProgramScopeSelector placement="sidebar" />;
}

export function AdminLayout() {
  const { user, ready, logout } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [logoutOpen, setLogoutOpen] = useState(false);
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/admin/login" replace />;
  if (!isAdminPortalRole(user.role)) return <Navigate to="/admin/login" replace />;
  if (user.role === 'chairman' && !chairmanCanAccess(loc.pathname)) {
    return <Navigate to="/admin" replace />;
  }
  if (!isSuperAdmin(user.role) && (loc.pathname.startsWith('/admin/admins') || loc.pathname.startsWith('/admin/colleges') || loc.pathname.startsWith('/admin/chairmen'))) {
    return <Navigate to="/admin" replace />;
  }

  const navGroups =
    user.role === 'chairman' ? chairmanGroups : filterNavGroups(adminGroups, user.role);
  const crumb =
    navGroups.flatMap((g) => g.items).find((i) => (i.end ? loc.pathname === i.to : loc.pathname.startsWith(i.to)))?.label ??
    'Admin';

  async function onLogout() {
    await logout();
    navigate('/admin/login');
  }

  return (
    <ProgramScopeProvider>
      <ProgramFilterProvider>
        <SidebarProvider>
          <Sidebar className="border-r">
            <SidebarHeader className="border-b-[3px] border-b-brand-green p-4">
              <BrandMark subtitle={user.name} />
            </SidebarHeader>
            <div className="border-b border-b-brand-green/30 px-4 py-3">
              <SidebarProgramControls pathname={loc.pathname} role={user.role} />
            </div>
            <SidebarContent>
              <Nav groups={navGroups} />
            </SidebarContent>
            <SidebarFooter className="border-t-[3px] border-t-brand-green p-3">
              <div className="flex flex-wrap items-center gap-2">
                <ThemeToggle showLabel variant="outline" />
                <Button variant="outline" size="sm" className="h-9 gap-2 px-3" onClick={() => setLogoutOpen(true)}>
                  <LogOut className="size-4" />
                  Logout
                </Button>
              </div>
            </SidebarFooter>
          </Sidebar>
          <SidebarInset className="min-w-0">
            <header className="flex min-h-14 min-w-0 items-center gap-2 border-b-[3px] border-b-brand-green bg-card px-4 py-2">
              <SidebarTrigger />
              <Separator orientation="vertical" className="hidden h-4 sm:block" />
              <Breadcrumb className="min-w-0 flex-1">
                <BreadcrumbList>
                  <BreadcrumbItem>
                    <BreadcrumbPage className="truncate">{crumb}</BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                {isMutatingAdminRole(user.role) ? <LiveAttendanceQrChip /> : null}
                <div className="md:hidden">
                  <ThemeToggle />
                </div>
              </div>
            </header>
            <main className="relative flex-1 overflow-x-hidden overflow-y-auto p-4 md:p-6">
              <ScopeTransitionOverlay />
              {scopeExemptPath(loc.pathname) ||
              ((user.role === 'super_admin' || user.role === 'chairman') && isMultiFilterPage(loc.pathname)) ? (
                <Outlet />
              ) : (
                <ProgramScopeGate>
                  <Outlet />
                </ProgramScopeGate>
              )}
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
      </ProgramFilterProvider>
    </ProgramScopeProvider>
  );
}
