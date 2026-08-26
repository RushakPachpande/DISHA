/**
 * UI login helpers for screenshot capture.
 * Prefer credentials over saved storageState so sessions stay valid after DB swaps.
 */

export async function loginViaUi(page, { loginPath, email, password, successUrlPattern, roleLabel }) {
  await page.goto(loginPath, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => undefined);

  const emailInput = page.locator('input[type="email"]').first();
  const passwordInput = page.locator('input[type="password"]').first();
  await emailInput.waitFor({ state: 'visible', timeout: 15000 });
  await emailInput.fill(email);
  await passwordInput.fill(password);

  await page.locator('form').locator('button[type="submit"]').first().click();

  try {
    await page.waitForURL(successUrlPattern, { timeout: 20000 });
  } catch {
    const current = page.url();
    throw new Error(
      `${roleLabel} login failed — still at ${current}. Check email/password and that the API + app are running.`,
    );
  }

  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(500);
}

export function roleCredentials(values, role) {
  const defaults = {
    student: { email: 'student1@example.local', password: 'Test@1234' },
    mentor: { email: 'mentor1@example.local', password: 'Admin@1234' },
    admin: { email: 'admin1@example.local', password: 'Admin@1234' },
    chairman: { email: 'chairman@example.local', password: 'Admin@1234' },
  };
  const d = defaults[role];
  return {
    email: values[`${role}-email`] || d.email,
    password: values[`${role}-password`] || d.password,
  };
}

export function successUrlPattern(role) {
  if (role === 'student') return /\/($|\?|#)|\/attendance|\/quiz|\/profile|\/leaderboard|\/reflection|\/onboarding/;
  if (role === 'mentor') return /\/mentor/;
  if (role === 'admin' || role === 'chairman') return /\/admin(?!\/login)/;
  return /./;
}
