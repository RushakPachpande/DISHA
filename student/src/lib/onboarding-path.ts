import type { Onboarding } from './types';

export function onboardingPath(step: Onboarding['nextStep']) {
  if (step === 'dashboard') return '/';
  return `/onboarding/${step}`;
}
