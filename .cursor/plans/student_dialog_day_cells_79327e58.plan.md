---
name: Student dialog day cells
overview: Update the Student Summary row-click dialog to match Attendance’s day-row layout, with Attendance / Reflection / Quiz / Activity cells that show categorical labels for a single-day filter and reused daily-score percentages for a date-range filter.
todos: []
isProject: false
---

# Student performance dialog: categorical vs %

## Behavior

Dialog stays day-scoped to the Student Report timeline (`from`–`to`), one row per reportable day (same chrome as Attendance: Date + weekday).

| Timeline | Cell display |
|----------|----------------|
| Single day (`from === to`) | Categorical labels |
| Date range (`from !== to`) | Calculated % via existing `StudentDailyPerformance` metric cells |

**Columns (only these + Date):** Attendance · Reflection · Quiz · Activity  
Drop Total % and Status from the dialog.

### Single-day labels (derive from persisted daily row)

| Column | Present | Absent / negative | Other |
|--------|---------|-------------------|--------|
| Attendance | Present (`attendanceScore === 100`) | Absent (`0`) | N/A if not applicable |
| Reflection | Submitted (`reflectionScore === 100`) | Not Submitted (`0`) | N/A |
| Quiz | Attempted (`quizMarks != null`) | Not Attempted (applicable, no marks) | N/A |
| Activity | Participated (`activityMarks != null`) | Not Participated (applicable, not pending, no marks) | Pending / N/A |

Use success/outline badges similar to [`AttendanceDayHistoryDialog`](admin/src/components/attendance-day-history-dialog.tsx).

### Date-range cells

Reuse existing daily `MetricCell` values already built in [`mapDayRow`](api/src/lib/student-report.ts) / `formatMetric` — same scores as Group Matrix / Student Summary aggregation (no new scoring math).

## Implementation

1. **API** — [`api/src/lib/student-report.ts`](api/src/lib/student-report.ts)  
   - Add `singleDay: boolean` on history payload (`from === to`).  
   - Extend each day with categorical fields (or a small `status` union per component) alongside existing metric cells so the UI does not re-guess Attempted vs 0%.  
   - Keep loading from `StudentDailyPerformance` + `ensureDailyScoresForDates` (already accurate).

2. **UI** — [`admin/src/components/student-performance-history-dialog.tsx`](admin/src/components/student-performance-history-dialog.tsx)  
   - Headers: `Attendance` / `Reflection` / `Quiz` / `Activity` (append ` %` only in range mode).  
   - If `singleDay`: render categorical badges.  
   - If range: `formatMetric(cell)` only (drop marks `x / y` and Total/Status).  
   - Slightly tighten dialog width toward Attendance’s feel while keeping four columns readable.

3. **Deploy** — Append [`deploy/CHANGES.md`](deploy/CHANGES.md) (api restart + admin rebuild).

No Student Summary table column changes.
