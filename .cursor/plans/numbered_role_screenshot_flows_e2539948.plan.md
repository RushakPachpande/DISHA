---
name: Numbered role screenshot flows
overview: Restructure screenshots into four numbered role-specific flows (student, mentor, admin, chairman) with separate output folders and updated README.
todos:
  - id: routes
    content: Update routes.mjs to define four apps with numbered route stems and role-specific routes
    status: completed
  - id: capture-default
    content: Update capture.mjs default --apps to student,mentor,admin,chairman
    status: completed
  - id: readme
    content: Update README.md with four folders, numbered order, and per-role auth commands
    status: completed
isProject: false
---

# Numbered screenshots with role-specific flows

## Goal

Reorganize the Playwright capture output so every screenshot is numbered in the order a user would navigate it. Add separate flows for **mentor** (student app) and **chairman** (admin app) users, each in its own folder, and update the README with clear examples.

## Proposed output structure

```text
<out>/
  student/
    01-login.png
    02-register.png
    03-home.png
    04-attendance.png
    05-attendance-history.png
    06-score-history.png
    07-quiz-list.png
    08-reflection-list.png
    09-leaderboard.png
    10-profile.png
  mentor/
    01-login.png
    02-home.png
    03-mentor-students.png
    04-mentor-progress.png
    05-mentor-leaderboard.png
    06-mentor-profile.png
  admin/
    01-login.png
    02-dashboard.png
    03-students.png
    04-groups.png
    05-attendance.png
    06-quizzes.png
    07-reflections.png
    08-activities.png
    09-leaderboards.png
    10-specializations.png
    11-colleges.png
    12-chairman.png
    13-reports-overview.png
    14-reports-students.png
    15-reports-groups.png
    16-reports-attendance.png
    17-reports-quizzes.png
    18-reports-group-matrix.png
    19-reports-group-detail.png
    20-reattempt.png
    21-settings.png
    22-admins.png
    23-mentors.png
    24-chairmen.png
    25-profile.png
  chairman/
    01-login.png
    02-dashboard.png
    03-leaderboards.png
    04-reports-overview.png
    05-reports-students.png
    06-reports-groups.png
    07-reports-attendance.png
    08-reports-quizzes.png
    09-reports-group-matrix.png
    10-reports-group-detail.png
    11-profile.png
```

## Approach

`scripts/screenshots/routes.mjs` currently defines two apps (`student` and `admin`). Split it into four logical apps that share base URLs and storage keys but keep separate auth files and route lists. The `stem` of each route becomes the numbered file name.

```mermaid
flowchart LR
  subgraph roles [Capture roles]
    Student[student app / student role]
    Mentor[student app / mentor role]
    Admin[admin app / admin role]
    Chairman[admin app / chairman role]
  end
  subgraph shared [Shared runtime]
    StudentBase[localhost:5173]
    AdminBase[localhost:5174]
  end
  Student --> StudentBase
  Mentor --> StudentBase
  Admin --> AdminBase
  Chairman --> AdminBase
```

## Files to change

| File | Change |
| --- | --- |
| `scripts/screenshots/routes.mjs` | Split into four apps, add mentor and chairman route lists, prefix every stem with `01-`, `02-`, etc. |
| `scripts/screenshots/capture.mjs` | Default `--apps` value to `student,mentor,admin,chairman` (no other logic changes needed) |
| `scripts/screenshots/auth-save.mjs` | No logic change; it already reads from `APPS` and will work for `mentor` and `chairman` |
| `scripts/screenshots/README.md` | Document the four folders, the numbered order, and the four auth commands |

## Auth flow per role

Run one headed login for each role so the session for each is saved independently:

```bash
npm run screenshots:auth -- --app student
npm run screenshots:auth -- --app mentor
npm run screenshots:auth -- --app admin
npm run screenshots:auth -- --app chairman
```

Session files will be saved as:

```text
scripts/screenshots/.auth/{student,mentor,admin,chairman}.json
scripts/screenshots/.auth/{student,mentor,admin,chairman}.session.json
```

Mentor uses the same student login page (`/login`) and the same `induction.auth.student` storage key, but saves the session under a separate auth file name. Chairman uses the same admin login page (`/admin/login`) and the same `induction.auth.admin` storage key, but also saves separately.

## Capture command

```bash
npm run screenshots -- --out "D:/LinkedIn/induction-shots" --date-range 2026-08-19,2026-08-25
```

This will create the four folders with numbered PNGs. The `--date-range` option still applies to the dashboard and reports tabs in both `admin` and `chairman` flows.

## Notes / constraints

- The `mentor` and `student` roles share the same app at `localhost:5173`; only the logged-in user differs.
- The `chairman` and `admin` roles share the same app at `localhost:5174`; only the logged-in user differs.
- The chairman navigation is limited by the app, so the chairman route list only includes the pages he can actually access.
- The existing bottom-nav hiding and date-filter helpers remain unchanged.
