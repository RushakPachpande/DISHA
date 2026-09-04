---
name: Disha env independence
overview: Fix the P2022 `quizzes.course_id` error by making this branch prefer `api/.env.disha` (DISHA DB on 5435) whenever that file exists, so the multi-course schema never hits the legacy induction DB. Legacy stays independent via `.env.dev` on the legacy branch / when `.env.disha` is absent.
todos:
  - id: fix-load-env
    content: Prefer api/.env.disha when present (non-prod) in load-env.ts; fall through otherwise
    status: completed
  - id: update-examples-docs
    content: Update .env.disha.example, .env.dev.example, DISHA_LOCAL_DEV.md for new preference + independence workflow
    status: completed
  - id: verify-disha-runtime
    content: Confirm DISHA DB up + migrated; restart API and verify CloudBeaver 8979 / no P2022 on quizzes
    status: completed
isProject: false
---

# Prefer `.env.disha` for DISHA local independence

## Diagnosis

The API started and CORS looked fine; the failure is **schema vs database mismatch**:

- This branch ([`feature/disha-multi-college`](api/prisma/migrations/20260901120000_add_multi_course_schema)) has `Quiz.courseId` → column `quizzes.course_id` in [`api/prisma/schema.prisma`](api/prisma/schema.prisma).
- Your log shows CloudBeaver **`http://127.0.0.1:8978`** (legacy). That means [`api/src/config/load-env.ts`](api/src/config/load-env.ts) loaded **`api/.env.dev`** (port **5433**), not `api/.env.disha` (port **5435** / CloudBeaver **8979**).
- Today, `.env.disha` is only loaded when `APP_PROFILE=disha` (via `npm run dev:disha`). Plain `npm run dev` always prefers `.env.dev`, so DISHA code talks to the legacy DB → `P2022` ColumnNotFound.

```mermaid
flowchart LR
  subgraph wrong [Current bug]
    DevCmd["npm run dev"] --> EnvDev[".env.dev"]
    EnvDev --> LegacyDB["induction :5433"]
    Schema["Prisma with course_id"] --> LegacyDB
  end
  subgraph target [Target on this branch]
    AnyCmd["npm run dev / prisma / seed"] --> DishaFile[".env.disha if present"]
    DishaFile --> DishaDB["disha_induction :5435"]
    Schema2["Prisma with course_id"] --> DishaDB
  end
```

## Chosen approach

**File-presence preference (as you requested), scoped to non-production:**

1. If `api/.env.disha` exists **and** `NODE_ENV !== 'production'` → load **only** that file.
2. Else keep the existing chain: prod → `.env.prod` / `.env` / `.env.dev`; non-prod → `.env.dev` / `.env` / `.env.prod`.
3. Keep `APP_PROFILE=disha` + `dev:disha` / `with-disha-profile.mjs` as explicit aliases (harmless once file preference is in place). If `APP_PROFILE=disha` but the file is missing, **warn and fall through** (do not leave env unloaded).

Production never auto-picks `.env.disha` (avoids a stray local file on a VPS). Transition ends later by removing this preference and using default env files.

**Independence model (no shared DB):**

| Work | Branch | Env file | Postgres |
|------|--------|----------|----------|
| DISHA transition | `feature/disha-multi-college` | `api/.env.disha` present | `disha_induction` **5435** |
| Legacy PGDM | legacy branch | `api/.env.dev` (no preference for `.env.disha` in that branch’s code) | `induction` **5433** |

`.env.disha` is gitignored and can remain on disk when you switch to legacy; legacy `load-env` ignores it. On **this** branch, if both files exist, DISHA wins — to briefly hit legacy DB without switching branches, rename/move `api/.env.disha` aside.

## Code / docs changes

### 1. Update [`api/src/config/load-env.ts`](api/src/config/load-env.ts)

Rewrite `resolveEnvPath()` roughly as:

- Non-production + `existsSync(api/.env.disha)` → return that path only.
- Else existing `NODE_ENV` candidate lists (unchanged).
- Optional one-line log of which file was chosen (dotenv already prints `injected env from …`; keep or add `[load-env]` if useful).

No changes to real `.env*` files (agent must not touch them).

### 2. Align examples and docs (templates only)

- [`api/.env.disha.example`](api/.env.disha.example) — state that presence of `.env.disha` makes the API/Prisma CLI use it for all local commands until cutover; still point at `DATABASE_URL=…5435…` and `CLOUDBEAVER_UPSTREAM=…8979`.
- [`api/.env.dev.example`](api/.env.dev.example) — note: on this branch, if `.env.disha` exists it overrides; remove/rename `.env.disha` to use legacy `:5433` while staying on the branch.
- [`deploy/DISHA_LOCAL_DEV.md`](deploy/DISHA_LOCAL_DEV.md) — update cheat sheet: with `.env.disha` present, `npm run dev` ≈ `npm run dev:disha`; document rename-aside for legacy-on-this-branch; keep separate Docker stacks.

### 3. Verify DISHA stack (runtime, not code)

After the load-env change, confirm the user’s machine has:

1. `api/.env.disha` copied from the example (user creates it).
2. `npm run db:disha:stack:up` (or at least `db:disha:up`).
3. Migrations on DISHA DB: `npm run db:disha:migrate` (or `db:disha:setup` if first time) so `course_id` exists on `quizzes`.
4. Restart API: `cd api && npm run dev` **or** `npm run dev:disha`.
5. Startup log should show CloudBeaver **8979** (not 8978); quizzes admin list should no longer throw `P2022`.

No Prisma schema/migration edits needed for this bug — the migration [`20260901120000_add_multi_course_schema`](api/prisma/migrations/20260901120000_add_multi_course_schema) already defines `course_id`; it just was not applied to the DB you were connected to.

### 4. Deploy log

No VPS entry in [`deploy/CHANGES.md`](deploy/CHANGES.md) — this is local-only env selection for the transition. Cutover docs already cover production `DATABASE_URL` switch.

## Out of scope

- Changing student/admin Vite env (they stay on proxy to `:3001`).
- Merging or altering the legacy git branch.
- Finalizing production cutover / removing the temporary preference.