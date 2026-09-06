---
name: Student program isolation
overview: Enforce the authenticated student’s college/course assignment on every student-facing list, detail, start, submit, and dashboard path. Keep the existing multi-row profile previews; the repeated attendance rows will disappear because the API will no longer return sessions from other courses.
todos:
  - id: harden-student-scope
    content: Centralize valid student course-college scope and fix dashboard/history queries
    status: completed
  - id: protect-direct-resources
    content: Enforce scope on quiz, assessment, reflection, attempt, and group actions
    status: completed
  - id: add-isolation-tests
    content: Add cross-program regression tests and retain legitimate history previews
    status: completed
  - id: document-and-verify
    content: Add VPS restart notes and run the full repository verification
    status: completed
isProject: false
---

# Student Program Isolation

## Scope enforcement
- Strengthen [`api/src/lib/program-scope.ts`](api/src/lib/program-scope.ts) so student scope is derived from a valid course-college pair, and reuse that resolved scope for all student content access.
- Fix dashboard selection in [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts), [`api/src/lib/resolve-quiz.ts`](api/src/lib/resolve-quiz.ts), and [`api/src/lib/assessment-lifecycle.ts`](api/src/lib/assessment-lifecycle.ts): today’s quiz/assessment, performance activities, group membership, and ranks must use the authenticated student’s course instead of a global “latest today” record.
- Filter [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts) attendance history by the student’s course. This is the confirmed cause of repeated same-named rows such as multiple “Day 15 — Absent” entries from different programs.
- Apply the same scope to score-history relations in [`api/src/lib/score-history.ts`](api/src/lib/score-history.ts), including activity, reflection, quiz, and group-derived rows, while retaining legitimate multiple recent records.

## Direct-resource protections
- In [`api/src/modules/attempts/routes.ts`](api/src/modules/attempts/routes.ts), require the requested quiz/attempt and all response/submit operations to belong to the student’s resolved course.
- In [`api/src/modules/assessments/routes.ts`](api/src/modules/assessments/routes.ts) and [`api/src/modules/reflections/routes.ts`](api/src/modules/reflections/routes.ts), scope detail, start, answer, and submit paths—not only their already-scoped list endpoints—so guessing another program’s ID returns not found.
- In [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts), reject group selection outside the student’s course and ensure profile completion cannot create an invalid college/course pairing.
- Confirm existing Socket.IO rooms remain course-bound; no polling or frontend-only authorization will be added.

## Regression coverage and rollout
- Add focused API tests under [`api/src/tests/`](api/src/tests/) covering two courses in one college and courses in different colleges: own-course records are returned, foreign attendance/history/dashboard records are excluded, and foreign quiz/assessment/reflection/group IDs cannot be opened or mutated. Register new tests in [`api/package.json`](api/package.json) if a new test file is added.
- Keep [`student/src/pages/profile.tsx`](student/src/pages/profile.tsx) preview behavior unchanged: up to five attendance rows and multiple distinct score records, keyed by resource IDs. No title-based deduplication will hide legitimate same-course history.
- Append the required API restart instructions to [`deploy/CHANGES.md`](deploy/CHANGES.md). No schema migration or frontend rebuild is expected unless implementation reveals a necessary student-client contract change.
- Run `npm run verify` because this is a high-risk, multi-route authorization change; fix introduced typecheck, lint, format, build, or test failures before handoff.