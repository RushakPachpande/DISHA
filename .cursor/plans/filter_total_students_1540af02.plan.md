---
name: Filter total students
overview: Count Total Students as everyone registered by the end of the selected timeline (`to`), so Yesterday and custom ranges exclude students who registered after that day.
todos:
  - id: cutoff-count
    content: Count totalStudents with createdAt before end of selected `to`; hint as of displayTo
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md
    status: completed
isProject: false
---

# Total Students follows the timeline

[`api/src/lib/dashboard-reports.ts`](api/src/lib/dashboard-reports.ts) currently counts **all** non-ghost students for Total Students, ignoring `from`/`to`. New Registration already uses the IST window.

**Rule:** cumulative roster as of the **end of `to`** (inclusive):

`createdAt < inclusiveInstantBounds(from, to).end`

That is the start of the next IST day after `to`.

| Preset | Meaning |
|--------|---------|
| Today | Registered through today (includes today’s new students) |
| Yesterday | Registered through yesterday (excludes today’s `createdAt`) |
| Custom | Registered through the custom **To** date (students created after `to` are excluded). `from` does not drop earlier students. |

Keep `realStudentWhere` (non-ghost) and optional `groupId`. Ghosts stay out.

Update the Total Students hint in [`admin/src/pages/admin/dashboard.tsx`](admin/src/pages/admin/dashboard.tsx) to `Registered as of {displayTo}` so it matches the cutoff.

Export KPI sheet uses the same payload — no separate export logic.

Present / absent / quiz still use the **current** active roster (existing behavior). Only this card’s count changes.

No migration. Append [`deploy/CHANGES.md`](deploy/CHANGES.md): API restart + admin rebuild.
