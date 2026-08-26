#!/usr/bin/env node
import { chromium } from 'playwright';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { APPS } from './routes.mjs';
import { applyDateFilter, openFirstGroupDetail, parseRange } from './interactions.mjs';
import { loginViaUi, roleCredentials, successUrlPattern } from './login.mjs';
import { forceLightTheme, hideToasts, moveBottomNavToFooter, settle, waitForPageReady } from './settle.mjs';

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    apps: { type: 'string', default: 'student,mentor,admin,chairman' },
    'student-url': { type: 'string' },
    'admin-url': { type: 'string' },
    'full-page': { type: 'boolean', default: true },
    headed: { type: 'boolean', default: false },
    'date-range': { type: 'string' },
    'student-email': { type: 'string' },
    'student-password': { type: 'string' },
    'mentor-email': { type: 'string' },
    'mentor-password': { type: 'string' },
    'admin-email': { type: 'string' },
    'admin-password': { type: 'string' },
    'chairman-email': { type: 'string' },
    'chairman-password': { type: 'string' },
  },
});

function die(message) {
  console.error(message);
  process.exit(1);
}

if (!values.out) {
  die(
    [
      'Usage:',
      '  npm run screenshots -- --out <dir> [--apps student,mentor,admin,chairman]',
      '    [--date-range YYYY-MM-DD,YYYY-MM-DD|today|yesterday]',
      '    [--student-email ...] [--student-password ...]',
      '    [--mentor-email ...] [--mentor-password ...]',
      '    [--admin-email ...] [--admin-password ...]',
      '    [--chairman-email ...] [--chairman-password ...]',
    ].join('\n'),
  );
}

if (values['date-range']) {
  try {
    parseRange(values['date-range']);
  } catch (err) {
    die(err.message);
  }
}

const outputDir = path.resolve(values.out);
fs.mkdirSync(outputDir, { recursive: true });

const requestedApps = values.apps.split(',').map((s) => s.trim()).filter(Boolean);
const invalidApps = requestedApps.filter((name) => !APPS[name]);
if (invalidApps.length > 0) {
  die(`Unknown apps: ${invalidApps.join(', ')}. Use student, mentor, admin, chairman.`);
}

function resolveUrl(appName) {
  if (appName === 'student' || appName === 'mentor') {
    return values['student-url'] || APPS[appName].baseUrl;
  }
  return values['admin-url'] || APPS[appName].baseUrl;
}

async function createContext(browser, app) {
  const context = await browser.newContext({
    viewport: app.viewport,
    deviceScaleFactor: app.deviceScaleFactor,
    locale: 'en-US',
    timezoneId: 'Asia/Kolkata',
    ignoreHTTPSErrors: true,
  });

  await context.addInitScript(() => {
    localStorage.setItem('induction-theme', 'light');
  });

  return context;
}

async function preparePage(page) {
  await forceLightTheme(page);
  await waitForPageReady(page).catch(() => undefined);
  await hideToasts(page);
  await settle(page, 600);
}

async function takeShot(page, appName, stem) {
  if (values['full-page']) {
    const moved = await moveBottomNavToFooter(page);
    if (moved > 0) {
      console.log(`    moved ${moved} bottom nav to footer`);
    }
  }

  const outDir = path.join(outputDir, appName);
  fs.mkdirSync(outDir, { recursive: true });
  const filePath = path.join(outDir, `${stem}.png`);
  await page.screenshot({
    path: filePath,
    fullPage: values['full-page'],
    type: 'png',
  });
  console.log(`  [OK] ${appName}/${stem}.png`);
}

async function assertNotLogin(page, app, route) {
  const url = page.url();
  const onLogin =
    url.includes(app.loginPath) ||
    /\/login(?:\?|$)/.test(url) ||
    /\/admin\/login(?:\?|$)/.test(url);
  if (route.auth && onLogin) {
    throw new Error(`Expected authenticated page ${route.path} but landed on login (${url})`);
  }
}

async function captureGuestRoutes(browser, app, baseUrl, guestRoutes) {
  let okCount = 0;
  let failCount = 0;

  for (const route of guestRoutes) {
    const context = await createContext(browser, app);
    const page = await context.newPage();
    try {
      await page.goto(`${baseUrl}${route.path}`, { waitUntil: 'domcontentloaded' });
      await preparePage(page);
      await takeShot(page, app.name, route.stem);
      okCount += 1;
    } catch (err) {
      console.error(`  [FAIL] ${app.name}/${route.stem}: ${err.message}`);
      failCount += 1;
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  return { okCount, failCount };
}

async function captureAuthRoutes(browser, app, baseUrl, authRoutes) {
  const creds = roleCredentials(values, app.name);
  const context = await createContext(browser, app);
  const page = await context.newPage();
  let okCount = 0;
  let failCount = 0;

  try {
    console.log(`    logging in as ${creds.email}...`);
    await loginViaUi(page, {
      loginPath: `${baseUrl}${app.loginPath}`,
      email: creds.email,
      password: creds.password,
      successUrlPattern: successUrlPattern(app.name),
      roleLabel: app.name,
    });
    console.log(`    login OK`);

    for (const route of authRoutes) {
      try {
        await page.goto(`${baseUrl}${route.path}`, { waitUntil: 'domcontentloaded' });
        await preparePage(page);
        await assertNotLogin(page, app, route);

        if (route.dateFilter && values['date-range']) {
          console.log(`    applying date range: ${values['date-range']}`);
          await applyDateFilter(page, values['date-range']);
          await preparePage(page);
        }

        if (route.interactions?.includes('openFirstGroupDetail')) {
          console.log('    opening first group detail');
          await openFirstGroupDetail(page);
          await preparePage(page);
        }

        await takeShot(page, app.name, route.stem);
        okCount += 1;
      } catch (err) {
        console.error(`  [FAIL] ${app.name}/${route.stem}: ${err.message}`);
        failCount += 1;
      }
    }
  } catch (err) {
    console.error(`  [FAIL] ${app.name} login: ${err.message}`);
    failCount += authRoutes.length;
  } finally {
    await context.close().catch(() => undefined);
  }

  return { okCount, failCount };
}

async function assertBaseUrlReachable(baseUrl, label) {
  const probe = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  await new Promise((resolve, reject) => {
    const url = new URL(probe);
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.get(
      url,
      {
        rejectUnauthorized: false,
        timeout: 8000,
      },
      (res) => {
        res.resume();
        resolve();
      },
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
  }).catch((err) => {
    die(
      [
        `${label} at ${baseUrl} is not responding (${err.message}).`,
        'Student/mentor need https://localhost:5173 (mkcert); admin/chairman need http://localhost:5174.',
        'If the port is listening but returns ERR_EMPTY_RESPONSE, you are likely using http against an https Vite — or restart that Vite process.',
      ].join('\n'),
    );
  });
}

const urlsToProbe = new Map();
for (const appName of requestedApps) {
  const baseUrl = resolveUrl(appName);
  const label = appName === 'student' || appName === 'mentor' ? 'Student app' : 'Admin app';
  urlsToProbe.set(baseUrl, label);
}
for (const [baseUrl, label] of urlsToProbe) {
  await assertBaseUrlReachable(baseUrl, label);
}

const browser = await chromium.launch({ headless: !values.headed });

let successes = 0;
let failures = 0;

try {
  for (const appName of requestedApps) {
    const app = APPS[appName];
    const baseUrl = resolveUrl(appName);
    const guestRoutes = app.routes.filter((r) => !r.auth);
    const authRoutes = app.routes.filter((r) => r.auth);

    console.log(`\nCapturing ${appName} at ${baseUrl}...`);

    const guest = await captureGuestRoutes(browser, app, baseUrl, guestRoutes);
    successes += guest.okCount;
    failures += guest.failCount;

    if (authRoutes.length > 0) {
      const auth = await captureAuthRoutes(browser, app, baseUrl, authRoutes);
      successes += auth.okCount;
      failures += auth.failCount;
    }
  }
} finally {
  await browser.close();
}

console.log(`\nDone: ${successes} saved, ${failures} failed.`);
console.log(`Output: ${outputDir}`);
process.exit(failures > 0 ? 1 : 0);
