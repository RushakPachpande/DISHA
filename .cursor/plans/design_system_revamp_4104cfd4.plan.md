---
name: Design System Revamp
overview: "Restyle both independent apps to the ASM design system with a premium Linear/Stripe-grade finish: exact blue/green palette plus restrained gradients, Lucide iconography, CSS micro-motion, and shadcn Spinner/Skeleton states — no shared packages, no new business logic, no neon or pixel-copy."
todos:
  - id: tokens
    content: Align both index.css to DS palette, radii, shadows, Inter+Jakarta, medal/tech-navy, gradient utilities, motion duration/easing tokens
    status: completed
  - id: shadcn-primitives
    content: Add missing shadcn components per app including spinner, progress, empty, avatar, field, toggle-group, sidebar/admin
    status: completed
  - id: motion-visual
    content: "CSS-only motion + gradient layer: button lift/press, card hover, page fade, mesh heroes, icon chips; prefers-reduced-motion"
    status: completed
  - id: product-wrappers
    content: "Duplicate product wrappers: student ProgramHero/QuizOption/Podium; admin KpiCard/ResponsiveRecordList/PageHeader"
    status: completed
  - id: student-auth-onboarding
    content: Restyle login/register/profile/chairman/group-select with mesh auth, icon fields, spinner CTAs, squad cards
    status: completed
  - id: student-home-attendance-quiz
    content: Command-center home with gradient hero, attendance state screens, quiz pre-start + animated timer/progress, profile
    status: completed
  - id: student-leaderboard
    content: Tokenize podium medals, raised first place, stagger reveal, ToggleGroup period, keep You bar
    status: completed
  - id: admin-chrome
    content: Official Sidebar grouped nav + split gradient admin login + Breadcrumb header
    status: completed
  - id: admin-dashboard-lists
    content: KPI + occupancy + today quiz with icon chips and hover lift; responsive table/cards; groups occupancy grid
    status: completed
  - id: admin-ops
    content: Student detail tabs, QR present mode, quiz wizard + RadioGroup, sectioned settings
    status: completed
  - id: verify
    content: tsc both apps (and api if needed); empty/error/loading/spinner on touched pages; reduced-motion; free 3000/5173/5174
    status: completed
isProject: false
---

# ASM Design System Revamp

The design spec is the north star: **institutional on the outside, tech/gamified on the inside**. Tokens and chrome exist, but screens still read as generic Card + muted text. This pass closes that gap with **layout research**, **exact palette**, **shadcn-only composition**, and a **premium visual craft layer** (gradients, icons, micro-motion, designed loading) modeled on Linear / Stripe / Vercel — not a college ERP.

Apps stay independent. Duplicate tokens, primitives, and helpers in [`student/`](student/) and [`admin/`](admin/). No `packages/`, no LevelUP copies. Scoring, geofence, and permissions stay on the API.

```mermaid
flowchart TB
  tokens[Tokens palette gradient motion]
  shadcn[shadcn primitives plus Spinner]
  craft[CSS micro-motion icon chips]
  product[Product wrappers per app]
  student[Student journey]
  admin[Admin operational]
  tokens --> shadcn
  shadcn --> craft
  craft --> product
  product --> student
  product --> admin
```

---

## Research used (patterns only — original ASM identity)

Do **not** copy artwork, colors, or pixel layouts. Use these as interaction and craft patterns:

**Auth.** Centered single-column for scan speed ([B2B login](https://cieden.com/book/pages-and-flows/login/login-page-design), [freeCodeCamp AuthLayout](https://design.freecodecamp.org/components/auth-layout.md)). Official [shadcn `login-03`](https://ui.shadcn.com/blocks/login) for student. Admin on `lg+` uses a **split brand panel** ([`login-04`](https://ui.shadcn.com/blocks/login)) that collapses to the same centered card on mobile.

**Student home.** Personal command center: greeting → one hero → attendance + quiz → group/rank (DS §12 / §61). Challenge-home pattern: dark gradient hero + stacked action cards with icon chips.

**Quiz.** `Q n/N + timer + large question + full-width 48px+ options + result` ([quiz UI systems](https://uidesignprompts.com/prompts/quiz-app-ui)). **No** Kahoot instant correct/wrong. Selected = brand-green ring + check icon.

**Leaderboard.** 2–1–3 podium, first place tallest ([Trophy podium](https://ui.trophy.so/docs/components/leaderboard-podium), DS §28). Initials Avatar only. Token medals. Subtle stagger on reveal (Linear-style, 40–80ms).

**Admin shell.** Official shadcn [Sidebar + SidebarInset](https://ui.shadcn.com/docs/components/base/sidebar) as in [`dashboard-01` / `sidebar-07`](https://ui.shadcn.com/blocks). Compose into Vite — do not paste the Next.js block.

**Admin dashboard.** NN/g **5–7 focal points**. Status KPIs → occupancy + today’s quiz → drill-ins. Occupancy is already on `GET /api/reports/dashboard` and unused in [`admin/src/pages/admin/dashboard.tsx`](admin/src/pages/admin/dashboard.tsx).

**Responsive tables.** `md+` Table, `<md` stacked Cards ([Eleken table UX](https://www.eleken.co/blog-posts/table-design-ux), DS §35 / §65).

**Premium craft (new for this update).** Stripe / Linear / Vercel feel comes from **complete microstates + restrained motion**, not decoration ([Mantlr on premium UI](https://mantlr.com/blog/stripe-linear-vercel-premium-ui), [Linear/Raycast micro-transition stack](https://pixicstudio.medium.com/the-micro-transition-stack-used-by-linear-and-raycast-4fac298d5b9e)):

- Every control has **six states**: default, hover, focus, active, disabled, loading.
- Hover **lifts 1px**; active **presses 1–2px** with a faster down (≈60ms) than up (≈150–200ms).
- Heroes use **stacked CSS radial gradients** (3–4 blobs), not WebGL/shaders — same technique Stripe/Vercel marketing pages use.
- Linear’s “alive” background is a **CSS dot grid + slow opacity**, not particles.
- Loading: **Skeleton** for page/data; **Spinner** inside buttons for mutations ([shadcn Spinner](https://ui.shadcn.com/docs/components/base/spinner)).

**Spacing / type.** 8px scale; page pad 16 mobile / 24–40 desktop; content `max-w-7xl`; body 15–16px; hero/rank numbers 700–800. Touch 44px min, **48px primary CTAs**.

---

## Visual craft system (must ship, not polish-later)

This is what makes the UI feel modern rather than a restyled CRUD template. All of it is **CSS + Lucide + shadcn**. No Framer Motion, no Magic UI, no Lottie, no confetti.

### Palette gradients (blue + green only)

Gradients are **tokenized utilities**, never one-off hex in pages.

- `--gradient-brand`: `linear-gradient(135deg, #047BC1, #075985)` for primary buttons and live pills.
- `--gradient-hero`: stacked radials on `--tech-navy` — ASM blue blob top-left, green blob bottom-right, both at **8–14% opacity**. Same recipe as production mesh heroes (3–4 `radial-gradient` layers).
- `--gradient-success`: green wash for present/completed chips.
- `--gradient-border`: 1px brand-blue → green stroke on selected group/quiz option (mask or `border-image` via a utility class `.ring-brand-gradient`).
- Page wash already exists (dot grid + green veil). Tune opacity; add a **very slow** (12–18s) radial drift on auth + ProgramHero only, gated by `prefers-reduced-motion`.

Do **not** rainbow-gradient every card. Student gets hero + live/success accents. Admin gets a quieter split-login panel + KPI icon chips. Dense tables stay flat.

### Icons (Lucide, already the project library)

Every primary surface gets a **semantic icon**, not emoji:

- Home: `QrCode`, `ClipboardList`, `Users`, `Trophy`
- Attendance states: `MapPin`, `Navigation`, `CheckCircle2`, `ShieldAlert`
- Quiz: `Timer`, `CircleDot`, `Check`
- Nav: existing set; active tab icon inherits primary
- Admin KPIs: keep current Lucide set in tinted `size-9` rounded chips (`bg-primary/10 text-primary` or `bg-brand-green/15`)

Rules from the shadcn skill: icons inside `Button` use `data-icon="inline-start|inline-end"`; **no sizing classes** on icons inside components. Empty/error use `EmptyMedia variant="icon"`.

### Motion tokens (both `index.css`)

```css
--duration-press: 60ms;
--duration-fast: 150ms;
--duration-normal: 200ms;
--duration-enter: 220ms;
--ease-standard: cubic-bezier(0.4, 0, 0.2, 1);
--ease-enter: cubic-bezier(0.16, 1, 0.3, 1);
```

Utilities (duplicate in both apps):

- `.lift-card` — interactive cards: hover `translateY(-2px)` + `shadow-elevated` + `border-primary/20`; 200ms.
- Buttons already `active:scale-[0.98]`; add hover lift `-1px` and **asymmetric press** (60ms down). Primary: soft blue glow `color-mix` shadow, not neon.
- Page content: short fade/slide 180ms on route (`@keyframes enter-up`).
- Progress bars and quiz option select: 150–200ms width/border.
- Leaderboard podium: stagger `animation-delay` 0 / 60 / 120ms; height grow on pedestals.
- Attendance success: check icon scale-in 200ms once.
- Live badge: gentle opacity pulse (not flash).
- Quiz timer < 2 min: pulse + warning/destructive tokens (color **and** motion).

`@media (prefers-reduced-motion: reduce)`: disable drift, pulse, stagger, scale; keep color/opacity instant.

### Loading (Spinner + Skeleton, never a blank page)

| Situation | Component |
|---|---|
| First page data | `Skeleton` matching final layout (hero block, 2 cards, rows) |
| Button mutation (login, submit, scan, save, grant) | `Button disabled` + `<Spinner data-icon="inline-start" />` + label (“Signing in…”) |
| Inline refresh (QR present count, reconnecting) | small `Spinner` + muted text |
| Empty | `Empty` + icon + one CTA |
| Error | `Alert` with icon + what / what to do / data safety |

No full-page spinner for ordinary queries (DS §56). `BrandLoading` stays only for auth-boot / lazy route `Suspense`.

---

## Constraints (non-negotiable)

- **shadcn only** for primitives. Add via `npx shadcn@latest add …` in **each** app.
- `className` for **layout**. Colors via tokens/variants. No `space-y-*`. No raw `bg-blue-500` / `text-amber-400`.
- Student app: presentation only. No client scoring or geofence math.
- Keep light/dark toggle. Dark-tech heroes are **local surfaces**.
- Motion is CSS-only. No Framer Motion / canvas particles / confetti / neon / heavy glassmorphism.
- Gradients stay **blue + green + navy**. No extra hues except semantic warning/danger.
- No notification bell, photo avatars, fake +% trends, forgot-password, new gamification mechanics.
- Tiny API tweak only if needed: structured `distanceMeters` / `radiusMeters` on `OUTSIDE_GEOFENCE`.

---

## Phase 0 — Tokens (both `index.css`)

Align [`student/src/index.css`](student/src/index.css) and [`admin/src/index.css`](admin/src/index.css) to DS §63. Keep semantic shadcn names so `bg-primary` restyles automatically.

- `--primary` `#047AC0` → `#047BC1`
- `--brand-green` `#65B753` → `#64B753`
- `--background` `#F5F8FA`; `--border` `#DCE5EA`; `--foreground` `#0B1220`
- Radii **12 / 16 / 20px**
- Add `--tech-navy`, `--deep-blue`, `--deep-green`, `--success`, `--info`, shadow tokens (DS §8), medal tokens, **gradient + motion tokens** above
- Inter as `--font-sans`; Plus Jakarta as `--font-display` for hero/rank numerals
- `theme-color` `#047BC1`
- Card shadow: replace hardcoded rgba in both `card.tsx` with `var(--shadow-card)`
- Button `size="lg"` → **h-12 (48px)** for student primary CTAs

---

## Phase 1 — Missing shadcn primitives

Install independently (only what each app needs):

**Both:** `spinner`, `progress`, `empty`, `avatar`, `radio-group`, `field`, `toggle-group`; start using existing `separator` / `skeleton`.

**Student also:** `checkbox`, `drawer` if AlertDialog is cramped on confirm.

**Admin also:** `sidebar`, `breadcrumb`, `switch`, `scroll-area`; keep [`AdminPagination`](admin/src/components/admin-pagination.tsx) (do not add a second pagination system).

Then **duplicate** product wrappers:

Student: `ProgramHero`, `StatusCard`, `AttendanceCard`, `QuizCard`, `GroupCard`, `RankStat`, `QuizTimer`, `QuizProgress`, `QuizOption`, `LeaderboardPodium`, `LeaderboardRow`, `PageState`.

Admin: `KpiCard`, `OccupancyList`, `ResponsiveRecordList`, `PageHeader`, `SectionCard`.

Forms: `FieldGroup` + `Field`. Overlays: required Title. Loading: Skeleton + Spinner. Empty: Empty. Callouts: Alert.

---

## Phase 2 — Student layouts

Shell ([`student-shell.tsx`](student/src/components/student-shell.tsx)): 4-tab IA, `max-w-7xl`, sticky header, bottom nav `<md`. Active tab: primary + green underline/dot; icon + label.

**Auth / onboarding** — `login-03` column with mesh background. Hero `BrandMark`. Display type “Welcome back”. `Field` + Lucide in `InputGroup` where it fits (mail, lock). `size="lg"` CTA with Spinner on submit. Chairman: greeting, poster, tap-to-play (no autoplay+sound). Group select: “Choose Your Squad”, capacity `Progress`, selected gradient ring + check, `ConfirmDialog`.

**Home**

```text
Greeting (who)
Gradient ProgramHero: day + #individual + #group
md:grid-cols-2  AttendanceCard | QuizCard   (icon + lift-card)
md:grid-cols-2  GroupCard      | Rank CTA
```

Green CTA when live/pending; blue otherwise. Skeleton → Alert → Empty.

**Attendance** — designed states, not toasts: location required, outside geofence (distance vs radius), already marked, success scale-in check, scanner frame with corner marks. Spinner on “Enable location” / scan.

**Quiz** — pre-start rules, then POST start. Sticky large timer + `Progress` (animated width). Options = RadioGroup/Checkbox cards, 48px+, select micro-transition. Completion score ring + copy about leaderboard visibility.

**Leaderboard** — token medals, raised 1st pedestal, stagger, `ToggleGroup` Today/Overall, sticky You bar.

**Profile** — identity + ranks + history + account + logout. Empty history via `Empty`.

---

## Phase 3 — Admin chrome + operational pages

**Login:** mobile centered; `lg:grid-cols-2` navy **gradient** brand panel (logo + product line + Engage · Compete · Learn) + form with Spinner CTA.

**Layout:** `SidebarProvider` / `Sidebar` / `SidebarInset` / `SidebarTrigger`. Groups: MAIN / MANAGEMENT / SYSTEM (DS §33). Active: primary pill + green leading bar. Header: Breadcrumb + theme. Nav icons already Lucide.

**Dashboard:** 4–6 `KpiCard`s with icon chips and hover lift. Second row: occupancy `Progress` + today’s quiz. Skeleton + error Alert.

**Lists:** `PageHeader` + filters + `ResponsiveRecordList`. Groups on `md+` = occupancy **grid** with progress and lift-card, not a 5-col table.

**Student detail:** new `/admin/students/:id` using existing `GET /api/students/:id`. Header + Tabs. No new Prisma.

**QR present mode:** hide chrome, tech-navy gradient stage, huge QR, live count (Spinner while polling).

**Quiz builder:** stepped Dialog/Tabs; `Switch` for rules; RadioGroup/Checkbox for answers; drop-zone Card for import.

**Settings:** sectioned Cards + Field + Switch.

**Reports / leaderboards:** `KpiCard`, token medals, responsive tables, loading/error/empty. No fake trends.

---

## Phase 4 — Quality bar

Every touched page: Skeleton, Spinner on mutations, Alert on error, Empty on zero. Reduced-motion respected. Contrast intact on gradient heroes (navy + white text).

Verify: `npx tsc --noEmit` in `student/` and `admin/` (and `api/` if attendance payload changes). No leftover listeners on 3000 / 5173 / 5174. Check 375 / 768 / 1280.

---

## Out of scope

Pixel-perfect mock copy, shared UI package, notification system, photo avatars, Framer Motion / canvas particles, Recharts (keep SVG), forgot-password, quiz scoring/auth changes, editing old Prisma migrations, collapsed-icon sidebar as a must (optional later via Sidebar `collapsible="icon"`).
