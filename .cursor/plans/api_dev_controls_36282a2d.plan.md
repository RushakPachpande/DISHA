---
name: API dev controls
overview: Add reliable API dev-terminal controls (`rs`, `q`, and Ctrl+C) while preserving all HTTP, Socket.IO, database, and production behavior. The implementation will combine graceful resource shutdown with a dev-only nodemon controller.
todos:
  - id: add-dev-controller
    content: Add the nodemon-based q/rs/Ctrl+C development controller and wire npm run dev
    status: completed
  - id: add-graceful-shutdown
    content: Add idempotent HTTP, Socket.IO, Redis, and Prisma shutdown handling
    status: completed
  - id: verify-controls
    content: Typecheck and smoke-test restart/quit behavior without disturbing existing servers
    status: completed
  - id: document-deploy
    content: Append the API restart entry to deploy/CHANGES.md
    status: completed
isProject: false
---

# API Dev Server Controls

## Implementation
- Add a dev-only supervisor at [`api/scripts/dev-control.mjs`](api/scripts/dev-control.mjs) using nodemon’s supported programmatic API with nodemon stdin disabled.
  - Print a short command hint on startup.
  - `rs` + Enter emits nodemon’s `restart` event.
  - `q`/`quit` + Enter emits nodemon’s `quit` event.
  - Ctrl+C requests the same clean quit path.
  - Preserve the existing watch paths, extensions, ignore paths, delay, `tsx` command, and development environment from [`api/nodemon.json`](api/nodemon.json).
- Point `npm run dev` in [`api/package.json`](api/package.json) to the controller. Keep the existing `predev` port guard and existing nodemon dependency; add no package.

## Graceful process lifecycle
- In [`api/src/socket/index.ts`](api/src/socket/index.ts), retain references to Socket.IO Redis pub/sub clients and expose one idempotent close function that disconnects Socket.IO clients and quits both adapter connections.
- In [`api/src/lib/redis.ts`](api/src/lib/redis.ts), expose an idempotent close function for the application Redis client and reset its lifecycle state.
- In [`api/src/index.ts`](api/src/index.ts), register one guarded shutdown routine for `SIGINT` and `SIGTERM` that:
  1. stops accepting HTTP connections,
  2. closes Socket.IO and its Redis adapter,
  3. closes application Redis and Prisma,
  4. exits successfully after cleanup, with a short forced-exit timeout if a connection hangs.
- Keep shutdown hooks valid in production, but keep interactive `q`/`rs` handling strictly in the development supervisor. No route, payload, socket-event, scoring, auth, or persistence behavior changes.

## Verification and deployment
- Verify `npm run dev` only if port 3001 is free: confirm startup, `rs` restart, `q` exit, Ctrl+C exit, and that no controller-owned process remains on port 3001. Never stop a pre-existing user-owned listener.
- Run the API typecheck and relevant quality checks after implementation.
- Append the required API restart instructions to [`deploy/CHANGES.md`](deploy/CHANGES.md); no environment or migration steps are needed.