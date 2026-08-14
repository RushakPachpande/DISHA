---
name: UI theme reports
overview: Add a light-default / full dark theme toggle in both independent apps, widen the student shell for desktop while keeping mobile-first chrome, restyle key screens toward the reference mockups, and turn Reports from a download list into an overview dashboard backed by existing report data.
todos:
  - id: theme-toggle
    content: Add .dark tokens, ThemeProvider, and toggles in student + admin (light default, persist localStorage)
    status: completed
  - id: student-width
    content: "Widen student shell: bottom nav on mobile, header nav + max-w-6xl content on md+"
    status: completed
  - id: student-screens
    content: Restyle home/group/quiz/leaderboard/auth toward mockups without copying (hero, podium, score ring, password eye)
    status: completed
  - id: admin-chrome
    content: Theme-aware admin sidebar + dashboard KPI cards from existing dashboard API
    status: completed
  - id: reports-overview
    content: Add GET /api/reports/overview and rebuild Reports (tabs, KPIs, SVG donut, tables, existing Excel/CSV)
    status: completed
  - id: verify
    content: tsc --noEmit in api, student, admin; no leftover 3000/5173/5174 listeners
    status: completed
isProject: false
---

# Directional UI revamp (theme, student width, reports)

References ([PGDM UI ChatGPT Image.png](reference-images/PGDM%20UI%20ChatGPT%20Image.png), [Reports page.png](reference-images/Reports%20page.png), [design system](reference-images/ASM_PGDM_Induction_Platform_Design_System.md)) set **direction**, not a pixel copy. No shared `packages/`. No notification bell, avatars, or fake “+100%” trends.

```mermaid
flowchart LR
  tokens[Light and dark CSS tokens]
  theme[ThemeProvider plus toggle]
  student[Student shell max-w-6xl]
  reportsApi[GET reports overview]
  reportsUi[Reports dashboard]
  tokens --> theme
  theme --> student
  theme --> reportsUi
  reportsApi --> reportsUi
```

## 1. Light default + full dark/light toggle

Duplicate in [student/src/index.css](student/src/index.css) and [admin/src/index.css](admin/src/index.css):

- Keep current `:root` as **light** (ASM blue `#047AC0`, green `#65B753`).
- Add `.dark` (or `[data-theme=dark]`) using design-system navy (`#0B1220` / `#07111F` surfaces, same blue/green accents, tuned warning/destructive).
- Mesh background uses `color-mix` so it works in both themes.
- `color-scheme` on `html`.

Duplicate a tiny `ThemeProvider` + `useTheme` in each app (`student/src/lib/theme.tsx`, `admin/src/lib/theme.tsx`):

- Default **light**
- Persist `localStorage` (`induction-theme`)
- Apply `class="dark"` on `<html>`
- No `next-themes`

Toggle (Sun/Moon) in:

- Student header (beside logout)
- Admin sidebar (above logout) and mobile header
- Auth screens: compact control top-right

Wrap both `App.tsx` trees with the provider.

## 2. Student: mobile-first, not mobile-only

Today the shell is locked to `max-w-lg` ([student/src/components/student-shell.tsx](student/src/components/student-shell.tsx)), so desktop is a phone column.

| Viewport | Chrome | Content |
|---|---|---|
| `< md` | Bottom tabs, full width, 44px+ targets | Single column, `px-4` |
| `md+` | Tabs move into the **header** (no bottom bar); brand left, tabs center/left, theme+logout right | `mx-auto w-full max-w-6xl px-6` |

Auth/onboarding stay a centered `max-w-md` card. In-app pages use the wide column.

**Home** ([home.tsx](student/src/pages/home.tsx)): greeting + dark-tech status strip (works in light via a `bg-foreground text-background` / navy token card, not a whole-app dark mode). Attendance + quiz as a `md:grid-cols-2`. Green CTA for “Scan / Start” where the mockup uses green; primary blue for default actions.

**Other student pages (light restyle, same APIs):**

- Group select: capacity cards, green selected border
- Quiz take: keep timer; selected option already green; completed state gets a score ring (CSS), not a trophy illustration
- Leaderboard: top-3 podium from existing rows, then the table
- Login/register: optional password visibility toggle (mockup has an eye icon)

## 3. Admin chrome (full theme, not dark-sidebar-only)

[layout.tsx](admin/src/pages/admin/layout.tsx): sidebar uses `bg-card` so it follows the toggle. Active item stays blue pill + green tick. Theme toggle above Logout.

[dashboard.tsx](admin/src/pages/admin/dashboard.tsx): restyle existing `/api/reports/dashboard` into icon KPI cards (Registered, Today’s present, Quiz completion, Average score, Top individual/group). No new metrics unless already returned.

## 4. Reports page (reference layout, real data)

Today [reports.tsx](admin/src/pages/admin/reports.tsx) is only XLSX/CSV buttons.

**API** — add `GET /api/reports/overview` in [api/src/modules/reports/routes.ts](api/src/modules/reports/routes.ts) (admin-only), reusing `studentRows` / occupancy / today’s session / overall leaderboards. Return JSON:

- KPIs: registered students, attendance % (present / registered for latest or today’s session), authoritative quiz attempt count, top individual score, top group score
- Attendance breakdown: present / absent (registered − present). Skip “Late” (not in the product)
- Quiz series: average score % per published quiz (by `scheduledDate`), not a fake Day 1–5 chart
- Top groups: overall group leaderboard + member counts
- Student summary: name, email, group, attendance fraction, quiz attempts, total score, rank (from existing `studentRows`)

No Prisma schema change.

**UI** — rewrite admin Reports:

- Header + subtitle
- Tabs: Overview | Students | Groups | Attendance | Quizzes (export types already exist)
- Overview: KPI row, SVG donut (no new chart library), group list, student summary table (search + existing table primitive)
- Other tabs: the matching table + Excel/CSV using current `GET /api/reports/export`
- Client filters: group (and specialization if present on rows)
- No notification badge, no invented trend arrows

Charts: inline SVG/CSS in admin only — skip Recharts unless a later pass needs it.

## 5. Out of scope

- Pixel-perfect mockup, marketing landing, notification system, avatars, collapsed sidebar, dark-only student app
- Changing password rules, quiz scoring, or export formats
- Shared UI package

## 6. Verify

- `npx tsc --noEmit` in `api/`, `student/`, `admin/`
- No persistent servers on 3000 / 5173 / 5174
