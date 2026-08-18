/**
 * pm2 process file for PGDM Induction API (production).
 *
 * On the VM (from /var/www/html/PGDM):
 *   cd api && npm ci && npx prisma migrate deploy && npm run build
 *   pm2 start ../deploy/ecosystem.config.cjs
 *   pm2 save
 *
 * Runs beside levelup-api. Listen on PORT=3001 (set in api/.env).
 * Single instance only — the in-process attempt sweeper is not multi-instance safe.
 * Ensure api/.env exists (dotenv loads it at runtime) with NODE_ENV=production,
 * HOST=127.0.0.1, PORT=3001, CORS_ORIGIN for the Azure SWA fronts, etc.
 */
module.exports = {
  apps: [
    {
      name: 'induction-api',
      cwd: '/var/www/html/PGDM2026/api',
      script: 'dist/index.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 20,
      min_uptime: '5s',
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
