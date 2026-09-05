# Archived destructive database tools

Scripts here are **not** exposed via `npm run`. They exist only for rare, intentional local resets.

## Wipe + demo seed

[`wipe-seed.ts`](wipe-seed.ts) deletes all application rows, then creates a fresh multi-college catalog, super admin, practice quiz, and ghost student.

**Do not run** against production or any database that holds real induction data.

```powershell
cd api
npx tsx prisma/archive/wipe-seed.ts
```

Interactive by default (asks for confirmation + admin credentials). For non-interactive local empty DBs only:

```powershell
$env:SEED_NONINTERACTIVE="1"
$env:SEED_ADMIN_NAME="DISHA Admin"
$env:SEED_ADMIN_EMAIL="admin@disha.local"
$env:SEED_ADMIN_PASSWORD="Admin@1234"
npx tsx prisma/archive/wipe-seed.ts
```

## Schema reset (also not in npm)

Prisma’s own reset drops the schema and re-applies migrations. Prefer never using it on DISHA data:

```powershell
cd api
npx prisma migrate reset --force
# then optionally: npx tsx prisma/archive/wipe-seed.ts
```

Safe additive seeds remain as normal npm scripts (`prisma:seed:catalog`, `prisma:seed:production`, etc.).
