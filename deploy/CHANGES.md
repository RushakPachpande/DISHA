## 2026-11-24 — Same-VPS DISHA: PM2, nginx examples, CloudBeaver 8979

**Apps affected:** api | admin | student

### Steps
1. `cd /root/apps/Disha && git pull --ff-only`
2. If CloudBeaver was on host **8977**, recreate with new compose mapping:
   - `npm run db:stack:down` then `npm run db:stack:up` (DISHA stack only — not BrainPulses/n8n)
   - Confirm `api/.env.prod` has `CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8979`
3. Re-copy nginx examples (uses `listen … ssl http2`, no `http2 on;`):
   - `sudo cp deploy/nginx/api.disha.http2.conf.example /etc/nginx/conf.d/api.disha.http2.conf`
   - `sudo cp deploy/nginx/admin.disha.http2.conf.example /etc/nginx/conf.d/admin.disha.http2.conf`
   - `sudo cp deploy/nginx/student.disha.http2.conf.example /etc/nginx/conf.d/student.disha.http2.conf`
4. `sudo nginx -t && sudo systemctl reload nginx`
5. API: `cd api && npm ci && npx prisma migrate deploy && npm run build`
6. `pm2 startOrReload ../deploy/ecosystem.config.cjs --env production` (`cwd` is `/root/apps/Disha/api`)
7. Rebuild + rsync admin/student per `deploy/SAME_VPS_DEPLOY.md` **Update setup**
8. Finish certbot if needed; `sudo certbot renew --dry-run`

### Notes
- Guide: `deploy/SAME_VPS_DEPLOY.md` (Initial setup + Update setup)
- CloudBeaver host port is **8979** to avoid BrainPulses tools on **8977**
- `.env.prod.example` files use `*.disha.nextgeninnov8.com` placeholders

---

## 2026-11-24 — Nginx HTTP/2: use listen … http2 (not http2 on)

**Apps affected:** api | admin | student (nginx only)

### Steps
1. On VPS, edit `/etc/nginx/conf.d/api.disha.http2.conf`, `admin.disha.http2.conf`, `student.disha.http2.conf`
2. Remove any `http2 on;` lines
3. Use `listen 443 ssl http2;` and `listen [::]:443 ssl http2;`
4. `sudo nginx -t && sudo systemctl reload nginx`
5. Re-run certbot for DISHA hosts if certs were not issued yet
6. `sudo certbot renew --dry-run` (must pass again for BrainPulses / n8n too)

### Notes
- Standalone `http2 on;` needs nginx ≥ 1.25.1; this VPS rejects it and breaks all certbot renewals while the bad conf is loaded
- Prefer `deploy/nginx/api.disha.http2.conf.example` (and admin/student companions)

---

## 2026-09-09 — Hotfix: student login/list after portal user split

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm run build` then restart the API service

### Notes
- `studentPublicInclude` was still selecting `group.mentor.role`; mentors now live in `mentor_users` with no `role` column, so Prisma threw on every student login, register, `/me`, and admin student list that used that include
- No migration required for this hotfix

---

## 2026-09-09 — Split portal users into role tables

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci` (if lockfile changed) or ensure deps present
3. In `api/`: `npx prisma migrate deploy`
4. In `api/`: `npm run build` then restart the API service

### Notes
- Migration `20260909120000_split_portal_role_users` creates `mentor_users`, `hod_users`, `chairman_users`; copies existing rows by role with the same UUID and password hash; remaps `auth_sessions` FKs; keeps `admin_users` for admin/super_admin only
- Login emails/passwords are unchanged; frontends need no rebuild if API contracts hold
- Cross-table login-email uniqueness (students + portal tables) is enforced in app code and via Postgres triggers
- Abort migrate if a student email collides with an `admin_users` email before the split

---

## 2026-09-09 — API build runs prisma generate before tsc

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npx prisma migrate deploy` (if not already applied)
3. In `api/`: `npm run build` then restart the API service

### Notes
- `npm run build` now runs `prisma generate && tsc` so gitignored `src/generated` stays in sync with schema (fixes stale-client TS2339 on `requireGeofence`)
- Immediate unblock without this commit: `npx prisma generate && npm run build`

---

## 2026-09-09 — Quiz campus geo-fence + reflection defaults

**Apps affected:** api | student | admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. In `api/`: `npx prisma migrate deploy`
4. In `api/`: `npm run build` then restart the API service
5. In `student/`: `npm ci && npm run build`
6. Re-serve student build (or redeploy student SWA)
7. In `admin/`: `npm ci && npm run build`
8. Re-serve admin build (or redeploy admin SWA)

### Notes
- New quiz flag `requireGeofence` (default off); independent from `requireAttendance`
- Geo-fenced quizzes check campus center + radius from course Settings on attempt start
- New reflections default to evaluation off and max points 5 (existing rows unchanged)
- `api` build regenerates Prisma client before `tsc` (`src/generated` is gitignored)

---

## 2026-09-08 — Enneagram report label and table polish

**Apps affected:** student | admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (or redeploy student SWA)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (or redeploy admin SWA)

### Notes
- Neutral empty copy says dormant; Code column shows P/D formulas (e.g. `P1 = P0 − 1`)
- Readings table: plain row backgrounds; Total 'Yes' Count centered
- No API, migration, or env changes

---

## 2026-09-08 — Student home: reflection card + active-session priority

**Apps affected:** api | student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci && npm run build` then restart the API service
3. In `student/`: `npm ci && npm run build`
4. Re-serve student build (or redeploy student SWA)

### Notes
- `GET /api/students/me/dashboard` now includes today's `reflection` summary
- Home action cards (attendance, quiz, reflection, assessment) reorder so the live session is first
- ActionCardStat visual refresh (token-based plates); no migration or env changes

---

## 2026-09-08 — Dashboard leaderboard cards scroll on mobile

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (or redeploy admin SWA)

### Notes
- Group / Individual leaderboard cards use `min-w-0` + horizontal overflow so wide tables scroll on mobile
- No API, migration, or environment variable changes

---

## 2026-09-08 — Attendance day-roster + check-in labels

**Apps affected:** api | student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci && npm run build` then restart the API service
3. In `student/`: `npm ci && npm run build`
4. Re-serve student build (or redeploy student SWA)

### Notes
- Live session Total/Present/Absent and session CSV/Excel only include students registered on or before the session day (`Student.createdAt`)
- Student home/history/quiz CTAs show Scan QR vs Check in from session `markMode`
- No migration or environment variable changes

---

## 2026-09-08 — Users page, Admins chairman section, mentor program scope

**Apps affected:** api | admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci && npm run build` then restart the API service
3. In `admin/`: `npm ci && npm run build`
4. Re-serve admin build (or redeploy admin SWA)

### Notes
- Mentors nav renamed to Users (`/admin/users`); HOD management moved here from Admins
- Chairman accounts moved into Admins (Chairman → Admins → Super Admin); `/admin/chairmen` redirects to `/admin/admins`
- `/admin/mentors` redirects to `/admin/users`
- Super Admin Users list respects program filter; mentor group reassignment locked to same course
- No migration or environment variable changes

---

## 2026-09-08 — Admin student detail two-column sections

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (or redeploy admin SWA)

### Notes
- Student detail drops tabs for a 2-column section layout
- Attendance / quizzes / assessments use fixed-height (`max-h-80`) inner scroll
- Edit, delete, and attendance override behavior unchanged
- No API, migration, or environment variable changes

---

## 2026-09-08 — Admin student detail page layout revamp

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (or redeploy admin SWA)

### Notes
- Student detail: identity header, summary stats, structured overview / list tabs
- Edit, delete, and attendance override behavior unchanged
- No API, migration, or environment variable changes

---

## 2026-09-08 — HOD role, scoped exports, quiz answer review

**Apps affected:** api | admin

### Steps
1. Pull latest on VPS
2. From `api/`: `npx prisma migrate deploy`
3. Restart API service (e.g. `pm2 restart` for the induction API)
4. Rebuild and redeploy admin SWA: Actions **Deploy DISHA Admin Portal to Azure SWA** (`azure-swa-admin-disha.yml`, `ref: disha`)
5. Hard-refresh the admin portal after deploy

### Notes
- New `AdminRole.hod`: course-locked read-only portal role (Dashboard, Students, Mentors, Leaderboards, Reports, Profile)
- Super Admin creates HODs on Admins page with required course assignment
- Quiz / attendance session CSV exports and unscoped report export helpers now filter by program `courseId`(s)
- Course-scoped roles no longer see the sidebar Program filter; header chip omits the “Editing” label
- Quiz Responses tab shows attempt count; clicking a submitted row opens answer review (admin/super_admin)
- No new environment variables

---


## 2026-09-07 — Course-admin ProgramFilter infinite-loop hotfix

**Apps affected:** admin

### Steps
1. Pull latest `disha` (or merge this fix)
2. Rebuild and redeploy admin SWA: Actions **Deploy DISHA Admin Portal to Azure SWA** (`azure-swa-admin-disha.yml`, `ref: disha`)
3. Hard-refresh the admin portal after deploy

### Notes
- Fixes React max update depth / minified #185 on course-admin login (locked filter effect was recreating filter state every render)
- Hardens locked program scope updates (stable id deps + skip setScope when unchanged)
- Heatmap skips fetch until range is inside program window bounds (avoids group-performance 400 race); PerformanceRangeFilter still clamps last-7
- Socket program-filter sync uses a stable courseIds key
- No API, migration, or environment variable changes

---

## 2026-09-07 — DISHA production cutover docs, password-preserving import, SWA workflows

**Apps affected:** api | student | admin

### Steps
1. Pull `disha` on VPS at `/var/www/html/PGDM2026`: `git pull`
2. Follow [`deploy/DISHA_PRODUCTION_DEPLOY.md`](./DISHA_PRODUCTION_DEPLOY.md) for stack, import, pm2, nginx, CloudBeaver, and SWA
3. For rollback to legacy: follow [`deploy/LEGACY_ROLLBACK.md`](./LEGACY_ROLLBACK.md); dispatch hosting-pinned SWA workflows
4. DISHA go-live frontends: run Actions **Deploy Admin/Student Portal to Azure SWA (DISHA)** (`ref: disha`)
5. Legacy frontends: existing Admin/Student SWA workflows now pin `ref: hosting`

### Notes
- `prisma:post-import-prod` / `db:import-prod` preserve copied passwords by default; optional `--reset-student-passwords` is local-only
- Do not use `--force-asm`, `--reset-student-passwords`, or `prisma:seed:dummy` on production cutover
- No new env var names required; use existing `.env.prod.example` templates

---

## 2026-09-07 — Dark theme soft dusk sibling revamp

**Apps affected:** admin | student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. In `student/`: `npm ci && npm run build`
4. Re-serve admin and student builds

### Notes
- Dark mode redesigned as a soft dusk sibling of light (clear surface elevation, quieter washes)
- Brand solid fills stay light-theme hexes (primary/destructive/brand-green/warning/success); no opacity dimming on destructive
- Outline/input surfaces use card/muted hierarchy instead of muddy `input/30`
- No API, migration, or environment variable changes

---

## 2026-09-07 — Home/profile rank tiles stay side-by-side on mobile

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build

### Notes
- Your rank / Group rank stay in two columns on mobile in program hero and profile
- No API, migration, or environment variable changes

---

## 2026-09-07 — Student page masthead redesign

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build

### Notes
- `PageHeader` is a brand masthead plate (green/blue rail + wash) shared by list pages
- `BrandBanner` toned down as a secondary motto strip; kickers no longer duplicate the masthead
- PageShell vertical rhythm tightened to `gap-5`
- No API, migration, or environment variable changes

---

## 2026-09-07 — Assessment take nav button alignment

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build

### Notes
- Previous stays left; Next/Submit stays right on assessment take (matches quiz take)
- No API, migration, or environment variable changes

---

## 2026-09-07 — Republish closed assessments

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build

### Notes
- Closed assessments can be republished from the list and detail pages (same pattern as quizzes/reflections)
- Student rules unchanged: only `published` + live window allows starting
- No API, migration, or environment variable changes

---

## 2026-09-07 — Remove 8-hour starts/ends window limit

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci` then restart API (`pm2 restart api` or equivalent)
3. In `admin/`: `npm ci && npm run build`
4. Re-serve admin build

### Notes
- Quizzes, assessments, and reflections no longer reject windows longer than 8 hours
- Still requires ends at ≥ 5 minutes after starts at, and both on the scheduled date
- No migration or environment variable changes

---

## 2026-09-07 — Student profile hero + page header polish

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Profile identity card matches home `program-hero` styling and course induction label
- Removed PageShell top accent stripe
- Shared `PageHeader` (kicker + title + description) on quizzes, reflection, assessments, leaderboard, attendance history, score history
- No API, migration, or environment variable changes

---

## 2026-09-07 — Student home program hero revamp

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Hero label uses the student’s course name (`{Course} Induction`, e.g. MBA Premium → MBA PREMIUM INDUCTION)
- Induction date range removed from the home hero card
- New `program-hero` background aligned with brand blues/greens and ActionCard accent bar
- No API, migration, or environment variable changes

---

## 2026-09-07 — Student action card visual revamp

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Shared `ActionCard` / `ActionCardStat` redesign: top accent, clearer hierarchy, labeled metric plates
- Quiz, reflection, assessment, and home dashboard cards show date, time window, questions, and duration more clearly
- No API, migration, or environment variable changes

---

## 2026-09-07 — Dev-only delete quiz attempts from Responses

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci` then restart API: `pm2 restart api` (or `systemctl restart pgdm-api`)
3. In `admin/`: `npm ci && npm run build` (dev UI only shows when Vite `DEV`; production builds omit the buttons)
4. Re-serve admin build if deploying admin

### Notes
- `POST /api/quizzes/admin/:id/attempts/delete` is blocked when `NODE_ENV=production`
- Wipes attempts (cascaded answers) and re-attempt grants so the student appears never to have started
- Admin UI: Delete (dev) on row / selected / all — only when `import.meta.env.DEV`
- No migration or environment variable changes

---

## 2026-09-07 — Mandatory notes and double confirm for quiz re-attempt/disqualify

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci` then restart API: `pm2 restart api` (or `systemctl restart pgdm-api`)
3. In `admin/`: `npm ci && npm run build`
4. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Re-attempt and disqualify/re-qualify require a non-empty note (server-validated)
- Two-step UI: options + note, then a warning confirmation before applying
- Cancelling the second dialog returns to the first form with no changes applied
- No migration or environment variable changes

---

## 2026-09-07 — Quiz disqualify notes and bulk actions

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Apply migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `admin/`: `npm ci && npm run build`
6. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- New column: `quiz_attempts.disqualified_note`
- New endpoint: `POST /api/quizzes/admin/:id/disqualify` (single/selected/all + optional note)
- Responses tab: Disqualify/Re-qualify selected and all; note shown under Flag when disqualified
- No environment variable changes

---

## 2026-09-07 — Quiz re-attempt on Responses (enneagram-style)

**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Apply migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `admin/`: `npm ci && npm run build`
6. Re-serve admin build (copy `dist/` to nginx root or reload)
7. In `student/`: `npm ci && npm run build`
8. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- New column: `reattempt_grants.mode` (`continue` | `restart`, default `restart`)
- Quiz detail Responses: single/bulk/all re-attempt with continue vs start over + optional note
- New quiz detail Re-attempts tab (shown once grants exist)
- Standalone `/admin/reattempt` page and nav item removed
- Closed quizzes with an in-progress attempt stay visible for Resume
- No environment variable changes

---

## 2026-09-07 — Professional user-facing error messages

**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci` (if deps unchanged, skip) then restart API: `pm2 restart api` (or `systemctl restart pgdm-api`)
3. In `admin/`: `npm ci && npm run build` then re-serve admin `dist/`
4. In `student/`: `npm ci && npm run build` then re-serve student `dist/`

### Notes
- No migration or environment variable changes
- Spreadsheet imports return clearer sheet-row/column guidance; assessment import collects all row issues (still imports nothing until the file is valid)
- Wrong file types now return HTTP 400 with actionable text (no longer a generic 500)

---

## 2026-09-07 — Assessment add-question row layout

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Set, No., and Add stay on one row from `md` up; stacked on mobile with Add full width
- No API, migration, or environment variable changes

---

## 2026-09-07 — Per-quiz allow previous questions

**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Apply migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `admin/`: `npm ci && npm run build`
6. Re-serve admin build (copy `dist/` to nginx root or reload)
7. In `student/`: `npm ci && npm run build`
8. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- New column: `quizzes.allow_previous` (default `false`)
- Admin create/manage: Allow previous toggle; off means students cannot go back
- Student start dialog warns when previous is disallowed; take UI hides Previous and gates Next until answered
- No environment variable changes

---

## 2026-09-07 — Smooth quiz and assessment answer selection

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Selecting an answer no longer triggers the global loading overlay or a full attempt refetch
- Selection updates optimistically in React Query cache; failed saves roll back
- Same fix applied to assessment take flow
- No API, migration, or environment variable changes

---

## 2026-09-07 — Export question banks (quiz, reflection, assessment)

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- New endpoints: `GET /api/{quizzes|reflections|assessments}/:id/questions/export.xlsx`
- Excel columns match each entity's Sample/Import format for cross-course re-import
- Reflection sample/import routes now enforce program scope (same as quiz/assessment)
- No Prisma migration or environment variable changes

---

## 2026-09-07 — Header brand mark horizontal layout

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Header BrandMark keeps ASM logo on the left and DISHA wordmark on the right at all breakpoints
- No API, migration, or environment variable changes

---

## 2026-09-07 — Review back and score history sections

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Review answers now has the same Back control; Back to summary only appears when opened from the quiz summary
- Score history is grouped by quiz, individual activity, group activity, and reflection
- No API, migration, or environment variable changes

---

## 2026-09-07 — Student nested-page back buttons

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Attendance history, score history, and mark-attendance now have a Back control
- Back uses in-app history when available, otherwise Home
- No API, migration, or environment variable changes

---

## 2026-09-07 — Student profile and assessments layout

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Profile and Assessments pages use the existing induction visual system (hero mesh, banners, empty states)
- No API, migration, or environment variable changes

---

## 2026-09-07 — Bolder DISHA wordmark

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Green DISHA BrandMark (and home hero label) uses Plus Jakarta Sans extrabold
- No API, migration, or environment variable changes

---

## 2026-09-07 — Optional specialization on student registration

**Apps affected:** api, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Registration and profile setup hide Specialization when the selected course has no active specializations
- Register / profile complete no longer require a specialization in that case
- No new Prisma migration or environment variables are required

---

## 2026-09-07 — Slim default student columns

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Students table now defaults to Name, Email, College email, Phone, Status, Registered, and Actions
- Other columns remain available from Columns → Configure Columns
- No new Prisma migration or environment variables are required

---

## 2026-09-06 — Speed up super-admin program switching

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Program changes now issue one coordinated query refresh instead of duplicate request waves
- Dashboard daily-score refreshes deduplicate concurrent work and cap date processing at two workers
- No new Prisma migration or environment variables are required

---

## 2026-09-06 — Invert sidebar program chevron

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- The collapsed program panel shows a down arrow; the expanded panel shows an up arrow

---

## 2026-09-06 — Stabilize header program picker

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- The header program picker now uses a non-modal popover, preserving the page scrollbar while open
- The menu matches the trigger width and aligns to its right edge

---

## 2026-09-06 — Student program isolation (course-college scoping)

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- Students only see and act on content for their assigned `courseId` (e.g. MBA_PREMIUM-IBMR vs MBA_PREMIUM-IPS)
- Attendance history, dashboard today quiz/assessment, and score history are course-filtered
- Quiz/assessment/reflection start and detail routes reject cross-course IDs with 404
- Group selection and profile completion cannot leave the student's program
- No new Prisma migration or env vars; student/admin frontend rebuild not required

---

## 2026-09-06 — Restore borderless ghost buttons

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Ghost buttons no longer use outline borders; selected admin row actions use explicit outlines and chairman status actions align to 40px icon controls

---

## 2026-09-06 — Outline marked row actions and solid destructive deletes

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Attendance / Quizzes / Reflections row actions marked for visibility now use `outline` (including export icon triggers)
- Attendance session Delete is last in the row action group and uses solid `destructive`
- Admin Delete actions use solid `destructive` (red background) instead of outline/ghost danger styling

---

## 2026-09-06 — Unify contextual control heights across admin and student

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Adjacent controls in the same form row, filter bar, table action cluster, toolbar, or dialog footer now share one height (40px regular / 32px compact groups)
- Admin table Activate/Deactivate and mixed icon+label action clusters use the default 40px button size to match neighboring icon buttons
- Admin pagination page-size select is compact (`h-8`) to match Previous/Next
- Student assessment/home CTAs and mentor password submit use a consistent 48px large CTA tier where those cards already used it
- Admin Textarea default minimum height aligned to `min-h-16` (same floor as student); longer fields can still opt into a larger minimum at the call site
- Intentional exceptions preserved: password-eye toggles inside inputs, time-picker popover controls, sidebar 36px groups, Tabs/ToggleGroup 36px segment tier, and matched mobile header icon pairs

---

## 2026-09-06 — Restore centered group performance heatmap

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-09-06 — API dev terminal controls (rs / q / Ctrl+C) and graceful shutdown

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- Production runtime gains graceful SIGINT/SIGTERM shutdown (HTTP, Socket.IO, Redis, Prisma) so the process exits cleanly
- Local `npm run dev` now uses `scripts/dev-control.mjs`: type `rs` + Enter to restart, `q` + Enter or Ctrl+C to quit
- No new env vars, migrations, or frontend rebuilds

---

## 2026-09-06 — Remove react-player from chairman video to optimize student build chunks

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build` then re-serve student `dist/`

### Notes
- Chairman video module is archived; the video player now uses a lightweight YouTube iframe instead of `react-player`
- Removed `react-player` dependency from `student/package.json` (and its heavy transitive deps `dash.js`, `hls.js`, etc.)
- Student build no longer produces oversized video-player chunks; largest chunks are back under the Vite warning limit
- Chairman page code is preserved for future re-enablement

---

## 2026-09-06 — Dependency audit fixes and full formatting pass

**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci` then restart API: `pm2 restart api` (or `systemctl restart pgdm-api`)
3. In `admin/`: `npm ci && npm run build` then re-serve admin `dist/`
4. In `student/`: `npm ci && npm run build` then re-serve student `dist/`

### Notes
- Updated API dependencies: `@prisma/client` and `@prisma/adapter-pg` to `^7.10.0`, `prisma` CLI to `7.10.0`
- Added `overrides` to pin safe transitive versions: `body-parser ^1.20.6` and `qs ^6.16.0`
- Remaining `npm audit` issues in `api/` are inside the Prisma CLI toolchain (`deepmerge-ts`, `mysql2`); fixing them requires a breaking Prisma downgrade to `6.19.3`, so they are left untouched
- Full Prettier formatting pass across all three apps
- Refactored shared hooks and helper functions into dedicated files (`use-*`, `*-utils.ts`) and fixed all `react-refresh/only-export-components` and `react-hooks/exhaustive-deps` warnings in `admin/` and `student/`; no functional behavior changes

---

## 2026-09-06 — Anti–muscle-memory Delete placement

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build` then re-serve admin `dist/`

### Notes
- Delete confirm in `ConfirmDialog` (labels matching “delete”) renders Confirm left / Cancel right via `flex-row-reverse`
- Compact Edit+Delete action rows put Delete leftmost the same way; `DeleteUserDialog` footer unchanged

---

## 2026-09-06 — Header college–course edit selector for Super Admin

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build` then re-serve admin `dist/`

### Notes
- Header shows active edit program (`College · Course`); Super Admin can switch among sidebar-filter offerings without shrinking the multi-college filter
- Create-form `ProgramTargetFields` options are limited to the current filter selection

---

## 2026-09-06 — Groups card Delete icon-only (overflow fix)

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build` then re-serve admin `dist/`

### Notes
- Card footer Delete is icon-only with `aria-label` so Edit+Delete fit in bento cards; layout rule in `.cursor/rules/compact-destructive-actions.mdc`

---

## 2026-09-06 — Align Input height with default Button (h-10)

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build` then re-serve admin `dist/`
3. In `student/`: `npm ci && npm run build` then re-serve student `dist/`

### Notes
- Input default height is now `h-10` (matches default Button / SelectTrigger); icon Button size is `size-10` for side-by-side search rows

---

## 2026-09-06 — Fill Socket.IO emit gaps across mutations

**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci` then restart API: `pm2 restart api` (or `systemctl restart pgdm-api`)
3. In `admin/`: `npm ci && npm run build` then re-serve admin `dist/`
4. In `student/`: `npm ci && npm run build` then re-serve student `dist/`

### Notes
- Adds missing `invalidate` / domain emits for reattempts, attendance record delete, reflections (CRUD/bulk/points/submit), assessments CRUD/reset, activities CRUD/scores, settings, groups, and student password reset/delete
- Admin heatmap and day-wise trend use socket-aware polling fallback intervals
- Ensure `/socket.io/` nginx WebSocket proxy remains deployed from the Socket.IO rollout

---


**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci` then restart API: `pm2 restart api` (or `systemctl restart pgdm-api`)
3. In `admin/`: `npm ci && npm run build` then re-serve admin `dist/`
4. In `student/`: `npm ci && npm run build` then re-serve student `dist/` (client type sync only)

### Notes
- `attendance:marked` now includes `recordId`, `studentName`, and required `presentCount`
- Admin projector/session/chip patch live count and name flash from the socket event; HTTP poll is fallback only (2s offline / 15s when connected)
- Ensure `/socket.io/` nginx WebSocket proxy is already deployed from the Socket.IO rollout

---

## 2026-09-06 — Add ESLint + root check/verify validation scripts

**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. In `admin/`: `npm ci`
4. In `student/`: `npm ci`
5. Rebuild frontends when deploying UI: `npm run build` in `admin/` and `student/`
6. Restart API only if also deploying API code changes: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- DevDependencies only (ESLint toolchain). No new runtime env vars.
- Local/CI validation: from repo root `npm run check` (typecheck + lint + format) or `npm run verify` (+ builds + api tests).

---

## 2026-09-06 — Add Socket.IO real-time updates

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. In `student/`: `npm ci && npm run build`
4. In `admin/`: `npm ci && npm run build`
5. Confirm `REDIS_URL` is set in the API env (used for the Socket.IO Redis adapter; without it the server falls back to in-memory / single-instance only).
6. Update nginx for Socket.IO (see `deploy/nginx/api.pgdm.http2.conf.example` — new `location /socket.io/` block with WebSocket upgrade headers):
   ```bash
   # Preferred: copy the full example over the live site config (review first if you have local edits)
   sudo cp /var/www/html/PGDM/deploy/nginx/api.pgdm.http2.conf.example /etc/nginx/conf.d/api.pgdm.http2.conf

   # Or: manually insert the /socket.io/ location block from the example into
   # /etc/nginx/conf.d/api.pgdm.http2.conf (place it before the catch-all location /)
   ```
7. Test and reload nginx:
   ```bash
   sudo nginx -t
   sudo systemctl reload nginx
   ```
8. Restart API: `pm2 restart api` (or `systemctl restart pgdm-api`)
9. Re-serve student and admin static builds (Azure SWA or nginx root)
10. Smoke-check: open browser DevTools → Network → filter `socket.io` on student or admin; confirm a WebSocket (or polling) connection to `https://api.pgdminduction.nextgeninnov8.com/socket.io/`

### Notes
- Student/admin production builds set `VITE_API_URL` to the API origin, so Socket.IO connects directly to the API (not via SWA). Ensure CORS allows the SWA origins and nginx exposes `/socket.io/`.
- If WebSocket is blocked, Socket.IO falls back to long-polling automatically.
- CloudBeaver’s existing `/cloudbeaver` upgrade handler does not conflict with Socket.IO’s `/socket.io` path.
- The catch-all `location /` does **not** set `Upgrade` / `Connection` headers; the dedicated `/socket.io/` block is required for reliable WebSockets.

---

## 2026-09-06 — Fix present-mode realtime updates (program scope on display window)

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Root cause: `/admin/attendance/:id/display` sat outside `ProgramScopeProvider`, so status polls omitted `collegeId`/`courseId` and failed for super admins after multi-college scoping (QR still showed from localStorage).
- Display and leaderboard projector routes now wrap `ProgramScopeProvider`.
- Stored QR also freezes college/course ids used by status polls.
- Restored React Query `refetchInterval` (2s) with `refetchIntervalInBackground` like the working commit.
- Name flash is fixed to the bottom-right of the viewport so the QR stays clear.

---

## 2026-09-06 — Present mode background polling for live attendance popups

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Restore the Sonner toast that fires when a new record appears in `recentMarks` (`{studentName} just marked attendance in {sessionName}`).
- Name flash sits bottom-right of the present-mode viewport so the QR stays fully visible.
- Keep polling so the projector window keeps fetching session status.

---

## 2026-09-06 — Mobile attendance WebView guard and permission recovery

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Global WebView roadblock on app load detects WhatsApp, Instagram, Discord, Telegram, and generic in-app browsers
- Android: intent button opens the current page in Chrome / default browser
- iOS: Safari share-sheet instructions plus Copy Link button
- Attendance permission probe is now triggered by the primary **Check in** / **Scan QR code** button
- Permission recovery UI restyled as a native utility card with status badges and numbered OS-specific steps

---

## 2026-09-06 — Program filter expand/collapse all courses

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build

### Notes
- Expand all / Collapse all toggles every course’s college list in the sidebar Program panel

---

## 2026-09-06 — Collapsible program filter panel (manual college select)

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Sidebar Program block collapses via header; active summary stays visible when collapsed
- Course row expands colleges only — no select-all; colleges stay checkbox-manual

---

## 2026-09-05 — Program-scoped multi-device toggles and per-role sign-out

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci` then restart API (`pm2 restart api` or equivalent)
3. In `admin/`: `npm ci && npm run build` then re-serve the admin static build

### Notes
- New course settings: `multiDeviceMaster`, `multiDeviceStudent`, `multiDeviceMentor`, `multiDeviceAdmin` (default OFF)
- Multi-device for a role requires master AND that role’s toggle both ON; otherwise new login kicks prior sessions
- Settings → Sessions: per-role Sign out buttons + `POST /api/admin/emergency/sign-out-role`
- Saving Sessions-card toggles (including freeze) signs out affected roles for that course
- Super admin / chairman are not included in program-scoped sign-out

---

## 2026-09-05 — Sign out all is program-scoped

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci` then restart API (`pm2 restart api` or equivalent)
3. In `admin/`: `npm ci && npm run build` then re-serve the admin static build

### Notes
- Emergency sign-out only affects students, course admins, and mentors for the selected college/course
- Program admins are limited to their assigned course; super admins follow the active program scope filter
- Only the device that runs Sign out all stays signed in; the actor’s other devices are revoked too (API returns a fresh access token)
- Freeze logins remains per-course settings (unchanged)

---

## 2026-09-05 — Allow multi-device login (no kick on new sign-in)

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- Login no longer increments `session_version` — same user can stay signed in on projector + phone
- Existing sessions still end on password change, account deactivation, or Settings → emergency Sign out all (program-scoped)

---

## 2026-09-05 — Import never drops legacy (read-only)

**Apps affected:** api (scripts / docs)

### Steps
1. Pull latest code: `git pull`
2. Use `npm run db:import-prod` (no `--sql` / `--skip-restore` — those flags were removed)
3. Follow [`deploy/DISHA_FRESH_VPS_SETUP.md`](./DISHA_FRESH_VPS_SETUP.md) for VPS cutover

### Notes
- `scripts/import-prod-to-disha.mjs` no longer contains DROP/CREATE on `induction-postgres`
- Legacy is read-only; only DISHA tables are truncated/reloaded
- Do not run `prisma:seed:dummy` on production

---

## 2026-09-05 — Fresh DISHA VPS setup runbook

**Apps affected:** api (docs / ops)

### Steps
1. Follow [`deploy/DISHA_FRESH_VPS_SETUP.md`](./DISHA_FRESH_VPS_SETUP.md) on the VPS
2. Run `npm run db:import-prod` (legacy read-only)
3. Do not run `prisma:seed:dummy` on production

### Notes
- Brings up DISHA on 5435 / 6380 / 8979 beside running legacy
- Dual-college PGDM clone + catalog seed + `superadmin@disha.internal`

---

## 2026-09-05 — Dual-college PGDM legacy → DISHA import

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. Ensure DISHA stack is on ports **5435** (Postgres), **6380** (Redis), **8979** (CloudBeaver); leave legacy containers/ports unchanged
3. Take a read-only dump from legacy (do not write to legacy)
4. In `api/`: `npm ci`
5. Point `DATABASE_URL` at DISHA; set `DISHA_IMPORT_OK=1` for cutover scripts under production NODE_ENV
6. Migrate: `npx prisma migrate deploy`
7. Load dump into DISHA (data-only copy), then:
   - `BACKFILL_CLONE_PER_COLLEGE=1 npx tsx prisma/backfill-multi-course.ts`
   - `npm run prisma:post-import-prod`
   - `npm run prisma:seed:catalog`
8. Restart API service: `pm2 restart api` (or equivalent)
9. Rebuild/re-serve admin + student if needed
10. Smoke-test admin filter **PGDM → IBMR** and **PGDM → IIBR**

### Notes
- Do **not** run `prisma:seed:dummy` on production
- Do **not** use `BACKFILL_FORCE_ASM_PGDM` for this cutover
- Students → `Test@1234`; legacy admin passwords unchanged; `superadmin@disha.internal` / `SuperAdmin@123`
- Local rehearsal: `npm run db:import-prod`

---

## 2026-09-05 — Guard dashboard dates before induction start

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Stops 400 spam when “today” is before the selected program’s start date
- Dashboard / heatmap / trend show a “starts on …” message instead of polling invalid ranges

---

## 2026-09-05 — Course-first program filter (Course → Colleges)

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Sidebar Program picker is Course → Colleges; multi-select colleges under one course name
- Dashboard / reports / leaderboards receive all selected college course UUIDs

---

## 2026-09-05 — Viewport-centered loading spinners

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Program switch and brand loading overlays use `fixed inset-0` so the spinner stays in the visible viewport

---

## 2026-09-05 — Unified single-course nested program picker

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Sidebar uses one nested Program picker (single course) on all pages
- College/course dropdown “Program scope” control removed

---

## 2026-09-05 — Fix multi-program filter calculations

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci` (if lockfile changed) then restart API: `pm2 restart api` (or `systemctl restart pgdm-api`)
3. In `admin/`: `npm ci && npm run build`
4. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Multi-course leaderboards stamp per-row `quizCount` (no summed 11/66 denominators)
- Heatmap, daywise trend, group matrix, and program window use all selected courses
- Export and groups list respect multi `collegeIds`/`courseIds` filter

---

## 2026-09-05 — Opaque sticky table columns

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Sticky columns use solid `var(--card)` (opaque hover mix) so scrolled cells no longer show through

---

## 2026-09-05 — Table corner clip + sticky/hover surface fix

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Table wrappers use `overflow-hidden` so rounded borders clip again
- Table surface `bg-card`; sticky columns match hover (`bg-muted/50`)

---

## 2026-09-05 — Responsive table-only mobile (no RecordCard swap)

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Admin lists no longer swap to RecordCard on mobile; same Table at all breakpoints
- Table primitive: contained horizontal scroll, mobile cell dividers, denser padding, optional stickyFirst/minWidth
- Student Table gains the same scroll wrapper and mobile polish

---

## 2026-09-05 — Table cell content-type alignment

**Apps affected:** student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- `TableHead` / `TableCell` support `align` + `wrap`; text left+wrap, numbers right, badges/actions stay centered

---

## 2026-09-05 — Remove student initials avatars from tables

**Apps affected:** student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Leaderboard / dashboard tables show student name only (no initials chip)

---

## 2026-09-05 — Dark theme active page/tab contrast

**Apps affected:** student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Dark `--muted` and `--sidebar-accent` raised for visible active tab/nav vs track
- Active `TabsTrigger` uses a stronger dark surface + ring

---

## 2026-09-05 — TabsList / TabsTrigger cylindrical radius

**Apps affected:** student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- `TabsList` and `TabsTrigger` use `rounded-full` so outer track and inner pills stay parallel

---

## 2026-09-05 — Three-state table header sort (asc → desc → default)

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Sortable column headers cycle ascending → descending → reset to the page default sort

---

## 2026-09-05 — Ghost button variant outline border

**Apps affected:** student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- `variant="ghost"` buttons now include a `border-input` outline in both apps

---

## 2026-09-05 — Archive destructive wipe seed (no npm entry)

**Apps affected:** api (tooling only)

### Steps
1. Pull latest code
2. No runtime deploy steps — local/tooling change only
3. Do **not** run archived wipe against production or DISHA data with real students

### Notes
- Removed `npm run prisma:wipe:seed` and `npm run db:reset`
- Removed Prisma config `migrations.seed` auto-hook
- Wipe script moved to `api/prisma/archive/wipe-seed.ts` — manual only: `npx tsx prisma/archive/wipe-seed.ts`
- Additive seeds unchanged (`prisma:seed:catalog`, `prisma:seed:production`, etc.)

---

## 2026-09-05 — Normalize DISHA branch: single-project local stack

**Apps affected:** api (local tooling / env examples)

### Steps
1. Pull latest code on VPS only when cutting over this branch — local-only until then
2. Local: copy `api/.env.dev.example` → `api/.env.dev` (and root `.env.dev.example` → `.env` if needed)
3. Remove obsolete `api/.env.disha` if present (no longer loaded)
4. Start stack: `npm run db:stack:up` (Postgres **5435**, Redis **6380**, CloudBeaver **8979**)
5. `npm run db:migrate` then `cd api && npm run dev`

### Notes
- Dual-profile `.env.disha` / `APP_PROFILE` / `*:disha` npm scripts removed
- Default local/prod example DB identity is `disha_induction` on host port **5435**; CloudBeaver upstream **8979**
- Legacy induction compose (`docker-compose.yml` / 5433) is unused by npm scripts on this branch — leave legacy containers alone for hosting-branch rollback
- See `deploy/LOCAL_DEV.md`

---

## 2026-09-05 — Scrollbar corner fix for rounded overflow containers

**Apps affected:** student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build

### Notes
- CSS-only: transparent scrollbar track, Chromium track end-insets, and hidden classic scrollbar buttons; no API/env/migration

---

## 2026-09-04 — Redis rate limiting + global loading spinner

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. Start Redis (localhost only): `docker compose up -d redis`
3. Add to API env (`api/.env.prod` or equivalent):
   - `REDIS_URL=redis://127.0.0.1:6379`
   - Optional: `API_MAX_CONCURRENT=100` (in-flight `/api` cap before 503)
   - Optional: `PG_POOL_MAX=30` (unchanged default)
4. In `api/`: `npm ci`
5. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
6. In `student/`: `npm ci && npm run build`
7. Re-serve student build
8. In `admin/`: `npm ci && npm run build`
9. Re-serve admin build

### Notes
- Redis is required for shared rate-limit counters; without `REDIS_URL` the API falls back to in-memory limits and logs a warning
- Clients auto-retry 429/503 for up to 30s with a blocking “Please wait while we process your request...” overlay; users never see “rate limit exceeded”
- Local DISHA stack: Redis on host `6380` — ensure `REDIS_URL=redis://127.0.0.1:6380` in `api/.env.disha`; `npm run db:disha:up` / `db:disha:stack:up` now starts Redis with Postgres
- Production/legacy compose still uses Redis on `6379` (`REDIS_URL=redis://127.0.0.1:6379`)
- No Prisma migration

---

## 2026-09-04 — Attendance check-in mode + campus location presets

**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `admin/`: `npm ci && npm run build`
6. Re-serve admin build
7. In `student/`: `npm ci && npm run build`
8. Re-serve student build

### Notes
- New `AttendanceSession.markMode` (`qr` | `check_in`) and mark source `check_in`
- Location check-in requires course geofence enabled; activate check-in does not issue QR tokens
- Switching check_in → QR clears tokens and deactivates until Activate QR again
- Global `CampusLocationPreset` catalog: super_admin CRUD; all admins can pick presets on Settings Campus card
- Admin projector “Just marked” announcements moved to footer (no Sonner toast over QR)

---

## 2026-09-04 — Attendance QR rotate/deactivate auto-sync

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build

### Notes
- Rotate all QRs bumps `qrGeneration`; other same-course admin screens and projector windows poll status and refresh the displayed QR automatically
- Deactivate clears stored QRs and closes projector displays on other admin devices within ~2s
- Fixed projector sync preferring shared `localStorage` over per-tab `sessionStorage`

---

## 2026-09-04 — Settings Save bar floats on viewport

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build

### Notes
- Unsaved-changes Save bar is portaled to `document.body` so it stays fixed at the bottom of the screen while scrolling Settings
- Settings (including campus geofence) are already per-course; Settings page now refetches by selected course so coordinates switch with program scope
- Attendance is course-scoped (QR mark rejects cross-course sessions); student app now shows a clear “Wrong course QR” message before calling the API

---

## 2026-09-04 — Student leaderboard marks note

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build

### Notes
- Leaderboard page shows a short note that marks come from quiz, reflection, and activity attempts/submissions
- Student and mentor score-breakdown dialogs include a Reflection scores section (sorted by date), matching admin

---

## 2026-09-04 — Leaderboard score breakdown: reflections + date sort

**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build
6. In `student/`: `npm ci && npm run build`
7. Re-serve student build

### Notes
- Student/group score history APIs now include reflection points and sort quiz/activity/reflection rows by date
- Admin leaderboard breakdown dialog shows a Reflection scores section
- Student score history page shows reflection entries in totals and timeline

---

## 2026-09-04 — Program filter, chairman colleges, settings sticky save

**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build
6. In `student/`: `npm ci && npm run build`
7. Re-serve student build

### Notes
- `GET /api/colleges/all` allows chairman (read-only) so program filter options load
- Program filter Reset no longer flashes Apply; summary badge sits above college/course selects
- Settings shows a sticky Save bar only while the form is dirty
- Student leaderboard hides lone Today/Overall labels when only one period is enabled

---

## 2026-09-04 — Super Admin password confirm + role checks

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- Destructive actions (college purge, etc.) confirm password for `super_admin` as well as `admin`
- Auth middleware uses live DB role so promotions apply without re-login
- Super Admin included in reflection/assessment/student list admin branches

---

## 2026-09-04 — Attendance course boundary hardening

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- Student QR mark already rejected cross-course sessions; admin mark and roster/status now enforce the same `courseId` boundary
- Quiz/assessment “attendance marked today” checks only sessions for the student’s course
- Local multi-college work uses DISHA DB (5435) only; legacy induction (5433) is unchanged

---

## 2026-09-04 — Super Admin, course-scoped admins, leaderboard toggles, quiz disqualify

**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `admin/`: `npm ci && npm run build`
6. Re-serve admin build (copy `dist/` to nginx root or reload)
7. In `student/`: `npm ci && npm run build`
8. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Migrations: `QuizAttempt.disqualified` (+ audit fields) and `AdminRole.super_admin` + `AdminUser.course_id`
- Seed creates IBMR / IIBR / IPS college–course catalog; first seeded portal user is `super_admin`
- College-scoped `admin` users are locked to one course; Super Admin must pick college+course for writes
- Student portal leaderboard settings now include Individual/Group × Today/Overall (per course)
- Disqualified quiz attempts stay visible for audit but are excluded from boards and daily scores

---

## 2026-09-02 — Phase 4 API program scope enforcement

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- Admin API calls now require `collegeId` and `courseId` query params on scoped routes (settings, reports, content CRUD, attendance, etc.)
- Student registration requires `courseId`; public `/colleges` and registration-policy endpoints updated
- No new Prisma migration or env vars

---

## 2026-09-02 — Admin multi-course program scope UI

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Admins must select college + course in the header before scoped pages load; scope is stored in browser `localStorage` key `disha.admin.programScope`
- Chairman video nav/settings removed from admin UI; courses CRUD added under Colleges
- No new API env vars or migrations

---

## 2026-09-02 — Thread courseId / ProgramScope through report and leaderboard libs

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- Route handlers must pass `ProgramScope` / `courseId` into updated lib functions (admin reports, leaderboards, daily score refresh)
- No new Prisma migration or environment variables

---

## 2026-09-02 — Fix daily score transaction timeout on reports

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- Reports that backfill daily scores for large cohorts no longer hit Prisma P2028 (5s transaction timeout)

---

## 2026-09-02 — Admin can change student college and course

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Edit student dialog and bulk edit now support changing college and course for registration corrections
- Changing program scope clears group and specialization when they no longer match

---

## 2026-09-02 — Permanent college delete with password confirmation

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- New admin action: **Colleges → trash icon** permanently deletes a college and all scoped data (courses, students, quizzes, etc.) after admin password confirmation
- **Deactivate** remains a soft hide for registration; **Delete** is irreversible

---

## 2026-09-02 — DISHA multi-college transition (schema, UI, cutover runbook)

**Apps affected:** api, admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. **Follow full procedure:** [`deploy/DISHA_MULTI_COLLEGE_CUTOVER.md`](DISHA_MULTI_COLLEGE_CUTOVER.md)
3. Summary: create `disha-induction` DB → `npx prisma migrate deploy` → `npx tsx prisma/backfill-multi-course.ts` → switch `DATABASE_URL` → restart API → rebuild admin + student
4. Regenerate attendance QR sessions after deploy (prefix `DISHA1` + `courseId`)

### Notes
- Old production database preserved for rollback; see runbook section 8
- No new env var names; `DATABASE_URL` target changes only during cutover
- Chairman onboarding archived; attendance QR format breaking change — plan maintenance window

---

## 2026-09-01 — Multi-course schema (DISHA Phases 1–5 API foundation)

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. On new/cutover DB only: `npx tsx prisma/backfill-multi-course.ts`
5. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- Adds `courses`, `course_program_settings`, and nullable `course_id` FKs on students, groups, content, specializations, attendance
- Admin scoped routes require `collegeId` and `courseId` query params; registration requires `courseId`
- Attendance QR prefix is `DISHA1` with course binding — regenerate QRs after cutover
- Run backfill after migrate on cutover DB; do not run backfill against production without explicit cutover plan

---

## 2026-09-01 — Delete assessment attempt from admin results

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-29 — Quiz answer review and reflection points scoring

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `student/`: `npm ci && npm run build`
6. In `admin/`: `npm ci && npm run build`
7. Re-serve student and admin builds (copy each `dist/` to nginx root or reload)

### Notes
- Reflection submissions with no assigned points stay **pending** in daily scores until admin grades via the Responses table or Import points
- Enable **Show answers after submit** on each quiz for students to review submitted vs correct answers
- After deploy, trigger a daily score refresh if needed by re-saving reflection points or restarting API after migration

---

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- No API restart, dependencies, environment variables, or Prisma migration

---

## 2026-08-29 — Unified daily performance scoring (production fix)

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. Recompute daily scores for all reportable days (from `api/`):
   ```bash
   node -e "import('./dist/lib/daily-score-engine.js').then(async m => { const y = await m.listReportableYmds(new Date().toISOString().slice(0,10)); await m.ensureDailyScoresForDates(y); console.log('Done', y.length); })"
   ```
5. In `admin/`: `npm ci && npm run build`
6. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- **Single source of truth:** heatmap, group matrix, group detail, and dashboard trend all read from `GroupDailyPerformance` (same weights via `approvedWeights`)
- **Reflection points pending:** uses submission-rate fallback for scoring; tooltip/matrix still show Pending until points are imported
- **Daily total pending:** only when activity marks are missing (not reflection points)
- **Trend chart:** Total and Reflection lines continuous; Total gaps only on true activity-pending days
- **Student Report:** group activity marks excluded from individual student daily scores (individual marks only)
- Includes dashboard day-wise trend feature and heatmap blank-cell fix from earlier today
- No new env vars and no Prisma migration

---

## 2026-08-29 — Fix heatmap blank cells when reflection points pending (superseded)

**Apps affected:** api

Superseded by **Unified daily performance scoring** entry above.

---

## 2026-08-29 — Dashboard day-wise performance trend (superseded)

**Apps affected:** api, admin

Superseded by **Unified daily performance scoring** entry above.

---

## 2026-08-27 — Portal Rank page matches admin leaderboard (no KPIs)

**Apps affected:** api, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Student and mentor Rank pages now show Top 5, Bottom 5, and full table (same data as admin, without KPI cards)
- New endpoint: `GET /api/students/me/group-history` for student own-group score breakdown
- Row click opens score breakdown for self (student) or group members / own group (mentor)
- No new env vars and no Prisma migration

---

## 2026-08-27 — Student Report day-wise score trend chart (superseded)

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Superseded by Dashboard day-wise trend (2026-08-29); student history dialog is table-only again
- No new env vars and no Prisma migration

---

## 2026-08-27 — Enneagram readings show Yes count only

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)
6. In `admin/`: `npm ci && npm run build`
7. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Readings cells show obtained Yes only (e.g. `19`), not obtained/total
- No new env vars and no Prisma migration

---

## 2026-08-27 — Enneagram report polish and assessment Results UX

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)
6. In `admin/`: `npm ci && npm run build`
7. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Readings cells show Yes as obtained/total (e.g. `19/20`); radar still uses raw Yes counts
- Admin Results: row click opens the report; search shrinks with a clear-filter button
- No new env vars and no Prisma migration

---

## 2026-08-27 — Enneagram readings show numbers 1–9, not type names

**Apps affected:** student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Readings table column is **Enneagram Number** (colored 1–9 badges); type names remain on the radar chart and analysis tables
- No API, migration, or env changes

---

## 2026-08-27 — Assessment take polish (complete report, re-attempt, prune)

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `student/`: `npm ci && npm run build`
6. Re-serve student build (copy `dist/` to nginx root or reload)
7. In `admin/`: `npm ci && npm run build`
8. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- New column: `assessments.allow_previous` (default false)
- Reports are stored only when every statement is answered; incomplete timer expiry keeps answers
- Admin re-attempt: continue vs start over (all / selected / one student)
- No new env vars

---

## 2026-08-27 — Remove assessment Type column

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Statement import/template columns are **Set, No., Statement** only
- Enneagram scoring still uses No. 1–9 internally; Type is no longer accepted or shown
- No new env vars and no Prisma migration

---

## 2026-08-27 — Create Enneagram assessment (81 statements)

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Seed the assessment: `npm run prisma:seed:enneagram`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- Creates a published **Enneagram** assessment: 81 Yes/No statements (9 sets × 9), 20-minute overall timer
- Question No. maps to Enneagram type 1–9; optional Type column still overrides
- Seed is additive: skips replacing questions if attempts already exist; republishes today's IST window when 81 statements are already present
- No new env vars and no Prisma migration

---

## 2026-08-27 — Assessment module (Enneagram first)

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `student/`: `npm ci && npm run build`
6. Re-serve student build (copy `dist/` to nginx root or reload)
7. In `admin/`: `npm ci && npm run build`
8. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- New Prisma models: `assessments`, `assessment_questions`, `assessment_attempts`, `assessment_responses`
- New npm dependency: `recharts` in `student/` and `admin/` (radar chart)
- No new environment variables
- Assessments do not affect leaderboards or daily scores
- Import Enneagram statements from Excel (Set, Question No, Statement, optional Type)

---


**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Sync `defineConfig` (no async LAN probe) so `tsc -b` / prod builds stay green
- Local dev keeps `allowedHosts: true`, LAN `host`, proxy to `127.0.0.1:3001`, Windows-safe proxy agent; student keeps mkcert + wss HMR for `serve` only

---

## 2026-08-26 — Group Attendance Summary visual polish

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Layout and position of the summary card are unchanged; only table styling

---

## 2026-08-26 — Attendance Exceptions list visual polish

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Layout and position of the exceptions card are unchanged; only list styling

---

## 2026-08-26 — Student performance dialog: full induction window, labels only

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Row-click dialog ignores report timeline; shows every day from induction start through today with Present/Absent-style labels only

---

## 2026-08-26 — Student performance dialog: categorical vs % by timeline

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Single-day Student Report filter shows Present/Absent-style labels in the row dialog; date ranges show daily % from `StudentDailyPerformance`

---

## 2026-08-26 — Student Summary: drop Rank; restore Mentor and Registration Date

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration

---

## 2026-08-26 — Student Report matrix table; remove Overview / Group / Quiz report tabs

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Student Report summary now range-averages `StudentDailyPerformance` (same columns as Group Detail + Group)
- Row click opens day-wise performance dialog for the selected from–to range
- Reports nav default is Student Report; Overview / Group Report / Quiz Report tabs removed from admin UI
- `GET /api/reports/overview` remains on the API but is unused by admin after this change

---


**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- No new env vars and no Prisma migration
- Dashboard heatmap scores attendance days live again (same behaviour as commit `654bb755`); it no longer depends on stored `GroupDailyPerformance` rows

---

## 2026-08-25 — CORS allows every app origin listed in env

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- No new env vars and no Prisma migration
- `CORS_ORIGIN`, `STUDENT_APP_URL`, and `ADMIN_APP_URL` are all treated as allowed browser origins
- Localhost entries also allow `127.0.0.1`, `[::1]`, and every LAN IP on the same port (http and https for Vite 5173/5174)

---

## 2026-08-25 — Show college on attendance roster and session export

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Attendance roster lists college next to group; Excel/CSV session export adds a `college` column

---

## 2026-08-25 — Attendance Report day-wise student dialog

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- `GET /api/reports/attendance?studentId=<uuid>` returns day-wise P/A from induction start through today

---

## 2026-08-25 — Overview Student Report lists all students

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Student Report snapshot on Overview shows the full ranked student list in an inner-scroll table (same pattern as Attendance Report group summary)

---



**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Reports tabs wrap in 2/3 columns on narrow widths so labels no longer overlap

---

## 2026-08-24 — Reports overview 2x2 snapshots

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Overview adds Student / Quiz / Reflection / Activity snapshot cards; quiz, reflection, and activity show a not-conducted message when none exist in the date filter
- No env vars or Prisma migration

---



**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No API restart, env vars, or Prisma migration
- Search fields fill remaining width; Clear filters (FilterX) is on list pages with search + filters

---

## 2026-08-24 — Overall attendance % uses all induction days

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Attendance % (Overall) is days present ÷ all session days from induction start through today
- Late joiners are not marked Absent before they registered; those days still lower overall %

---

## 2026-08-24 — Attendance Report filter bar

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No API restart, env vars, or Prisma migration
- Search field fills remaining width; Clear filters resets search, group, and status

---

## 2026-08-24 — Center table cell content

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Table headers and cell values now default to center alignment

---

## 2026-08-24 — Late registrants are not marked absent before joining

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Last 4 Days shows n/a (not registered) instead of A for days before a student’s registration date
- Overall % still ignores those days

---

## 2026-08-24 — Last 4 Days shows today first

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Last 4 Days order is Today, Yesterday, then the two earlier days

---

## 2026-08-24 — Fix attendance report overall day counts

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Attendance % (Overall), Days Present, and Days Absent now use calendar days from induction start through today

---

## 2026-08-24 — Leaderboards default to Overall

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Leaderboards now open on Overall (All quizzes) instead of Daily
- Choosing a specific quiz still switches to Daily

---

## 2026-08-24 — Group Matrix and Group Detail reports

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `admin/`: `npm ci && npm run build`
6. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- New tables `group_daily_performances` and `student_daily_performances`
- Dashboard heatmap now reads the same persisted daily scores as Group Matrix
- Weightage uses the four approved scenarios; missing activity marks show Pending, not 0%

---

## 2026-08-24 — Unify leaderboard score, total, and percentage

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Group boards rank by percentage; Total / Score / Percentage match the dashboard
- Leaderboards Daily + All quizzes aggregates today’s quizzes (`quizId=all`); omitting `quizId` still auto-resolves one quiz for the student app
- Reports overall Score / Rank are as-of the selected `to` date, same as the dashboard snippets


**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Set Induction start/end under Admin Settings
- New `GET /api/reports/program-window`
- Heatmap skips Sundays; weekdays score when attendance exists; weights follow quiz/activity rules

---

## 2026-08-22 — Hide Windows scrollbar arrows globally

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- No API restart, env vars, or Prisma migration
- Custom `::-webkit-scrollbar` width was forcing classic Windows arrows; arrows are hidden on every scrollable surface

---

## 2026-08-22 — Attendance Report exception list scroll

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No API restart, env vars, or Prisma migration
- Group summary and exception lists share a fixed height with inner scroll

---

## 2026-08-22 — Day-wise group performance heatmap

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- New `GET /api/reports/dashboard/group-performance?from=&to=`
- Heatmap is live-calculated; leaderboards are unchanged

---

## 2026-08-22 — Reflections batch submit, sign-out-all freeze, chairman role

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `student/`: `npm ci && npm run build`
6. Re-serve student build
7. In `admin/`: `npm ci && npm run build`
8. Re-serve admin build

### Notes
- New Prisma enum value `chairman` on `AdminRole`
- No new env vars
- Settings key `nonAdminLoginsFrozen` is stored in `system_settings` (no extra migration)
- Sign out all lives on Settings and requires the acting admin password
- After freeze, lift it from Admin Settings. Administrators can always sign in.

---



**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- New `GET /api/reports/attendance` and export type `attendance-report`
- Overview still offers the session matrix export (`type=attendance`)

---



**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Present/Absent/Attendance % show previous-period delta; Absent uses inverted (red for increase) colors

---

## 2026-08-21 — Fix Student Report mentor filter 500

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- No new env vars and no Prisma migration
- Mentor is related through `Group.mentor` (FK on admin user), not `Group.mentorId`

---



**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Reports header date chip opens the timeline picker
- Report scores, ranks, and attendance use events inside the selected From–To range
- Dashboard as-of-To scoring is unchanged

---



**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Reports uses the dashboard From–To clock; Student Report KPIs match dashboard formulas
- Existing Students/Groups page exports stay unfiltered unless `from`/`to` are passed

---



**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Dashboard group ranking uses percentage then faster submission; `/admin/leaderboards` is unchanged

---

## 2026-08-21 — Dashboard quiz and reflections vs present

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Quiz Participation and Reflections Submitted use students present in the selected window, not the full roster

---

## 2026-08-21 — Onboarding skip and attendance QR sync

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `student/`: `npm ci && npm run build`
6. Re-serve student build (copy `dist/` to nginx root or reload)
7. In `admin/`: `npm ci && npm run build`
8. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars
- Migration adds `attendance_sessions.qr_generation` for live QR rotation sync
- Students with a group skip group selection after login; GROUP_LOCKED returns to the dashboard
- Rotate all QRs / deactivate now update other admin screens automatically

---



**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Dashboard leaderboards and KPI denominators are as of the selected `to` date (IST)
- `/admin/leaderboards` remains all-time

---

## 2026-08-21 — Dashboard total students as of timeline

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Total Students counts registrations through the selected `to` date (IST)

---

## 2026-08-21 — Student registered date and configurable columns

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- `GET /api/students` now includes `createdAt`; `sortBy=registered` sorts by it
- Column visibility is stored in the browser (`localStorage`)

---

## 2026-08-21 — Dashboard KPI accuracy and Today default

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- Timeline presets: Today (default), Yesterday, Custom
- `GET /api/reports/dashboard` omitted `from`/`to` now defaults to today (IST)

---

## 2026-08-21 — Dashboard filter timeline

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- `GET /api/reports/dashboard` accepts `from` and `to` (YYYY-MM-DD, IST inclusive); omit both for last 7 days
- Export: `GET /api/reports/export?type=dashboard&from=&to=`

---

## 2026-08-21 — Admin management dashboard

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new env vars and no Prisma migration
- `GET /api/reports/dashboard` now accepts `date` (YYYY-MM-DD, IST) and optional `groupId`
- Export: `GET /api/reports/export?type=dashboard&format=xlsx`

---

## 2026-08-21 — Student leaderboard group column

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — Hall rankings display (Top 5 / Bottom 5)

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Chrome-free hall page: `/admin/leaderboards/display` (admin login required)
- Reports quiz rows and Leaderboards “Present on projector” open this page
- API unchanged

---

## 2026-08-21 — Roster count tiles switch tabs

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — Attendance session page layout

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Excel/CSV sit in the session header; deactivate is on its own row with a confirm dialog; delete is below the card

---

## 2026-08-21 — Multi-display attendance QR

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart induction-api` (or `systemctl restart pgdm-api`)
5. In `admin/`: `npm ci && npm run build`
6. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- `POST /api/attendance/admin/:id/activate` now issues an extra QR token by default; the hall/projector code stays valid
- Send `{ "rotate": true }` only to invalidate every live QR (including the projector)
- Volunteers must open the same live session and tap Show QR

---

## 2026-08-21 — Bulk set video on chairman mappings

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — Add search on chairman name mappings

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — Keep table row selection across search and filters

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — Allow deleting groups

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart induction-api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- `DELETE /api/groups/:id` permanently deletes (admin password required)
- Students are unassigned (group lock cleared); the assigned mentor loses the group
- Group activity scores for that group are removed

---



**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart induction-api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- `DELETE /api/specializations/:id` now permanently deletes (admin password required)
- Deactivate uses `PATCH` with `{ active: false }` instead of DELETE
- Assigned students keep their accounts; their specialization is cleared

---



**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — List granted re-attempts on the Re-attempt page

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart induction-api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- New `GET /api/attempts/reattempts` lists grants for the admin Re-attempt page

---

## 2026-08-21 — Password-gated attendance session delete

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart induction-api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Deleting an attendance session (single or bulk) now requires the signed-in admin password
- Clearing an individual roster mark is unchanged

---

## 2026-08-21 — Show roster group as its own column

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — Search attendance roster by student name

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — Show student status badges beside name

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — Add Edit on student detail

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — Match Excel/CSV export button height to page actions

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — Show TableSelectBar action labels on mobile

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

---

## 2026-08-21 — Clickable reflection and attendance rows

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Clicking a reflection row/card opens Manage; clicking an attendance row/card opens the session
- Checkboxes, export, edit, and delete still stop the row click

---

## 2026-08-21 — Password-gated delete for quizzes, reflections, and activities

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart induction-api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Manage pages for quizzes, reflections, and activities now have Delete permanently (password confirmation)
- Deleting an activity also removes its scores; previously scored activities could not be deleted
- No migration

---

## 2026-08-21 — Clickable user rows; delete moved into edit dialogs

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Trash icons are no longer in student/admin/mentor table or card action bars
- Permanent delete is on the left of each Edit dialog footer (and on student detail header)
- Clicking a student row/card opens the detail page; clicking an admin or mentor row/card opens Edit

---

## 2026-08-21 — Student attendance camera and location permission resolver

**Apps affected:** student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `student/`: `npm ci && npm run build`
3. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- Working phones skip the permission gate; native Camera/Location prompts appear only when the site has not been granted access yet (first visit or after clearing site data)
- Attendance scanning uses the rear camera; GPS is re-read immediately before marking
- Attendance history page now shows an active-session alert and a "Mark now" button while the session is open and unmarked
- No API restart or migration

---

## 2026-08-20 — Assign unique sequential leaderboard ranks

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- No new environment variables, dependencies, Prisma migration, or frontend rebuild
- Leaderboards recalculate as sequential ranks on the next request

---

## 2026-08-20 — Break leaderboard score ties by submission time

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- No new environment variables, dependencies, or Prisma migration
- Existing quiz submission timestamps apply automatically when leaderboards are next requested

---

## 2026-08-20 — Disable autofill on admin delete password dialogs

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Delete and prune password fields no longer use `current-password` autocomplete, so saved logins are not filled into the dialog or the page search box

---



**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart induction-api` (or `systemctl restart pgdm-api`)
5. In `student/`: `npm ci && npm run build`
6. Re-serve student build (copy `dist/` to nginx root or reload)
7. In `admin/`: `npm ci && npm run build`
8. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Migration adds attendance `absent` status, `source` (qr/admin), optional geo fields, and `marked_by_admin_id`
- Admin roster can mark present/absent after the window; students cannot re-scan a session once an admin has set it
- Permanent delete requires the acting admin's password; deactivate remains available
- No new environment variables

---



**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart induction-api` (or `systemctl restart pgdm-api`)
5. In `student/`: `npm ci && npm run build`
6. Re-serve student build (copy `dist/` to nginx root or reload)
7. In `admin/`: `npm ci && npm run build`
8. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Mentors now sign in on the student portal at `/mentor` (view-only). Admin login rejects mentor accounts.
- Migration adds `college_email` and `must_change_password`, and drops mentor daily-dashboard and activity-evaluation tables
- No new environment variables

---



**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. Replace `OPENAI_API_KEY` with `OPENROUTER_API_KEY=<value>` in the API environment
3. Replace `OPENAI_MODEL` with `OPENROUTER_MODEL=openai/gpt-oss-20b:free`
4. In `api/`: `npm ci`
5. Restart API service: `pm2 restart induction-api` (or `systemctl restart pgdm-api`)

### Notes
- Remove the obsolete `OPENAI_API_KEY` and `OPENAI_MODEL` entries after adding the OpenRouter values
- If the OpenRouter key is missing or grading fails, reflection answers remain pending for manual review

---

## 2026-08-20 — Bulk review pending reflection answers

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart induction-api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No Prisma migration or new env vars
- Bulk approve and reject only affect answers still pending manual review

---

## 2026-08-19 — Postgres backup script and additive restore

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. No migration, no env variable, no restart — these are operator tools, not runtime code
3. Create the backup root once: `sudo mkdir -p /var/backups/pgdm-induction && sudo chown "$USER":"$USER" /var/backups/pgdm-induction`
4. Take a backup **before** any seed, prune, or risky migration: `bash deploy/scripts/backup-induction-postgres.sh`
5. Confirm it worked: `ls -lh /var/backups/pgdm-induction/<timestamp>` and `cat /var/backups/pgdm-induction/<timestamp>/MANIFEST.txt`
6. If `induction.dump` is empty or `MANIFEST.txt` row counts look wrong, **stop** — do not run the hazardous command

### Restore (only when data is missing)
1. Preview, reads only: `cd api && npx tsx prisma/restore-from-backup.ts --dry-run /var/backups/pgdm-induction/<timestamp>`
2. Apply, needs a typed `RESTORE` confirmation: `npx tsx prisma/restore-from-backup.ts /var/backups/pgdm-induction/<timestamp>`
3. CloudBeaver alternative, ids already resolved: add `--emit-sql`, then run the generated `restore_remapped.sql`
4. Same-ids alternative (empty tables only): run `induction_data_additive.sql` from the backup folder
5. Exact snapshot, **destroys anything created after the backup**: `docker exec -i induction-postgres pg_restore -U induction -d induction --clean --if-exists < /var/backups/pgdm-induction/<timestamp>/induction.dump`
6. After step 5 only: `npx prisma migrate deploy`
7. Restart the API so it sees a consistent database: `pm2 restart induction-api`

### Notes
- Backup is read-only against Postgres (`pg_dump` and `SELECT`); it never seeds, migrates, or deletes
- `restore-from-backup.ts` only inserts missing rows — it never deletes or overwrites, so a fresh admin, the ghost student, and seeded groups all survive
- Deleted rows come back with their original ids, so quizzes, attempts and responses reattach correctly
- **A row that was deleted and then recreated under the same natural key keeps the new values.** `prisma:wipe:seed` deletes all `system_settings` and recreates the keys with defaults, so customised settings are *not* restored — compare `tables/system_settings.json` by hand if settings mattered
- `prisma:wipe:seed` also recreates groups and specializations with new uuids; the restore matches them on name/code/email and rewrites child ids, which the plain SQL file cannot do
- **Uploaded media is not in Postgres.** Back it up separately: `tar -C <app>/api -czf /var/backups/pgdm-induction/<timestamp>/media.tgz media`
- If the dry run lists ambiguous rows, resolve them before restoring; an ambiguous group or student can abort the whole restore on a foreign key (nothing is written — it runs in one transaction)
- Backups hold student PII and password hashes: keep them under `/var/backups`, never in the repo
- New npm script: `npm run prisma:restore-backup -- <backup-dir>`

---

## 2026-08-19 — Rename wipe seed npm script

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. No migrate, env, or restart required for this rename

### Notes
- Destructive local/reset seed is now `npm run prisma:wipe:seed` (was `npm run prisma:seed`)
- Additive scripts are unchanged (`prisma:seed:production`, `prisma:seed:ghost`, etc.)
- Do not run `prisma:wipe:seed` on production

---

## 2026-08-19 — Ghost student email and password from env

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Set both in the API env file:
   - `GHOST_STUDENT_EMAIL=<login-email>`
   - `GHOST_STUDENT_PASSWORD=<login-password>`
4. Apply (does **not** wipe data): `NODE_ENV=production npm run prisma:seed:ghost`
   - Or re-run `NODE_ENV=production npm run prisma:seed:production` if catalog seed is still needed
5. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- No migration
- Changing these values and re-running the ghost seed updates the existing ghost account and invalidates its old sessions
- Do not run `npm run prisma:wipe:seed` on production (that wipe script)

---

## 2026-08-19 — Additive production seed and ghost student

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Add `GHOST_STUDENT_EMAIL=<value>` and `GHOST_STUDENT_PASSWORD=<value>` to the API env on the VPS (required for production ghost seed)
5. Additive catalog + ghost student (does **not** wipe data): `npm run prisma:seed:production`
6. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
7. In `admin/`: `npm ci && npm run build`
8. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Ghost login comes from `GHOST_STUDENT_EMAIL` and `GHOST_STUDENT_PASSWORD` (both required in production)
- The ghost student can use the student app but is omitted from reports, attendance admin stats/exports, leaderboards, occupancy, and mentor rosters
- Admins see the account in Students with a Test badge
- Individual additive scripts: `prisma:seed:specializations`, `prisma:seed:groups`, `prisma:seed:settings`, `prisma:seed:quiz`, `prisma:seed:ghost`

---

## 2026-08-19 — Group score toggle, in-place exports, attendance roster group

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `student/`: `npm ci && npm run build`
6. Re-serve student build (copy `dist/` to nginx root or reload)
7. In `admin/`: `npm ci && npm run build`
8. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- New quiz field `countsForGroupLeaderboard` defaults to on for existing quizzes
- Turning it off excludes that quiz from daily and overall group totals without deleting attempts
- Student and admin leaderboard pages refresh about every 15 seconds
- No new env vars

---

## 2026-08-19 — Admin toggles for student leaderboard visibility

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)
6. In `admin/`: `npm ci && npm run build`
7. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No Prisma migration and no new env vars
- New settings keys `studentLeaderboardEnabled` and `studentGroupLeaderboardEnabled` default to on until saved in Admin → Settings
- Admin/mentor leaderboards are not affected
- Changing a student's group invalidates overall leaderboard cache so group ranks update immediately

---

## 2026-08-19 — Student college field and admin college catalog

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `student/`: `npm ci && npm run build`
6. Re-serve student build (copy `dist/` to nginx root or reload)
7. In `admin/`: `npm ci && npm run build`
8. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- Add colleges in Admin → Management → Colleges before new students can register
- Existing students without a college are sent to profile setup after login and cannot use the student portal until they select one
- Seed/reset does not create colleges

---



**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Optional: set `PG_POOL_MAX=30` in the API env (defaults to 30 if unset)
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `admin/`: `npm ci && npm run build`
6. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No Prisma migration
- Admin login no longer signs out other devices; password change and deactivation still revoke all sessions
- Attendance status polls skip the full absent roster unless `?roster=1` (dialog open)
- Global API rate limit is 600/min; auth login/register 120/min; refresh is not rate-limited
- Present mode window shows name toasts and a large “Just marked” overlay; QR still rotates only on Refresh QR or deactivate+activate

---

## 2026-08-19 — Fix attendance roster dialog scroll and tab visibility

**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. Rebuild admin: `cd admin && npm ci && npm run build`
3. Copy `admin/dist/` to the nginx/static root and reload if needed

### Notes
- No API restart, env vars, or Prisma migration

---

## 2026-08-19 — Restore reflections API route registration

**Apps affected:** api

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)

### Notes
- Hotfix: `/api/reflections` was accidentally dropped when the mentor router was added; student and admin reflection pages return 404 until the API is restarted

---


**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No Prisma migration or new env vars
- Attendance status now includes registered/absent counts and absent student names
- Activated QR is restored in the admin browser until Refresh QR or deactivate; Present mode opens a second-screen window

---

## 2026-08-18 — Center password show/hide buttons in inputs

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- No API restart, env vars, or Prisma migration

---

## 2026-08-18 — Restore sessions without probing expired access tokens

**Apps affected:** admin, student

### Steps
1. Pull latest code on VPS: `git pull`
2. In `admin/`: `npm ci && npm run build`
3. Re-serve admin build (copy `dist/` to nginx root or reload)
4. In `student/`: `npm ci && npm run build`
5. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- No API restart, env vars, or Prisma migration
- Expired access JWTs are refreshed via the httpOnly cookie before any authenticated request; a failed restore clears the stored session

---



**Apps affected:** admin

### Steps
1. Pull latest code on VPS: `git pull`
2. Rebuild admin: `cd admin && npm run build`
3. Copy `admin/dist/` to the nginx/static root and reload if needed

---

## 2026-08-18 — Revamp registration Terms & Conditions

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
4. In `admin/`: `npm ci && npm run build`
5. Re-serve admin build (copy `dist/` to nginx root or reload)
6. In `student/`: `npm ci && npm run build`
7. Re-serve student build (copy `dist/` to nginx root or reload)

### Notes
- No new environment variables
- No Prisma migration — new keys are stored in existing `system_settings` rows
- After deploy, open Admin → Settings → Terms & Conditions, set agreement text / highlight, and choose Upload PDF or External link, then Save

---

## 2026-08-18 — Mentor role portal

**Apps affected:** api, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. Run migration: `npx prisma migrate deploy`
4. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
5. In `admin/`: `npm ci && npm run build`
6. Re-serve admin build (copy `dist/` to nginx root or reload)

### Notes
- No new environment variables
- Student rebuild is not required
- Create mentor accounts under Admin → Admins → Mentors (group assignment is required and 1:1)
- Mentors sign in on the same admin login page; role comes from the account
- Migration seeds one Daily Mentor Dashboard field: “Daily group observation”
- After migrate, existing activities keep `maxMarks`; split caps are backfilled from type (`individual` / `group`)
