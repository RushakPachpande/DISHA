---
name: Quiz Review Reflection Points
overview: Add student quiz answer review (leveraging existing `answersVisible` API), then implement admin reflection points (per-reflection max, manual edit, import/export round-trip) and wire points-based reflection scoring with pending-until-graded behavior into daily scores, reports, heatmaps, trends, and leaderboards.
todos:
  - id: quiz-review-student
    content: "Student quiz review UI: extend attempt types, review mode on quiz-take, Review button on quiz-list; add answersVisible to /quizzes/active"
    status: completed
  - id: reflection-schema
    content: "Prisma migration: Reflection.maxPoints, ReflectionSubmission.points, reflectionPending on daily performance tables"
    status: completed
  - id: reflection-admin-points
    content: Admin maxPoints field, Points column with inline PATCH, extend responses API
    status: completed
  - id: reflection-import-export
    content: Add Points to export; build reflection-points-import.ts + validate/commit endpoints + admin import dialog
    status: completed
  - id: scoring-integration
    content: Update daily-score-engine, group-daily-performance, student-report, leaderboard for points-based reflection with pending-until-graded
    status: completed
  - id: deploy-changelog
    content: Append deploy/CHANGES.md with migration, API restart, admin+student rebuild steps
    status: completed
isProject: false
---

# Quiz Answer Review + Reflection Points

## Current state

**Quizzes (BrainPulses):** Admin already has **Show answers after submit** (`answersVisible`) in [admin/src/pages/admin/quiz-detail.tsx](admin/src/pages/admin/quiz-detail.tsx). The API in [api/src/modules/attempts/routes.ts](api/src/modules/attempts/routes.ts) already returns `options[].isCorrect` and `questions[].isCorrect` when the attempt is complete and `answersVisible` is true. The student app never reads or renders this — post-submit UI in [student/src/pages/quiz-take.tsx](student/src/pages/quiz-take.tsx) is score-only, and [student/src/pages/quiz-list.tsx](student/src/pages/quiz-list.tsx) shows "Completed" with no way back to review.

**Reflections:** Submissions exist (`ReflectionSubmission`, `ReflectionAnswer`) but there is **no points field**. Daily scoring treats reflection as binary submit/no-submit (100/0) in [api/src/lib/daily-score-engine.ts](api/src/lib/daily-score-engine.ts). Admin responses UI is in [admin/src/pages/admin/reflection-detail.tsx](admin/src/pages/admin/reflection-detail.tsx); export exists at `GET /api/reflections/admin/:id/export` but has no Points column.

**Your decisions (confirmed):**
- `maxPoints` is **per reflection** (like Activity `maxMarks`)
- Submitted + no points → **pending** (excluded from calculations)
- Not attempted → **0**

---

## Part 1 — Student quiz answer review

### API (small addition)
- Include `answersVisible` in `GET /api/quizzes/active` response ([api/src/modules/attempts/routes.ts](api/src/modules/attempts/routes.ts) sibling: [api/src/modules/quizzes/routes.ts](api/src/modules/quizzes/routes.ts) ~L346) so the list page knows when review is allowed.

No change to answer-gating logic — server already enforces `answersVisible`.

### Student UI

```mermaid
flowchart LR
  QuizList -->|"Review answers"| QuizTake
  Submit -->|"View answers"| ReviewMode
  ReviewMode --> QuizTake
```

1. **Extend types** in [student/src/pages/quiz-take.tsx](student/src/pages/quiz-take.tsx):
   - `answersVisible: boolean`
   - `options[].isCorrect?: boolean`
   - `questions[].isCorrect?: boolean | null`

2. **Review mode** on `QuizTakePage` when `status !== 'in_progress'`:
   - Add local state `showReview` (default false on completion screen).
   - **"Review answers"** button on completion card when `answersVisible === true`.
   - Review view: scrollable all-questions layout (mirror reflection read-only pattern from [student/src/pages/reflection-take.tsx](student/src/pages/reflection-take.tsx)):
     - Each question shows text + options in read-only mode
     - Highlight: selected + correct (green), selected + wrong (destructive), correct-not-selected (muted green outline)
     - Per-question badge: Correct / Incorrect / Unanswered
   - Extend [student/src/components/quiz-kit.tsx](student/src/components/quiz-kit.tsx) `QuizOption` with optional `mode: 'take' | 'review'` and review states (no `onSelect` in review).

3. **Quiz list entry point** in [student/src/pages/quiz-list.tsx](student/src/pages/quiz-list.tsx):
   - Add `answersVisible` to `QuizRow` type.
   - For completed attempts when `answersVisible`, show **Review answers** button → navigate to `/quiz/:attemptId` (review opens via query param e.g. `?review=1` or default-open when completed + answersVisible).

4. **Admin:** No new toggle needed — ensure existing **Show answers after submit** checkbox remains the control. Optionally add helper text: "Students can review submitted vs correct answers after submit."

---

## Part 2 — Reflection points (schema + admin)

### Database migration (new, append-only)

Add to [api/prisma/schema.prisma](api/prisma/schema.prisma):

| Model | Field | Notes |
|-------|-------|-------|
| `Reflection` | `maxPoints Int @default(100) @map("max_points")` | Cap for manual/import points |
| `ReflectionSubmission` | `points Int? @map("points")` | Null = submitted but ungraded |
| `StudentDailyPerformance` | `reflectionPending Boolean @default(false)` | Mirror `activityPending` |
| `GroupDailyPerformance` | `reflectionPending Boolean @default(false)` | Group has ungraded submitters |

Run new migration from `api/`.

### Admin reflection settings
- [admin/src/pages/admin/reflection-detail.tsx](admin/src/pages/admin/reflection-detail.tsx) + create/edit in [admin/src/pages/admin/reflections.tsx](admin/src/pages/admin/reflections.tsx):
  - **Max points** numeric input (min 1), saved via existing `PATCH /api/reflections/:id`.

### Responses table — manual points (3.2)
- Extend `GET /api/reflections/admin/:id/responses` to return `points`, `maxPoints`, `completedAt`.
- New endpoint: `PATCH /api/reflections/admin/:id/submissions/:submissionId/points`
  - Body: `{ points: number | null }` (Zod: int 0..maxPoints)
  - Require completed submission; reject if student hasn't submitted.
  - On save: `scheduleDailyScoreRefresh(reflection.scheduledDate)`.

- Admin UI in responses table:
  - New **Points** column with inline `Input` + Save per row (one student at a time).
  - Show `points / maxPoints`; validate client-side ≤ max.
  - Empty/null for submitted-ungraded rows (pending state indicator).

### Export + import round-trip (3.1)

**Export** ([api/src/modules/attempts/routes.ts](api/src/modules/attempts/routes.ts) → [api/src/modules/reflections/routes.ts](api/src/modules/reflections/routes.ts) export handler):
- Add columns: `Reflection` (title), `Points` (current value or blank), keep existing Student/Email/answer columns so admins can export → grade offline → re-import same file.

**Import** (new lib + routes, mirror activity pattern):

New file: [api/src/lib/reflection-points-import.ts](api/src/lib/reflection-points-import.ts)
- Parse Excel/CSV via ExcelJS (reuse patterns from [api/src/modules/activities/routes.ts](api/src/modules/activities/routes.ts) `parseScoreImportFile`)
- Header aliases: `email`, `reflection`/`title`, `points`/`marks`
- Row validation:
  - Student exists (registration email match)
  - Reflection title matches current reflection (when importing from detail page) OR matches exactly one published reflection (if title provided)
  - Points: integer 0..maxPoints
  - Student must have **completed** submission for that reflection; else error row
  - Rows for non-submitters in file → error or skip with message (they score 0 automatically, no DB row update needed)

Endpoints on reflections router:
- `POST /api/reflections/admin/:id/points/import/validate` (multipart file)
- `POST /api/reflections/admin/:id/points/import/commit` (validated rows)
- Optional: `GET /api/reflections/admin/:id/points/sample.xlsx` (Email, Reflection, Points template)

**Admin UI** in reflection-detail Responses section:
- **Import Points** button + file picker (reuse validate → preview dialog → commit flow from [admin/src/pages/admin/activity-detail.tsx](admin/src/pages/admin/activity-detail.tsx))
- Result summary: `{ updated, skipped, errors[] }` with per-row failure reasons

---

## Part 3 — Scoring integration (points replace binary)

### Scoring rules

For each student on a day with a published reflection:

| Condition | `reflectionScore` | `reflectionPending` |
|-----------|-------------------|---------------------|
| No submission / incomplete | 0 | false |
| Submitted, `points == null` | null | true |
| Submitted, `points` set | `(points / maxPoints) * 100` | false |

**Group reflection %:** mean of member scores where member is not reflection-pending; if **any** member is reflection-pending → group `reflectionPending = true`, group reflection component = null, daily total = null (same pattern as activity pending).

**Daily score:** Student `dailyScore = null` when student `reflectionPending` OR group-level activity pending (existing). Pending rows excluded from rank calculations (existing behavior in [api/src/lib/daily-group-score.ts](api/src/lib/daily-group-score.ts)).

### Files to update

| File | Change |
|------|--------|
| [api/src/lib/daily-score-engine.ts](api/src/lib/daily-score-engine.ts) | Load `submissions { studentId, points, completedAt }` + `reflection.maxPoints`; replace binary 100/0; add `reflectionPending()` helper; persist `reflectionPending`, optional `reflectionMarks`/`reflectionMax` on student rows |
| [api/src/lib/group-daily-performance.ts](api/src/lib/group-daily-performance.ts) | Same points logic for live heatmap (currently uses `reflectionPctForGroup` submit-count) |
| [api/src/lib/daily-group-score.ts](api/src/lib/daily-group-score.ts) | Update or replace `reflectionPct()` for points-based group aggregate |
| [api/src/lib/student-report.ts](api/src/lib/student-report.ts) | Expose reflection marks/max where applicable in exports |
| [api/src/lib/daywise-performance-trend.ts](api/src/lib/daywise-performance-trend.ts) | Reads persisted daily rows — no logic change if engine is correct |
| [api/src/lib/leaderboard.ts](api/src/lib/leaderboard.ts) | Add reflection points to individual/group leaderboard totals (sum `submission.points` across reflections, same as activity marks) — user requested "wherever applicable" |
| [admin/src/components/group-matrix-calc-info.tsx](admin/src/components/group-matrix-calc-info.tsx) | Update copy: reflection is points-based, pending until graded |

### Backward compatibility
- Existing reflections get `maxPoints = 100` via migration default.
- Existing submissions have `points = null` → all submitters become **pending** until admin assigns points (intentional per your workflow: export → grade → import).
- Non-submitters immediately score 0.

---

## Deploy

Append to [deploy/CHANGES.md](deploy/CHANGES.md):
1. `git pull`
2. `api/`: `npm ci`
3. `npx prisma migrate deploy`
4. Restart API
5. `admin/` + `student/`: `npm ci && npm run build`
6. Re-serve static builds

---

## Suggested implementation order

1. Quiz student review (student-only + tiny API field — quick win, no migration)
2. Reflection schema migration + maxPoints admin field
3. Manual points PATCH + responses table column
4. Export Points column + import validate/commit
5. Daily score engine + heatmap + leaderboard integration
6. Admin calc-info copy + deploy notes

## Testing checklist

- Quiz: with `answersVisible` off → no review button; on → review shows correct/incorrect/selected; with `answersVisible` off, API does not leak `isCorrect`
- Reflection: manual save rejects > maxPoints; import shows row errors for bad email / no submission / wrong title
- Scoring: unsubmitted = 0; submitted ungraded = pending (no daily total); after import, reports/heatmap/trend/leaderboard reflect `(points/max)*100`
- Export → add Points → re-import updates same students
