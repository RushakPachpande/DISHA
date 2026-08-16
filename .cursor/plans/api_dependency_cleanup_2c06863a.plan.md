---
name: API dependency cleanup
overview: Upgrade multer in `api/` to the patched 2.2.x line to clear the real security risk, leave exceljs transitive deprecation noise alone (no unsafe glob/rimraf overrides), then validate with install/audit/build and add lightweight CI/Dependabot for ongoing checks.
todos:
  - id: upgrade-multer
    content: Bump api multer to ^2.2.0 via npm install; adjust @types/multer if needed; keep exceljs uuid override only
    status: completed
  - id: validate-api
    content: Run npm audit, npm ls multer, and npm run build in api/; confirm multer warning gone
    status: completed
  - id: ci-dependabot
    content: Add Dependabot for api/student/admin and a api-deps workflow with npm ci + audit --audit-level=high
    status: completed
isProject: false
---

# API dependency cleanup (revised)

## Findings vs your plan

All six `npm ci` deprecation warnings come from **[`api/`](api/package.json) only**. Student/admin lockfiles do not contain these packages.

| Warning | Source | Safe fix? |
|---------|--------|-----------|
| `multer@1.4.5-lts.2` | **Direct** dep in `api` | Yes — upgrade to **≥2.2.0** (latest stable is **2.2.0**) |
| `glob@7` / `inflight` | `exceljs` → `archiver` → `archiver-utils` | No safe major override |
| `rimraf@2` / `fstream` | `exceljs` → `unzipper` → `fstream` | No safe major override |
| `lodash.isequal` | `exceljs` → `@fast-csv/format` | Not used in app code; cannot replace via override |

**Reject from the original plan:**

- Global overrides forcing `rimraf@^6` and `glob@^13` — those majors break the sync APIs `archiver-utils` / `fstream` expect and can break Excel import/export.
- “Replace `lodash.isequal` / `inflight` in code” — they are not imported by this app; only transitive.
- Deleting `package-lock.json` + `npm cache clean --force` — unnecessary risk; prefer a targeted `npm install` that updates the lockfile.

**Keep / improve:**

- Treat **multer 2.x** as the primary security fix (CVEs on all 1.x; use **≥2.2.0** for nested-field DoS + aborted-upload cleanup).
- Keep the existing scoped override (`exceljs.uuid`) unchanged.
- Add CI audit + Dependabot instead of a vague “monthly check.”

```mermaid
flowchart TD
  api[induction-api]
  multer[multer 1.x direct]
  exceljs[exceljs 4.4.0]
  archiver[archiver]
  unzipper[unzipper]
  fastcsv[fast-csv]
  api --> multer
  api --> exceljs
  exceljs --> archiver
  exceljs --> unzipper
  exceljs --> fastcsv
  archiver --> glob7["glob@7 + inflight"]
  unzipper --> fstream["fstream + rimraf@2"]
  fastcsv --> lodashEq[lodash.isequal]
```

## Implementation

### 1. Upgrade multer in `api/` (real fix)

In [`api/package.json`](api/package.json):

- Change `"multer": "^1.4.5-lts.2"` → `"multer": "^2.2.0"`
- Run from `api/`: `npm install multer@^2.2.0` (updates lockfile; do **not** delete lockfile)
- After install: check whether multer 2 ships types; keep or drop `@types/multer` accordingly (remove only if types conflict or become redundant)
- Re-run `npm audit` in `api/`; expect multer advisories cleared

**Code touch:** likely none. Current usage in [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts), [`chairman/routes.ts`](api/src/modules/chairman/routes.ts), [`activities/routes.ts`](api/src/modules/activities/routes.ts), and [`api/src/lib/errors.ts`](api/src/lib/errors.ts) is standard (`diskStorage` / `memoryStorage`, `.single()`, `fileFilter` with `cb(new Error(...))`, `instanceof multer.MulterError`). Node `>=24` already satisfies multer 2.

If TypeScript or runtime complains after the bump, fix only those call sites (e.g. `fileFilter` typing) — no API redesign.

### 2. Leave exceljs transitive deprecations alone

Do **not** add:

```json
"overrides": { "rimraf": "^6", "glob": "^13", "multer": "^2" }
```

Accept remaining install warnings from `exceljs` until upstream upgrades. Document one line in a short comment or in [`VPS_API_DEPLOYMENT.md`](VPS_API_DEPLOYMENT.md) only if you already touch that doc for deploy notes; otherwise skip new docs unless useful for ops.

### 3. Validate (no full lockfile wipe)

From `api/`:

1. `npm install` (after package.json edit) / confirm lockfile updated
2. `npm ls multer` → 2.2.x
3. `npm audit` — note remaining findings (if any are exceljs-only, leave unless high/critical with a safe bump)
4. `npm run build` (`tsc`) — ensure upload modules still type-check
5. Confirm deprecation list after reinstall: `multer` warning gone; exceljs-related noise may remain

No automated test suite exists for uploads; smoke-check paths after deploy/dev: quiz image upload, quiz/activity/chairman Excel imports, chairman video upload, oversize/reject MIME.

### 4. Maintenance (concrete, small)

- Add [`.github/dependabot.yml`](.github/dependabot.yml) for `api/`, `student/`, `admin/` npm ecosystems (weekly).
- Add a lightweight [`.github/workflows/api-deps.yml`](.github/workflows/api-deps.yml): on PR/push touching `api/package*.json`, run `npm ci` + `npm audit --audit-level=high` in `api/` (Node 24). Do not fail the SWA deploy workflows for unrelated audit noise.

## Out of scope

- Replacing `exceljs` with another XLSX library
- Upgrading Express to 5 / unrelated major bumps
- Student/admin dependency changes (unaffected)
- Force-clearing npm cache or deleting lockfiles
