import { Navigate } from 'react-router';
import { useAuth } from '@/lib/auth';
import { BrandLoading } from '@/components/brand';

export function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth();
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/admin/login" replace />;
  if (user.role !== 'admin') return <Navigate to="/admin" replace />;
  return children;
}
