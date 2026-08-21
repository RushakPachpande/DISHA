import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { BrandLoading } from '@/components/brand';
import { useAuth } from '@/lib/auth';
import { onboardingPath } from '@/lib/onboarding-path';
import { isMentorUser, isStudentUser, type Onboarding } from '@/lib/types';

function homeForUser(role: 'student' | 'mentor' | undefined) {
  return role === 'mentor' ? '/mentor' : '/';
}

function changePasswordPath(role: 'student' | 'mentor' | undefined) {
  return role === 'mentor' ? '/mentor/change-password' : '/change-password';
}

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
    if (user.mustChangePassword) return <Navigate to={changePasswordPath(user.role)} replace />;
    if (isMentorUser(user)) return <Navigate to="/mentor" replace />;
    const step = onboarding?.nextStep ?? 'dashboard';
    if (step === 'profile') return <Navigate to="/onboarding/profile" replace />;
    if (step === 'chairman') return <Navigate to="/onboarding/chairman" replace />;
    if (step === 'group') return <Navigate to="/onboarding/group" replace />;
    return <Navigate to="/" replace />;
  }
  return children;
}

export function RequireLeaderboard({ children }: { children: ReactNode }) {
  const { ready, features, user } = useAuth();
  if (!ready) return <BrandLoading />;
  if (!features.leaderboardEnabled) return <Navigate to={homeForUser(user?.role)} replace />;
  return children;
}

export function RequireOnboarding({ children }: { children: ReactNode }) {
  const { ready, user, onboarding } = useAuth();
  const loc = useLocation();
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword && !loc.pathname.endsWith('/change-password')) {
    return <Navigate to={changePasswordPath(user.role)} replace />;
  }
  if (isMentorUser(user)) return <Navigate to="/mentor" replace />;
  const step = onboarding?.nextStep ?? 'dashboard';
  if (step !== 'dashboard' && !loc.pathname.startsWith('/onboarding')) {
    return <Navigate to={`/onboarding/${step}`} replace />;
  }
  return children;
}

export function RequireOnboardingStep({
  step,
  children,
}: {
  step: Onboarding['nextStep'];
  children: ReactNode;
}) {
  const { ready, user, onboarding } = useAuth();
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword) return <Navigate to={changePasswordPath(user.role)} replace />;
  if (isMentorUser(user)) return <Navigate to="/mentor" replace />;
  const next = onboarding?.nextStep ?? 'dashboard';
  if (next !== step) return <Navigate to={onboardingPath(next)} replace />;
  return children;
}

export function RequireStudent({ children }: { children: ReactNode }) {
  const { ready, user } = useAuth();
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword) return <Navigate to={changePasswordPath(user.role)} replace />;
  if (!isStudentUser(user)) return <Navigate to="/mentor" replace />;
  return children;
}

export function RequireMentor({ children }: { children: ReactNode }) {
  const { ready, user } = useAuth();
  const loc = useLocation();
  if (!ready) return <BrandLoading />;
  if (!user) return <Navigate to="/login" replace />;
  if (!isMentorUser(user)) return <Navigate to="/" replace />;
  if (user.mustChangePassword && loc.pathname !== '/mentor/change-password') {
    return <Navigate to="/mentor/change-password" replace />;
  }
  return children;
}
