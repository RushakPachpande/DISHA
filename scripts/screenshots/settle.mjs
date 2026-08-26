const SELECTORS = {
  loading: '[class*="Loading"], .BrandLoading, [role="status"]',
  spinner: '[class*="Spinner"], svg[class*="animate-spin"]',
  skeleton: '[class*="skeleton"], [class*="Skeleton"]',
};

export async function waitForPageReady(page, timeout = 12000) {
  await page.waitForLoadState('networkidle', { timeout });
  await page.waitForFunction(
    (selectors) => {
      const hasLoading = document.querySelector(selectors.loading) !== null;
      const hasSpinner = document.querySelector(selectors.spinner) !== null;
      const isDocumentReady = document.readyState === 'complete';
      return isDocumentReady && !hasLoading && !hasSpinner;
    },
    SELECTORS,
    { timeout },
  );
}

export async function hideToasts(page) {
  await page.addStyleTag({
    content: '[data-sonner-toaster] { display: none !important; }',
  });
}

export async function forceLightTheme(page) {
  await page.evaluate(() => {
    localStorage.setItem('induction-theme', 'light');
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = 'light';
  });
}

export async function settle(page, ms = 600) {
  await page.waitForTimeout(ms);
}

export async function moveBottomNavToFooter(page) {
  const movedCount = await page.evaluate(() => {
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const all = document.querySelectorAll('*');
    let nav = null;

    for (const el of all) {
      const style = window.getComputedStyle(el);
      const position = style.position;
      if (position !== 'fixed' && position !== 'sticky') continue;

      const rect = el.getBoundingClientRect();
      if (rect.height === 0 || rect.width === 0) continue;

      const distanceFromViewportBottom = viewportHeight - rect.bottom;
      const isAtBottom = rect.top >= viewportHeight * 0.6 && distanceFromViewportBottom <= 80;
      const isNavLike = rect.width >= viewportWidth * 0.3 && rect.height <= 110;
      const isModalOrSheet = el.getAttribute('role') === 'dialog' || el.getAttribute('aria-modal') === 'true';

      if (isAtBottom && isNavLike && !isModalOrSheet) {
        nav = el;
        break;
      }
    }

    if (!nav) return 0;

    document.body.style.position = 'relative';
    nav.style.position = 'absolute';
    nav.style.top = 'auto';
    nav.style.bottom = '0';
    nav.style.left = '0';
    nav.style.right = '0';
    nav.style.width = '100%';
    nav.style.transform = 'none';
    nav.style.zIndex = '9999';
    document.body.appendChild(nav);

    return 1;
  });

  return movedCount;
}
