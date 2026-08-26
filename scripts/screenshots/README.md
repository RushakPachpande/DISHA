# Automated LinkedIn Screenshots

A free, root-level Playwright toolkit for capturing all PGDM Induction user roles in one run. Each role is saved into its own folder with numbered screenshots that match the order a user sees the pages.

## What it captures

| Role | App / Port | Viewport | Folder | Pages |
| --- | --- | --- | --- | --- |
| Student | student / 5173 | 390×844 phone | `student/` | login, register, home, attendance, history, quiz, reflection, leaderboard, profile |
| Mentor | student / 5173 | 390×844 phone | `mentor/` | login, home, group, progress, leaderboard, profile |
| Admin | admin / 5174 | 1440×900 desktop | `admin/` | login, dashboard, students, groups, quizzes, reports, matrix, settings, etc. |
| Chairman | admin / 5174 | 1440×900 desktop | `chairman/` | login, dashboard, leaderboards, reports, profile |

All shots are saved as PNGs to a directory you choose.

## One-time setup

1. Install Playwright Chromium (free, only once):

   ```bash
   npm run screenshots:install
   ```

2. Start your local stack:
   - API on **3001**
   - Student on **5173**
   - Admin on **5174**

## Save login sessions (do once per role)

Auth is kept in `scripts/screenshots/.auth/` (gitignored). Each role is saved separately so you can use real users for each flow.

```bash
npm run screenshots:auth -- --app student
npm run screenshots:auth -- --app mentor
npm run screenshots:auth -- --app admin
npm run screenshots:auth -- --app chairman
```

A browser opens for each. Log in and wait until you reach the home/dashboard page. Press **Enter** in the terminal to save the session.

Session files are saved as:

```text
scripts/screenshots/.auth/{student,mentor,admin,chairman}.json
scripts/screenshots/.auth/{student,mentor,admin,chairman}.session.json
```

Re-run these only when a session expires (about 7 days) or if you clear the `.auth/` folder.

For the dummy database, use these credentials:

| Role | Email | Password |
| --- | --- | --- |
| Student | `student1@example.local` | `Test@1234` |
| Mentor | `mentor1@example.local` | `Admin@1234` |
| Admin | `admin1@example.local` | `Admin@1234` |
| Chairman | `chairman@example.local` | `Admin@1234` |

## Capture all screenshots

```bash
npm run screenshots -- --out "D:/LinkedIn/induction-shots"
```

This creates four numbered folders:

```text
D:/LinkedIn/induction-shots/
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

### CLI options

| Flag | Default | Description |
| --- | --- | --- |
| `--out` | required | Output directory (absolute or relative) |
| `--apps` | `student,mentor,admin,chairman` | Comma-separated roles to capture |
| `--student-url` | `https://localhost:5173` | Override student/mentor app URL |
| `--admin-url` | `http://localhost:5174` | Override admin/chairman app URL |
| `--full-page` | `true` | Capture full page height (use `--no-full-page` for viewport only) |
| `--headed` | `false` | Show the browser while capturing (debug) |
| `--date-range` | page default | Preset or custom range for pages with a date filter (`today`, `yesterday`, `YYYY-MM-DD,YYYY-MM-DD`) |

Examples:

```bash
# Only student and admin
npm run screenshots -- --out ./shots --apps student,admin

# Only mentor, no full-page
npm run screenshots -- --out ./shots --apps mentor --no-full-page

# Headed debug run
npm run screenshots -- --out ./shots --headed

# Custom date range for dashboard and reports
npm run screenshots -- --out ./shots --date-range 2026-08-19,2026-08-25
```

## How it works

Both apps store the access token in **sessionStorage** and the refresh token in a **HttpOnly cookie** on the API. Playwright alone cannot save sessionStorage, so this script stores two files per role:

- `scripts/screenshots/.auth/<role>.json` — Playwright `storageState` (cookies)
- `scripts/screenshots/.auth/<role>.session.json` — dumped sessionStorage token

When capturing, both are restored before each authenticated page visit. Login and register pages are captured with a clean, unauthenticated context so the `GuestOnly` guard does not redirect to the home page.

When using `--full-page` (the default), fixed/sticky bottom navigation bars are automatically moved to the bottom of the full-page screenshot so they remain visible and do not appear floating in the middle of long mobile images.

## Limitations

- Pages that require dynamic IDs (e.g. `/admin/students/:id`, `/quiz/:attemptId`) are not captured by default.
- One-shot interactive flows (camera QR, taking a live quiz, opening a dialog) are not captured.
- Screenshots rely on local dev servers being up and seeded with realistic data.
