---
name: Quiz reattempt in responses
overview: Move quiz re-attempts into quiz detail (enneagram-style continue/restart with optional notes), add a per-quiz Re-attempts log tab, and remove the standalone Re-attempt admin page.
todos:
  - id: schema-grant-mode
    content: Add ReattemptGrant.mode + migration; backfill restart
    status: completed
  - id: api-quiz-reattempt
    content: POST quiz reattempt continue/restart + grant log; GET grants; quiz count; /active closed+in_progress
    status: completed
  - id: admin-responses-ui
    content: "Responses: row/bulk/all Re-attempt dialog with note; Re-attempts tab"
    status: completed
  - id: remove-reattempt-page
    content: Remove reattempt page, route, nav; fix socket query keys
    status: completed
  - id: deploy-validate
    content: Update deploy/CHANGES.md and run npm run check
    status: completed
isProject: false
---

# Quiz re-attempt on Responses (enneagram-style)

## Decisions (locked)

- **Flow:** Same as assessments — admin chooses **Continue** (keep saved answers, new timer; incomplete/`in_progress` only) or **Start over** (wipe responses, new timer). Attempt is reset **in place** to `in_progress` so the student **Resume**s (no wipe-then-Start grant consume for new grants).
- **Notes:** Still create a [`ReattemptGrant`](api/prisma/schema.prisma) row per student with optional `note` (and `mode`) for logging.
- **Standalone page:** Remove [`admin/src/pages/admin/reattempt.tsx`](admin/src/pages/admin/reattempt.tsx), route, and nav. No moving its grant-form/export UI; bulk lives on Responses.
- **New tab:** Quiz detail **Re-attempts** lists grants for that quiz; **hidden until** the quiz has ≥1 grant.

## API

### Schema

Add to `ReattemptGrant`:

```prisma
mode String // 'continue' | 'restart'
```

New migration (immutable). Backfill existing rows as `'restart'` (old wipe behavior).

On apply: set `consumedAt = now` so unused-grant “Re-attempt available” does not fire for new in-place resets. Keep legacy unused grants working until consumed.

### Replace wipe-only grant with quiz reset

Add in [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts) (admin + `requireProgramScope`):

`POST /api/quizzes/admin/:id/reattempt`

Body (mirror assessment [`resetSchema`](api/src/modules/assessments/routes.ts)):

```ts
{
  mode: 'continue' | 'restart',
  note?: string, // max 500
  studentId?: uuid,
  studentIds?: uuid[],
  all?: true,
}
```

Per matching **authoritative** attempt for this quiz:

| Mode | Behavior |
|------|----------|
| `continue` | Skip if not `in_progress` (count as skipped). Else: new `startedAt`/`deadlineAt`, keep `StudentResponse`s, clear `submittedAt`, `status: in_progress`, score `0` if needed |
| `restart` | `studentResponse.deleteMany`, reset attempt to `in_progress` with new timer, `score: 0`, clear `submittedAt`; clear disqualify flags so the fresh run can count |

Also create one `ReattemptGrant` per processed student (`mode`, `note`, `consumedAt: now`). Write audit `quiz.reattempt`. Invalidate leaderboards / emit socket tags (`attempts`, `quizzes`, `leaderboards`, `dashboard`) like current [`POST /api/attempts/reattempt`](api/src/modules/attempts/routes.ts).

Remove or thin the old `POST /api/attempts/reattempt` (admin UI will not call it). Keep `GET /api/attempts/reattempts` only if reports need it; prefer quiz-scoped list below.

### List grants for a quiz

`GET /api/quizzes/admin/:id/reattempts` → grants with student + note + mode + grantedAt (+ consumedAt).

Include `_count.reattemptGrants` on quiz detail/GET so the admin UI can hide the tab until count &gt; 0.

### Student `/active` closed-quiz visibility

In [`GET /api/quizzes/active`](api/src/modules/quizzes/routes.ts), also return **closed** quizzes when the student has an **`in_progress`** attempt (so Resume works after reset without an unused grant). Keep the existing unused-grant OR for legacy grants.

## Admin UI — [`quiz-detail.tsx`](admin/src/pages/admin/quiz-detail.tsx)

### Responses tab

Mirror [`assessment-detail.tsx`](admin/src/pages/admin/assessment-detail.tsx) Results:

- Row checkboxes + `TableSelectBar` → **Re-attempt selected**
- Toolbar **Re-attempt all**
- Per-row **Re-attempt** beside Disqualify/Re-qualify
- Dialog: Continue / Start over radio (Continue disabled when no incomplete in scope) + optional **Note** field + Grant

Incomplete = `status === 'in_progress'`.

### Re-attempts tab

- Trigger only when `quiz._count.reattemptGrants > 0` (or equivalent)
- Table: student, mode, note, granted at
- `?tab=reattempts` URL support alongside questions/responses

### Remove standalone page

- Delete `reattempt.tsx`
- Remove lazy route in [`App.tsx`](admin/src/App.tsx)
- Remove Management nav item in [`layout.tsx`](admin/src/pages/admin/layout.tsx)
- Drop `reattempt-grants` query-key usage tied to that page; map socket invalidation to `quiz-responses` / quiz grants keys as needed

Reports export type `reattempts` and dev-tools prune can remain (no standalone UI dependency).

## Student

No new page. After grant, attempt is `in_progress` → existing Resume on quiz list / take. Legacy unused grants still use Start + consume path.

```mermaid
flowchart TD
  AdminUI[Quiz Responses actions] --> ResetAPI["POST .../reattempt"]
  ResetAPI --> AttemptReset[Continue or restart in place]
  ResetAPI --> GrantLog[ReattemptGrant with note and mode]
  AttemptReset --> StudentResume[Student resumes in_progress]
  GrantLog --> ReattemptsTab[Quiz Re-attempts tab]
```

## Deploy / validate

- Newest-first [`deploy/CHANGES.md`](deploy/CHANGES.md): migrate + API restart + admin (+ student if `/active` change) rebuild
- Run `npm run check` (cross-app)