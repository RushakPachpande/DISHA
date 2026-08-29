---
name: Production scoring fix
overview: Fix broken Total/Reflection trend lines and unify all daily performance calculations (trend, heatmap, group matrix, student report) around one scoring engine with consistent pending/fallback rules before production deploy.
todos:
  - id: shared-reflection-resolver
    content: Add resolveGroupReflectionPct in daily-group-score.ts (points-first, submission fallback, pointsPending flag)
    status: completed
  - id: fix-daily-score-engine
    content: "Update upsertDailyScoresForDate: reflection fallback, pending = activity only, persist reflectionPending; implement student individual activity exclusion"
    status: completed
  - id: align-heatmap
    content: Replace heatmap dayWeights with approvedWeights; use shared reflection resolver (prefer reading GroupDailyPerformance)
    status: completed
  - id: fix-trend-api-ui
    content: Fix daywise-performance-trend mapping + tooltip reflectionPending/total pending rules
    status: completed
  - id: recompute-verify-deploy
    content: Recompute reportable days, cross-verify matrix/heatmap/trend, build, update deploy/CHANGES.md
    status: completed
isProject: false
---

# Production scoring & trend chart fix

## Root cause analysis

The Total line breaks because **component lines and Total use different rules**:

| Layer | Component lines (Attendance/Quiz/Reflection/Activity) | Total line |
|---|---|---|
| [`daywise-performance-trend.ts`](api/src/lib/daywise-performance-trend.ts) | Always a number; N/A/pending → **0** on chart | Uses `GroupDailyPerformance.dailyScore`; **null when pending** |
| Chart UI | `connectNulls={true}` | `connectNulls={false}` → **gaps / isolated dots** |

```mermaid
flowchart TD
  subgraph engine [daily-score-engine upsertDailyScoresForDate]
    RP[reflectionPendingFlag]
    AP[activityPendingFlag]
    P["pending = RP OR AP"]
    DS["dailyScore = pending ? null : weightedTotal(...)"]
  end
  subgraph trend [daywise-performance-trend]
    CS["componentScore → 0 when pending/N/A"]
    TS["totalScore = dailyScore or null"]
  end
  P --> DS
  DS --> TS
  CS --> ChartComponents[Continuous component lines]
  TS --> ChartTotal[Broken Total line]
```

**Why screenshots look the way they do:**

1. **Reflection line invisible** — `reflectionScore` is `null` in DB when reflection points are not imported (`f0a5353`). Trend maps null → 0, so the purple line sits on y=0 overlapping Activity.
2. **Total broken / single points** — `reflectionPendingFlag` (and sometimes `activityPendingFlag`) sets `dailyScore = null` for that day. Recharts skips null points (`connectNulls={false}`).
3. **Heatmap was fixed locally** — [`group-daily-performance.ts`](api/src/lib/group-daily-performance.ts) now uses submission-rate fallback for reflection, but **persisted `GroupDailyPerformance` (used by trend + matrix) was not updated** — so heatmap and trend disagree.
4. **Weight formula mismatch** — Heatmap uses dynamic `dayWeights()` (splits 60% among present components). Matrix/trend use fixed `approvedWeights()` per spec ([`to-do/Dashboard_Daywise_Performance_Trend.md`](to-do/Dashboard_Daywise_Performance_Trend.md) §6). Same group+day can show different totals.

---

## Target behavior (single source of truth)

Per product spec §11: **Group Matrix, Group Detail, Dashboard Trend, and Heatmap must show the same Daily Group Performance %** for a given group+date.

Pending rules (spec §7):

- **Activity marks missing** → daily total **Pending** (null on chart is OK; tooltip says Pending). Component activity line may still plot 0 for visual continuity (already agreed UX).
- **Reflection points not imported** → use **submission-rate fallback** for scoring (same as heatmap fix today); flag `reflectionPending` in tooltip until points are assigned.
- **Component not conducted** → N/A (weight scenario switches via `approvedWeights`).

---

## Implementation plan

### 1. Centralize reflection scoring (API core)

**File:** [`api/src/lib/daily-group-score.ts`](api/src/lib/daily-group-score.ts)

Add shared helper (extract from heatmap + existing functions):

```ts
resolveGroupReflectionPct(memberIds, bundles) → {
  score: number | null,
  pointsPending: boolean  // true when using submission fallback
}
```

- If all completed submissions have points → use points-based `%` (current `groupReflectionScore`).
- If any completed submission lacks points → use submission-rate `%` (current `reflectionSubmissionPctForGroup` in heatmap).
- Export for reuse; remove duplicate logic from heatmap.

### 2. Fix persisted daily scores (root fix)

**File:** [`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts)

In `upsertDailyScoresForDate()`:

- Replace raw `groupReflectionScore` + `reflectionPendingFlag` blocking with `resolveGroupReflectionPct`.
- **Change pending gate:** `dailyScore` pending only when **`activityPendingFlag`** (not reflection points pending).
- Persist `reflectionScore` from resolver (non-null when reflection conducted).
- Persist `reflectionPending = pointsPending` (for tooltip/matrix "Pending" on reflection component).
- Mirror same rules in **student** daily rows (`studentReflectionScore` path): use fallback score, separate pending flag.

This fixes Group Matrix, Group Detail, Student Report, and Trend at the source.

### 3. Align heatmap with matrix weights

**File:** [`api/src/lib/group-daily-performance.ts`](api/src/lib/group-daily-performance.ts)

- Replace `dayWeights()` with **`approvedWeights(hasQuiz, activityApplicable)`** from [`daily-group-score.ts`](api/src/lib/daily-group-score.ts).
- Use shared `resolveGroupReflectionPct` (remove local duplicate).
- **Optional but recommended:** after `ensureDailyScoresForDates`, read **`GroupDailyPerformance`** for cell values instead of recomputing live — guarantees heatmap === matrix. If keeping live calc, it must call the same helpers as step 2.

### 4. Fix trend API mapping

**File:** [`api/src/lib/daywise-performance-trend.ts`](api/src/lib/daywise-performance-trend.ts)

- Map `reflectionPending` from DB (field exists on `GroupDailyPerformance`; not currently queried).
- **`componentScore` reflection:** use stored `reflectionScore` (will be non-null after step 2); tooltip shows **Pending** when `reflectionPending`.
- **`totalScore`:** use stored `dailyScore` directly; null **only** when `activityPending && activityApplicable` (true activity pending).
- **All Groups aggregate:** member-weighted mean of `dailyScore` across groups that have a non-null score; do not let one pending group zero out the day if others scored (current `weightedTotalMean` is close — verify after step 2).
- Remove ad-hoc `componentScore` → 0 masking for reflection pending (score will be real fallback value).

### 5. Trend chart UI polish

**File:** [`admin/src/components/daywise-performance-trend.tsx`](admin/src/components/daywise-performance-trend.tsx)

- Add `reflectionPending` to types + tooltip (`metricLabel` Pending case).
- Total tooltip: Pending when `totalScore == null` (activity pending), not when `status === 'pending'` from old reflection logic.
- Keep `connectNulls={false}` on Total **only for true activity-pending days** (spec-correct). After step 2, Total should be continuous on most days.

### 6. Student individual summary (planned, include in same push)

**File:** [`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts)

Implement from [exclude group activity plan](.cursor/plans/exclude_group_activity_marks_301ada09.plan.md):

- `memberIndividualActivity()` — individual marks only.
- Student `activityApplicable` / `activityPending` / weights / `dailyScore` computed per-student (group activity marks never in student summary).

### 7. Recompute + verify before deploy

After API changes:

1. Run recompute for all reportable days (`ensureDailyScoresForDates` over program window, or existing ops script).
2. Manual cross-check same group+date across:
   - Dashboard trend (single group + All Groups)
   - Group Matrix / Group Detail
   - Heatmap cell + breakdown dialog
3. Confirm Total line continuous except activity-pending days.
4. Confirm Reflection line visible with sensible values when reflections exist.

**Build checks:** `api/` tsc, `admin/` build.

**Deploy:** single consolidated entry in [`deploy/CHANGES.md`](deploy/CHANGES.md) — API restart + admin rebuild + recompute note.

---

## Files touched (summary)

| File | Change |
|---|---|
| [`api/src/lib/daily-group-score.ts`](api/src/lib/daily-group-score.ts) | Shared `resolveGroupReflectionPct` |
| [`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts) | Fix pending gate, reflection fallback, student individual activity |
| [`api/src/lib/group-daily-performance.ts`](api/src/lib/group-daily-performance.ts) | Align weights + shared reflection helper |
| [`api/src/lib/daywise-performance-trend.ts`](api/src/lib/daywise-performance-trend.ts) | Fix total/component mapping + reflectionPending |
| [`admin/src/components/daywise-performance-trend.tsx`](admin/src/components/daywise-performance-trend.tsx) | Tooltip pending flags |
| [`deploy/CHANGES.md`](deploy/CHANGES.md) | Consolidated production deploy steps |

No Prisma migration required (fields already exist).

---

## Expected outcome

- **Total line:** continuous across days; gaps only when activity marks genuinely pending.
- **Reflection line:** visible with submission-based % until points imported; tooltip marks points as Pending.
- **Heatmap / Matrix / Trend:** same daily % for the same group+date.
- **Student Report:** group activity marks excluded from individual student totals.
