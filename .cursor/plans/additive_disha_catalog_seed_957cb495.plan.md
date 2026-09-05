---
name: Additive DISHA Catalog Seed
overview: Add an idempotent, non-destructive `seed-disha.ts` that leaves ASM→PGDM data untouched and layers IBMR/IPS courses, groups, induction windows, campus presets, and fixed chairman/super_admin accounts — wired as `npm run seed:disha:fresh`.
todos:
  - id: write-seed-disha
    content: Create api/prisma/seed-disha.ts (idempotent catalog, groups, settings, presets, admins)
    status: completed
  - id: npm-scripts
    content: Add seed:disha:fresh to api/package.json and root package.json
    status: completed
  - id: docs-note
    content: Document seed:disha:fresh in DISHA_LOCAL_DEV.md after import-legacy
    status: completed
  - id: run-verify
    content: Run seed:disha:fresh against DISHA and verify ASM PGDM counts + new catalog
    status: completed
isProject: false
---

# Additive DISHA catalog seed (`seed-disha.ts`)

## Behavior

**Additive only** — never wipe. Leave ASM → PGDM students, attendance, quizzes, reflections, activities, marks, settings, and induction window untouched. Create/update only the new multi-college catalog pieces.

```mermaid
flowchart TD
  existing["Existing ASM PGDM data\nunchanged"]
  seed["seed-disha.ts"]
  catalog["IBMR + IPS courses"]
  groups["Groups 1-10 per new course"]
  settings["Induction 7-19 Sep 2026\n+ campus lat/lng + r=150"]
  presets["Campus presets IBMR / IPS"]
  admins["chairman + super_admin upsert"]
  seed --> catalog
  seed --> groups
  seed --> settings
  seed --> presets
  seed --> admins
  existing -.->|"not touched"| existing
```

## New file: [`api/prisma/seed-disha.ts`](api/prisma/seed-disha.ts)

Non-interactive script (hardcoded credentials you specified). Loads env via `../src/config/load-env.js` and uses Prisma + `bcryptjs` + [`seedDefaultSettings` / `upsertSettings` / `upsertInductionWindow`](api/src/lib/settings.ts).

### Catalog to ensure

| College | Courses (code / name) |
|---|---|
| **IBMR** (activate if inactive) | `MCA` / MCA, `MBA_REGULAR` / MBA REGULAR, `MBA_PREMIUM` / MBA PREMIUM |
| **IPS** (create if missing) | `MBA_REGULAR` / MBA REGULAR, `MBA_PREMIUM` / MBA PREMIUM |

Codes match the existing wipe-seed catalog in [`api/prisma/seed.ts`](api/prisma/seed.ts). Do **not** add IIBR courses or touch ASM PGDM.

For each of those 5 courses (find-or-create by `collegeId` + `code`):

1. `seedDefaultSettings(courseId)` if settings missing / always safe via upsert
2. Set induction window **`2026-09-07` → `2026-09-19`** via `upsertInductionWindow`
3. Patch campus coords + radius for that college:
   - IBMR courses: `18.642374542074155`, `73.8007032004208`, `geofenceRadiusMeters: 150`
   - IPS courses: `18.632146633046688`, `73.79965823842417`, `geofenceRadiusMeters: 150`
4. Ensure groups **Group 1 … Group 10** (`code` `G01`…`G10`, `name` `Group 1`…`Group 10`, capacity from default **8**) — skip rows that already exist for that course

### Campus location presets (global)

Upsert by unique `name` into `campus_location_presets`:

- IBMR → lat/lng above, `sortOrder: 0`
- IPS → lat/lng above, `sortOrder: 1`

### Admins (upsert by email)

| Email | Role | Password | Name |
|---|---|---|---|
| `chairman@asmedu.org` | `chairman` | `Chairman@1234` | Chairman (or keep existing name if present) |
| `webadmin@nextgeninnov8.com` | `super_admin` | `SuperAdmin@1234` | Web Admin (or keep existing name) |

If the email already exists (e.g. imported legacy users): update `passwordHash`, `role`, `isActive: true`. Do not delete other admins.

### Safety / logging

- Refuse to run if `NODE_ENV=production` unless an explicit env override is set (same caution as other seeds), or simply document “DISHA local only” and rely on `with-disha-profile` + local `DATABASE_URL` guards already in clone tooling — **pick: require `APP_PROFILE=disha` or DATABASE_URL containing `5435`/`disha_induction`**, fail otherwise so it never hits legacy 5433.
- Print a short summary: colleges/courses created vs found, groups added, presets, admins upserted; confirm ASM student count unchanged.

## npm scripts

**[`api/package.json`](api/package.json):**
```json
"seed:disha:fresh": "node scripts/with-disha-profile.mjs tsx prisma/seed-disha.ts"
```

**[`package.json`](package.json) (root):**
```json
"seed:disha:fresh": "npm run seed:disha:fresh --prefix api"
```

Leave existing `prisma:seed:disha` (wipe seed) unchanged.

## Docs

One short note in [`deploy/DISHA_LOCAL_DEV.md`](deploy/DISHA_LOCAL_DEV.md): after `db:disha:import-legacy`, run `npm run seed:disha:fresh` to layer IBMR/IPS catalog without wiping ASM PGDM.

No `deploy/CHANGES.md` (local seed tooling only).

## Out of scope

- Wiping or re-importing ASM PGDM
- Students/quizzes/content for the new courses
- Changing ASM PGDM induction dates or geofence
- Modifying the interactive wipe seed [`api/prisma/seed.ts`](api/prisma/seed.ts)
