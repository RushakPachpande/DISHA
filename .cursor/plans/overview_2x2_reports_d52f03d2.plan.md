---
name: Overview 2x2 reports
overview: Add a 2x2 snapshot grid at the top of Reports Overview for Student, Quiz, Reflection, and Activity. Student always shows a roster summary; Quiz, Reflection, and Activity use the same “conducted” rules as daily scoring and show a structured empty state when nothing ran in the selected date filter.
todos:
  - id: api-sections
    content: Extend loadReportsOverview with sections (student always; quiz/reflection/activity conducted flags + snapshot stats) using the same date window and published/closed vs non-draft rules as daily scoring
    status: completed
  - id: overview-grid-ui
    content: "Add reports-overview-grid 2x2 cards at the top of Overview: structured stats when conducted, Empty not-conducted messages with exact date/range copy, View links, loading skeletons"
    status: completed
  - id: wire-and-deploy-note
    content: Wire the grid in reports.tsx, keep existing overview widgets below, append deploy/CHANGES.md, typecheck api + admin
    status: completed
isProject: false
---

# Reports overview 2x2 sections

## Decisions (from you)

- **Place the 2x2 at the top** of the Overview tab. Keep the existing KPI row, charts, tables, and export list below it.
- **Student Report is never “not conducted.”** Always show student summary (zeros / “—” are fine). Only Quiz, Reflection, and Activity can be not conducted.

## Layout

In [`admin/src/pages/admin/reports.tsx`](admin/src/pages/admin/reports.tsx), insert a new grid as the first child of the Overview `TabsContent` (before the 5 KPI cards):

```
grid-cols-1 gap-4 md:grid-cols-2
```

Four equal `Card`s, same structure, stretched to a shared min-height so empty and filled states align:

| Position | Section |
|---|---|
| Top-left | Student Report |
| Top-right | Quiz Report |
| Bottom-left | Reflection Report |
| Bottom-right | Activity Report |

On phones they stack in that order. Extract the grid into [`admin/src/components/reports-overview-grid.tsx`](admin/src/components/reports-overview-grid.tsx) so `reports.tsx` does not grow further.

Each card:

- Header: title + short “View” control
  - Student → `/admin/reports?tab=students`
  - Quiz → `/admin/reports?tab=quizzes`
  - Reflection → `/admin/reflections` (no Reflection Report tab yet)
  - Activity → `/admin/activities` (no Activity Report tab yet)
- Body when conducted (or always for Student): **3 compact stats + a short list** (up to 4 rows)
- Body when not conducted: shared empty block (below)

Do **not** add new report tabs in this work.

```mermaid
flowchart TD
  filter[Date filter from/to]
  api["GET /api/reports/overview"]
  grid[2x2 snapshot cards]
  rest[Existing KPIs charts tables exports]
  filter --> api
  api --> grid
  api --> rest
```

## What “conducted” means (must match scoring)

Reuse the same window and status rules as [`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts) `loadDaySource` / `listReportableYmds`, scoped to the selected **from–to** via `reportEventWindow`:

- **Quiz conducted** — at least one quiz with `scheduledDate` in range and `status` in `published | closed`. Drafts do not count. **Zero attempts still counts as conducted** (show 0 attempts, not the empty message).
- **Reflection conducted** — at least one reflection with `scheduledDate` in range and `status` in `published | closed`. Drafts do not count. Zero completions still counts as conducted.
- **Activity conducted** — at least one activity with `activityDate` in range and `status` not `draft` (`active` or `completed`). Missing marks still counts as conducted.

Student section: always `conducted: true`. If there are no students, show `0`. If there are no attendance sessions, show attendance as `—` (not an empty “not conducted” card).

## Empty state (Quiz / Reflection / Activity only)

Use the existing shadcn [`Empty`](admin/src/components/ui/empty.tsx) primitives, compacted for a card (`p-6`, icon + title + one sentence). Do not use a vague “No data.”

**Title:** `{Quiz|Reflection|Activity} not conducted`

**Description** (date from the filter, via `formatDisplayDate`):

- Single day (`from === to`): `No published or closed quiz was scheduled on 24 Aug 2026.`
- Range: `No published or closed quiz was scheduled from 20 Aug 2026 to 24 Aug 2026.`

Swap nouns for reflection (`reflection` / `published or closed`) and activity (`activity` / `active or completed`; activity uses `activityDate`, not `scheduledDate`).

Center the empty block inside the card so all four cells stay visually even.

## Snapshot stats when the section has content

**Student Report** (always)

- Students (registered as of `to` — existing `kpis.registeredStudents`)
- Attendance % (`kpis.attendancePct`, or `—` when no sessions)
- Present / absent when sessions exist; otherwise hint “No attendance session in this range”
- List: top 4 students by rank from existing `students`

**Quiz Report**

- Quizzes in range, authoritative attempts, average score %
- List: existing `quizSeries` (name, date, avg %)

**Reflection Report** (new on the API)

- Reflections in range, completed submissions, completion % = distinct students with `completedAt` / registered students
- List: title, date, completed count

**Activity Report** (new on the API)

- Activities in range, individual marks entered, group marks entered
- List: name, type, date

While the overview query is loading, show four `Skeleton` cards in the same 2x2.

## API

Extend [`api/src/lib/reports-overview.ts`](api/src/lib/reports-overview.ts) (same `GET /api/reports/overview` in [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts)). Keep all current fields so the widgets below keep working.

Add a `sections` object:

```ts
sections: {
  student: { conducted: true; students; attendancePct; present; absent; hasSessions; top: [...] }
  quiz: { conducted: boolean; count; attempts; avgScorePct; items: [...] }
  reflection: { conducted: boolean; count; completed; eligible; completionPct; items: [...] }
  activity: { conducted: boolean; count; individualMarks; groupMarks; items: [...] }
}
```

Query reflections and activities in the same `Promise.all` as quizzes, with the same event window. Restrict student/attempt/score counts with existing `realStudentWhere` / group filter if `groupId` is present.

No schema change, no new endpoint, no new env vars.

## Deploy

Admin UI + API runtime. Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull, `npm ci` in `api/` and `admin/`, restart API, rebuild and re-serve admin.

## Verify

- `npx tsc --noEmit` in `api/` and `admin/`
- In the browser on Overview: Today / Yesterday / a custom range that includes a conducted quiz vs a day with none; confirm Student never shows the empty card; confirm a published quiz with 0 attempts still shows as conducted
- Existing KPI/chart/table/export block still renders under the grid
- Do not start extra Vite/API if 5174/3001 are already listening
