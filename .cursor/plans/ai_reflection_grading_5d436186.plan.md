---
name: AI Reflection Grading
overview: Extend the existing Reflections feature with admin-provided expected answers, OpenAI semantic grading (70% threshold), per-question student submission UI, admin manual review, enriched exports, and a configurable registration agreement message with embedded PDF link.
todos:
  - id: schema-migration
    content: Add expectedAnswer, grading fields, reviewStatus enum; run Prisma migration
    status: completed
  - id: openai-grading-lib
    content: Create reflection-grading.ts + env vars (OPENAI_API_KEY, threshold)
    status: completed
  - id: api-reflection-routes
    content: Per-question answer endpoint, review endpoint, updated GET/export payloads
    status: completed
  - id: api-reports-export
    content: Add reflection-grading bulk export type to reports routes
    status: completed
  - id: admin-reflection-ui
    content: Expected answer input, pending review panel, enriched responses table
    status: completed
  - id: admin-reports-export
    content: Add reflection-grading to reports export types
    status: completed
  - id: student-wizard-ui
    content: One-by-one question submit flow in reflection-take.tsx
    status: completed
  - id: registration-message
    content: registrationPolicyMessage setting + register.tsx template rendering
    status: completed
isProject: false
---

# AI Reflection Grading + Registration Message

## Current state

Reflections already exist end-to-end but are **qualitative only** — no expected answers, no scoring, no LLM, bulk submit on [`student/src/pages/reflection-take.tsx`](student/src/pages/reflection-take.tsx). Admin adds questions in [`admin/src/pages/admin/reflection-detail.tsx`](admin/src/pages/admin/reflection-detail.tsx). API lives in [`api/src/modules/reflections/routes.ts`](api/src/modules/reflections/routes.ts).

Registration policy is configured in admin settings, but [`student/src/pages/register.tsx`](student/src/pages/register.tsx) hardcodes the checkbox text and ignores the API `label`.

---

## Architecture

```mermaid
sequenceDiagram
  participant Admin
  participant Student
  participant API
  participant OpenAI
  participant DB

  Admin->>API: POST question + expectedAnswer
  API->>DB: ReflectionQuestion

  Student->>API: POST answer (one question)
  API->>DB: Upsert ReflectionAnswer
  API->>OpenAI: Compare student vs expected
  OpenAI-->>API: matchScore 0-100
  alt matchScore >= 70
    API->>DB: reviewStatus = auto_passed
  else matchScore < 70
    API->>DB: reviewStatus = pending_review
  end
  API-->>Student: success (no score shown)

  Admin->>API: PATCH review decision
  API->>DB: approved / rejected
```

**Server authority:** grading, threshold, and review decisions happen only in the API. Student UI is presentation + per-question submit.

---

## 1. Database (new migration)

Update [`api/prisma/schema.prisma`](api/prisma/schema.prisma):

**`ReflectionQuestion`**
- `expectedAnswer String @map("expected_answer")` — required for AI grading (admin must provide when adding/editing)

**`ReflectionAnswer`** — add grading fields:
- `matchScore Float? @map("match_score")` — 0–100 from LLM
- `reviewStatus` enum: `auto_passed | pending_review | approved | rejected`
- `reviewedAt DateTime?`, `reviewNotes String?` (optional admin note)
- `gradedAt DateTime?` — when LLM ran

**`ReflectionSubmission`**
- `completedAt DateTime?` — set when all required questions have answers

Run: `npx prisma migrate dev --name reflection_ai_grading` from `api/`.

---

## 2. API — OpenAI grading module

**New file:** [`api/src/lib/reflection-grading.ts`](api/src/lib/reflection-grading.ts)

- Add env vars to [`api/src/config/env.ts`](api/src/config/env.ts) and [`api/.env.example`](api/.env.example):
  - `OPENAI_API_KEY` (required when grading)
  - `OPENAI_MODEL` (default `gpt-4o-mini`)
  - `REFLECTION_MATCH_THRESHOLD` (default `70`)
- Use OpenAI Chat Completions via `fetch` (no heavy SDK) with a structured JSON prompt:
  - Inputs: question text, expected answer, student answer
  - Output: `{ matchScore: number }` clamped 0–100
- On API failure/timeout (~15s): set `reviewStatus = pending_review`, `matchScore = null`, log error — never auto-pass on failure
- Threshold: `matchScore >= 70` → `auto_passed`; else `pending_review`

---

## 3. API — Reflection routes

Update [`api/src/modules/reflections/routes.ts`](api/src/modules/reflections/routes.ts):

| Change | Detail |
|--------|--------|
| Question CRUD | Accept `expectedAnswer` in create/patch schemas; validate non-empty |
| **New** `POST /:id/questions/:questionId/answer` | Student submits one answer; creates `ReflectionSubmission` on first answer; upserts `ReflectionAnswer`; runs grading; sets `completedAt` when all required questions answered |
| Deprecate bulk submit | Remove or keep `POST /:id/submit` returning 410 — student app will use per-question endpoint only |
| Student GET `/:id` | Return `answeredQuestionIds`, `completed`, per-question `answer` + `submitted` flag (no `matchScore` / `reviewStatus` to student) |
| Admin GET responses | Include `expectedAnswer` on questions; include `matchScore`, `reviewStatus`, `reviewNotes` on answers |
| **New** `PATCH /admin/:id/answers/:answerId/review` | Body: `{ decision: 'approved' \| 'rejected', reviewNotes? }` — only when `pending_review` |
| Export | Extend [`GET /admin/:id/export`](api/src/modules/reflections/routes.ts) columns per question: `Q{n} Answer`, `Q{n} Match%`, `Q{n} Status` |

**Reports bulk export** — add to [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts):
- New type `reflection-grading` (optional `reflectionId` filter)
- Flat rows: Reflection, Student, Email, Group, Question, Expected Answer (admin export only), Student Answer, Match%, Status, Review Notes, SubmittedAt

---

## 4. Admin UI

**[`admin/src/pages/admin/reflection-detail.tsx`](admin/src/pages/admin/reflection-detail.tsx)**

- Question form: add **Expected answer** textarea below question text; include in create/edit API calls; show truncated expected answer in question list
- Responses table: add status badge per cell (Auto-pass / Pending / Approved / Rejected) + match % tooltip
- **Pending review panel**: filter rows where any answer is `pending_review`; inline Approve / Reject actions calling review endpoint
- Export button unchanged path; enriched columns come from API

**[`admin/src/pages/admin/reports.tsx`](admin/src/pages/admin/reports.tsx)**

- Add export type `reflection-grading` to the Export reports card

---

## 5. Student UI — one question at a time

Rewrite flow in [`student/src/pages/reflection-take.tsx`](student/src/pages/reflection-take.tsx):

- Load reflection; find first unanswered question (or show read-only summary if `completed`)
- Show **one question** + textarea + **Submit answer** button (not bulk submit)
- On submit: `POST .../questions/:questionId/answer` → toast success → advance to next unanswered question (no pass/fail UI per your choice)
- Progress indicator: "Question 2 of 5"
- After last answer: toast + navigate to `/reflection`
- Read-only mode when window ended or already completed

---

## 6. Registration agreement message (separate but included)

**Settings**

- Add `registrationPolicyMessage: string | null` to [`api/src/lib/settings.ts`](api/src/lib/settings.ts) (default `null`)
- Admin validation in [`api/src/modules/admin/routes.ts`](api/src/modules/admin/routes.ts): max ~500 chars
- Public API [`api/src/lib/policy.ts`](api/src/lib/policy.ts): return `{ enabled, url, message }` where `message` is the custom template or `null`

**Admin [`admin/src/pages/admin/settings.tsx`](admin/src/pages/admin/settings.tsx)**

- Replace "Link label" with **Agreement message (optional)**
- Helper: use `<a>Terms & Conditions</a>` where the link should open the PDF
- Example placeholder: `I agree that I have read and understood the <a>Terms & Conditions</a>`

**Student [`student/src/pages/register.tsx`](student/src/pages/register.tsx)**

- New helper `renderPolicyAgreement({ message, url })`:
  - If `message` is empty/null → default: `I have read and agree to the {link or plain "Terms & Conditions"}`
  - If `message` set → parse `<a>...</a>` segments; render link when `url` exists, plain text inside `<a>` when no PDF
- Use `policy.data?.message` from existing `/api/public/registration-policy` fetch

---

## 7. Env / deploy notes

Add to [`api/.env.example`](api/.env.example):

```
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
REFLECTION_MATCH_THRESHOLD=70
```

Production deploy must set `OPENAI_API_KEY`. Grading fails open to manual review if missing at runtime.

---

## Key files touched

| Area | Files |
|------|-------|
| Schema | `api/prisma/schema.prisma` + new migration |
| Grading | `api/src/lib/reflection-grading.ts`, `api/src/config/env.ts` |
| Routes | `api/src/modules/reflections/routes.ts`, `api/src/modules/reports/routes.ts` |
| Policy | `api/src/lib/settings.ts`, `api/src/lib/policy.ts`, `api/src/modules/admin/routes.ts` |
| Admin | `admin/src/pages/admin/reflection-detail.tsx`, `admin/src/pages/admin/reports.tsx`, `admin/src/pages/admin/settings.tsx` |
| Student | `student/src/pages/reflection-take.tsx`, `student/src/pages/register.tsx` |

---

## Testing checklist

- Admin: create question with expected answer; publish reflection
- Student: answer questions one-by-one; verify no score shown; verify cannot re-answer same question
- API: mock/high match → `auto_passed`; low match → `pending_review`; OpenAI error → `pending_review`
- Admin: approve/reject pending answers; export XLSX from reflection detail and Reports tab
- Register: empty message → default text; custom message with `<a>` → link opens PDF when uploaded
