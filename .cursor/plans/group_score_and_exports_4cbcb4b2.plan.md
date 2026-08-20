---
name: Group score and exports
overview: Add a quiz-level “count toward group scores” flag (separate from the existing visibility checkboxes), wire live group leaderboard math so toggling immediately includes or excludes already-submitted scores without touching attempt rows, add in-place Excel/CSV on the operational list pages, clarify the Reports hub labels, and show each student’s group in the attendance roster.
todos:
  - id: r1-schema-scoring
    content: Add Quiz.countsForGroupLeaderboard (new migration), filter dailyGroup/overallGroup, invalidate overall cache on quiz update
    status: completed
  - id: r1-admin-ui
    content: Add Count toward group scores control on quiz create and edit; keep four visibility toggles unchanged
    status: completed
  - id: r2-reports-copy
    content: Rename Reports export rows with title + one-line scope; mirror titles on tab Excel/CSV buttons
    status: completed
  - id: r2-inplace-exports
    content: Add Excel/CSV on Students, Groups, Re-attempts, Activities list, Reflections list; CSV on activity/reflection detail; relax per-quiz export gating
    status: completed
  - id: roster-group
    content: Include group on attendance roster API and show/sort by group in StudentRow
    status: completed
  - id: deploy-changelog
    content: Append deploy/CHANGES.md for migration, API restart, admin (and student if refetch) rebuild
    status: completed
isProject: false
---

# Group score control, in-place exports, attendance roster group

## Product decisions

**Keep the four existing checkboxes as visibility-only.** They already mean “can students *see* this board?” Mixing that with “does this quiz *count* toward group totals?” would break the current “hide ranks until we publish” workflow.

**Add one new quiz flag:** `countsForGroupLeaderboard` (default **on**), modeled on Activity’s `countsForLeaderboard`.

| Toggle | What it does |
|---|---|
| Daily / Overall / Daily group / Overall group (existing) | Show or hide that board from students |
| **Count toward group scores (new)** | Include or exclude this quiz’s student marks from **daily group** and **overall group** totals |

Individual daily/overall boards, student score history, and quiz reports **still include the quiz**. Only group aggregation changes.

**Why Scenario 1 and 2 need no score rewrite:** Group totals are computed live from `QuizAttempt` rows in [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts). Attempts are never copied into a stored group total. Flipping the flag only changes the filter. Attempt rows stay intact — **no data loss**, and turning the flag back on restores the same marks.

```mermaid
flowchart LR
  attempts[QuizAttempt rows stay as-is]
  flag[countsForGroupLeaderboard]
  dailyG[dailyGroup]
  overallG[overallGroup]
  indiv[dailyIndividual and overallIndividual]
  attempts --> indiv
  attempts --> flag
  flag -->|on: include quiz marks| dailyG
  flag -->|on: include quiz marks| overallG
  flag -->|off: skip this quiz| dailyG
  flag -->|off: skip this quiz| overallG
```

Existing quizzes get `true` via Prisma `@default(true)` in a **new** migration (append-only). Current group boards stay unchanged until an admin turns a quiz off (Scenario 2 retrace).

---

## R1 — Count toward group scores

### Schema and API

- New boolean on `Quiz` in [`api/prisma/schema.prisma`](api/prisma/schema.prisma): `countsForGroupLeaderboard Boolean @default(true)`.
- New migration only (do not edit old SQL).
- Zod create/update in [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts); create default `true`.
- On quiz **update**, call `invalidateOverallIndividualCache()` so the 30s in-memory overall cache cannot serve stale group totals.

### Scoring (single source of truth)

**Daily group** — [`dailyGroup(quizId)`](api/src/lib/leaderboard.ts): if that quiz’s flag is off, return **no group rows** (do not sum member scores for that quiz). Individual daily for the same quiz is unchanged.

**Overall group** — today `overallGroup()` sums each member’s full individual total (`quizPoints + individual activity points`). That would leak excluded quizzes.

Change `computeOverallIndividual()` to also accumulate `groupQuizPoints`: only attempts whose quiz has `countsForGroupLeaderboard: true`. Keep `quizPoints` as today (all published/closed quizzes) for individual overall / student performance.

Then `overallGroup()`:

- `quizPoints` = sum of members’ `groupQuizPoints`
- `memberPoints` = sum of members’ (`groupQuizPoints` + individual activity points)
- `score` = `memberPoints` + group activity marks (unchanged)

Reports that call `overallGroup()` / `dailyGroup()` ([`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts), admin leaderboards) pick this up automatically.

### Admin UI

- Create sheet Visibility tab in [`admin/src/pages/admin/quizzes.tsx`](admin/src/pages/admin/quizzes.tsx): new `SwitchRow` **above** the four visibility switches:

  - Label: `Count toward group scores`
  - Description: `When off, this quiz still ranks students individually. Marks are not added to daily or overall group totals. You can change this later; group boards update on the next refresh.`

- Edit sheet in [`admin/src/pages/admin/quiz-detail.tsx`](admin/src/pages/admin/quiz-detail.tsx): same control (checkbox + short description so it is not confused with “Daily group leaderboard”).

### Realtime under load

- **Do not** rewrite or delete attempts when the flag changes.
- Invalidate overall cache on quiz save (and keep existing invalidation on submit / activity scores / group moves).
- Student and admin leaderboard pages: add a modest `refetchInterval` (~15s) while the tab is visible so a flag flip shows up without a full reload. No websockets; no global polling.
- The in-memory overall cache is per API process (fine for a single `pm2` instance). Invalidation on write keeps concurrent admins/students consistent on the next request.

Seed / dev-prune: set the new field `true`.

---

## R2 — In-place exports + honest Reports labels

Keep the Reports page. Reuse [`sendTabularExport`](api/src/lib/tabular-export.ts) and existing `GET /api/reports/export?type=…` / per-entity export routes. No new aggregation engines.

### Clarify Reports hub ([`admin/src/pages/admin/reports.tsx`](admin/src/pages/admin/reports.tsx))

Replace one-word labels with **title + one-line scope**. Excel/CSV stay as format buttons.

| Current label | Clear title | What it actually exports |
|---|---|---|
| Student report | Student roster | Every student: contact, college, group, attendance count, quiz count, total score, rank, re-attempt notes, active |
| Group report | Group roster | Each group: code, members, capacity, overall group score and rank |
| Attendance report | Attendance matrix | One row per student; one column per session (Present/Absent) — **all sessions**, not only today |
| Quiz report | All quiz attempts | One row per student per quiz (authoritative attempt): status, correct/wrong, score, times, re-attempt notes |
| Re-attempt grants | Re-attempt grant log | Who was granted a re-attempt, which quiz, note, granted/consumed times |
| Activity marks | Activity marks list | Flat list of every individual and group mark entered |
| Student performance | Individual leaderboard totals | Quiz points + individual activity points + total + rank (same math as overall individual) |
| Group performance | Group leaderboard totals | Member points + quiz slice + group activity points + total + rank (same math as overall group, **honors the new flag**) |
| Activity performance | Ranked activity results | Per activity, ranked students or groups with marks and % |
| Reflection grading | Reflection answers (long) | One row per student per question: expected answer, student answer, match %, status, review notes |

Tab-level Excel/CSV buttons (Students / Groups / Attendance / Quizzes) get the same titles so they are not mistaken for the performance files.

### In-place export buttons (same files, no extra round-trips of logic)

Use `PageHeader` `actions` or the existing per-row download popover pattern from quizzes.

- **Students** [`students.tsx`](admin/src/pages/admin/students.tsx): Excel + CSV → `type=students`. Mentors already see only their group in the UI; if the reports export is admin-wide, gate the buttons with `requireAdmin` on the client (API is already admin-only) so mentors are not offered a dead control.
- **Groups** [`groups.tsx`](admin/src/pages/admin/groups.tsx): Excel + CSV → `type=groups`.
- **Re-attempts** [`reattempt.tsx`](admin/src/pages/admin/reattempt.tsx): Excel + CSV → `type=reattempts` (the grant form stays; this is the audit file that page was missing).
- **Quizzes list / quiz detail**: keep per-quiz export. Relax UI `canExportQuiz` in [`admin/src/lib/quiz-export.ts`](admin/src/lib/quiz-export.ts) to **any quiz with ≥1 attempt** (API already allows this). Hint: `Export after at least one student has attempted.`
- **Activities list** [`activities.tsx`](admin/src/pages/admin/activities.tsx): per-row Excel/CSV → existing `GET /api/activities/:id/export`.
- **Activity detail**: add CSV next to the existing Excel Export.
- **Reflections list** [`reflections.tsx`](admin/src/pages/admin/reflections.tsx): per-row export when `_count.submissions >= 1` → existing `GET /api/reflections/admin/:id/export`.
- **Reflection detail**: add CSV; button label **Export submissions** so it is not confused with Reports “Reflection grading” (wide vs long format).

Out of this pass (not needed for the named workflows): daily mentor-submission export, single-student dossier, opening Attendance to mentors.

---

## Attendance roster — group column

Dialog: [`admin/src/components/attendance-marks-dialog.tsx`](admin/src/components/attendance-marks-dialog.tsx) `StudentRow`.

**API** [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts): include `group: { select: { name: true, code: true } }` in `serializeAttendanceMark` and `loadAbsentStudents`. Payload adds `groupName` / `groupCode` (empty string if unassigned).

**UI:** under the student name, muted group name (or `No group`). Sort Total / Present / Absent by **group name, then student name** so a mentor chase list is grouped. Types in [`admin/src/lib/attendance-qr-session.ts`](admin/src/lib/attendance-qr-session.ts).

Roster already polls every 2s while the session is active — no extra load.

**Note:** this dialog is **admin-only** today (mentors have no Attendance nav). The group column is what admins (and later mentors, if access is opened) use to see who to chase. Mentor access to attendance is not in this change.

---

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): new Prisma migration, API restart, admin rebuild. Student app only if leaderboard refetch is added there.

## Verification

- Toggle off on a quiz with submitted attempts → daily group empty for that quiz; overall group totals drop by those marks; individual boards unchanged. Toggle on → totals restore without resubmitting.
- Reports “Group leaderboard totals” matches on-screen overall group after a toggle.
- Each listed admin page downloads Excel and CSV.
- Roster shows group on present and absent rows; unassigned students still appear.
- No edits to existing migration files; no `.env` access.
