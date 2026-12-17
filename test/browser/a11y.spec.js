import { test, expect } from '@playwright/test';

const FRESH = 1791660035000;
const PAGES = ['/', '/charts', '/nodes', '/convert', '/mining', '/about'];

for (const width of [320, 375, 640, 768, 1280]) {
  for (const path of PAGES) {
    test(`no sideways scrolling on ${path} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.clock.setFixedTime(FRESH);
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
}

test('keyboard focus is visible', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  expect(outline).not.toBe('none');
  const width = await page.evaluate(() => parseFloat(getComputedStyle(document.activeElement).outlineWidth));
  expect(width).toBeGreaterThan(0);
});

test('numbers use even-width digits', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const widths = await page.evaluate(() => {
    const make = (cls, t) => {
      const s = document.createElement('span');
      s.className = cls;
      s.textContent = t;
      document.body.append(s);
      const w = s.getBoundingClientRect().width;
      s.remove();
      return w;
    };
    return {
      hero: [make('num hero-price', '111111'), make('num hero-price', '888888')],
      stat: [make('num', '111111'), make('num', '888888')],
    };
  });
  expect(Math.abs(widths.hero[0] - widths.hero[1])).toBeLessThan(0.5);
  expect(Math.abs(widths.stat[0] - widths.stat[1])).toBeLessThan(0.5);
});

test('the browser only talks to this site', async ({ page, baseURL }) => {
  const origins = new Set();
  page.on('request', (r) => origins.add(new URL(r.url()).origin));
  await page.clock.setFixedTime(FRESH);
  for (const path of PAGES) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
  expect([...origins]).toEqual([new URL(baseURL).origin]);
});

test('manifest and icons load', async ({ request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest.name).toBe('XBT Stats');
  for (const icon of manifest.icons) expect((await request.get(icon.src)).status()).toBe(200);
  expect((await request.get('/icons/icon-180.png')).status()).toBe(200);
});

test('hashrate counter stays on one line on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const m = await page.evaluate(() => {
    const dd = document.querySelector('.counter [data-k="mining.hashrate"]');
    const cs = getComputedStyle(dd);
    return { text: dd.textContent, h: dd.getBoundingClientRect().height, lh: parseFloat(cs.lineHeight), over: dd.scrollWidth - dd.clientWidth,
      scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  expect(m.text).toContain('PH/s');
  expect(m.h).toBeLessThanOrEqual(m.lh * 1.6);
  expect(m.over).toBeLessThanOrEqual(0);
  expect(m.scroll).toBeLessThanOrEqual(0);
});

for (const path of [...PAGES, '/404']) {
  test(`LED logo is drawn and keeps its name on ${path}`, async ({ page }) => {
    await page.goto(path);
    const logo = page.locator('.wordmark');
    await expect(logo).toHaveClass(/\bled\b/);
    await expect(logo.locator('canvas')).toHaveAttribute('aria-hidden', 'true');
    await expect(logo).toHaveAccessibleName('XBT Stats');
    await expect(page.getByRole('link', { name: 'XBT Stats' })).toHaveAttribute('href', '/');
  });

  test(`BITCOIN ticker sits behind the logo row and never takes clicks on ${path}`, async ({ page }) => {
    await page.goto(path);
    const ticker = page.locator('.ticker');
    await expect(ticker).toHaveAttribute('aria-hidden', 'true');
    await expect(ticker).toHaveCSS('pointer-events', 'none');
    const m = () => page.evaluate(() => {
      const t = document.querySelector('.ticker').getBoundingClientRect();
      const h = document.querySelector('.top').getBoundingClientRect();
      return { left: t.left, width: t.width, page: document.documentElement.clientWidth, bottom: t.bottom, header: h.bottom };
    });
    // Drawn just after the page loads; then it covers the screen's width down to the header's bottom.
    await expect.poll(async () => { const r = await m(); return Math.abs(r.bottom - r.header) <= 1; }).toBe(true);
    const r = await m();
    expect(r.left).toBe(0);
    expect(r.width).toBe(r.page); // the whole width of the screen
    // The tabs above it still take the click.
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'About' }).click();
    await expect(page).toHaveURL(/\/about$/);
  });
}

test('BITCOIN ticker moves in whole grid blocks, and stands still with Reduce Motion', async ({ browser }) => {
  const shift = (page) => page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.ticker canvas')).transform).m41);
  const moving = await browser.newPage();
  await moving.goto('/');
  await expect.poll(() => shift(moving)).toBeLessThan(0);
  expect(Math.abs((await shift(moving)) % 6)).toBe(0); // always lands on the 6px block grid
  await moving.close();
  const calm = await browser.newPage({ reducedMotion: 'reduce' });
  await calm.goto('/');
  await calm.waitForTimeout(400);
  expect(await shift(calm)).toBe(0);
  await calm.close();
});

test('every page footer links the public source code', async ({ page }) => {
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator('footer a[href="https://github.com/xbtbits/xbt-stats"]')).toHaveText('Source code');
  }
});

test('tab icons load on every page', async ({ page, request }) => {
  for (const src of ['/favicon.ico', '/icons/favicon.svg']) expect((await request.get(src)).status()).toBe(200);
  for (const path of [...PAGES, '/404']) {
    await page.goto(path);
    await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute('href', '/icons/favicon.svg?v=2');
    await expect(page.locator('link[rel="icon"][sizes="32x32"]')).toHaveAttribute('href', '/favicon.ico?v=2');
  }
});

test('About is cards like the other tabs, with the price-history start and the exchange-link note', async ({ page }) => {
  await page.goto('/about');
  await expect(page.locator('main .card h2')).toHaveText(['About XBT Stats', 'Where the numbers come from', 'Check it yourself', 'Privacy', 'Disclaimer', 'Network history', 'Sources and status']);
  await expect(page.locator('#upgrades li')).toHaveCount(2);
  await expect(page.locator('[data-k="history.blocksSinceSwitch"]')).not.toHaveText('—');
  // desktop: sources on the left, the four short cards on the right, both columns ending level
  await page.setViewportSize({ width: 1440, height: 900 });
  const src = await page.locator('.about-sources').boundingBox();
  const intro = await page.locator('.about-intro').boundingBox();
  const last = await page.locator('.about-disclaimer').boundingBox();
  expect(src.x).toBeLessThan(intro.x);
  expect(Math.abs(src.y - intro.y)).toBeLessThan(1);
  expect(Math.abs((src.y + src.height) - (last.y + last.height))).toBeLessThan(1);
  await expect(page.locator('main')).toContainText('Price history starts Sep 1, 2026');
  await expect(page.locator('main')).not.toContainText('starts on the day this site began recording');
  await expect(page.locator('main')).toContainText('Those are the only links on this site to an exchange.');
  await expect(page.locator('main')).not.toContainText('Neoxa markets');
});

test('page not found: LED 404 over a live gold code shimmer, still for reduce-motion', async ({ page }) => {
  await page.goto('/404');
  await expect(page.locator('h1')).toHaveText(/404\s+Page not found/i);
  await expect(page.locator('.nf-led')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.nf-bg')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute('href', '/');
  await expect(page.locator('.nf')).toHaveAttribute('data-motion', 'live');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('.nf')).toHaveAttribute('data-motion', 'still');
});

// Serves the dashboard with the donation address replaced (whatever the shipped one is).
async function withAddress(page, value) {
  await page.route('**/', async (r) => {
    if (new URL(r.request().url()).pathname !== '/') return r.continue();
    const res = await r.fetch();
    r.fulfill({ response: res, body: (await res.text()).replace(/data-address="[^"]*"/, `data-address="${value}"`) });
  });
}

test('dashboard donation card: "coming soon" without an address, then address, copy and QR once one is set', async ({ page, context }) => {
  await withAddress(page, '');
  await page.goto('/');
  const card = page.locator('#donate');
  await expect(card).toHaveAttribute('data-state', 'pending');
  await expect(card.locator('#donate-address')).toHaveText('Donation address coming soon');
  await expect(card.locator('.donate-copy')).toBeDisabled();
  await expect(card.locator('.donate-qr')).toBeHidden();
  await expect(card).toContainText('XBT (BLAKE2b) chain only.');

  const sample = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq'; // test value, never shipped
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.unrouteAll();
  await withAddress(page, sample);
  await page.reload();
  await expect(card).toHaveAttribute('data-state', 'ready');
  await expect(card.locator('#donate-address')).toHaveText(sample);
  await expect(card.locator('.donate-qr')).toBeVisible();
  await card.locator('.donate-copy').click();
  await expect(card.locator('.donate-copy')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(sample);
});

test('dashboard donation card ignores a value that is not an address', async ({ page }) => {
  await withAddress(page, 'PASTE ADDRESS HERE');
  await page.goto('/');
  await expect(page.locator('#donate')).toHaveAttribute('data-state', 'pending');
  await expect(page.locator('.donate-qr')).toBeHidden();
});

test('Network history lives on About, the donation card on the dashboard', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#h-history')).toHaveCount(0);
  await expect(page.locator('#donate')).toHaveCount(1);
  await page.goto('/about');
  await expect(page.locator('#donate')).toHaveCount(0);
});

test('donation address box shows a whole long (bc1p) address on one line on desktop', async ({ page }) => {
  const taproot = 'bc1p5d7rjq7g6rdk2yhzks9smlaqtedr4dekq08ge8ztwac72sfr9rusxg3297'; // test value, never shipped
  await page.setViewportSize({ width: 1440, height: 900 });
  await withAddress(page, taproot);
  await page.goto('/');
  const box = page.locator('#donate-address');
  await expect(box).toHaveText(taproot);
  expect(await box.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await expect(page.locator('.donate-warn')).toHaveText('XBT (BLAKE2b) chain only.');
  expect(await page.locator('.donate-warn').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(234, 180, 72)');
});

test('the dashboard ships the owner\'s donation address, ready to copy and scan', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('#donate');
  await expect(card).toHaveAttribute('data-state', 'ready');
  await expect(card.locator('#donate-address')).toHaveText('bc1q0m70hu6z59l2kffwwk0sfdd0f94z9y6gjzta2s');
  await expect(card.locator('.donate-copy')).toBeEnabled();
  await expect(card.locator('.donate-qr')).toBeVisible();
});

test('tabs magnify under the mouse like the Dock, and settle back when it leaves', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const nodes = nav.getByRole('link', { name: 'Nodes' });
  const about = nav.getByRole('link', { name: 'About' });
  const navRight = await nav.evaluate((n) => n.getBoundingClientRect().right);
  const box = await nodes.boundingBox();
  const width = box.width;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2);
  await expect.poll(async () => (await nodes.boundingBox()).width).toBeGreaterThan(width * 1.15);
  // The row spreads but never past its right edge, so the page never scrolls sideways.
  expect((await about.boundingBox()).x + (await about.boundingBox()).width).toBeLessThanOrEqual(navRight + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.mouse.move(10, 600);
  await expect.poll(async () => Math.round((await nodes.boundingBox()).width)).toBe(Math.round(width));
});

test('tabs do not magnify with Reduce Motion', async ({ browser }) => {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
  await page.goto('/');
  const nodes = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Nodes' });
  const box = await nodes.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2);
  await page.waitForTimeout(300);
  expect(Math.round((await nodes.boundingBox()).width)).toBe(Math.round(box.width));
  await page.close();
});

test('changing tabs uses a smooth page change, and not with Reduce Motion', async ({ browser }) => {
  for (const [motion, expected] of [['no-preference', 'yes'], ['reduce', 'no']]) {
    const page = await browser.newPage({ reducedMotion: motion });
    await page.goto('/');
    await page.evaluate(() => addEventListener('pageswap', (e) => sessionStorage.setItem('vt', e.viewTransition ? 'yes' : 'no')));
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Charts' }).click();
    await expect(page).toHaveURL(/\/charts$/);
    expect(await page.evaluate(() => sessionStorage.getItem('vt'))).toBe(expected);
    await page.close();
  }
});

test('the ticker carries on across a page change instead of starting over', async ({ page }) => {
  // Its place in the loop comes from the clock, so every page shows it at the same spot.
  await page.goto('/');
  const off = await page.evaluate(() => {
    const anim = document.querySelector('.ticker canvas').getAnimations()[0];
    const { duration: loop, delay } = anim.effect.getTiming();
    const fromClock = Date.now() % loop;
    const d = Math.abs(((anim.currentTime - delay) % loop) - fromClock); // delay is negative: the head start
    return Math.min(d, loop - d);
  });
  expect(off).toBeLessThan(500);
});
