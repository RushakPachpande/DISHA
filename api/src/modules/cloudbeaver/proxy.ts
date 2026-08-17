import type { IncomingMessage } from 'http';
import type { Express, Request, RequestHandler } from 'express';
import type { Socket } from 'net';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { env } from '../../config/env.js';

const CLOUDBEAVER_PATH = '/cloudbeaver';

function requestPath(req: IncomingMessage): string {
  const expressReq = req as Request;
  const raw = expressReq.originalUrl ?? req.url ?? '';
  return raw.split('?')[0] ?? '';
}

function isCloudBeaverPath(req: IncomingMessage): boolean {
  const pathOnly = requestPath(req);
  return pathOnly === CLOUDBEAVER_PATH || pathOnly.startsWith(`${CLOUDBEAVER_PATH}/`);
}

type UpgradeHandler = (req: IncomingMessage, socket: Socket, head: Buffer) => void;

export type CloudBeaverProxyHandler = RequestHandler & { upgrade?: UpgradeHandler };

let mountedUpgrade: UpgradeHandler | undefined;

export function getCloudBeaverUpgradeHandler(): UpgradeHandler | undefined {
  return mountedUpgrade;
}

/**
 * Proxies /cloudbeaver/* to CloudBeaver. Login is CloudBeaver's own admin screen.
 * Do not mount at /cloudbeaver — Express would strip the prefix, but CloudBeaver
 * serves at CLOUDBEAVER_ROOT_URI=/cloudbeaver/.
 */
export function mountCloudBeaverProxy(app: Express): void {
  mountedUpgrade = undefined;

  const proxy = createProxyMiddleware({
    target: env.CLOUDBEAVER_UPSTREAM,
    changeOrigin: true,
    ws: true,
    xfwd: true,
    pathFilter: (pathname) =>
      pathname === CLOUDBEAVER_PATH || pathname.startsWith(`${CLOUDBEAVER_PATH}/`),
    on: {
      error(err, _req, res) {
        console.error('[cloudbeaver] proxy error:', err.message);
        if (res && 'writeHead' in res && typeof res.writeHead === 'function' && !res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'text/plain' });
          res.end('Database UI upstream unavailable');
        }
      },
    },
  }) as CloudBeaverProxyHandler;

  app.use((req, res, next) => {
    if (requestPath(req) !== CLOUDBEAVER_PATH) {
      next();
      return;
    }
    const query = req.originalUrl.includes('?')
      ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
      : '';
    res.redirect(302, `${CLOUDBEAVER_PATH}/${query}`);
  });
  app.use(proxy);

  if (proxy.upgrade) {
    const upstreamUpgrade = proxy.upgrade.bind(proxy);
    mountedUpgrade = (req, socket, head) => {
      if (!isCloudBeaverPath(req)) {
        socket.destroy();
        return;
      }
      upstreamUpgrade(req, socket, head);
    };
  }

  console.log(`[cloudbeaver] ${CLOUDBEAVER_PATH} → ${env.CLOUDBEAVER_UPSTREAM}`);
}
