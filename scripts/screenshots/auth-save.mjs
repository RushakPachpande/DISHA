#!/usr/bin/env node
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { parseArgs } from 'node:util';
import { APPS, AUTH_DIR } from './routes.mjs';

const { values } = parseArgs({
  options: {
    app: { type: 'string' },
    url: { type: 'string' },
    'headless': { type: 'boolean', default: false },
  },
});

async function prompt(message) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(message, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

function die(message) {
  console.error(message);
  process.exit(1);
}

const appName = values.app;
if (!appName || !APPS[appName]) {
  die(`Usage: node auth-save.mjs --app <student|mentor|admin|chairman> [--url <baseUrl>]`);
}

const app = APPS[appName];
const baseUrl = values.url || app.baseUrl;
const loginUrl = `${baseUrl}${app.loginPath}`;
const authPrefix = path.join(AUTH_DIR, app.authFileName);

fs.mkdirSync(AUTH_DIR, { recursive: true });

const browser = await chromium.launch({ headless: values.headless });
const context = await browser.newContext({ viewport: app.viewport, deviceScaleFactor: app.deviceScaleFactor });
const page = await context.newPage();

try {
  await page.goto(loginUrl, { waitUntil: 'networkidle' });
  console.log(`\nOpened ${appName} login page at ${loginUrl}`);
  console.log('Log in through the browser and wait until you reach the logged-in home/dashboard.');
  await prompt('Press Enter when you are ready to save the session...');

  const storageState = await context.storageState();
  fs.writeFileSync(`${authPrefix}.json`, JSON.stringify(storageState, null, 2));

  const sessionData = await page.evaluate((key) => {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, app.storageKey);

  if (!sessionData) {
    console.warn(`\nWarning: no sessionStorage entry found for ${app.storageKey}.`);
    console.warn('If the page is still on the login page, auth was not saved correctly.');
  } else {
    fs.writeFileSync(`${authPrefix}.session.json`, JSON.stringify(sessionData, null, 2));
  }

  console.log(`\nSaved auth files for ${appName}:`);
  console.log(`  ${authPrefix}.json`);
  console.log(`  ${authPrefix}.session.json`);
} finally {
  await browser.close();
}
