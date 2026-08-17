---
name: Prisma v7 upgrade
overview: Upgrade the Induction API from Prisma 6.5 to Prisma 7.9 so `prisma.config.ts` owns the database URL (clearing the red squiggle), then adopt the required v7 client generator, `pg` driver adapter, and regenerated import paths — without touching existing migrations.
todos:
  - id: bump-deps
    content: Install prisma@7, @prisma/client@7, @prisma/adapter-pg, pg, @types/pg
    status: completed
  - id: schema-config
    content: Update schema.prisma generator/datasource + prisma.config.ts datasource.url (keep load-env)
    status: completed
  - id: client-wiring
    content: Rewire PrismaClient with PrismaPg pool; shared factory for seed/scripts
    status: completed
  - id: update-imports
    content: Replace all @prisma/client imports with generated client paths
    status: completed
  - id: scripts-gitignore
    content: Ignore src/generated; update migrate/reset scripts for v7 generate/seed behavior
    status: completed
  - id: verify
    content: prisma generate + tsc/build; confirm prisma.config.ts squiggle gone
    status: completed
isProject: false
---

# Prisma v7 upgrade (fix `prisma.config.ts` squiggle)

## Why the squiggle exists

[`api/prisma.config.ts`](api/prisma.config.ts) was added as a **Prisma 6.19+** prep file that loads env via [`api/src/config/load-env.ts`](api/src/config/load-env.ts) but **intentionally leaves** `url = env("DATABASE_URL")` in [`api/prisma/schema.prisma`](api/prisma/schema.prisma). Prisma 7 **requires** `datasource.url` in `prisma.config.ts` and deprecates/removes it from the schema. The language server / types flag that mismatch.

Packages today: `prisma` / `@prisma/client` at `^6.5.0`. Target: **7.9.1** (current latest).

No MongoDB; no `$use` middleware; no Metrics — low friction on removed features. App is already ESM (`"type": "module"`, Node `>=24`).

```mermaid
flowchart LR
  loadEnv[load-env.ts] --> prismaConfig[prisma.config.ts]
  prismaConfig -->|CLI migrate generate| Postgres[(Postgres)]
  envTs[env.ts] --> prismaSingleton[lib/prisma.ts]
  adapter[PrismaPg plus pg Pool] --> prismaSingleton
  prismaSingleton --> routes[API routes]
```

## Scope (concrete choices)

| Decision | Choice |
|---|---|
| Packages | `prisma@7` + `@prisma/client@7` + `@prisma/adapter-pg` + `pg` + `@types/pg` |
| Generator | `provider = "prisma-client"` with `output = "../src/generated/prisma"` |
| Client imports | Switch `@prisma/client` → `../generated/prisma/client.js` (paths adjusted per file) |
| Runtime URL | `pg.Pool` + `PrismaPg` adapter; `connectionTimeoutMillis: 5000` (v6-like) |
| Env for CLI | Keep custom `load-env` (`.env.dev` / `.env.prod` preference) — do **not** switch to bare `import "dotenv/config"` |
| Migrations | **No** new SQL migration; **never** edit existing migration files (config-only schema change) |
| Docs | Brief README / deploy note that `migrate` no longer auto-seeds or auto-generates |

## Implementation steps

### 1. Bump dependencies (`api/`)

```bash
npm install @prisma/client@7 @prisma/adapter-pg pg
npm install -D prisma@7 @types/pg
```

### 2. Schema ([`api/prisma/schema.prisma`](api/prisma/schema.prisma))

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
  // url removed — lives in prisma.config.ts
}
```

### 3. Fix config ([`api/prisma.config.ts`](api/prisma.config.ts)) — this clears the squiggle

```ts
import './src/config/load-env.js'
import { defineConfig, env } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'npx tsx prisma/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
})
```

Remove the “Stay on Prisma 6” comments.

### 4. Client singleton ([`api/src/lib/prisma.ts`](api/src/lib/prisma.ts))

Replace bare `new PrismaClient()` with:

- Import `PrismaClient` from generated path
- Create `pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 })`
- `new PrismaClient({ adapter: new PrismaPg(pool) })`

Ensure process env is loaded before construction (app already imports [`env.ts`](api/src/config/env.ts) which side-effects `load-env`; singleton is fine as long as it is not imported before that — keep current import order, or read `DATABASE_URL` from the validated `env` object).

### 5. Update all `@prisma/client` imports (9 call sites)

- [`api/src/lib/prisma.ts`](api/src/lib/prisma.ts)
- [`api/src/lib/prisma-errors.ts`](api/src/lib/prisma-errors.ts)
- [`api/src/lib/dev-prune.ts`](api/src/lib/dev-prune.ts)
- [`api/src/lib/activity-scores.ts`](api/src/lib/activity-scores.ts)
- [`api/src/lib/onboarding.ts`](api/src/lib/onboarding.ts)
- [`api/src/modules/activities/routes.ts`](api/src/modules/activities/routes.ts)
- [`api/src/modules/chairman/routes.ts`](api/src/modules/chairman/routes.ts)
- [`api/prisma/seed.ts`](api/prisma/seed.ts) — also use adapter + `load-env`
- [`api/scripts/reconcile-leaderboard.ts`](api/scripts/reconcile-leaderboard.ts) — same

Prefer a small shared `createPrismaClient()` in `lib/prisma.ts` (or adjacent helper) so seed/scripts do not duplicate Pool/adapter wiring.

### 6. Gitignore + npm scripts

- Add `src/generated/` to [`api/.gitignore`](api/.gitignore) (regenerated via `postinstall` / `prisma generate`)
- Adjust scripts for v7 CLI behavior:
  - `prisma:migrate`: `prisma migrate dev && prisma generate`
  - `db:reset`: `prisma migrate reset --force && prisma db seed` (auto-seed removed in v7)
  - Keep `postinstall`: `prisma generate`

### 7. Verify (no long-lived `dev` servers)

From `api/`:

1. `npx prisma generate`
2. `npx prisma validate` (or a dry `migrate status` against local DB if up)
3. `npx tsc --noEmit` / `npm run build`
4. Confirm IDE diagnostics on `prisma.config.ts` are gone

## Out of scope

- Editing any file under `api/prisma/migrations/**`
- Changing business routes beyond import/client wiring
- Touching real `.env*` files (only `.env.example` if a comment is needed)
- Freeing ports 3001/5173/5174 unless this chat starts those processes
