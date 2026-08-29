---
name: Exclude group activity marks
overview: Fix student individual performance calculations so group activity marks (`GroupActivityScore`, type `group` or group side of `both`) never flow into `StudentDailyPerformance` or student-facing summaries. Group dashboards and group leaderboards keep current behavior.
todos:
  - id: split-activity-helpers
    content: Add memberIndividualActivity, individualActivityApplicable, individualActivityPendingForMember in daily-score-engine.ts
    status: pending
  - id: fix-student-daily-upsert
    content: Update student branch in upsertDailyScoresForDate to use individual-only activity, pending, weights, and dailyScore
    status: pending
  - id: recompute-verify
    content: Recompute reportable StudentDailyPerformance rows and verify Student Report vs group dashboards on group-only and both-type days
    status: pending
  - id: deploy-changes
    content: Append deploy/CHANGES.md entry (API restart + optional daily score recompute)
    status: pending
isProject: false
---

# Exclude group activity marks from student individual summary

## Problem

Today there are **two scoring models**:

| System | Group activity in student total? |
|---|---|
| Leaderboard / score history ([`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts), [`api/src/lib/score-history.ts`](api/src/lib/score-history.ts)) | **No** — already correct |
| Daily performance / Student Report ([`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts)) | **Yes** — bug |

The daily engine’s `memberActivity()` blends **individual + group** marks per student:

```181:214:api/src/lib/daily-score-engine.ts
function memberActivity(memberId, groupId, activities) {
  // ...
  if (activityHasGroup(activity.type)) {
    const earned = activity.groupByGroup.get(groupId);
    // included in student pct, marks, max
  }
}
```

That persisted data feeds:

- Admin **Student Report** ([`api/src/lib/student-report.ts`](api/src/lib/student-report.ts))
- Student history dialog ([`admin/src/components/student-performance-history-dialog.tsx`](admin/src/components/student-performance-history-dialog.tsx))
- **Group Matrix → student rows** ([`loadGroupMatrixDetail`](api/src/lib/daily-score-engine.ts))
- Student report exports

Group dashboards (heatmap, day-wise trend, group matrix **group summary**) read `GroupDailyPerformance` and should **not** change.

```mermaid
flowchart LR
  subgraph sources [Activity marks]
    IAS[IndividualActivityScore]
    GAS[GroupActivityScore]
  end
  subgraph studentPath [Student individual summary]
    memberIndividual[memberIndividualActivity]
    SDP[StudentDailyPerformance]
    SR[Student Report / exports]
  end
  subgraph groupPath [Group calculations]
    memberFull[memberActivity]
    GDP[GroupDailyPerformance]
    GH[Heatmap / trend / group totals]
  end
  IAS --> memberIndividual --> SDP --> SR
  IAS --> memberFull
  GAS --> memberFull --> GDP --> GH
  GAS -.->|exclude| memberIndividual
```

## Target behavior

For each student/day in `StudentDailyPerformance`:

1. **Activity score/marks** — only from `IndividualActivityScore` on activities where `activityHasIndividual(type)` (`individual` or `both`).
2. **Activity applicable** — `true` only when the day has at least one individual-scorable activity for that group; **group-only days → N/A** for the student.
3. **Activity pending** — per-student: missing **individual** marks only; do **not** block a student because group marks are missing or another member lacks individual marks.
4. **Daily total & weights** — recompute per student using `approvedWeights(hasQuiz, individualActivityApplicable)` so group-only days do not allocate activity weight into the student’s total.
5. **`both`-type activities** — student gets the **individual portion only**; group portion stays on group rows only.

Group-level logic in the same function stays as-is:

- `memberActivity()` for `GroupDailyPerformance.activityScore`
- `activityPending()` (individual + group missing) for group pending state

## Implementation (API only)

**Primary file:** [`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts)

Add helpers alongside existing activity functions:

- `individualActivityApplicable(activities, groupId)` — any applicable activity with `activityHasIndividual`
- `individualActivityPendingForMember(activities, groupId, memberId)` — missing individual score for that member
- `memberIndividualActivity(memberId, groupId, activities)` — copy of `memberActivity()` **without** the `activityHasGroup` block

Update the **student** branch inside `upsertDailyScoresForDate()` (currently ~lines 409–465):

- Replace `memberActivity` → `memberIndividualActivity`
- Replace shared `row.activityApplicable` / `row.pending` / `row.weights` with **student-specific** values derived from individual-only rules
- Persist corrected `activityApplicable`, `activityPending`, `activityScore`, `activityMarks`, `activityMax`, component weights, `dailyScore`, and `status` on `StudentDailyPerformance`

**No Prisma migration** — same columns, corrected values after recompute.

**No admin/student UI code changes** — consumers already render N/A / Pending / marks from persisted fields.

**Unchanged files** (group calculations):

- [`api/src/lib/group-daily-performance.ts`](api/src/lib/group-daily-performance.ts) — heatmap activity %
- [`api/src/lib/daywise-performance-trend.ts`](api/src/lib/daywise-performance-trend.ts) — dashboard trend
- [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts) / [`api/src/lib/score-history.ts`](api/src/lib/score-history.ts) — already correct

## Recompute persisted rows

Existing `StudentDailyPerformance` rows contain blended marks. After deploy:

- Reports already call `ensureDailyScoresForDates()` ([`api/src/lib/student-report.ts`](api/src/lib/student-report.ts)) — those days will refresh on next load
- For immediate consistency across all history, run a one-time recompute of reportable days on VPS after API restart (same pattern as other daily-score fixes)

## Verification

Manual checks after recompute:

1. **Group-only activity day** — Student Report: student activity = **N/A**, marks blank; group heatmap/trend still show group activity score.
2. **`both`-type activity** — Student shows individual marks/% only; group summary includes combined logic.
3. **Group marks pending, individual complete** — Student **not** pending; group row can still be pending.
4. **Student score history / leaderboard** — unchanged (still excludes group marks from `summary.total`).
5. **Group Matrix detail** — group summary unchanged; per-student rows match Student Report.

Optional: add a focused unit test file for the new helper functions (individual applicable/pending/scoring) if time permits — no existing tests in this area.

## Deploy

Append note to [`deploy/CHANGES.md`](deploy/CHANGES.md):

- **Apps affected:** api
- Restart API; no admin/student rebuild required unless you want to redeploy anyway
- Recommend recompute of reportable daily scores after restart
