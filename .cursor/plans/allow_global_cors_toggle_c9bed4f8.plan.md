---
name: ALLOW_GLOBAL_CORS toggle
overview: Add a local-dev-only `ALLOW_GLOBAL_CORS` env flag so the API accepts any Origin (Cloudflare tunnel URLs for admin/student). Keep production hard-blocked. No API tunnel needed — Vite already proxies `/api` to your local API and DB.
todos:
  - id: env-flag
    content: Add ALLOW_GLOBAL_CORS to env.ts + .env.dev.example
    status: completed
  - id: cors-logic
    content: Honor flag in cors-origin (prod hard-block) + startup log
    status: completed
  - id: tests
    content: Extend cors-origin.test.ts for allow-any vs allowlist
    status: completed
isProject: false
---

# Add ALLOW_GLOBAL_CORS for tunnel testing

## Why this fits your workflow

Admin/student already use an empty `VITE_API_URL` in dev and Vite proxies `/api` + `/media` to `http://127.0.0.1:3001` ([`student/vite.config.ts`](student/vite.config.ts), [`admin/vite.config.ts`](admin/vite.config.ts)).

```mermaid
sequenceDiagram
  participant Tester
  participant CF as CloudflareTunnel
  participant Vite as ViteDev_5173_5174
  participant API as LocalAPI_3001
  participant DB as DevPostgres

  Tester->>CF: Open student/admin tunnel URL
  CF->>Vite: Forward request
  Tester->>CF: fetch /api/... (same origin)
  CF->>Vite: /api/...
  Vite->>API: Proxy to 127.0.0.1:3001 (Origin = tunnel URL)
  API->>DB: Read/write your dev DB
  API-->>Tester: Response via Vite + tunnel
```

You do **not** need to tunnel the API. Testers hit your Vite tunnels; Vite on your machine reaches local API + DB. CORS fails today because the API still validates the tunnel `Origin` header on proxied requests ([`corsOriginCallback`](api/src/lib/cors-origin.ts)).

## Approach

Add `ALLOW_GLOBAL_CORS` (boolean, default `false`).

- When `true` **and** `NODE_ENV !== 'production'`: `corsOriginCallback` allows any Origin (reflect request origin; works with existing `credentials: true` in [`api/src/app.ts`](api/src/app.ts)).
- When `false` or production: keep current allowlist (`CORS_ORIGIN` + app URLs + private-network rules).
- Production hard-block: even if someone sets the flag on the VPS, it is ignored (same spirit as `DEV_PRUNE_PASSWORD`).

## Code changes

1. **[`api/src/config/env.ts`](api/src/config/env.ts)** — add `ALLOW_GLOBAL_CORS: z.coerce.boolean().default(false)`.

2. **[`api/src/lib/cors-origin.ts`](api/src/lib/cors-origin.ts)** — in `corsOriginCallback` / `isAllowedOrigin`, short-circuit allow-all when the flag is effective:
   - Effective = `env.ALLOW_GLOBAL_CORS && process.env.NODE_ENV !== 'production'`.

3. **[`api/src/index.ts`](api/src/index.ts)** — startup log when effective, e.g. `ALLOW_GLOBAL_CORS: enabled (any Origin)`.

4. **[`api/.env.dev.example`](api/.env.dev.example)** — document under Dev-only:
   ```
   # Cloudflare tunnels for admin/student Vite: allow any Origin on the API.
   # Keep false unless tunneling. Ignored when NODE_ENV=production.
   ALLOW_GLOBAL_CORS=false
   ```
   Do **not** add to [`.env.prod.example`](api/.env.prod.example).

5. **[`api/src/tests/cors-origin.test.ts`](api/src/tests/cors-origin.test.ts)** — cover allow-any when the gate is on; reject unknown origins when off (existing tests stay valid).

6. **Deploy** — no VPS steps; skip `deploy/CHANGES.md` (local-only, production-ignored).

## How you use it

1. In `api/.env.dev`: `ALLOW_GLOBAL_CORS=true`, restart API.
2. Leave student/admin `VITE_API_URL` empty (proxy mode).
3. Tunnel **only** Vite ports (e.g. `cloudflared tunnel --url http://localhost:5173` and `5174`).
4. Share those two URLs with testers — they use your local API/DB.

## Out of scope (known caveats)

- Vite HMR (`hmr.clientPort: 5173` in student/admin) may not work through Cloudflare; page load + API via proxy is what testers need.
- Turn the flag off when not tunneling.
