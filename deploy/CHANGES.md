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
