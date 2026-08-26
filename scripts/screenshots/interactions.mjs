function toLocaleDayString(ymd) {
  const date = new Date(`${ymd}T12:00:00`);
  return date.toLocaleDateString('en-US');
}

function parseRange(value) {
  if (!value) return null;
  if (value === 'today') {
    const ymd = new Date().toLocaleDateString('en-CA');
    return { preset: 'today', from: ymd, to: ymd };
  }
  if (value === 'yesterday') {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    const ymd = date.toLocaleDateString('en-CA');
    return { preset: 'yesterday', from: ymd, to: ymd };
  }
  const parts = value.split(',').map((s) => s.trim());
  if (parts.length === 2) {
    return { preset: 'custom', from: parts[0], to: parts[1] };
  }
  if (parts.length === 1 && /^\d{4}-\d{2}-\d{2}$/.test(parts[0])) {
    return { preset: 'custom', from: parts[0], to: parts[0] };
  }
  return null;
}

export async function applyDateFilter(page, rangeValue) {
  const range = parseRange(rangeValue);
  if (!range) return;

  const trigger = page.locator('button.justify-start.text-left:has(svg)').first();
  if ((await trigger.count()) === 0) {
    console.log('    no date filter trigger found, skipping date filter');
    return;
  }

  await trigger.click();
  await page.waitForSelector('[id="timeline-custom"][role="radio"]', { timeout: 5000 });

  if (range.preset === 'today') {
    await page.locator('[id="timeline-today"][role="radio"]').click();
  } else if (range.preset === 'yesterday') {
    await page.locator('[id="timeline-yesterday"][role="radio"]').click();
  } else {
    await page.locator('[id="timeline-custom"][role="radio"]').click();

    const fromDay = toLocaleDayString(range.from);
    const toDay = toLocaleDayString(range.to);

    const fromLocator = page.locator(`[data-day="${fromDay}"]`).first();
    const toLocator = page.locator(`[data-day="${toDay}"]`).first();

    if ((await fromLocator.count()) === 0) {
      console.log(`    warning: from date ${range.from} (${fromDay}) not visible in calendar`);
    } else {
      await fromLocator.click();
    }

    if ((await toLocator.count()) === 0) {
      console.log(`    warning: to date ${range.to} (${toDay}) not visible in calendar`);
    } else {
      await toLocator.click();
    }
  }

  await page.getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(500);
  try {
    await page.waitForLoadState('networkidle', { timeout: 10000 });
  } catch {
    // networkidle is best-effort; some long polls may keep it from settling
  }
  await page.waitForTimeout(800);
}

export async function openFirstGroupDetail(page) {
  const row = page.locator('[class*="cursor-pointer"]').first();
  if ((await row.count()) === 0) {
    console.log('    warning: no group matrix row found to open detail');
    return;
  }
  await row.click();
  await page.waitForURL(/\/admin\/reports\/group-matrix\//, { timeout: 10000 });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(800);
}
