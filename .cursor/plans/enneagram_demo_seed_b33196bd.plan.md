---
name: Enneagram demo seed
overview: Add a dev-only, manually invoked seed script that creates submitted Enneagram attempts with random yes/no responses for all active real students who do not already have an attempt, reusing the server-side scoring engine so admin/student reports render correctly.
todos:
  - id: create-seed-file
    content: Create api/prisma/seeds/enneagram-attempts-demo.ts with dev guard, student lookup, random responses, resultFromAttempt, and transactional creates
    status: completed
  - id: add-npm-script
    content: Add prisma:seed:enneagram-attempts script to api/package.json (manual only, not in orchestrators)
    status: completed
  - id: verify-demo-flow
    content: Run seed locally against dev DB and confirm admin/student enneagram reports render with varied random results
    status: completed
isProject: false
---

# Enneagram Demo Attempts Seed

## Goal

Populate the existing **Enneagram** assessment with realistic submitted attempts so you can demo reports in admin (and student views) without manually taking the assessment from every account.

## Context (existing architecture)

```mermaid
flowchart LR
  seedScript["enneagram-attempts-demo.ts"]
  prisma["Prisma DB"]
  engine["resultFromAttempt / computeEnneagramResult"]
  adminUI["Admin assessment results"]
  studentUI["Student enneagram report"]

  seedScript -->|"create Attempt + Responses + resultJson"| prisma
  seedScript --> engine
  prisma --> adminUI
  prisma --> studentUI
```

- Assessment catalog is seeded separately via [`api/prisma/seeds/enneagram-assessment.ts`](api/prisma/seeds/enneagram-assessment.ts) (`npm run prisma:seed:enneagram`).
- Attempts live in `AssessmentAttempt` + `AssessmentResponse`; report data is stored in `resultJson` (computed server-side, not a separate table).
- Admin results exclude ghost students via `realStudentWhere` in [`api/src/modules/assessments/routes.ts`](api/src/modules/assessments/routes.ts) — the demo seed should match that filter.
- Unique constraint: one attempt per `(studentId, assessmentId)`.

## New file

Create [`api/prisma/seeds/enneagram-attempts-demo.ts`](api/prisma/seeds/enneagram-attempts-demo.ts) following the modular seed pattern used by [`api/prisma/seeds/ghost-student.ts`](api/prisma/seeds/ghost-student.ts):

```typescript
export async function seedEnneagramDemoAttempts() { /* ... */ }

if (isDirectRun(import.meta.url)) {
  await runSeedCli('Enneagram demo attempts', seedEnneagramDemoAttempts);
}
```

### Dev-only guard

At the top of `seedEnneagramDemoAttempts()`:

- If `process.env.NODE_ENV === 'production'`, throw with a clear message: *"This seed is dev-only. Do not run on production."*
- Mirrors the intent of other dev tooling; keeps demo data out of prod DBs.

### Prerequisites & lookup

1. Find assessment by name using exported `ENNEAGRAM_ASSESSMENT_NAME` from [`enneagram-assessment.ts`](api/prisma/seeds/enneagram-assessment.ts).
2. If missing → throw: *"Run `npm run prisma:seed:enneagram` first."*
3. Load active questions: `assessment.questions where active: true`, ordered by `orderIndex`.
4. If zero questions → throw.

### Student selection

- Query students with `realActiveStudentWhere` from [`api/src/lib/real-student.ts`](api/src/lib/real-student.ts): `{ isActive: true, isGhost: false }`.
- Exclude students who already have an attempt for this assessment (idempotent skip).
- Log summary: `created`, `skipped (existing attempt)`, `total students`.

### Random response generation

For each eligible student, per active question:

- `answeredYes = Math.random() < yesProbability`
- Use a **per-student randomized yes probability** in a reasonable range (e.g. `0.35–0.65`) so profiles differ and there is no fixed global pattern.
- Each question gets an independent coin flip (no deterministic template shared across students).

### Attempt timestamps (realistic, varied)

Per student, randomize within the assessment window when possible:

- `startedAt`: random offset between `assessment.startsAt` and `assessment.endsAt - durationSeconds`
- `submittedAt`: `startedAt + random(60s … min(durationSeconds, remaining window))`
- `deadlineAt`: `startedAt + assessment.durationSeconds`
- `status`: `'submitted'`

If the assessment window is in the past or too narrow, fall back to a recent random window (last 1–7 days) so demo data still looks plausible.

### Result computation (reuse server logic)

Do **not** hand-build `resultJson`. Reuse:

- [`resultFromAttempt`](api/src/lib/assessment-lifecycle.ts) from `assessment-lifecycle.ts` (same path as real submit in [`finalizeAssessmentAttempt`](api/src/lib/assessment-lifecycle.ts))

This guarantees admin [`EnneagramReport`](admin/src/components/enneagram-report.tsx) and student report components receive the exact shape they expect.

### DB write (transaction per student)

For each student, in a `prisma.$transaction`:

1. `assessmentAttempt.create` with nested `responses.createMany`
2. Set `resultJson` on the attempt (computed before create)

Batching is optional; per-student transactions keep partial failures isolated and are fine for demo scale.

## Package.json script

Add to [`api/package.json`](api/package.json) scripts (manual only):

```json
"prisma:seed:enneagram-attempts": "tsx prisma/seeds/enneagram-attempts-demo.ts"
```

**Do not** wire into:

- [`api/prisma/seed.ts`](api/prisma/seed.ts) (wipe seed)
- [`api/prisma/seed-production.ts`](api/prisma/seed-production.ts) (prod orchestrator)
- [`api/prisma.config.ts`](api/prisma.config.ts) (migrate reset hook)

## Usage (demo day)

From `api/`:

```bash
# 1. Ensure Enneagram assessment + questions exist
npm run prisma:seed:enneagram

# 2. Fill attempts for students without one (dev only)
npm run prisma:seed:enneagram-attempts
```

Then open admin → Assessments → Enneagram → Results tab to show per-student reports.

## Out of scope

- No API/runtime changes → no [`deploy/CHANGES.md`](deploy/CHANGES.md) entry.
- No README update unless you want it documented later.
- No `--force` overwrite of existing attempts (per your choice: skip only).
- No production support.

## Verification after implementation

1. Run seed on dev DB with a few active real students and an existing Enneagram assessment.
2. Confirm admin `GET /api/assessments/:id/results` lists attempts with non-null `result`.
3. Confirm a student account with a seeded attempt can view its report (when `resultVisible` is true).
4. Re-run seed → all students skipped (idempotent).
5. Confirm seed throws when `NODE_ENV=production`.
