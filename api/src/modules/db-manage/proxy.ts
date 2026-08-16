import crypto from 'crypto';
import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import type { Socket } from 'net';
import rateLimit from 'express-rate-limit';
import { createProxyMiddleware, responseInterceptor } from 'http-proxy-middleware';
import { env } from '../../config/env.js';

const DB_MANAGE_PATH = '/pg-dbmanage';
const MIN_PASSWORD_LENGTH = 12;

function stripEnvQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function timingSafeEqualString(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) {
    crypto.timingSafeEqual(aBuf, aBuf);
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function parseBasicAuthHeader(header: string | undefined): { user: string; pass: string } | null {
  if (!header?.startsWith('Basic ')) return null;
  try {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const sep = decoded.indexOf(':');
    return {
      user: sep >= 0 ? decoded.slice(0, sep) : '',
      pass: sep >= 0 ? decoded.slice(sep + 1) : '',
    };
  } catch {
    return null;
  }
}

function expectedBasicCredentials() {
  return {
    user: stripEnvQuotes(env.DB_MANAGE_BASIC_USER),
    pass: stripEnvQuotes(env.DB_MANAGE_BASIC_PASSWORD ?? ''),
  };
}

function credentialsMatch(user: string, pass: string): boolean {
  const expected = expectedBasicCredentials();
  return timingSafeEqualString(user, expected.user) && timingSafeEqualString(pass, expected.pass);
}

function requireDbManageBasicAuth(req: Request, res: Response, next: NextFunction) {
  const parsed = parseBasicAuthHeader(req.headers.authorization);
  if (!parsed || !credentialsMatch(parsed.user, parsed.pass)) {
    res.setHeader('WWW-Authenticate', 'Basic realm="PGDM DB Manage"');
    res.status(401).type('text/plain').send(parsed ? 'Invalid credentials' : 'Authentication required');
    return;
  }
  next();
}

/** Relative assets break without a trailing slash on the mount path. */
function redirectDbManageTrailingSlash(req: Request, res: Response, next: NextFunction) {
  const pathOnly = req.originalUrl.split('?')[0] ?? '';
  if (pathOnly === DB_MANAGE_PATH) {
    const query = req.originalUrl.includes('?')
      ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
      : '';
    res.redirect(302, `${DB_MANAGE_PATH}/${query}`);
    return;
  }
  next();
}

function rewriteDbGateHtml(body: string): string {
  let html = body.replace(
    /window\.dbgate_page\s*=\s*(['"])\s*\1/,
    `window.dbgate_page = '${DB_MANAGE_PATH}'`,
  );
  if (!/<base\s/i.test(html)) {
    html = html.replace(/<head([^>]*)>/i, `<head$1><base href="${DB_MANAGE_PATH}/">`);
  }
  return html;
}

type UpgradeHandler = (req: Request, socket: Socket, head: Buffer) => void;

export type DbManageProxyHandler = RequestHandler & { upgrade?: UpgradeHandler };

let mountedUpgrade: UpgradeHandler | undefined;

export function getDbManageUpgradeHandler(): UpgradeHandler | undefined {
  return mountedUpgrade;
}

/**
 * Mounts /pg-dbmanage → DbGate behind HTTP Basic Auth.
 * Express strips the mount path; HTML gets <base> + dbgate_page so assets resolve under /pg-dbmanage/.
 */
export function mountDbManageProxy(app: Express): void {
  mountedUpgrade = undefined;

  if (!env.DB_MANAGE_ENABLED) {
    return;
  }

  const password = expectedBasicCredentials().pass;
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    console.warn(
      `[db-manage] DB_MANAGE_ENABLED=true but DB_MANAGE_BASIC_PASSWORD is missing or shorter than ${MIN_PASSWORD_LENGTH} chars — /pg-dbmanage not mounted`,
    );
    return;
  }

  if (!env.DB_MANAGE_UPSTREAM) {
    console.warn(
      '[db-manage] DB_MANAGE_ENABLED=true but DB_MANAGE_UPSTREAM is unset — /pg-dbmanage not mounted',
    );
    return;
  }

  const limiter = rateLimit({
    windowMs: 60_000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const proxy = createProxyMiddleware({
    target: env.DB_MANAGE_UPSTREAM,
    changeOrigin: true,
    ws: true,
    // Always strip: Express mount removes /pg-dbmanage; DbGate serves at /.
    selfHandleResponse: true,
    on: {
      proxyReq(proxyReq) {
        proxyReq.removeHeader('authorization');
        // Avoid gzip so HTML rewrite can read plain text.
        proxyReq.setHeader('accept-encoding', 'identity');
      },
      proxyRes: responseInterceptor(async (responseBuffer, proxyRes, _req, res) => {
        // Never let DbGate's WWW-Authenticate bubble up — browser would re-prompt Basic Auth.
        delete proxyRes.headers['www-authenticate'];
        res.removeHeader('www-authenticate');

        const contentType = String(proxyRes.headers['content-type'] ?? '');
        if (!contentType.includes('text/html')) {
          return responseBuffer;
        }
        return Buffer.from(rewriteDbGateHtml(responseBuffer.toString('utf8')), 'utf8');
      }),
      error(err, _req, res) {
        console.error('[db-manage] proxy error:', err.message);
        if (res && 'writeHead' in res && typeof res.writeHead === 'function' && !res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'text/plain' });
          res.end('Database UI upstream unavailable');
        }
      },
    },
  }) as DbManageProxyHandler;

  app.use(
    DB_MANAGE_PATH,
    limiter,
    requireDbManageBasicAuth,
    redirectDbManageTrailingSlash,
    proxy,
  );

  if (proxy.upgrade) {
    const upstreamUpgrade = proxy.upgrade.bind(proxy);
    mountedUpgrade = (req, socket, head) => {
      const url = req.url ?? '';
      if (!url.startsWith(DB_MANAGE_PATH)) {
        socket.destroy();
        return;
      }
      const parsed = parseBasicAuthHeader(req.headers.authorization);
      if (!parsed || !credentialsMatch(parsed.user, parsed.pass)) {
        socket.write(
          'HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm="PGDM DB Manage"\r\nConnection: close\r\n\r\n',
        );
        socket.destroy();
        return;
      }
      delete req.headers.authorization;
      upstreamUpgrade(req, socket, head);
    };
  }

  console.log(`[db-manage] ${DB_MANAGE_PATH} → ${env.DB_MANAGE_UPSTREAM} (path stripped → DbGate /)`);
}
