---
name: Quiz geo reflection defaults
overview: Add an independent per-quiz campus geo-fence toggle (default off), enforced on attempt start using existing course campus settings, and change new reflection defaults to evaluation off / max points 5.
todos:
  - id: schema-migrate
    content: Add Quiz.requireGeofence + Reflection default false/5; new migration; clone/seed field copy
    status: completed
  - id: api-geo-gate
    content: Shared campus geo assert; quiz CRUD/list + attempt start body + students today payload
    status: completed
  - id: admin-quiz-toggle
    content: Independent Require campus location toggle on quizzes create + quiz-detail
    status: completed
  - id: student-quiz-start
    content: "quiz-list (+ home if needed): requestLocationFix, pass coords, handle OUTSIDE_GEOFENCE"
    status: completed
  - id: reflection-defaults
    content: API + admin reflection create/detail defaults evaluation off / maxPoints 5
    status: completed
  - id: deploy-changes
    content: Newest-first deploy/CHANGES.md entry for migrate + rebuilds
    status: completed
isProject: false
---

# Quiz geo-fence + reflection defaults

## Decisions (locked)

- **Independent toggles:** `requireAttendance` and new `requireGeofence` are separate. Either, both, or neither may be on.
- **Geo source:** reuse course Settings campus center + `geofenceRadiusMeters` (same as attendance). Do **not** couple to `attendanceLocationEnabled` — that flag stays attendance-only.
- **When enforced:** server checks location on **new attempt start** (`POST /api/attempts/start/:quizId`). Resume of an existing `in_progress` attempt does not re-check (same pattern as attendance today).
- **Default geo:** `requireGeofence = false` so existing quizzes stay open from any location until an admin opts in.
- **Reflection defaults (new records only):** `evaluationEnabled = false`, `maxPoints = 5`. Existing rows unchanged.

```mermaid
flowchart TD
  start[Student starts quiz]
  att{requireAttendance?}
  geo{requireGeofence?}
  attOk[Today attendance marked]
  geoOk[LatLng within campus radius]
  create[Create attempt]
  start --> att
  att -->|yes| attOk --> geo
  att -->|no| geo
  geo -->|yes| geoOk --> create
  geo -->|no| create
```

## 1) Schema + migration

**File:** [`api/prisma/schema.prisma`](api/prisma/schema.prisma)

- On `Quiz`, add:
  - `requireGeofence Boolean @default(false) @map("require_geofence")`
- On `Reflection`, change defaults:
  - `evaluationEnabled` → `@default(false)`
  - `maxPoints` → `@default(5)`

Create a **new** Prisma migration (immutable-migrations; never edit old SQL). Follow project migrate-dev workflow from `api/`.

Also copy the new quiz field in clone paths: [`api/prisma/backfill-clone-per-college.ts`](api/prisma/backfill-clone-per-college.ts), [`api/prisma/seed-dummy-data.ts`](api/prisma/seed-dummy-data.ts) (mirror `requireAttendance`).

## 2) Shared campus geo assert (API)

**Reuse:** [`api/src/lib/geo.ts`](api/src/lib/geo.ts) `haversineMeters` + [`getSettings(courseId)`](api/src/lib/settings.ts).

Add a small helper (e.g. in `api/src/lib/geo.ts` or `attendance.ts`) such as `assertWithinCampusGeofence(courseId, { latitude, longitude })` that:

- loads course campus lat/lng/radius
- throws `AppError` with code `OUTSIDE_GEOFENCE` (same message style as attendance) when outside
- throws a clear error if coords missing / invalid

Call it from attempt start when `quiz.requireGeofence` is true.

## 3) Quiz + attempts API

**Quiz CRUD / lists** — [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts):

- Add `requireGeofence: z.boolean().optional()` to `quizSchema`
- Create default: `body.requireGeofence ?? false`
- Include field in create/update, student list payload, and admin detail payloads (same places as `requireAttendance`)
- Patch/partial update must accept the new field

**Dashboard today card** — [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts): include `requireGeofence` on today’s quiz object next to `requireAttendance`.

**Attempt start** — [`api/src/modules/attempts/routes.ts`](api/src/modules/attempts/routes.ts):

- Accept optional body: `{ latitude, longitude, accuracy? }` (Zod)
- After attendance gate, if `quiz.requireGeofence`: require coords and call `assertWithinCampusGeofence`
- Keep existing `requireAttendance` → `assertTodayAttendanceMarked` unchanged

No socket event schema change required beyond existing quiz invalidate tags already emitted on quiz writes.

## 4) Admin UI

**Create:** [`admin/src/pages/admin/quizzes.tsx`](admin/src/pages/admin/quizzes.tsx) — Rules tab: new `SwitchRow` after Require attendance, e.g. “Require campus location?”, description that students must be inside the campus geofence to start. Default `false`.

**Edit:** [`admin/src/pages/admin/quiz-detail.tsx`](admin/src/pages/admin/quiz-detail.tsx) — same toggle next to attendance checkbox; wire into form state / payload / types.

## 5) Student UI

**Quiz list start** — [`student/src/pages/quiz-list.tsx`](student/src/pages/quiz-list.tsx):

- Extend `QuizRow` with `requireGeofence`
- Before `POST /api/attempts/start/:id`, if geo required: use existing [`requestLocationFix`](student/src/lib/attendance-permissions.ts) (same stack as attendance check-in)
- Send `{ latitude, longitude, accuracy }` in the start body
- Handle `OUTSIDE_GEOFENCE` / location permission failures with clear toasts; keep existing attendance block dialog for attendance failures
- Optional small meta line on cards when geo is required (“Campus location required”)

**Home today quiz** — [`student/src/pages/home.tsx`](student/src/pages/home.tsx): if home can start a quiz, mirror the same geo + attendance client gates and start payload; expose `requireGeofence` in types.

## 6) Reflection defaults

| Layer | Change |
|-------|--------|
| Schema | `evaluationEnabled` default `false`; `maxPoints` default `5` |
| API create | [`api/src/modules/reflections/routes.ts`](api/src/modules/reflections/routes.ts): `evaluationEnabled ?? false`, `maxPoints ?? 5` |
| Admin create form | [`admin/src/pages/admin/reflections.tsx`](admin/src/pages/admin/reflections.tsx): `evaluationEnabled: false` in `emptyForm` |
| Admin detail | [`admin/src/pages/admin/reflection-detail.tsx`](admin/src/pages/admin/reflection-detail.tsx): initial UI state / fallbacks for new edits use `false` / `'5'` instead of `true` / `'100'` where those are create/load defaults (loaded values from API still win for existing reflections) |

Do **not** bulk-update existing reflections in the DB.

## 7) Deploy notes

Add newest-first entry at top of [`deploy/CHANGES.md`](deploy/CHANGES.md):

- Apps: `api`, `admin`, `student`
- Steps: pull → `npx prisma migrate deploy` in `api` → rebuild/restart API → rebuild/redeploy admin + student static

## Out of scope

- Geo-fence for assessments / reflections
- Continuous location polling while the quiz is open
- Changing default of `requireAttendance` (stays `true`)
