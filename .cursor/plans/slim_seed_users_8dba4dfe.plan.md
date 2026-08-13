---
name: Slim seed users
overview: Rewrite the Prisma seed to keep catalog/demo content (settings, specializations, groups, quizzes, chairman videos, attendance session) but only one admin and one unassigned student, then wipe the DB by re-running seed.
todos:
  - id: slim-seed
    content: "Rewrite api/prisma/seed.ts: 1 admin, 1 unassigned student; keep catalog; drop extra students/attempts/attendance records"
    status: completed
  - id: readme-creds
    content: Update README demo credentials to the single student
    status: completed
  - id: run-seed
    content: Run npm run prisma:seed in api/ to wipe old data and insert the slim set
    status: completed
isProject: false
---

# Slim seed to one admin and one student

## Keep / change

Reuse existing credentials:

- Admin: `admin@asm.local` / `Admin@123` (unchanged)
- Student: `rahul@asm.local` / `Student@123` (Rahul Sharma, phone `9876500001`)

**Keep** (already created in [`api/prisma/seed.ts`](api/prisma/seed.ts)):

- Default system settings
- Specializations and all 10 groups (empty)
- Chairman video mappings
- The 3 sample quizzes + questions
- Today’s attendance session (QR token still logged)

**Remove** from the seed:

- The 80-student loop (8 per group), `FIRST_NAMES` / `LAST_NAMES`, and Priya/Amit named rows
- All quiz attempts and student responses
- All attendance records (session stays; nobody marked present)

**Student row** will have:

- `groupId: null`, `groupSelectionLocked: false`, `groupSelectedAt: null`
- Specialization still set (Marketing, same as today) — only group is unassigned
- Chairman fields unchanged for Rahul (`chairmanVideoViewed: true`, `Rahul.mp4`)

The seed already starts with `deleteMany()` on all tables, so running it again **wipes old students, attempts, attendance, and reports** then inserts the slim dataset.

```mermaid
flowchart LR
  wipe[deleteMany all tables]
  catalog[settings specs groups quizzes videos attendanceSession]
  users[1 admin + 1 student no group]
  wipe --> catalog --> users
```

## Code changes

1. **[`api/prisma/seed.ts`](api/prisma/seed.ts)** — drop name arrays and bulk student/attempt/attendance-record loops; create a single `student.create` without `groupId`. Update the console summary to only print the one admin and one student.

2. **[`README.md`](README.md)** — demo credentials: one student only (`rahul@asm.local` / `Student@123`).

## Re-seed (wipe + insert)

From `api/`:

```bash
npm run prisma:seed
```

That runs [`tsx prisma/seed.ts`](api/package.json), which clears existing rows then inserts the new set. No migration change; `groupId` is already optional on [`Student`](api/prisma/schema.prisma).

Will not use `prisma migrate reset` (drops the whole DB). Seed wipe is enough.

After seed, confirm the log shows:

- `Admin: admin@asm.local / Admin@123`
- `Student: rahul@asm.local / Student@123`
