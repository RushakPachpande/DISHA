---
name: DISHA Production Cutover
overview: "Prepare production DISHA cutover beside untouched legacy: password-preserving import transforms, two operator runbooks (deploy vs rollback), and Azure SWA workflows pinned to the `disha` branch—using a short pre-stage-then-flip maintenance window at `/var/www/html/PGDM2026`."
todos:
  - id: post-import-passwords
    content: Change post-import default to preserve passwords; optional --reset-student-passwords for local only; update import-prod-to-disha.mjs banners
    status: completed
  - id: deploy-runbook
    content: Write deploy/DISHA_PRODUCTION_DEPLOY.md (PGDM2026, import, pm2, nginx, CloudBeaver, SWA, edge cases)
    status: completed
  - id: rollback-runbook
    content: Write deploy/LEGACY_ROLLBACK.md (hosting branch, SWA, API/DB flip, edge cases)
    status: completed
  - id: supersede-banners
    content: Add superseded pointers on DISHA_FRESH_VPS_SETUP.md and DISHA_MULTI_COLLEGE_CUTOVER.md
    status: completed
  - id: swa-workflows
    content: Add azure-swa-*-disha.yml pinned to disha; pin existing workflows to hosting
    status: completed
  - id: changes-md
    content: Add newest-first deploy/CHANGES.md entry for cutover artifacts
    status: completed
isProject: false
---

# DISHA production cutover (docs, import auth, SWA)

## Decisions locked

| Topic | Choice |
|-------|--------|
| Branches | `disha` (already created) + `hosting` — agent does not create/push branches |
| VPS path | `/var/www/html/PGDM2026` ([deploy/ecosystem.config.cjs](deploy/ecosystem.config.cjs) already uses this) |
| Data | Read-only copy from legacy → DISHA; `BACKFILL_CLONE_PER_COLLEGE=1`; preserve all copied passwords; upsert `superadmin@disha.internal` |
| Stack | DISHA Postgres **5435**, Redis **6380**, CloudBeaver **8979**; leave legacy containers/ports alone |
| Frontends | Manual `workflow_dispatch`; **new** workflows pinned to `disha`; existing workflows used for legacy (`hosting`) |
| Cutover | **Pre-stage then flip** (recommended below) |

## Recommended cutover (no traffic today → short downtime OK)

```mermaid
flowchart TD
  prep["1. Backup legacy + pull disha at PGDM2026"]
  stack["2. Start DISHA Docker 5435/6380/8979"]
  import["3. migrate + db:import-prod + verify"]
  api["4. build API + pm2 start/restart induction-api"]
  smoke["5. Localhost smoke before public flip"]
  flip["6. Ensure nginx → :3001 + dispatch DISHA SWA workflows"]
  hold["7. Keep legacy DB/containers for rollback"]
  prep --> stack --> import --> api --> smoke --> flip --> hold
```

**Why this shape:** Import and API build happen while public domains can still serve nothing / legacy; the only public-facing step is nginx confirmation + SWA upload (~minutes). Legacy Postgres stays running and untouched so rollback is checkout/`hosting` + SWA + point API env/process at legacy—not a data restore.

Do **not** stop legacy Docker for cutover. Do **not** run `prisma:seed:dummy` or `--force-asm` on production.

---

## 1. Import / post-import: preserve passwords

**Problem:** [api/prisma/post-import-prod-transforms.ts](api/prisma/post-import-prod-transforms.ts) resets every student to `Test@1234`. [scripts/import-prod-to-disha.mjs](scripts/import-prod-to-disha.mjs) logs that as the default outcome.

**Change:**
- Default post-import: **only** ensure `superadmin@disha.internal` / `SuperAdmin@123` (`super_admin`); **no** student/admin password updates.
- Optional flag for local rehearsal only: `--reset-student-passwords` on `db:import-prod` (and/or env `DISHA_RESET_STUDENT_PASSWORDS=1`) that restores the old student reset behavior — **forbidden in production docs**.
- Keep default backfill as `BACKFILL_CLONE_PER_COLLEGE` (already the non-`--force-asm` path).
- Update success banners in the orchestrator (remove “Students: Test@1234” as default).

[api/prisma/seed-disha.ts](api/prisma/seed-disha.ts) already keeps legacy admin hashes; catalog seed stays additive after import.

---

## 2. Two new canonical runbooks

### A. [deploy/DISHA_PRODUCTION_DEPLOY.md](deploy/DISHA_PRODUCTION_DEPLOY.md)

Operator guide for go-live on `disha` at `/var/www/html/PGDM2026`. Include:

- Prerequisites (SSH, Docker, Node, legacy container healthy, free 5435/6380/8979)
- Env setup from `.env.prod.example` / `api/.env.prod.example` (no real secrets in git)
- `npm run db:stack:up` → `npx prisma migrate deploy` → `DISHA_IMPORT_OK=1 npm run db:import-prod`
- Build/start API via [deploy/ecosystem.config.cjs](deploy/ecosystem.config.cjs) (`pm2`)
- Nginx: same API domain → `127.0.0.1:3001` ([deploy/nginx/api.pgdm.http2.conf.example](deploy/nginx/api.pgdm.http2.conf.example)); path references updated to `PGDM2026`
- CloudBeaver via `/cloudbeaver/` + compose auth env
- SWA: run the **new** DISHA workflows (not hosting)
- Verification SQL / login matrix (legacy passwords + new super_admin)
- **Edge cases + fixes** (port in use, wrong `DATABASE_URL`, `DISHA_IMPORT_OK`, import refused remote URL, college mismatch, empty dump, accidental legacy DROP, SWA wrong branch, QR prefix after cutover)

### B. [deploy/LEGACY_ROLLBACK.md](deploy/LEGACY_ROLLBACK.md)

Rollback to `hosting` without harming the DISHA DB copy:

1. Stop or repoint production API away from DISHA (`pm2` stop / start from legacy tree if separate)
2. Checkout/`git pull` **`hosting`** on the legacy app path (document if legacy still lives under a different directory than `PGDM2026`)
3. Point API env at **legacy** DB ports/container; `npm ci`, `prisma generate`, `prisma migrate deploy` as needed for that schema, `npm run build`, `pm2 restart`
4. Dispatch **legacy** SWA workflows (existing admin/student workflows with `hosting`)
5. Confirm nginx still proxies API `:3001`; smoke login
6. Leave DISHA containers running or stopped—but **do not** drop legacy; note that DISHA DB can stay for a later re-cutover

Include edge cases: SWA still on DISHA build, API still on 5435, pm2 cwd wrong path, migrate mismatch if wrong branch.

### Supersede banners

Add a short “Superseded for production cutover” note at the top of [deploy/DISHA_FRESH_VPS_SETUP.md](deploy/DISHA_FRESH_VPS_SETUP.md) and [deploy/DISHA_MULTI_COLLEGE_CUTOVER.md](deploy/DISHA_MULTI_COLLEGE_CUTOVER.md) pointing to the two new docs (do not delete historical content).

---

## 3. GitHub Actions (2 new + clarify legacy)

**New** (same structure as current; pin checkout to `disha`):

- [.github/workflows/azure-swa-admin-disha.yml](.github/workflows/azure-swa-admin-disha.yml)
- [.github/workflows/azure-swa-student-disha.yml](.github/workflows/azure-swa-student-disha.yml)

```yaml
on: workflow_dispatch
# checkout:
with:
  ref: disha
# same secrets: AZURE_STATIC_WEB_APPS_API_TOKEN_ADMIN / _STUDENT
# same VITE_API_URL: https://api.pgdminduction.nextgeninnov8.com
```

**Existing** [.github/workflows/azure-swa-admin.yml](.github/workflows/azure-swa-admin.yml) / [azure-swa-student.yml](.github/workflows/azure-swa-student.yml): pin `ref: hosting` so “legacy workflows” always deploy hosting builds (avoids accidental DISHA deploy when dispatching the old workflows). Document: DISHA go-live → `*-disha` workflows; rollback fronts → original workflows.

---

## 4. Deploy change log

Newest-first entry in [deploy/CHANGES.md](deploy/CHANGES.md): production cutover docs, password-preserving post-import default, new SWA workflows — with VPS steps pointing at the new deploy runbook.

---

## Out of scope (this implementation)

- Running commands on the VPS / executing the cutover
- Creating or pushing the `disha` branch (already local; you own remote)
- Changing Azure SWA tokens or production domains
- Decommissioning legacy Docker volumes
