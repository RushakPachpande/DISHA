---
name: Seed production script
overview: Add `api/prisma/seed-production.ts` plus an npm script that wipes the DB and seeds one admin, the five production specializations, default settings, and one Practice Quiz with sample MCQs (no students/groups).
todos:
  - id: write-seed-production
    content: Create api/prisma/seed-production.ts (wipe, settings, admin, 5 specs, Practice Quiz + sample MCQs)
    status: completed
  - id: wire-script-readme
    content: Add prisma:seed:production to package.json and a short README note
    status: completed
  - id: run-seed
    content: Run npm run prisma:seed:production and confirm output
    status: completed
isProject: false
---

# Seed production script

## Scope

New file [`api/prisma/seed-production.ts`](api/prisma/seed-production.ts), modeled on the wipe + insert pattern in [`api/prisma/seed.ts`](api/prisma/seed.ts).

**Creates:**
- Default system settings (`DEFAULT_SETTINGS`)
- One admin: `admin@asm.local` / `Admin@123` (name: ASM Administrator)
- Specializations (exact names): Business Analytics, Human Resource, International Finance, Marketing, OSCM
- One quiz named **Practice Quiz**, status `draft`, with a small sample MCQ set (reuse the existing sample questions from [`seed.ts`](api/prisma/seed.ts): mix of single + multiple MCQ, ~8 questions), 15-minute duration, scheduled for today with a sensible `startsAt`/`endsAt` window (same field shape as current schema: `endsAt`, not `startCutoffAt`)

**Does not create:** students, groups, chairman videos, attendance, attempts, or extra quizzes.

## Wiring

- Add script in [`api/package.json`](api/package.json): `"prisma:seed:production": "tsx prisma/seed-production.ts"`
- Leave default Prisma seed pointing at `seed.ts` (unchanged)
- Brief note in [`README.md`](README.md) under demo/seed docs: how to run production seed

## Run after implement

From `api/`:

```bash
npm run prisma:seed:production
```

Confirm console logs admin credentials and that Practice Quiz + 5 specializations were created.
