import { Navigate, useLocation } from 'react-router';
import { isAdminPortalRole, isMutatingAdminRole, useAuth } from '@/lib/auth';
import { BrandLoading } from '@/components/brand';

export function RequireAdmin({
  children,
  allowPasswordChange = false,
  adminOnly = false,
  superAdminOnly = false,
}: {
  children: React.ReactNode;
  allowPasswordChange?: boolean;
  adminOnly?: boolean;
  superAdminOnly?: boolean;
}) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/admin/login" replace />;
  if (!isAdminPortalRole(user.role)) return <Navigate to="/admin/login" replace />;
  if (superAdminOnly && user.role !== 'super_admin') return <Navigate to="/admin" replace />;
  if (adminOnly && !isMutatingAdminRole(user.role)) return <Navigate to="/admin" replace />;
  if (
    user.mustChangePassword &&
    !allowPasswordChange &&
    loc.pathname !== '/admin/change-password'
  ) {
    return <Navigate to="/admin/change-password" replace />;
  }
  return children;
}
