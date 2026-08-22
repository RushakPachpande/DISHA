import { Navigate, useLocation } from 'react-router';
import { useAuth } from '@/lib/auth';
import { BrandLoading } from '@/components/brand';

export function RequireAdmin({
  children,
  allowPasswordChange = false,
  adminOnly = false,
}: {
  children: React.ReactNode;
  allowPasswordChange?: boolean;
  adminOnly?: boolean;
}) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/admin/login" replace />;
  if (user.role !== 'admin' && user.role !== 'chairman') return <Navigate to="/admin/login" replace />;
  if (adminOnly && user.role !== 'admin') return <Navigate to="/admin" replace />;
  if (user.mustChangePassword && !allowPasswordChange && loc.pathname !== '/admin/change-password') {
    return <Navigate to="/admin/change-password" replace />;
  }
  return children;
}
