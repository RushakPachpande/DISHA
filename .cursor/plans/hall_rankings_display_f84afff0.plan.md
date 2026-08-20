---
name: Hall rankings display
overview: Add a dedicated, chrome-free hall display for Top 5 and Bottom 5 (individual and group, per quiz and overall), wire Reports quiz rows and the admin Leaderboards page into it, and reuse the existing leaderboard APIs.
todos:
  - id: highlights-helper
    content: Add pickHighlights() + shared RankHighlights tables (admin + hall sizes, green/orange themes)
    status: completed
  - id: hall-page
    content: Add chrome-free /admin/leaderboards/display route, light theme, quiz/kind/period controls, 15s poll
    status: completed
  - id: reports-click
    content: Make Reports quiz-series rows navigate to the hall page for that quiz
    status: completed
  - id: leaderboards-present
    content: Show Top 5 / Bottom 5 on Leaderboards and add Present-on-projector popup
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for admin rebuild
    status: completed
isProject: false
---

# Hall rankings display (Top 5 / Bottom 5)

## Why a dedicated page

Putting Top 5 / Bottom 5 only inside [admin/src/pages/admin/leaderboards.tsx](admin/src/pages/admin/leaderboards.tsx) or [admin/src/pages/admin/reports.tsx](admin/src/pages/admin/reports.tsx) would still show the sidebar, search, emails, export, and the rest of the board. That is exactly what the projector must not show.

Reuse the attendance QR pattern: a **fullscreen route outside `AdminLayout`**, still behind `RequireAdmin` (hall PC stays logged in). No public/unauthenticated URL, no new token API, no student emails on screen.

```mermaid
flowchart LR
  reports[Reports quiz row]
  leaderboards[Leaderboards Present]
  hallPc[Bookmarked hall URL]
  display["/admin/leaderboards/display"]
  api["Existing /api/leaderboards/*"]
  reports --> display
  leaderboards --> display
  hallPc --> display
  display --> api
```

## Design choices

- **Who:** Individual and Group, switchable on the hall page (same as Leaderboards).
- **What:** Per selected quiz (daily) and Overall.
- **Bottom 5:** Only students/groups who **attempted**. Exclude anyone already in Top 5 so names never appear twice. If fewer than 6 attempters, show Top only (or fewer than 5). Non-attempters stay off the hall screen — they would otherwise fill Bottom 5 every morning.
- **Columns on hall:** Rank, name, group (individual only), score. No email, no specialization, no admin KPIs.
- **Theme:** Hall page forces **light** for projector contrast (do not change the admin user’s stored theme). Top table: light green (`brand-green` tint). Bottom table: light orange.
- **Refresh:** Poll every 15s, same as existing boards.
- **API:** Slice Top/Bottom on the client from the four existing endpoints. No schema, migration, or new route.

## Hall page (the projector surface)

New route **outside** the `/admin` layout, next to the QR display route in [admin/src/App.tsx](admin/src/App.tsx):

`/admin/leaderboards/display?period=daily|overall&kind=individual|group&quizId=<optional>`

New files:

- [admin/src/pages/admin/leaderboard-display.tsx](admin/src/pages/admin/leaderboard-display.tsx) — fullscreen page
- [admin/src/components/rank-highlights.tsx](admin/src/components/rank-highlights.tsx) — shared Top 5 / Bottom 5 tables (`size: 'admin' | 'hall'`)
- [admin/src/lib/leaderboard-highlights.ts](admin/src/lib/leaderboard-highlights.ts) — `pickHighlights(rows)` (attempters → top 5, remaining → last 5)
- [admin/src/lib/leaderboard-display-window.ts](admin/src/lib/leaderboard-display-window.ts) — `window.open` helper, same popup style as [admin/src/lib/attendance-qr-session.ts](admin/src/lib/attendance-qr-session.ts)

Hall layout:

- Full viewport, no sidebar. Brand header + title (`quizName` or “Overall standings”).
- Large, projector-readable toggles: **Individual / Group**, **This quiz / Overall**, and a quiz select when period is daily (so the hall PC can be bookmarked and used every morning without opening Reports).
- Two equal columns: Top 5 (green) | Bottom 5 (orange). Large type, rank badges, score.
- Empty copy when a quiz has 0 attempts (e.g. Day-2 in Reports).
- Discreet **Exit** control (back to Leaderboards) for same-tab use; popup windows can just be closed.
- Optional: F11 / browser fullscreen is enough; no extra kiosk library.

## Reports: click a quiz

In [admin/src/pages/admin/reports.tsx](admin/src/pages/admin/reports.tsx) Quizzes tab, make each `quizSeries` row clickable (`cursor-pointer`) and navigate to:

`/admin/leaderboards/display?period=daily&kind=individual&quizId=<id>`

That lands on the chrome-free hall page for that quiz’s scores, not inside Reports.

## Admin Leaderboards: same tables + Present

In [admin/src/pages/admin/leaderboards.tsx](admin/src/pages/admin/leaderboards.tsx):

- Render the same Top 5 / Bottom 5 component (`size: 'admin'`) **above** the full ranked table, for the **currently selected** kind + period (daily quiz or overall).
- Add a **Present on projector** button in the page header that opens the hall URL in a popup with the current `kind`, `period`, and `quizId` (omit `quizId` when Auto).

Staff can still search/export the full board; the projector only ever sees the hall window.

## What we will not do

- No public leaderboard endpoint (names on a guessable URL).
- No change to student `/leaderboard` or rank math in [api/src/lib/leaderboard.ts](api/src/lib/leaderboard.ts).
- No sidebar item for the hall page (entry points: Reports click, Leaderboards Present, bookmark).

## Deploy

Append [deploy/CHANGES.md](deploy/CHANGES.md): pull, rebuild/re-serve **admin** only. API unchanged.