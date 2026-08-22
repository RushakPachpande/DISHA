---
name: Program window heatmap
overview: Add a changable Induction start/end setting that locks every custom date-range filter and API range. Recalculate heatmap days with Sunday skipped, attendance-gated scoring, and the 40/30/30, 40/20/20/20, or equal-split rules depending on whether a quiz and/or activity exists.
todos:
  - id: settings-window
    content: Add inductionStartDate/inductionEndDate to settings, admin Settings UI, and GET program-window
    status: completed
  - id: lock-filters
    content: Clamp FilterTimeline, heatmap calendar, and resolveDashboardRange to the program window
    status: completed
  - id: heatmap-weights
    content: Skip Sundays; score weekdays with attendance; apply 40/30/30, 40/20/20/20, or equal split; round daily once
    status: completed
isProject: false
---

# Induction date lock and heatmap scoring

## Suggested heatmap logic (this is the scoring change)

**Sunday (IST):** skip the day entirely — no column, not in Overall. Attendance/quiz/reflection that happen to fall on Sunday do not affect the heatmap.

**Weekday scored only if** there is an attendance session that IST day. No session → blank (grey), excluded from Overall. Quiz/reflection/activity are **not** required to show a number.

**What “exists” means**

- Quiz: published or closed, `scheduledDate` that day
- Activity: any non-draft activity, `activityDate` that day (program-wide, all groups)
- Reflection: published or closed, `scheduledDate` that day
- Attendance: any session with `date` that day

**Weights (always sum to 100% of the components that are in the formula)**

```text
Quiz exists, no activity:     Quiz 40 + Attendance 30 + Reflection 30
Quiz exists, activity exists: Quiz 40 + Attendance 20 + Activity 20 + Reflection 20
No quiz, activity exists:     Attendance + Activity + Reflection, equal (1/3 each)
No quiz, no activity:         Attendance + Reflection, equal (50 / 50)
```

If a weekday has attendance but **no published reflection**, omit reflection from the split (same idea as missing quiz): attendance-only → daily % = attendance %; attendance + activity → 50/50. That keeps today’s cell visible. When the reflection is published, the live formula includes it (0% if nobody submitted).

If a quiz **exists** and nobody in the group submitted → quiz = **0%** (still in the 40% slot). Same for reflection/activity when they exist.

**No percentage drift**

Do **not** round 100/3 to 33.3 then 33.3 then 33.4 as stored weights.

- Daily score = exact weighted sum using `weight = 1/n` or `40/100`, then **round once** to 1 decimal.
- Equal 3-way: `round1((attendance + activity + reflection) / 3)` — same as equal 100%.
- Dialog contributions: `component × weight`; show the rounded **daily total from the server** as the official figure so 33⅓ math cannot disagree with the cell.

Leaderboards and KPI reports stay on their existing formulas. Only the heatmap helper changes.

```mermaid
flowchart TD
  day[IST weekday]
  sun{Sunday?}
  att{Attendance session?}
  quiz{Published or closed quiz?}
  act{Non-draft activity?}
  skip[Skip column]
  blank[Blank cell]
  w403030[40 30 30]
  w40202020[40 20 20 20]
  eq3["Equal 1/3 att act refl"]
  eq2["Equal 50 50 att refl"]
  score[Round daily once]
  day --> sun
  sun -->|yes| skip
  sun -->|no| att
  att -->|no| blank
  att -->|yes| quiz
  quiz -->|yes| act
  act -->|no| w403030 --> score
  act -->|yes| w40202020 --> score
  quiz -->|no| act
  act -->|yes| eq3 --> score
  act -->|no| eq2 --> score
```

---

## 0. Induction start and end (Settings)

Store `inductionStartDate` and `inductionEndDate` (`YYYY-MM-DD` or null) on `SystemSetting` via existing [`api/src/lib/settings.ts`](api/src/lib/settings.ts). No Prisma migration.

- Admin Settings card: **Induction period** — start date, end date, Save (same PUT as other settings).
- Both required together; `start <= end`.
- Unset: keep today’s behaviour (lookback 92 days from today).
- Set: calendar min = start, max = `min(end, today)`. Drop the 92-day lookback **inside that window** (a 4-week program is fully selectable).

**Server (source of truth):** [`resolveDashboardRange`](api/src/lib/dashboard-reports.ts) becomes async, reads settings, rejects `from` before start, `to` after end or after today. All dashboard/reports/heatmap `from`/`to` already go through this.

**UI lock:** [`admin/src/components/filter-timeline.tsx`](admin/src/components/filter-timeline.tsx) and heatmap custom calendar. Student app has **no** custom range filters. Event schedulers (`date-time-picker` on quizzes/activities) stay as-is (not filters).

Chairman cannot open Settings; add `GET /api/reports/program-window` (`requireAuth` + `requireAdminOrChairman`) returning `{ start, end }` so Dashboard/Reports/heatmap calendars can disable dates.

Clamp presets: Today/Yesterday/Last 7 Days stay inside `[start, min(end, today)]`.

---

## Files

- [`api/src/lib/settings.ts`](api/src/lib/settings.ts) + [`api/src/modules/admin/routes.ts`](api/src/modules/admin/routes.ts) `settingsSchema`
- [`admin/src/pages/admin/settings.tsx`](admin/src/pages/admin/settings.tsx)
- [`api/src/lib/dashboard-reports.ts`](api/src/lib/dashboard-reports.ts) + heatmap parse path
- [`api/src/lib/group-daily-performance.ts`](api/src/lib/group-daily-performance.ts) Sunday skip + new weights + attendance-only blank rule
- [`admin/src/components/filter-timeline.tsx`](admin/src/components/filter-timeline.tsx), [`admin/src/components/group-performance-heatmap.tsx`](admin/src/components/group-performance-heatmap.tsx)
- [`deploy/CHANGES.md`](deploy/CHANGES.md): API restart + admin rebuild; no migration

Do not change [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts).
