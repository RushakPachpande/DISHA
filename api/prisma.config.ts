// Prisma 7: presence of this file disables automatic `.env` load.
// Always load our env files first (see src/config/load-env.ts).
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
