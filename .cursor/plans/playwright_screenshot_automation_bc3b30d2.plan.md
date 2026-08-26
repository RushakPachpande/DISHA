---
name: Playwright screenshot automation
overview: Add a free, root-level Playwright screenshot toolkit that reuses a one-time headed login (saved session), then captures curated student (phone) and admin (desktop) routes into a directory you choose—without embedding this into the student/admin app codebases.
todos:
  - id: scaffold
    content: Add scripts/screenshots/*.mjs (routes, settle, auth-save, capture) + root npm scripts
    status: completed
  - id: auth-flow
    content: "Implement headed auth save: storageState + sessionStorage dump under .auth/ (gitignored)"
    status: completed
  - id: capture-flow
    content: "Implement capture CLI: restore auth, force light theme, student phone + admin desktop PNGs to --out"
    status: completed
  - id: docs-gitignore
    content: Document usage (README) and gitignore scripts/screenshots/.auth/
    status: completed
isProject: false
---

# Playwright screenshot automation

## Why this approach

Playwright is already listed at the repo root ([package.json](package.json) → `playwright`). That is the right place: a **dev-only tooling script**, not something inside `student/` or `admin/` (those stay presentation-only; no shared packages).

Auth in both apps uses:
- Access token in **sessionStorage** (`induction.auth.student` / `induction.auth.admin`)
- HttpOnly **refresh cookie** on the API (`induction_rt_student` / `induction_rt_admin`)

Playwright’s built-in `storageState` saves cookies + localStorage, **not** sessionStorage. So the auth save step will persist **both** Playwright `storageState` (cookies) **and** a small custom dump of sessionStorage. Capture restores cookies via `storageState`, then injects sessionStorage before navigation. If the access token has expired, the apps already call `tryBootstrapSession()` using the refresh cookie.

```mermaid
flowchart LR
  subgraph once [One-time auth]
    Headed[Headed Chromium]
    Login[You log in]
    Save["Save .auth/*.json"]
    Headed --> Login --> Save
  end
  subgraph run [Capture]
    Load[Load auth + inject sessionStorage]
    Routes[Visit curated routes]
    PNG[Write PNGs to --out]
    Load --> Routes --> PNG
  end
  Save --> Load
```

## What gets captured (curated, not every URL)

Dynamic IDs (`/quiz/:attemptId`, `/admin/students/:id`, etc.) and one-shot flows (camera QR, in-quiz, onboarding) are **skipped** by default so the script stays reliable. You can extend the route lists later.

**Student** — phone viewport `390×844` (iPhone-ish), base `http://localhost:5173`

| File stem | Path |
|-----------|------|
| `login` | `/login` (no auth) |
| `register` | `/register` (no auth) |
| `home` | `/` |
| `attendance` | `/attendance` |
| `attendance-history` | `/attendance/history` |
| `score-history` | `/scores/history` |
| `quiz-list` | `/quiz` |
| `reflection-list` | `/reflection` |
| `leaderboard` | `/leaderboard` |
| `profile` | `/profile` |

**Admin** — desktop `1440×900`, base `http://localhost:5174`

| File stem | Path |
|-----------|------|
| `login` | `/admin/login` (no auth) |
| `dashboard` | `/admin` |
| `students` | `/admin/students` |
| `groups` | `/admin/groups` |
| `specializations` | `/admin/specializations` |
| `colleges` | `/admin/colleges` |
| `attendance` | `/admin/attendance` |
| `quizzes` | `/admin/quizzes` |
| `reflections` | `/admin/reflections` |
| `activities` | `/admin/activities` |
| `chairman` | `/admin/chairman` |
| `leaderboards` | `/admin/leaderboards` |
| `reports` | `/admin/reports` |
| `reports-group-matrix` | `/admin/reports/group-matrix` |
| `settings` | `/admin/settings` |
| `admins` | `/admin/admins` |
| `mentors` | `/admin/mentors` |
| `chairmen` | `/admin/chairmen` |
| `profile` | `/admin/profile` |
| `reattempt` | `/admin/reattempt` |

Output layout:

```text
<out>/
  student/<stem>.png
  admin/<stem>.png
```

Light theme forced via `localStorage` key `induction-theme` = `light` for consistent LinkedIn look (overrideable later).

## Implementation layout

New folder at repo root (keeps apps independent):

```text
scripts/screenshots/
  package.json          # type: module; optional deps if needed
  auth-save.mjs         # headed login → write auth files
  capture.mjs           # load auth → screenshot routes
  routes.mjs            # curated route lists + viewports
  settle.mjs            # wait helpers (ready / idle / hide toasts)
README.md               # short how-to (or section in root docs)
```

Prefer plain **Node ESM (`.mjs`)** so we do not need a root TypeScript build—matches current root tooling and the already-installed `playwright` package.

### Root npm scripts ([package.json](package.json))

```json
"screenshots:install": "playwright install chromium",
"screenshots:auth": "node scripts/screenshots/auth-save.mjs",
"screenshots": "node scripts/screenshots/capture.mjs"
```

### CLI

**Auth (headed, once per app):**

```bash
npm run screenshots:auth -- --app student
npm run screenshots:auth -- --app admin
```

- Opens Chromium against the login URL
- Prints: “Log in, wait until home/dashboard loads, then press Enter in this terminal”
- On Enter: write:
  - `scripts/screenshots/.auth/student.json` (Playwright storageState)
  - `scripts/screenshots/.auth/student.session.json` (sessionStorage dump)
  - same for `admin`

**Capture:**

```bash
npm run screenshots -- --out "D:/LinkedIn/induction-shots" --apps student,admin
```

Flags:
- `--out` (required) — absolute or relative output directory
- `--apps` — `student`, `admin`, or `student,admin` (default both)
- `--student-url` / `--admin-url` — defaults `http://localhost:5173` / `http://localhost:5174`
- `--full-page` — full-page PNGs (default on; good for long report pages)
- `--headed` — optional visible browser while capturing (debug)

### Capture reliability

For each page:
1. New context with saved `storageState` + init script that restores sessionStorage and sets theme
2. `goto` path; wait until loading chrome is gone (`BrandLoading` / network settle)
3. Small settle delay; dismiss/hide Sonner toasts if present
4. `page.screenshot({ path, fullPage })`
5. On failure (redirect to login, timeout): log and continue so one bad page does not abort the batch

Prerequisite (documented, not auto-started): API on **3001**, student **5173**, admin **5174** already running (reuse your existing terminals).

### Git hygiene

Update [.gitignore](.gitignore):

```text
scripts/screenshots/.auth/
```

Do **not** commit auth JSON (tokens + cookies). Screenshot output stays wherever you pass `--out` (not forced into the repo). Leave [docs/student/screenshots/](docs/student/screenshots/) alone—that folder is for the student user guide, not LinkedIn marketing.

## Usage flow (after implement)

1. `npm install` at repo root (playwright already in lockfile)
2. `npm run screenshots:install` (downloads Chromium once; free)
3. Start API + student + admin as you usually do
4. `npm run screenshots:auth -- --app student` → log in as a **fully onboarded** student → Enter
5. `npm run screenshots:auth -- --app admin` → log in as admin → Enter
6. `npm run screenshots -- --out "<your folder>"`

Re-run auth only when the session expires (~7 day refresh) or you clear `.auth/`.

## Out of scope (intentionally)

- Mentor portal routes (same student app, different role)—add later if you want a mentor carousel
- Interactive states (QR camera, live quiz attempt, dialogs)
- CI / visual-regression tests (`@playwright/test` config)—this is a marketing capture tool, not a test suite
- VPS deploy steps / `deploy/CHANGES.md`—local-only tooling; no runtime deploy impact
