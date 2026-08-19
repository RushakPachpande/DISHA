import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { BrandLoading } from '@/components/brand';
import { useAuth } from '@/lib/auth';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { ready, user } = useAuth();
  const loc = useLocation();
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return children;
}

export function GuestOnly({ children }: { children: ReactNode }) {
  const { ready, user, onboarding } = useAuth();
  if (!ready) return <BrandLoading />;
  if (user) {
    const step = onboarding?.nextStep ?? 'dashboard';
    if (step === 'profile') return <Navigate to="/onboarding/profile" replace />;
    if (step === 'chairman') return <Navigate to="/onboarding/chairman" replace />;
    if (step === 'group') return <Navigate to="/onboarding/group" replace />;
    return <Navigate to="/" replace />;
  }
  return children;
}

export function RequireLeaderboard({ children }: { children: ReactNode }) {
  const { ready, features } = useAuth();
  if (!ready) return <BrandLoading />;
  if (!features.leaderboardEnabled) return <Navigate to="/" replace />;
  return children;
}

export function RequireOnboarding({ children }: { children: ReactNode }) {
  const { ready, user, onboarding } = useAuth();
  const loc = useLocation();
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/login" replace />;
  const step = onboarding?.nextStep ?? 'dashboard';
  if (step !== 'dashboard' && !loc.pathname.startsWith('/onboarding')) {
    return <Navigate to={`/onboarding/${step}`} replace />;
  }
  return children;
}
