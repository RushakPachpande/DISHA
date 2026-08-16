---
name: Single-page registration
overview: Collapse student registration into one form (first name, last name, email, mobile, password, confirm, specialization), persist first/last name for chairman video matching keyed off the full First name field (so multi-word first names like "Kirti Vardhan" map to "Kirti Vardhan.mp4"), and keep existing onboarding/display flows working via derived `fullName`.
todos:
  - id: schema-firstname
    content: Add Student.firstName + lastName via new Prisma migration; keep fullName derived
    status: completed
  - id: api-register
    content: Extend POST /api/auth/register with names + specializationId; resolve chairman from firstName; complete profile on create
    status: completed
  - id: chairman-keymap
    content: Key + convention match from full first-name string (Kirti Vardhan → Kirti Vardhan.mp4); fallback for legacy fullName-only
    status: completed
  - id: student-register-ui
    content: Single-page register form + auth payload; navigate by onboarding.nextStep; specialization list access
    status: completed
  - id: profile-fallback
    content: Keep profile-setup for incomplete users; wire resolve call sites to prefer firstName
    status: completed
isProject: false
---

# Single-page registration + first-name video mapping

## Decisions (locked)

- **Registration** is one page: First name, Last name, Email, Mobile, Password, Confirm password, **Specialization**.
- **Chairman matching uses the First name field as entered.** Multi-word first name `Kirti Vardhan` → key `kirtivardhan` / file `Kirti Vardhan.mp4` (and `Kirti_Vardhan.mp4`). Single-word `Rahul` → `rahul` / `Rahul.mp4` (unchanged).
- Keep DB `fullName` for display, admin, reports, leaderboards; add `firstName` / `lastName` so mapping does not depend on splitting `fullName`.

## Data model

Add nullable columns on `Student` in [api/prisma/schema.prisma](api/prisma/schema.prisma) via a **new** migration (do not edit old migrations):

- `firstName` (`first_name`)
- `lastName` (`last_name`)

On create/update from registration (and when both parts are known):

```ts
fullName = `${firstName.trim()} ${lastName.trim()}`.trim()
```

Existing rows stay valid: `fullName` only; mapping falls back to today’s first-token behavior when `firstName` is null.

## API

### `POST /api/auth/register` — [api/src/modules/auth/routes.ts](api/src/modules/auth/routes.ts)

Extend `registerSchema` with:

- `firstName`, `lastName` (trimmed, min length)
- `specializationId` (uuid; verify specialization exists)

Still validate password match, email, phone as today.

On create:

1. Persist `firstName`, `lastName`, `fullName`, `email`, `phone`, `passwordHash`, `specializationId`
2. Call `resolveChairmanVideo` with **`firstName`** (not `fullName`)
3. Store chairman assignment like profile update does today
4. Return token + `publicStudent` + `onboarding` — for new users `profileComplete` is true, so `nextStep` is `chairman` | `group` | `dashboard`

### Profile / admin (compatibility)

- [api/src/modules/students/routes.ts](api/src/modules/students/routes.ts): `PUT /api/students/me` keeps working for incomplete/legacy users; when body has `fullName`, continue resolving video. Prefer `student.firstName` for resolve when present; if admin later sets only `fullName`, keep current first-token fallback.
- [api/src/lib/onboarding.ts](api/src/lib/onboarding.ts): `profileComplete` unchanged (`fullName` + `specializationId` + `phone`). Optionally expose `firstName`/`lastName` on `publicStudent` for UI; not required for display if `fullName` is always set.

### Chairman mapping — [api/src/lib/chairman.ts](api/src/lib/chairman.ts)

Change keying for the **given-name input** (first name field):

```ts
// entire first-name string → letters only
"Kirti Vardhan" → "kirtivardhan"
"Rahul"        → "rahul"
```

Update `resolveChairmanVideo(nameForMapping)`:

1. Exact DB map on that key
2. Convention files on disk, try in order:
   - `{name}.mp4` (spaces preserved) → matches existing [api/media/chairman/Kirti Vardhan.mp4](api/media/chairman/Kirti%20Vardhan.mp4)
   - `{name with spaces→_}.mp4`
3. LLM / generic fallback unchanged

Update auto-map student keys in `loadNamedStudents`:

- Prefer `student.firstName` with the new full-string key
- Else fall back to existing **first-token** of `fullName` so old students still match `Rahul.mp4`

`fileStemToFirstNameKey` already collapses `Kirti Vardhan.mp4` → `kirtivardhan`, so auto-map aligns once student keys use the same rule for multi-word first names.

Call sites that today pass `fullName` into resolve (profile save, admin re-resolve) must pass `firstName ?? firstNameToken(fullName)` (or equivalent helper).

```mermaid
flowchart LR
  register[Register form]
  api[POST /api/auth/register]
  db[(Student firstName lastName fullName)]
  resolve[resolveChairmanVideo firstName]
  media["Kirti Vardhan.mp4"]
  next[onboarding nextStep]

  register --> api --> db
  api --> resolve --> media
  api --> next
```

## Student app

### [student/src/pages/register.tsx](student/src/pages/register.tsx)

Single form fields (order): First name, Last name, Email, Mobile, Password, Confirm password, Specialization (same Select pattern as profile-setup).

- Load specializations via React Query (`GET /api/specializations`) — guest-accessible if already public; if that endpoint requires auth, register specialization only after account create is not an option for true single-page — verify endpoint is public (expected for current profile flow after auth; if gated, either allow guest list or keep a thin post-register specialization step). **Plan assumption after check:** specializations list is already available to authenticated users; for true single-page, register must either (a) make `GET /api/specializations` public, or (b) accept specializationId without client list (bad UX). Prefer making the list readable without auth if it is not already.

### [student/src/lib/auth.tsx](student/src/lib/auth.tsx)

Extend `register()` payload with `firstName`, `lastName`, `specializationId`.

### Post-register navigation

Use server `onboarding.nextStep` (same as login/guards): navigate to `/onboarding/chairman`, `/onboarding/group`, or `/` — **not** always `/onboarding/profile`.

### [student/src/pages/profile-setup.tsx](student/src/pages/profile-setup.tsx)

Keep as fallback for incomplete/legacy accounts (guards still send `nextStep === 'profile'` there). Prefer showing first/last if present; still allow completing missing `fullName` + specialization. No need to delete the route.

## Admin / other

No required admin UI redesign. Reports and lists keep using `fullName`. Admin student edit that re-resolves video should use stored `firstName` when available so multi-word first names keep working after admin “resolve from name”.

## Out of scope

- Renaming media files
- Splitting admin “full name” into two fields (unless needed for re-resolve UX later)
- Changing chairman catalog UI labels beyond correct auto-map behavior

## Verification

- Register with First=`Kirti Vardhan`, Last=`…` → student gets `Kirti Vardhan.mp4` (or mapped key `kirtivardhan`)
- Register with First=`Rahul` → still resolves `Rahul.mp4` / key `rahul`
- Confirm password mismatch / short password / duplicate email-phone unchanged
- After successful register, skip profile when complete; chairman/group still run when required
- Auto-map still pairs `Kirti Vardhan.mp4` with students whose first name is `Kirti Vardhan`
- Typecheck student + api; no regressions on login / profile display of `fullName`
