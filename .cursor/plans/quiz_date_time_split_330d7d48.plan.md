---
name: Quiz date time split
overview: Split the admin quiz window into one scheduled date plus start/cutoff times on that day, compose ISO timestamps on save, and enforce same-day 5-minute-to-8-hour cutoff on the API.
todos:
  - id: time-picker
    content: Add TimePicker (hour/minute, 5-min steps) next to existing DatePicker
    status: completed
  - id: admin-forms
    content: Split quiz form state to scheduledDate + startTime/cutoffTime; compose ISO on save in quizzes.tsx and quiz-detail.tsx
    status: completed
  - id: api-window
    content: Validate same-day IST + 5min–8h cutoff on quiz create/patch
    status: completed
isProject: false
---

# Quiz date + same-day time window

Admin currently edits three independent datetimes. Change the form to **one date + two times on that day**, keep storing `scheduledDate` / `startsAt` / `startCutoffAt` as today, and enforce the window on the server.

```mermaid
flowchart LR
  Date["Scheduled date"] --> Compose
  Start["Starts time"] --> Compose
  Cutoff["Cutoff time"] --> Compose
  Compose["Admin composes ISO"] --> API
  API["API validates and saves"]
```

## Behaviour

- **Scheduled date** is the induction day. Changing it does not change the times.
- **Starts** and **Cutoff** are times only, always on that date. Never a next-day cutoff.
- Cutoff must be **at least 5 minutes** and **at most 8 hours** after start.
- API contract stays ISO timestamps. Admin only splits date vs time for editing.
- Student app unchanged.

Defaults for a new quiz: today, **10:00**, **10:15** (typical induction window; avoids late-night “now + 2h” spilling past midnight).

## 1. Time-only picker

In [admin/src/components/ui/date-time-picker.tsx](admin/src/components/ui/date-time-picker.tsx), add `TimePicker` (same hour/minute Selects as LevelUP, 5-minute steps, `format(value, 'p')`, clock icon). No calendar, no clear button.

Keep `DatePicker`. Stop using `DateTimePicker` on quiz forms (leave the component in place unless it becomes unused).

## 2. Admin quiz forms

Update [admin/src/pages/admin/quizzes.tsx](admin/src/pages/admin/quizzes.tsx) and [admin/src/pages/admin/quiz-detail.tsx](admin/src/pages/admin/quiz-detail.tsx).

Form state becomes:

- `scheduledDate`: `YYYY-MM-DD`
- `startTime` / `cutoffTime`: `HH:mm`

Layout: date picker full width; starts + cutoff in a two-column row (times are short).

On submit, compose local datetimes and send ISO:

```ts
function combine(dateYmd: string, hm: string) {
  const [y, mo, d] = dateYmd.split('-').map(Number);
  const [h, mi] = hm.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi, 0, 0);
}
```

Client checks: valid date/times; cutoff − start between 5 minutes and 8 hours. Then `startsAt` / `startCutoffAt` = `combine(...).toISOString()`, `scheduledDate` unchanged.

Load existing quizzes with `format(new Date(quiz.startsAt), 'HH:mm')` (local). Duplicate the small helpers in both pages (no shared package).

## 3. API validation (server authority)

In [api/src/modules/quizzes/routes.ts](api/src/modules/quizzes/routes.ts), validate on **create and patch** before Prisma write. Patch merges with the existing quiz when only some window fields are sent.

Rules (throw `AppError` 400):

1. `startsAt` and `startCutoffAt` parse as dates
2. `cutoff - start` is **5 minutes–8 hours**
3. Both instants fall on `scheduledDate` in **Asia/Kolkata** (campus TZ; 8 hours alone still allows 22:00 → 05:00 next day)

```ts
function ymdIst(d: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}
```

No schema or migration change. Attempt gating stays on the stored timestamps.

## Out of scope

- Student UI
- Restricting hours to 09:00–18:00 (8-hour same-day rule is enough)
- Attendance session times
