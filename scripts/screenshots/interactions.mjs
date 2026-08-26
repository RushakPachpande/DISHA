function toLocaleDayString(ymd) {
  const date = new Date(`${ymd}T12:00:00`);
  return date.toLocaleDateString('en-US');
}

export function parseRange(value) {
  if (!value) return null;
  if (value === 'today') {
    const ymd = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    return { preset: 'today', from: ymd, to: ymd };
  }
  if (value === 'yesterday') {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    const ymd = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    return { preset: 'yesterday', from: ymd, to: ymd };
  }
  const parts = value.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 2 && parts.every((p) => /^\d{4}-\d{2}-\d{2}$/.test(p))) {
    return { preset: 'custom', from: parts[0], to: parts[1] };
  }
  if (parts.length === 1 && /^\d{4}-\d{2}-\d{2}$/.test(parts[0])) {
    return { preset: 'custom', from: parts[0], to: parts[0] };
  }
  throw new Error(`Invalid --date-range "${value}". Use today | yesterday | YYYY-MM-DD | YYYY-MM-DD,YYYY-MM-DD`);
}

async function openTimelinePopover(page) {
  const trigger = page
    .locator('button')
    .filter({ hasText: /Today|Yesterday|\d{1,2}\s+[A-Za-z]{3}\s+\d{4}|–|-/ })
    .filter({ has: page.locator('svg') })
    .first();

  if ((await trigger.count()) === 0) {
    throw new Error('Date filter trigger not found (are you still on the login page?)');
  }

  await trigger.click();
  await page.getByText('Filter Timeline').waitFor({ state: 'visible', timeout: 8000 });
}

async function clickCalendarDay(page, ymd) {
  const label = toLocaleDayString(ymd);
  const target = new Date(`${ymd}T12:00:00`);

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const dayBtn = page.locator(`button[data-day="${label}"]`).first();
    if ((await dayBtn.count()) > 0 && (await dayBtn.isVisible().catch(() => false))) {
      await dayBtn.click();
      return;
    }

    const caption = page.locator('[class*="month_caption"], .rdp-month_caption, [data-slot="calendar"]').first();
    const captionText = ((await caption.textContent().catch(() => '')) || '').trim();
    const shown = new Date(captionText);
    const nextBtn = page.locator('button[name="next-month"]').first();
    const prevBtn = page.locator('button[name="previous-month"]').first();

    if (!Number.isNaN(shown.getTime()) && shown > target && (await prevBtn.count()) > 0) {
      await prevBtn.click();
    } else if ((await nextBtn.count()) > 0) {
      await nextBtn.click();
    } else {
      break;
    }
    await page.waitForTimeout(150);
  }

  throw new Error(`Could not find calendar day ${ymd} (${label}) in the date picker`);
}

export async function applyDateFilter(page, rangeValue) {
  const range = parseRange(rangeValue);
  if (!range) return;

  await openTimelinePopover(page);

  if (range.preset === 'today') {
    await page.locator('#timeline-today').click();
  } else if (range.preset === 'yesterday') {
    await page.locator('#timeline-yesterday').click();
  } else {
    await page.locator('#timeline-custom').click();
    await page.waitForTimeout(200);
    await clickCalendarDay(page, range.from);
    if (range.to !== range.from) {
      await clickCalendarDay(page, range.to);
    }
  }

  await page.getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(400);
  try {
    await page.waitForLoadState('networkidle', { timeout: 12000 });
  } catch {
    // ignore long-poll noise
  }
  await page.waitForTimeout(600);
}

export async function openFirstGroupDetail(page) {
  // Wait out loading / error; dump may lack daily tables until migrate deploy
  const row = page.locator('table tbody tr.cursor-pointer').first();
  const empty = page.getByText('No reportable days yet.');
  const loading = page.getByText('Loading group matrix');
  try {
    await loading.waitFor({ state: 'hidden', timeout: 60000 }).catch(() => undefined);
    await Promise.race([
      row.waitFor({ state: 'visible', timeout: 30000 }),
      empty.waitFor({ state: 'visible', timeout: 30000 }),
    ]);
  } catch {
    console.log('    warning: group matrix did not finish loading (check API / migrate deploy on 5434)');
    return;
  }

  if ((await empty.isVisible().catch(() => false)) && (await row.count()) === 0) {
    console.log('    warning: no group matrix row found to open detail');
    return;
  }

  await row.click();
  await page.waitForURL(/\/admin\/reports\/group-matrix\//, { timeout: 15000 });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(800);
}
