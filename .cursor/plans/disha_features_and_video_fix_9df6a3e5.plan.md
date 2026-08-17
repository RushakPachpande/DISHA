---
name: DISHA Features and Video Fix
overview: Implement registration policy consent, DISHA rebranding, Rank tab default change, a new admin-controlled Reflection feature (flexible questions, quiz-like scheduling, no scoring), and a production-critical fix for chairman video playback (URL resolution, auth, errors, and gating).
todos:
  - id: video-fix
    content: "Fix chairman video playback: assetUrl, media tokens, error UI, gating, file-exists check"
    status: completed
  - id: registration-policy
    content: Add admin-controlled policy PDF + registration agreement checkbox (API, admin settings, student form)
    status: completed
  - id: disha-branding
    content: Rebrand student and admin headers/titles from PGDM Induction to DISHA / DISHA Admin
    status: completed
  - id: rank-default
    content: Change Rank tab default from Individual to Group in leaderboard.tsx
    status: completed
  - id: reflection-feature
    content: "Build Reflection feature: Prisma models, API routes, admin CRUD/responses, student nav + form"
    status: completed
  - id: full-inspection
    content: "Post-change audit: video E2E, prod URL config, registration, reflection, builds/type-check"
    status: completed
isProject: false
---

# DISHA Features, Reflection, and Video Playback Fix

## Priority order

1. **Video playback fix** (production blocker — students stuck on onboarding)
2. Registration policy checkbox + admin PDF
3. DISHA rebranding (student + admin)
4. Rank tab default → Group
5. Reflection feature (new API module + admin + student UI)

---

## 1. Video playback fix (critical)

### Root cause analysis

Chairman onboarding is the only video system. Flow:

```mermaid
sequenceDiagram
  participant Student as StudentApp
  participant API as API
  participant Disk as MediaDisk

  Student->>API: GET /api/students/me/chairman-video
  API-->>Student: playback.url = /api/chairman/media/file.mp4
  Student->>API: GET /api/chairman/media/file.mp4?access_token=JWT
  API->>Disk: sendFile with acceptRanges
  Disk-->>Student: 206 Partial Content chunks
```

**Highest-probability production bug:** [`student/src/pages/chairman.tsx`](student/src/pages/chairman.tsx) builds media URLs without `VITE_API_URL`, while [`student/src/lib/api.ts`](student/src/lib/api.ts) already has `assetUrl()` used elsewhere (quiz images). In production (student and API on separate hosts), the `<video>` request hits the **student origin** → 404/HTML → infinite spinner.

**Secondary issues:**
- JWT default expiry is **15m** ([`api/src/config/env.ts`](api/src/config/env.ts)); range requests re-auth every chunk — long videos stall mid-playback when token expires.
- `canContinue` is `true` when `playError || !nativeSrc` (line 112) — users can bypass watch requirement on failure/race.
- No server-side file-existence check before returning playback metadata — missing files cause silent player spin.
- `requireMediaAuth` runs full session + DB lookup on every range request ([`api/src/middleware/auth.ts`](api/src/middleware/auth.ts)) — adds latency under load.

### Fixes (targeted)

**A. Client URL resolution** — [`student/src/pages/chairman.tsx`](student/src/pages/chairman.tsx)
- Change `mediaSrcWithToken()` to use `assetUrl(url)` before appending `access_token`.
- Recompute `nativeSrc` when `token` changes (refresh) so long videos get updated token in URL.
- Tighten gating: for `file`/`direct` mode, `canContinue` only when `watched === true` (remove `playError` and `!nativeSrc` bypasses).
- Add explicit error state UI: message + **Retry** button; optional lightweight HEAD/fetch probe before mounting player.
- Consider replacing `react-player` with native `<video>` for `file` mode only ([`student/src/components/chairman-player.tsx`](student/src/components/chairman-player.tsx)) — better MP4 range-request behavior on mobile.

**B. Server playback metadata** — [`api/src/lib/chairman.ts`](api/src/lib/chairman.ts), [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts)
- Before returning playback, verify file exists on disk; if missing, return `playback: null` + clear error flag so student can continue (or admin-visible error in logs).
- Optionally return absolute media URL using API base (from env) so client works even if `assetUrl` is misconfigured.

**C. Media auth for long videos** — [`api/src/modules/chairman/routes.ts`](api/src/modules/chairman/routes.ts), new helper in [`api/src/lib/jwt.ts`](api/src/lib/jwt.ts)
- Issue a **media-scoped signed token** (e.g. 4h expiry, `{ typ: 'media', filename, sub }`) via `GET /api/students/me/chairman-video` as `mediaToken`, separate from session JWT.
- `requireMediaAuth` accepts media tokens without DB session lookup (verify signature + filename match) — faster range requests + survives 15m session JWT expiry.
- Keep existing session JWT as fallback for backward compatibility.

**D. Response headers** — [`api/src/modules/chairman/routes.ts`](api/src/modules/chairman/routes.ts)
- Set `Content-Type: video/mp4`, `Accept-Ranges: bytes`, `Cache-Control: private` on media responses.
- Helmet already uses `crossOriginResourcePolicy: cross-origin` ([`api/src/app.ts`](api/src/app.ts)) — verify after changes.

**E. Verification checklist**
- Dev: proxy mode (no `VITE_API_URL`) still works.
- Prod simulation: set `VITE_API_URL` to API host, confirm media requests go to API origin.
- Test: short video start, seek/scrub (range requests), video >15 min (token refresh / media token).
- Test: missing file, expired token, wrong filename → user sees error, not infinite spinner.
- Test: embed modes (YouTube/Drive) unchanged.

---

## 2. Registration policy checkbox

### API

Extend [`api/src/lib/settings.ts`](api/src/lib/settings.ts) `AppSettings`:

```ts
registrationPolicyEnabled: boolean
registrationPolicyFilename: string | null  // e.g. "induction-policy.pdf"
registrationPolicyLabel: string            // link text, default "policy document"
```

- Store PDFs under `{MEDIA_DIR}/policies/` (new folder, mirror chairman upload pattern).
- **Public endpoint** (no auth): `GET /api/public/registration-policy` → `{ enabled, label, url }` where `url` is `/api/public/policies/:filename`.
- **Public serve**: `GET /api/public/policies/:filename` — stream PDF with correct `Content-Type: application/pdf` (no auth; filename validated against settings).
- **Admin upload**: `POST /api/admin/settings/policy` (multer, PDF only, size cap ~10MB) in [`api/src/modules/admin/routes.ts`](api/src/modules/admin/routes.ts).
- **Register validation**: add `agreedToPolicy: z.literal(true)` to [`api/src/modules/auth/routes.ts`](api/src/modules/auth/routes.ts) `registerSchema`; reject if policy enabled and not agreed.

### Admin UI

[`admin/src/pages/admin/settings.tsx`](admin/src/pages/admin/settings.tsx) — new card:
- Enable registration policy toggle
- Upload/replace PDF
- Optional link label text field
- Preview/open link

### Student UI

[`student/src/pages/register.tsx`](student/src/pages/register.tsx):
- Add shadcn `Checkbox` component to student app (copy from admin [`admin/src/components/ui/checkbox.tsx`](admin/src/components/ui/checkbox.tsx)).
- Fetch policy config on mount via public endpoint.
- Render: "I agree to the [policy document]" with link opening PDF in new tab.
- Disable submit until checked (when policy enabled).
- Include `agreedToPolicy: true` in register payload.

---

## 3. DISHA rebranding (both apps)

Update hardcoded strings:

| File | Change |
|------|--------|
| [`student/src/components/brand.tsx`](student/src/components/brand.tsx) | `PGDM Induction` → **DISHA** |
| [`student/index.html`](student/index.html) | title → **DISHA** (or **ASM DISHA**) |
| [`student/src/components/program-hero.tsx`](student/src/components/program-hero.tsx) | label → **DISHA** |
| [`student/src/pages/register.tsx`](student/src/pages/register.tsx) | hero subtitle → **DISHA** |
| [`student/src/pages/chairman.tsx`](student/src/pages/chairman.tsx) | welcome copy → **DISHA Program** |
| [`admin/src/components/brand.tsx`](admin/src/components/brand.tsx) | `Induction Admin` → **DISHA Admin** |
| [`admin/index.html`](admin/index.html) | title → **DISHA Admin** |
| [`admin/src/pages/admin-login.tsx`](admin/src/pages/admin-login.tsx) | subtitle → **DISHA Admin** |
| [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx) | subtitle → **DISHA** |

No shared package — update each app's `brand.tsx` independently per workspace rules.

---

## 4. Rank tab default → Group

One-line change in [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx):

```ts
const [kind, setKind] = useState<Kind>('group'); // was 'individual'
```

No API changes.

---

## 5. Reflection feature (new)

Model after Quiz scheduling/visibility, but **no scoring, no leaderboard impact**.

### Database (new migration — append-only)

Add to [`api/prisma/schema.prisma`](api/prisma/schema.prisma):

- **`Reflection`**: `id`, `title`, `scheduledDate`, `startsAt`, `endsAt`, `status` (`draft`/`published`/`closed`), timestamps
- **`ReflectionQuestion`**: `id`, `reflectionId`, `text`, `orderIndex`, `required` (default true)
- **`ReflectionSubmission`**: `id`, `reflectionId`, `studentId`, `submittedAt` — unique `(reflectionId, studentId)`
- **`ReflectionAnswer`**: `id`, `submissionId`, `questionId`, `text` — unique `(submissionId, questionId)`

### API module — `api/src/modules/reflections/routes.ts`

**Student routes** (`requireStudent`):
- `GET /api/reflections/active` — published reflections in window + submission status
- `GET /api/reflections/:id` — questions if live and not yet submitted
- `POST /api/reflections/:id/submit` — validate all required questions answered, store answers (no scoring)

**Admin routes** (`requireAdmin`):
- CRUD reflections (timing like quiz: `scheduledDate`, `startsAt`, `endsAt`)
- CRUD questions (flexible count, ordered)
- `GET /api/reflections/admin/:id/responses` — view submissions
- Export CSV (reuse [`api/src/lib/tabular-export.ts`](api/src/lib/tabular-export.ts) pattern)

Window logic mirrors quiz: `upcoming` / `live` / `ended` from `startsAt`/`endsAt`; only `published` visible to students.

Mount in [`api/src/app.ts`](api/src/app.ts): `app.use('/api/reflections', reflectionsRouter)`.

### Admin UI

New pages (mirror quiz structure):
- [`admin/src/pages/admin/reflections.tsx`](admin/src/pages/admin/reflections.tsx) — list + create sheet
- [`admin/src/pages/admin/reflection-detail.tsx`](admin/src/pages/admin/reflection-detail.tsx) — edit timing, publish/close, manage questions, view responses
- Add routes in [`admin/src/App.tsx`](admin/src/App.tsx)
- Add sidebar nav item in admin layout

### Student UI

- New page [`student/src/pages/reflection.tsx`](student/src/pages/reflection.tsx) — list active reflections; form with textarea per question
- Add nav tab in [`student/src/components/student-shell.tsx`](student/src/components/student-shell.tsx): `{ to: '/reflection', label: 'Reflection', icon: ... }`
- Route in [`student/src/App.tsx`](student/src/App.tsx): `/reflection`, `/reflection/:id`

**UX:** Show today's live reflection prominently; past submitted = read-only confirmation; upcoming = countdown/disabled.

```mermaid
flowchart LR
  AdminCreate[Admin creates Reflection + questions] --> Publish[Publish with startsAt/endsAt]
  Publish --> StudentList[Student /reflection lists active]
  StudentList --> Submit[POST submit answers]
  Submit --> AdminView[Admin views responses / export]
```

---

## 6. Post-implementation full inspection

After all changes, run a focused audit:

1. **Video path end-to-end** — registration → `resolveChairmanVideo` → onboarding guard → playback → progress → complete
2. **Cross-origin prod config** — confirm `VITE_API_URL` usage for all media/asset URLs
3. **Registration flow** — policy checkbox blocks submit; PDF opens; server rejects without consent
4. **Reflection** — draft hidden, live visible, one submission per student, no score fields anywhere
5. **No regressions** — quiz, attendance, leaderboard, group selection unchanged
6. **Type-check/build** — `npm run build` in `api/`, `student/`, `admin/`

---

## Files most touched

| Area | Key files |
|------|-----------|
| Video fix | `student/src/pages/chairman.tsx`, `student/src/components/chairman-player.tsx`, `api/src/lib/chairman.ts`, `api/src/modules/chairman/routes.ts`, `api/src/lib/jwt.ts` |
| Policy | `api/src/lib/settings.ts`, `api/src/modules/auth/routes.ts`, `api/src/modules/admin/routes.ts`, `student/src/pages/register.tsx`, `admin/src/pages/admin/settings.tsx` |
| Branding | `student/src/components/brand.tsx`, `admin/src/components/brand.tsx`, both `index.html` |
| Rank default | `student/src/pages/leaderboard.tsx` |
| Reflection | `api/prisma/schema.prisma`, new migration, `api/src/modules/reflections/routes.ts`, new admin + student pages |
