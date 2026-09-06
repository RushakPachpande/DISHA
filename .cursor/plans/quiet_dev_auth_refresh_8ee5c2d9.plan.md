---
name: quiet dev auth refresh
overview: Remove the traced development-only `/api/auth/me` 502 by preventing the optional window-focus refresh from running under Vite development, while preserving all startup, explicit refresh, token rotation, logout/revocation, and production focus-refresh behavior.
todos:
  - id: guard-dev-focus-refresh
    content: Guard the student focus-only auth refresh in Vite development
    status: completed
  - id: document-deployment
    content: Record the student frontend rebuild and behavior scope
    status: completed
  - id: validate-auth-change
    content: Run student static checks/build and reproduce when servers are available
    status: completed
isProject: false
---

# Quiet Development Auth Refresh

- Update [student/src/lib/auth.tsx](student/src/lib/auth.tsx) at the focus-refresh effect to skip registering `window.addEventListener('focus', onFocus)` when `import.meta.env.DEV` is true.
  - Keep the initial `/api/auth/me` bootstrap unchanged.
  - Keep `refreshMe` available to profile/group/onboarding flows unchanged.
  - Keep API token refresh, auth-failure clearing, logout, and session revocation unchanged.
  - Preserve the current focus refresh exactly in production, preventing production session behavior from changing.
- Append the required student frontend deployment entry to [deploy/CHANGES.md](deploy/CHANGES.md), explicitly noting that the behavior change is development-only and production authentication semantics are unchanged.
- Validate the student app with its typecheck, lint, format check, and production build. If the existing dev servers are available, reproduce the original focus sequence and confirm it no longer issues the optional development `/api/auth/me` request or logs the traced 502; do not start or stop user-owned servers.