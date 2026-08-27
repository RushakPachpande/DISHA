---
name: Report polish and results
overview: Show Yes counts as obtained/total, visually refine the Enneagram report (same copy), move statement actions onto the Back row, make Results match the Student Summary table (row click opens the report), and make the student search shrink with a clear-filter control.
todos:
  - id: yes-out-of
    content: Add questionCount/totalQuestions in engine + presenters; show obtained/total in both report UIs; update tests
    status: completed
  - id: beautify-report
    content: Visual-only refresh of EnneagramReport in admin and student (theme tokens, keep copy)
    status: completed
  - id: back-row-actions
    content: Move Import / Sample / Delete all to the far right of the Back toolbar
    status: completed
  - id: results-table
    content: Results (and Statements) use ResponsiveRecordList + bordered Table; row click opens report
    status: completed
  - id: search-clear
    content: "Results (and Statements) search: min-w-0 flex-1 + FilterX clear button"
    status: completed
  - id: deploy-verify
    content: deploy/CHANGES.md + browser/API verification
    status: completed
isProject: false
---

# Enneagram report polish and assessment Results UX

## 1. Yes counts as obtained / total

Keep the **Total 'Yes' Count** header. Change cell values only, e.g. `19/20`.

Denominator is **questions for that Enneagram number** (sets). With 20 sets that is `/20` per type, not `/9`.

- In [`api/src/lib/assessment-engines/enneagram.ts`](api/src/lib/assessment-engines/enneagram.ts), add `questionCount` per reading (count of answers with that `dimensionKey`) and `totalQuestions` on the result. Footer becomes `{totalYes}/{totalQuestions}` (e.g. `45/180`).
- Enrich stored `resultJson` when presenting so older reports still get denominators: count active questions per `dimensionKey` in [`presentAssessmentAttempt`](api/src/lib/assessment-lifecycle.ts) and the admin [`GET /:id/results`](api/src/modules/assessments/routes.ts) mapper.
- UI in both [`admin/src/components/enneagram-report.tsx`](admin/src/components/enneagram-report.tsx) and [`student/src/components/enneagram-report.tsx`](student/src/components/enneagram-report.tsx): `{yesCount}/{questionCount}`. Fallback: if `questionCount` is missing, show `yesCount` only.
- Update [`enneagram.test.ts`](api/src/lib/assessment-engines/enneagram.test.ts). Radar still plots raw Yes counts (no content change).

## 2. Beautify the report (visual only)

Same titles, labels, and data. Duplicate the visual work in **admin and student** (no shared package).

Use existing DISHA tokens (`font-display`, `primary`, `card`, `muted`, `shadow-card`, type badge colors already in the file):

- **Header:** compact branded band — overline “ENNEAGRAM PERSONALITY REPORT”, student name, date — with a light primary/navy wash so it reads as a certificate header, not a raw `h2`.
- **Readings:** keep the numbered badges; add a faint row tint from that type’s color; keep `19/20` as tabular figures. Total row slightly emphasized (`bg-muted/40`, semibold).
- **Chart:** same Recharts radar; a bit more outer radius / tick contrast so labels stay readable on the card.
- **Prominent / Dominant / Neutral:** same table copy; P0/D0 row slightly stronger; Neutral types as small chips instead of a plain paragraph.

No new libraries. No header/copy rewrites.

## 3. Statement actions on the Back row

In [`admin/src/pages/admin/assessment-detail.tsx`](admin/src/pages/admin/assessment-detail.tsx), Back is currently its own row; Import / Sample / Delete all sit under Statements.

Replace with one toolbar:

```tsx
<div className="flex flex-wrap items-center justify-between gap-2">
  <Button variant="ghost" asChild>…Back…</Button>
  {isAdmin ? (
    <div className="flex flex-wrap justify-end gap-2">
      Import Excel · Sample template · Delete all
    </div>
  ) : null}
</div>
```

Admin-only, always on the detail page (next to Back, outside tabs). Remove the duplicate button group from the Statements tab.

## 4. Results table: same pattern as Student Summary, row opens report

Do **not** invent a one-off table. Reuse [`Table`](admin/src/components/ui/table.tsx) + [`ResponsiveRecordList` / `RecordCard`](admin/src/components/responsive-record-list.tsx) and the Student Summary wrapper (`overflow-x-auto rounded-lg border`) from [`reports-student-tab.tsx`](admin/src/pages/admin/reports-student-tab.tsx).

- Clickable row (`cursor-pointer`) opens the existing report dialog when `row.result` is present (same as Student Summary click-to-dialog). Incomplete / no-report rows are not clickable.
- `stopPropagation` on checkbox and **Re-attempt** so those still work.
- Drop the redundant **View report** button (row click replaces it). Keep **Re-attempt**.
- Desktop: bordered table; mobile: `RecordCard` with name, group, status, answered count, Re-attempt.
- Apply the same bordered + `ResponsiveRecordList` wrapper to the Statements table on this page so both tabs match the rest of admin. No app-wide table rewrite.

## 5. Results search: shrink + clear

Match Students / Student Summary filter chrome:

- Replace `max-w-sm` with `relative min-w-0 flex-1` and `Input className="w-full pl-9"` so the field shrinks with leftover width beside **Re-attempt all**.
- Add the existing `FilterX` icon button (`aria-label="Clear filters"`), disabled when search is empty; click clears `resultQ`.

Same shrink + clear on the Statements search on this page so the two tabs behave alike.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): API restart (result payload), student + admin rebuild. No migration or env vars.

## Verify

- Admin Results: row click opens report; checkbox / Re-attempt do not; search shrinks; clear resets.
- Statements: Import/Sample/Delete sit on the Back row (far right); statements table still usable.
- Student + admin report: readings `19/20` style, footer `total/totalQuestions`, visual refresh, unchanged headers.
- Engine tests still pass.
