# DISHA Multi-College Cutover Runbook

> **Superseded for production cutover.** Use [`DISHA_PRODUCTION_DEPLOY.md`](./DISHA_PRODUCTION_DEPLOY.md) to go live and [`LEGACY_ROLLBACK.md`](./LEGACY_ROLLBACK.md) to return to `hosting`. This file is kept for historical / alternate detail only. Production import now **preserves** copied passwords by default (not `Test@1234`).

Manual procedure for migrating production from the single-program PGDM database to the multi-college DISHA schema with **dual-college PGDM clone** (IBMR + IIBR). **Execute only during a planned maintenance window.**

Legacy stack stays on its existing ports. DISHA uses **Postgres 5435**, **Redis 6380**, **CloudBeaver 8979** (same as local). Do **not** change legacy docker-compose.

## Prerequisites

- Current production database backed up (full `pg_dump` — read-only)
- Current release tagged in git (e.g. `pgdm-pre-disha-cutover`)
- Feature branch merged; `api` tests pass
- VPS shell access and permission to edit env files (manual — not via agent)
- DISHA containers/volumes ready beside legacy (ports 5435 / 6380 / 8979)

## 1. Pre-cutover checklist

1. Announce maintenance window to admins and students
2. Tag current production release: `git tag pgdm-pre-disha-cutover && git push origin pgdm-pre-disha-cutover`
3. Backup production database (example with Docker legacy container):
   ```bash
   mkdir -p ~/pg_backups/$(date +%F)
   docker exec induction-postgres pg_dump -U induction -d induction > ~/pg_backups/$(date +%F)/induction_$(date +%H%M%S).sql
   ls -lh ~/pg_backups/$(date +%F)/
   ```
4. Verify backup is non-empty; optionally restore to a scratch DB
5. Pull the DISHA release on VPS: `git pull`
6. **Do not** point live traffic at DISHA until smoke tests pass

## 2. DISHA database / stack

Ensure DISHA Postgres is reachable on host **5435** (container `disha-induction-postgres` or equivalent). Leave legacy on **5433** (or its current VPS ports) untouched.

## 3. Migrate schema on DISHA

Point API `DATABASE_URL` at DISHA (edit env manually — do not commit secrets):

```bash
cd api/
npm ci
DISHA_IMPORT_OK=1 npx prisma migrate deploy
```

Confirm `npx prisma migrate status` shows all migrations applied.

## 4. Load legacy data + dual-college backfill

Preferred (mirrors local): use the import orchestrator against a dump file with DISHA URL configured, **or** manually:

1. Restore dump into a staging DB / copy data into DISHA (data-only; never write back to legacy prod)
2. Run clone backfill:
   ```bash
   cd api/
   BACKFILL_CLONE_PER_COLLEGE=1 DISHA_IMPORT_OK=1 npx tsx prisma/backfill-multi-course.ts
   ```
3. Post-import auth:
   ```bash
   DISHA_IMPORT_OK=1 npm run prisma:post-import-prod
   ```
4. Catalog (MBA/MCA courses — **no** dummy seed):
   ```bash
   DISHA_IMPORT_OK=1 npm run prisma:seed:catalog
   ```

**Verification must show:**

- Colleges **IBMR** and **IIBR** (and any others from dump) active
- Course **PGDM** under each college that has students
- Quizzes / attendance sessions / activities / reflections present on **both** IBMR/PGDM and IIBR/PGDM
- No student with `course.college_id <> student.college_id`
- `superadmin@disha.internal` exists as `super_admin`
- Students can log in with **legacy passwords** (unless you intentionally ran the student password reset flag on a non-prod environment)

**Do not** use `BACKFILL_FORCE_ASM_PGDM` for production cutover.  
**Do not** run `prisma:seed:dummy` on production.

## 5. Staging smoke test

1. Restart API against DISHA
2. Rebuild and serve `admin/` and `student/` builds
3. Admin: course-first filter **PGDM → IBMR** and **PGDM → IIBR** (and multi-select both); verify students, groups, settings, reports, heatmap, leaderboards
4. Student: log in; confirm college → course → specialization flow
5. Attendance: create session, display QR — prefix `DISHA1` with embedded `courseId`
6. Confirm legacy admins still log in with legacy passwords

## 6. Production cutover

1. Stop or drain API traffic (maintenance page optional)
2. Point production API `DATABASE_URL` at DISHA
3. `cd api/ && npm ci` (if needed)
4. Restart API: `pm2 restart api` or `systemctl restart pgdm-api`
5. Rebuild frontends and re-serve via nginx
6. Regenerate **all active attendance QR sessions** (`DISHA1` + `courseId`)
7. Smoke test production URLs

## 7. Post-cutover

- Monitor API logs for 24–48 hours
- Keep legacy database **read-only** for 7–14 days
- Decommission legacy only after stakeholder sign-off

## 8. Rollback

1. Stop API
2. Revert `DATABASE_URL` to the previous legacy database
3. Redeploy previous release tag: `git checkout pgdm-pre-disha-cutover`
4. Rebuild/re-serve api, admin, student; restart API / nginx

## 9. Multi-course (MBA / MCA)

After cutover, `seed:catalog` layers IBMR/IPS MBA/MCA with empty program content. Add real content via admin. Do not use archived wipe seed against real data.

## 10. Auth summary

| Account | Password after cutover |
|---------|------------------------|
| Students | Unchanged from dump (default); `Test@1234` only if post-import reset flag used |
| Legacy admins / mentors / chairman | Unchanged from dump |
| `superadmin@disha.internal` | `SuperAdmin@123` |
