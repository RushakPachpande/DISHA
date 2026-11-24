/**
 * pm2 process file for DISHA Induction API (production).
 *
 * Same-VPS layout (sibling of BrainPulses under /root/apps/):
 *   export REPO=/root/apps/Disha
 *   cd "$REPO/api" && npm ci && npx prisma migrate deploy && npm run build
 *   pm2 start ../deploy/ecosystem.config.cjs
 *   pm2 save
 *
 * Listens on PORT=3001 (api/.env.prod). BrainPulses uses 3002 — do not collide.
 * Single instance only — the in-process attempt sweeper is not multi-instance safe.
 * NODE_ENV=production so load-env prefers api/.env.prod.
 *
 * Guide: deploy/SAME_VPS_DEPLOY.md
 */
module.exports = {
  apps: [
    {
      name: 'induction-api',
      cwd: '/root/apps/Disha/api',
      script: 'dist/index.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 20,
      min_uptime: '5s',
      env: {
        NODE_ENV: 'production',
      },
      env_production: {
        NODE_ENV: 'production',
      },
    },
  ],
};
