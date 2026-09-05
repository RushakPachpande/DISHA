# DISHA Multi-College Cutover Runbook

Manual procedure for migrating production from the single-program PGDM database to the multi-college DISHA schema with ASM + PGDM backfill. **Execute only during a planned maintenance window.**

## Prerequisites

- Current production database backed up (full `pg_dump` or provider snapshot)
- Current release tagged in git (e.g. `pgdm-pre-disha-cutover`)
- Feature branch merged and built locally; `api` tests pass
- VPS shell access and permission to edit env files (you do this manually — not via agent)
- Staging or temporary URLs available for smoke testing before DNS/switch

## 1. Pre-cutover checklist

1. Announce maintenance window to admins and students
2. Tag current production release: `git tag pgdm-pre-disha-cutover && git push origin pgdm-pre-disha-cutover`
3. Backup production database:
   ```bash
   pg_dump -Fc -f induction_pre_disha_$(date +%Y%m%d).dump "$DATABASE_URL"
   ```
4. Verify backup restores to a scratch database (optional but recommended)
5. Pull the DISHA release on VPS: `git pull`
6. **Do not** switch `DATABASE_URL` until step 4 below completes on the **new** database

## 2. Create new database

On the VPS Postgres instance:

```sql
CREATE DATABASE "disha-induction" OWNER induction;
```

Or use your provider’s UI to create `disha-induction`.

## 3. Migrate schema on new database

Point a **temporary** `DATABASE_URL` at `disha-induction` (edit env manually on VPS — do not commit secrets):

```bash
cd api/
npm ci
npx prisma migrate deploy
```

Confirm `npx prisma migrate status` shows all migrations applied.

## 4. Backfill ASM + PGDM data

Restore production backup into `disha-induction` **or** run the backfill script against a copy that already has legacy PGDM rows:

```bash
cd api/
npx tsx prisma/backfill-multi-course.ts
```

Review the verification report printed at the end:

- College **ASM** and course **PGDM** exist
- No rows missing `courseId` on students, groups, content, specializations
- `course_program_settings` populated from legacy `system_settings`

Fix any reported orphans before proceeding.

## 5. Staging smoke test

With `DATABASE_URL` still pointing at `disha-induction` on a staging/temporary API instance:

1. Restart API
2. Rebuild and serve `admin/` and `student/` builds
3. Admin: select ASM → PGDM scope; verify students, groups, settings, reports
4. Student: register or log in; confirm college → course → specialization flow
5. Attendance: create session, display QR — prefix must be `DISHA1` with embedded `courseId`
6. Leaderboards and reports: numbers match expectations vs old DB for PGDM scope

## 6. Production cutover

1. Stop or drain API traffic (maintenance page optional)
2. Switch production `DATABASE_URL` to `disha-induction` in `/etc/pgdm/api/.env` (or your path)
3. `cd api/ && npm ci` (if not already done)
4. Restart API: `pm2 restart api` or `systemctl restart pgdm-api`
5. Rebuild frontends:
   ```bash
   cd admin/ && npm ci && npm run build
   cd student/ && npm ci && npm run build
   ```
6. Deploy static builds to nginx roots and reload nginx
7. Regenerate **all active attendance QR sessions** (prefix changed from `PGDM1` to `DISHA1` + `courseId`)
8. Smoke test production URLs: login, dashboard, attendance scan, admin scope picker

## 7. Post-cutover

- Monitor API logs and error rates for 24–48 hours
- Keep old database **read-only** for 7–14 days
- Decommission old DB only after stable period and stakeholder sign-off

## 8. Rollback procedure

If critical issues appear after cutover:

1. Stop API
2. Revert `DATABASE_URL` to the **previous** production database connection string
3. Redeploy previous release tag: `git checkout pgdm-pre-disha-cutover`
4. Rebuild and re-serve `api/`, `admin/`, `student/` from that tag
5. Restart API and reload nginx
6. Old attendance QR codes (`PGDM1`) work again with the old build

Document the incident and fix forward on the feature branch before retrying cutover.

## 9. Multi-course verification (MBA / second course)

After cutover, optionally seed or create a second course under ASM (e.g. MBA) in admin:

- Settings for PGDM must not leak into MBA
- Groups and leaderboards must be isolated per course
- Cross-course ID access must return 404

Use additive local seeds (`npm run prisma:seed:catalog` in `api/`) to rehearse before adding production MBA. Do not use the archived wipe seed against real data.

## 10. What changed (reference)

| Area | Change |
|------|--------|
| Tenancy | `College` → `Course` → content, students, groups |
| Settings | Per-course `course_program_settings` |
| Admin | College + course scope required on all management routes |
| Student registration | College → course → specialization |
| Attendance QR | `DISHA1\|courseId\|date\|start\|end\|token\|name` |
| Branding | Application code uses DISHA (deploy hostnames unchanged unless you change them separately) |

## Related files

- Backfill script: `api/prisma/backfill-multi-course.ts`
- Additive catalog seed: `api/prisma/seed-disha.ts` (`npm run prisma:seed:catalog`)
- Archived wipe seed (manual only): `api/prisma/archive/wipe-seed.ts`
- Deploy log: `deploy/CHANGES.md`
