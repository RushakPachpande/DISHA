---
name: PGDM Induction Improvements
overview: Twelve targeted improvements across student, admin, and API apps — spanning form UX, table features, mobile polish, leaderboard score details, emergency contact, and video performance.
todos:
  - id: api-emergency-contact
    content: "DB migration: add emergency_contact_name/phone/relationship columns to students; update registerSchema and registration handler"
    status: completed
  - id: api-activity-detail-filter
    content: Add ?scored= filter param to GET /api/activities/:id/students endpoint
    status: completed
  - id: admin-form-validation
    content: Add per-field error maps with aria-invalid + inline error messages to all admin forms (login, activities, students, admins, quizzes, attendance, reflections, groups, specializations, profile)
    status: completed
  - id: admin-loading-states
    content: Ensure all admin form fields are disabled={busy} during submission; consistent Spinner + label pattern on all submit buttons
    status: completed
  - id: admin-activities-checkboxes
    content: Wire useTableSelection + TableSelectBar to activities table; add Group column to activity-detail student list
    status: completed
  - id: admin-activity-detail-filter
    content: Add Scored/Not scored/All Select filter beside the search input in activity-detail.tsx
    status: completed
  - id: admin-sort-fix
    content: Update table-sort-select.tsx to expose ascending + descending options per column and a Clear sort option
    status: completed
  - id: admin-brand-styling
    content: Fix brand.tsx in admin to use max-h- + w-auto + object-contain for variable-dimension logo support
    status: completed
  - id: student-form-validation
    content: Add per-field error maps to register.tsx (incl. emergency contact), login.tsx, profile-setup.tsx with aria-invalid highlighting and inline messages
    status: completed
  - id: student-emergency-contact
    content: Add Emergency/Local Contact section (name, relationship, phone) to student registration form
    status: completed
  - id: student-leaderboard-dialog
    content: Make self-row clickable on leaderboard; fetch /api/students/me/history and show score breakdown dialog (quiz-wise + activity-wise tables)
    status: completed
  - id: student-arena-theme
    content: Make sword/fire/trophy arena decoration a persistent leaderboard header; add themed empty state to quiz-list page
    status: completed
  - id: student-video-perf
    content: Add preload=auto + Skeleton loading state to chairman-player; lazy-load ReactPlayer for YouTube
    status: completed
  - id: student-mobile-revamp
    content: "Targeted mobile fixes: bottom nav contrast, home stat cards, leaderboard podium/rank-list, quiz cards, registration form layout"
    status: completed
  - id: both-ui-polish
    content: Sync CSS variables between student/admin index.css; polish checkboxes/radios to use --primary token; standardize card/table/badge styles in both apps
    status: completed
isProject: false
---

# PGDM Induction Program — 12-Item Improvement Plan

## Batch 1 — API / Schema Changes

### Emergency contact (Item 5)
- Add migration: 3 new nullable columns on `students` table: `emergency_contact_name`, `emergency_contact_phone`, `emergency_contact_relationship`
- Update `api/src/modules/auth/routes.ts` — `registerSchema`: add optional `emergencyContact: { name, phone, relationship }` group
- Update student record query to include these fields on the profile responses

### Activity-detail student list filter (Item 4 / backend part)
- `api/src/modules/activities/routes.ts` — student list for a given activity (`GET /api/activities/:id/students`): add `?scored=scored|unscored|all` query param to filter by whether a score record exists

---

## Batch 2 — Admin App

### 1. Form validation errors (Item 1)
**Pattern:** Replace silent early-returns with a per-field `errors` map. Set `aria-invalid` on each `Input`/`Select`/`Textarea` and render a `<p className="text-destructive text-sm">` below it. Validate on submit; optionally re-validate on `onBlur` to clear errors once corrected.

Key files:
- [`admin/src/pages/admin-login.tsx`](admin/src/pages/admin-login.tsx) — email required, password required
- [`admin/src/pages/admin/activities.tsx`](admin/src/pages/admin/activities.tsx) — activity name, type, date, maxMarks required
- [`admin/src/pages/admin/students.tsx`](admin/src/pages/admin/students.tsx) — email, phone format
- [`admin/src/pages/admin/admins.tsx`](admin/src/pages/admin/admins.tsx) — email required
- [`admin/src/pages/admin/quizzes.tsx`](admin/src/pages/admin/quizzes.tsx), `quiz-detail.tsx`, `attendance.tsx`, `reflections.tsx`, `reflection-detail.tsx`, `groups.tsx`, `specializations.tsx`, `profile.tsx`

The `aria-invalid` CSS hook is already wired in shadcn Input (`aria-invalid:border-destructive aria-invalid:ring-destructive/20`), so only the `aria-invalid` prop and error message need to be added.

### 2. Loading states — consistency (Item 2)
All admin forms already have `busy` on the submit button. Ensure:
- All form fields get `disabled={busy}` during submission (prevent double-edits)
- Consistent `<Spinner />` + descriptive label on every submit button
- Sheet/Dialog close buttons disabled while `busy`

### 3. Activities table — checkboxes + Group Names column (Item 3)
- [`admin/src/pages/admin/activities.tsx`](admin/src/pages/admin/activities.tsx): wire `useTableSelection` (already exists in `hooks/use-table-selection.ts`) and `TableSelectBar` (already exists in `components/table-select-bar.tsx`) — same pattern as `students.tsx`
- Add a **Group** column to the student table inside [`admin/src/pages/admin/activity-detail.tsx`](admin/src/pages/admin/activity-detail.tsx): pull `student.group?.name` from the API response (already included in the query) and render it

### 4. Activity-detail filter (Item 4)
- [`admin/src/pages/admin/activity-detail.tsx`](admin/src/pages/admin/activity-detail.tsx): add a `Select` beside the search input with options `All | Scored | Not scored`. Pass `?scored=` to the API list call.

### 5. Mobile sort fix — descending + clear (Item 10 / admin)
- [`admin/src/components/table-sort-select.tsx`](admin/src/components/table-sort-select.tsx): for each sortable column, expose both ascending and descending options (e.g., `name-asc` / `name-desc`). Add a "Clear sort" item at the top that resets to the default. Currently only ascending is offered; map `dir` toggling to the mobile select.

### 6. Branding logo styling fix (Item 12)
- [`admin/src/components/brand.tsx`](admin/src/components/brand.tsx): change the `<img>` to use `max-h-` + `w-auto max-w-[10rem]` so landscape-wide logos don't overflow and portrait logos don't squeeze. Remove fixed `h-14`/`h-44` in favor of `max-h-16`/`max-h-48` with `object-contain`.

---

## Batch 3 — Student App

### 1. Form validation errors (Item 1)
- [`student/src/pages/register.tsx`](student/src/pages/register.tsx): replace the silent `if … return` guard with a per-field `errors` map. Highlight each invalid field with `aria-invalid` + inline error message for:
  - First/last name: required
  - Email: required + email format
  - Phone: required + 10-digit numeric
  - Password: min 8 chars
  - Confirm password: must match
  - Specialization: required (red border on Select trigger)
  - Medical toggle: required
  - Emergency contact fields (name, phone, relationship)
  - Policy checkbox: required when enabled
- [`student/src/pages/login.tsx`](student/src/pages/login.tsx): email + password field errors
- [`student/src/pages/profile-setup.tsx`](student/src/pages/profile-setup.tsx): validate all editable fields

### 2. Emergency contact fields (Item 5)
- [`student/src/pages/register.tsx`](student/src/pages/register.tsx): add a new "Emergency / Local Contact" section with three fields (Name, Relationship Select, Phone). Include in the submit payload.

### 3. Leaderboard score breakdown dialog (Item 7)
- [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx): make the self-row (`mine === true`) clickable. On click, fetch `GET /api/students/me/history` (already implemented in API). Open a `Dialog` with two sections:
  - **Quiz Scores** table: Quiz name | Score | Max | Date | Status
  - **Activity Scores** table: Activity name | Type | Score | Max | Date
  - Show totals row at the bottom of each section

### 4. Sword/fire/trophy theme always visible (Item 9)
- [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx): move the arena decoration (`Trophy`, `Swords`, `Flame` icon bar) out of `EmptyLeaderboardArena` into a persistent top banner/header of the leaderboard page. Show it regardless of whether entries exist. When entries are present, reduce it to a compact decorative strip; when empty, expand to the full arena state.
- Also use the same icons as decorative background elements on the quiz-list page even when no quiz exists (show "No quiz scheduled" state with the same theme icons).

### 5. Video performance (Item 6)
- [`student/src/components/chairman-player.tsx`](student/src/components/chairman-player.tsx):
  - Add `preload="auto"` on native `<video>` (currently `preload="metadata"`)
  - Add a `<Skeleton>` placeholder that shows while the video metadata loads (`onLoadedMetadata` → hide skeleton)
  - For YouTube via `react-player`: enable `config.youtube.playerVars.rel=0` + lazy load the `ReactPlayer` import

### 6. Mobile revamp (Item 8)
Key areas to address:
- **Student shell** (`student/src/components/student-shell.tsx`): ensure bottom nav icons/labels are properly sized; improve active-tab indicator contrast in dark mode
- **Home page** (`student/src/pages/home.tsx`): stat cards — improve text contrast, ensure grid doesn't overflow on narrow screens
- **Leaderboard** (`student/src/pages/leaderboard.tsx`): podium cards mobile sizing; rank list item padding; make self-row sticky more visible
- **Quiz list** (`student/src/pages/quiz-list.tsx`): card action buttons — ensure full-width on mobile; timer legibility
- **Registration** (`student/src/pages/register.tsx`): section headers, field grouping, emergency contact section layout

### 7. Sort fix — descending + clear (Item 10 / student)
- The student app uses the same `TableSortSelect` pattern in some pages. Apply the same fix as admin (descending options + clear).

### 8. Branding logo styling fix (Item 12)
- [`student/src/components/brand.tsx`](student/src/components/brand.tsx): same fix as admin — `max-h-` + `w-auto max-w-[10rem]` + `object-contain` to handle variable-dimension logos gracefully.

---

## Batch 4 — UI Polish (Both Apps, Item 10 & 11)

### Checkbox & radio styling
- Both apps already use shadcn `Checkbox` and `RadioGroup`. Verify the component files (`components/ui/checkbox.tsx`, `radio-group.tsx`) have proper focus ring and checked-state colors matching the brand primary. If they use defaults, update to use `--primary` color token explicitly.

### Theme consistency (Item 11)
- Compare `student/src/index.css` and `admin/src/index.css` — confirm `--primary`, `--brand-green`, `--background`, `--foreground`, font families, and radius tokens are identical. Sync any divergence.

### Card & table polish
- Ensure table rows have `hover:bg-muted/50` and proper `border-b` separators in both apps
- Cards: consistent `rounded-xl border shadow-xs` pattern
- Badges: standardize size (`text-xs font-medium`)

---

## Implementation Order

```
1. API migration + route changes  (emergency contact + activity filter)
2. Admin: form validation + loading consistency
3. Admin: activities table checkboxes + group column + activity-detail filter
4. Admin: mobile sort fix + brand styling
5. Student: form validation + emergency contact fields
6. Student: leaderboard score dialog
7. Student: arena theme + quiz empty state
8. Student: video performance
9. Student: mobile revamp targeted fixes
10. Both: checkbox/radio polish + theme sync + sort fix
```
