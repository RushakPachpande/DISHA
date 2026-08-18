## 2026-08-18 — Attendance roster dialog and persistent QR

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
