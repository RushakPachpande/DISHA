#!/usr/bin/env node
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { APPS, AUTH_DIR } from './routes.mjs';
import { applyDateFilter, openFirstGroupDetail } from './interactions.mjs';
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
  },
});

function die(message) {
  console.error(message);
  process.exit(1);
}

if (!values.out) {
  die(
    'Usage: node capture.mjs --out <directory> [--apps student,mentor,admin,chairman] [--full-page] [--headed] [--date-range YYYY-MM-DD,YYYY-MM-DD|today|yesterday]',
  );
}

const outputDir = path.resolve(values.out);
fs.mkdirSync(outputDir, { recursive: true });

const requestedApps = values.apps.split(',').map((s) => s.trim()).filter(Boolean);
const invalidApps = requestedApps.filter((name) => !APPS[name]);
if (invalidApps.length > 0) {
  die(`Unknown apps: ${invalidApps.join(', ')}`);
}

function resolveUrl(appName) {
  const override = appName === 'student' ? values['student-url'] : values['admin-url'];
  return override || APPS[appName].baseUrl;
}

function authFiles(appName) {
  const prefix = path.join(AUTH_DIR, APPS[appName].authFileName);
  return {
    storageState: `${prefix}.json`,
    sessionData: `${prefix}.session.json`,
  };
}

function authExists(appName) {
  const files = authFiles(appName);
  return fs.existsSync(files.storageState) && fs.existsSync(files.sessionData);
}

async function createContext(browser, app, needsAuth) {
  const files = authFiles(app.name);
  const storageState = needsAuth && fs.existsSync(files.storageState) ? files.storageState : undefined;
  const sessionData =
    needsAuth && fs.existsSync(files.sessionData)
      ? JSON.parse(fs.readFileSync(files.sessionData, 'utf-8'))
      : null;

  const context = await browser.newContext({
    storageState,
    viewport: app.viewport,
    deviceScaleFactor: app.deviceScaleFactor,
    locale: 'en-US',
    timezoneId: 'Asia/Kolkata',
  });

  await context.addInitScript((payload) => {
    if (payload?.key && payload?.data) {
      sessionStorage.setItem(payload.key, JSON.stringify(payload.data));
    }
    localStorage.setItem('induction-theme', 'light');
  }, { key: sessionData ? app.storageKey : null, data: sessionData });

  return context;
}

async function capturePage(browser, app, route, baseUrl) {
  const context = await createContext(browser, app, route.auth);
  const page = await context.newPage();

  try {
    const url = `${baseUrl}${route.path}`;
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await forceLightTheme(page);
    await waitForPageReady(page);
    await hideToasts(page);
    await settle(page, 800);

    if (route.dateFilter && values['date-range']) {
      console.log(`    applying date range: ${values['date-range']}`);
      await applyDateFilter(page, values['date-range']);
      await settle(page, 600);
      await hideToasts(page);
    }

    if (route.interactions?.includes('openFirstGroupDetail')) {
      console.log('    opening first group detail');
      await openFirstGroupDetail(page);
      await settle(page, 600);
      await hideToasts(page);
    }

    if (values['full-page']) {
      const moved = await moveBottomNavToFooter(page);
      if (moved > 0) {
        console.log(`    moved ${moved} bottom nav to footer of full-page shot`);
      }
    }

    const outDir = path.join(outputDir, app.name);
    fs.mkdirSync(outDir, { recursive: true });
    const filePath = path.join(outDir, `${route.stem}.png`);

    await page.screenshot({
      path: filePath,
      fullPage: values['full-page'],
      type: 'png',
    });

    console.log(`  [OK] ${app.name}/${route.stem}.png`);
    return { ok: true };
  } catch (err) {
    console.error(`  [FAIL] ${app.name}/${route.stem}: ${err.message}`);
    return { ok: false, error: err.message };
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ headless: !values.headed });

let failures = 0;
let successes = 0;

try {
  for (const appName of requestedApps) {
    const app = APPS[appName];
    const baseUrl = resolveUrl(appName);

    if (app.routes.some((r) => r.auth) && !authExists(appName)) {
      console.warn(`\nSkipping ${appName} authenticated routes: auth files missing.`);
      console.warn(`Run: npm run screenshots:auth -- --app ${appName}`);
      continue;
    }

    console.log(`\nCapturing ${appName} at ${baseUrl}...`);
    for (const route of app.routes) {
      const result = await capturePage(browser, app, route, baseUrl);
      if (result.ok) successes += 1;
      else failures += 1;
    }
  }
} finally {
  await browser.close();
}

console.log(`\nDone: ${successes} saved, ${failures} failed.`);
console.log(`Output: ${outputDir}`);
process.exit(failures > 0 ? 1 : 0);
