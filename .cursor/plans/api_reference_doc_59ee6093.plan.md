---
name: API Reference Doc
overview: Generate a root-level `API_REFERENCE.md` by scanning Express route modules under `api/src/modules/*/routes.ts` (plus app-level health/media), documenting ~195 endpoints in domain-grouped markdown tables with auth/role requirements and collapsible Zod request schemas.
todos:
  - id: enumerate-routes
    content: Scan app.ts + all modules/*/routes.ts; build full method/path/auth/description inventory
    status: completed
  - id: extract-zod
    content: Extract Zod request schemas for collapsible request examples per domain
    status: completed
  - id: write-api-reference
    content: Write root API_REFERENCE.md grouped by domain with tables + details blocks
    status: completed
isProject: false
---

# Generate `API_REFERENCE.md` from API routes

## Goal

Create [`API_REFERENCE.md`](API_REFERENCE.md) at the repo root per [`to-do/api-reference.md`](to-do/api-reference.md): one place to see every HTTP endpoint, method, path, description, and auth rules.

## Source of truth

**Server routes only** (Induction rule: API owns contracts). Scan:

- [`api/src/app.ts`](api/src/app.ts) — mounts, `GET /health`, `GET /media/chairman/:filename`, static `/media/questions`
- [`api/src/modules/*/routes.ts`](api/src/modules) — all domain routers (~192 handlers)
- Auth helpers in [`api/src/middleware/auth.ts`](api/src/middleware/auth.ts) to label access

Cross-check [`student/src/lib/api.ts`](student/src/lib/api.ts) and [`admin/src/lib/api.ts`](admin/src/lib/api.ts) only for missing paths; do not document client-only paths that are not on the server.

**Out of scope for this doc:** CloudBeaver reverse proxy (`/cloudbeaver`), frontend React routes, and a `docs:generate` script (todo marks automation optional; one-shot markdown is enough).

## Document format

Mirror the todo template:

1. Short intro (base prefix `/api`, Bearer JWT + refresh cookie where relevant, roles).
2. One section per mount domain (order matching [`app.ts`](api/src/app.ts)):

   - System (`/health`, `/media/*`)
   - Public → Auth → Students → Specializations → Colleges → Groups → Chairman → Attendance → Quizzes → Attempts → Activities → Leaderboards → Reports → Reflections → Assessments → Mentor → Admin → Dev (non-prod)

3. Each section: markdown table

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |

**Auth column values** (richer than Yes/No, because this API is role-gated):

- `No`
- `Any` (`requireAuth` only)
- Role helpers as written: `student`, `admin`, `super_admin`, `staff`, `mentor`, `admin|chairman`, etc.
- Note media: `media token or session` for chairman media

4. **Collapsible schemas** (`<details>`) under each section:

   - **Request bodies:** derive from inline Zod schemas + `validateBody(...)` in each `routes.ts` (example JSON from schema shape).
   - **Responses:** include examples only where the handler returns a small, obvious object (e.g. auth login/me, health). Do **not** invent full response schemas for every endpoint — responses are not Zod-validated and would bloat ~195 routes.

5. Under each section heading, one line: `Source: api/src/modules/<domain>/routes.ts` (covers the todo’s “file location” without an extra table column).

6. Mark `/api/dev/*` as **non-production only**.

## Execution steps (when approved)

1. Enumerate every `router.(get|post|put|patch|delete)` (and `app.get`) with full path = mount prefix + route path.
2. For each: infer description from handler name/comments/side effects; map middleware chain → Auth cell.
3. Collect Zod request schemas for collapsible blocks.
4. Write [`API_REFERENCE.md`](API_REFERENCE.md) at project root.
5. Optionally delete or leave [`to-do/api-reference.md`](to-do/api-reference.md) unchanged (leave as-is unless you ask to clear the todo).

## Notes

- No OpenAPI/Swagger exists today; this markdown is the first API inventory.
- Docs-only change → **no** `deploy/CHANGES.md` entry.
- No env, migration, or runtime code changes.

```mermaid
flowchart LR
  appTs[app.ts mounts]
  modules[modules/*/routes.ts]
  authMw[middleware/auth.ts]
  zod[inline Zod schemas]
  appTs --> doc[API_REFERENCE.md]
  modules --> doc
  authMw --> doc
  zod --> doc
```
