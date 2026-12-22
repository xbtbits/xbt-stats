import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const snapshot = JSON.parse(readFileSync(new URL('../fixtures/snapshot.json', import.meta.url), 'utf8'));
const empty = JSON.parse(readFileSync(new URL('../fixtures/snapshot-empty.json', import.meta.url), 'utf8'));
const FRESH = snapshot.generatedAt + 5_000;

// These tests check the plain gold chart: MARKETS switched off, as a visitor who turned it off.
const marketsOff = (page) => page.addInitScript(() => localStorage.setItem('xbtstats:chart:/:price', JSON.stringify({ markets: false })));

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

test('renders the dashboard from a snapshot', async ({ page }) => {
  const errors = watchErrors(page);
  const t = Math.floor(FRESH / 1000);
  // Recorded history shorter than the default 1D range, so the note shows.
  await page.route('**/api/history**', (r) => r.fulfill({ json: { series: 'price', range: '1d', source: 'recorded', points: [[t - 7200, 850], [t - 60, 852]] } }));
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  await expect(page.locator('[data-k="chain.height"]')).toHaveText(['976,572', '976,572']);
  await expect(page.locator('[data-k="price.usd"]')).toHaveText('$851.99');
  await expect(page.locator('[data-k="price.changeLine"]')).toHaveText('−20.95 (−2.40%)');
  await expect(page.locator('[data-k="price.changeLine"]')).toHaveAttribute('data-dir', 'down');
  await expect(page.locator('[data-c="price.change24h"], [data-k="price.change24hUsd"], [data-k="price.athDate"]')).toHaveCount(0);
  await expect(page.locator('footer')).toContainText('XBT is not BTC');
  await expect(page.locator('footer a[href="/about"]')).toHaveText('About and sources');
  await expect(page.locator('[data-k="status.line"]')).toHaveCount(0); // sources and status live on About
  await expect(page.locator('.chart-note')).toContainText('History begins');
  await expect(page.locator('[data-c="difficulty.change"]')).toHaveText('▲ +17.48%');
  await expect(page.locator('[data-k="chain.supply"]')).toHaveText('20,114,290.63 XBT');
  await expect(page.locator('[data-k="mining.hashrate"]')).toHaveText(['43.30 PH/s', '43.30 PH/s']);
  await expect(page.locator('[data-k="difficulty.difficulty"]')).toHaveText('21.85 E');
  await expect(page.locator('[data-k="price.marketCap"]')).toHaveText('$17,137,114,039');
  await expect(page.locator('[data-k="halving.date"]')).toHaveText('Dec 18, 2027');
  await expect(page.locator('[data-k="price.sources"]')).toHaveText('USD via NonKYC XBT/USDT, AnonKyc XBT/USDC · rank via TrueCap');
  await expect(page.locator('#pools li')).toHaveCount(3);
  await expect(page.locator('#future-halvings tr')).toHaveCount(6);
  await expect(page.locator('#milestones tr')).toHaveCount(4);
  // every table value in the number font, rewards without the unit (it's in the header)
  for (const td of await page.locator('#future-halvings td, #milestones td').all()) {
    expect(await td.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/^Michroma/);
  }
  await expect(page.locator('#future-halvings').locator('xpath=ancestor::table').locator('thead th').last()).toHaveText('Reward after (XBT)');
  await expect(page.locator('#future-halvings tr').first().locator('td').last()).not.toContainText('XBT');
  await expect(page.locator('.notice:not([hidden])')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('old chain data shows the stale notice with its age', async ({ page }) => {
  await page.clock.setFixedTime(snapshot.sources.chain.fetchedAt + 15 * 60_000);
  await page.goto('/');
  await expect(page.locator('#notice-stale-chain')).toBeVisible();
  await expect(page.locator('#notice-stale-chain')).toContainText('15 min ago');
  await expect(page.locator('#notice-stale-price')).toBeHidden(); // price is 16 min old, limit 20
});

test('disagreeing explorers show a notice', async ({ page }) => {
  const s = structuredClone(snapshot);
  s.flags.sourcesDisagree = true;
  s.sources.crossCheck.tip = 976560;
  await page.route('**/api/snapshot', (r) => r.fulfill({ json: s }));
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  await expect(page.locator('#notice-disagree')).toContainText('mempool.kilombino.com at block 976,560');
});

test('disagreeing exchanges name the market the explorer price picked, or say volume decided', async ({ page }) => {
  const s = structuredClone(snapshot);
  s.flags.marketsDisagree = true;
  Object.assign(s.price, { marketsDisagree: true, picked: 'NonKYC XBT/USDT', pickedBy: 'reference', reference: { usd: 225, source: 'mempool.guide', at: 0 } });
  await page.route('**/api/snapshot', (r) => r.fulfill({ json: s }));
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  await expect(page.locator('#notice-markets')).toHaveText(
    'Exchanges disagree by more than 10%. The headline price uses NonKYC XBT/USDT, the market closest to the $225.00 price published by mempool.guide.');
  Object.assign(s.price, { pickedBy: 'volume', reference: null });
  await page.reload();
  await expect(page.locator('#notice-markets')).toHaveText('Exchanges disagree by more than 10%. The headline price uses the market with the most volume.');
});

test('cold start renders dashes and notices', async ({ page }) => {
  const errors = watchErrors(page);
  await page.route('**/api/snapshot', (r) => r.fulfill({ json: empty }));
  await page.route('**/api/history**', (r) => r.fulfill({ json: { series: 'price', range: '7d', source: 'recorded', points: [] } }));
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  await expect(page.locator('[data-k="chain.height"]')).toHaveText(['—', '—']);
  await expect(page.locator('[data-k="price.usd"]')).toHaveText('—');
  await expect(page.locator('[data-k="price.sources"]')).toHaveText('No price recorded yet');
  await expect(page.locator('#notice-stale-chain')).toContainText('not available yet');
  expect(errors).toEqual([]);
});

test('server errors keep the last data and show the offline notice', async ({ page }) => {
  await page.clock.install({ time: FRESH });
  await page.goto('/');
  await expect(page.locator('[data-k="chain.height"]')).toHaveText(['976,572', '976,572']);
  await page.route('**/api/snapshot', (r) => r.fulfill({ status: 503, json: { error: 'temporarily unavailable' } }));
  await page.clock.runFor(31_000);
  await expect(page.locator('#notice-offline')).toBeVisible();
  await expect(page.locator('[data-k="chain.height"]')).toHaveText(['976,572', '976,572']);
});

test('becoming visible refreshes immediately', async ({ page }) => {
  let hits = 0;
  await page.route('**/api/snapshot', (r) => { hits += 1; return r.fulfill({ json: snapshot }); });
  await page.clock.install({ time: FRESH });
  await page.goto('/');
  await expect(page.locator('[data-k="chain.height"]')).toHaveText(['976,572', '976,572']);
  const before = hits;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => hits).toBe(before + 1);
});

test('the price panel shows the live price label, market cap, supply and six stats', async ({ page }) => {
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  const panel = page.locator('section.price-panel');
  await expect(panel).toHaveCount(1);
  await expect(panel.locator('#price-title')).toHaveText(/XBT live price \(USD\)/i);
  await expect(panel.locator('.price-stats dt')).toHaveText([
    /24h high/i, /24h low/i, /24h vol \(XBT\)/i, /24h vol \(USD\)/i, /ATH \(USD\)/i, /bits per USD/i,
  ]);
  await expect(panel.locator('.market-size dt')).toHaveText([/rank/i, /market cap/i, /circulating supply/i]);
  await expect(panel.locator('[data-k="price.rank"]')).toHaveText('#18');
  await expect(panel.locator('[data-k="chain.supplyWhole"]')).toHaveText('20,114,291 XBT');
  await expect(panel.locator('[data-k="price.high24h"]')).toHaveText('$930.00');
  await expect(panel.locator('[data-k="price.low24h"]')).toHaveText('$839.07');
  await expect(panel.locator('[data-k="price.volBase24h"]')).toHaveText('1,201 XBT');
  await expect(panel.locator('[data-k="price.volUsd24h"]')).toHaveText('$1.08M');
  await expect(panel.locator('[data-k="price.ath"]')).toHaveText('$1,187.00');
  await expect(panel.locator('[data-k="price.ath"]')).toHaveAttribute('title', 'Highest hourly close since Sep 10, 2026 · set Sep 15, 2026');
  await expect(panel.locator('[data-k="price.marketCap"]')).toHaveText('$17,137,114,039');
  await expect(panel.locator('[data-k="price.bitsPerUsd"]')).toHaveText('1,173.72'); // 117,372 sats
  await expect(panel.locator('#price-chart .plot')).toHaveCount(1);
  await expect(panel.locator('.source-line')).toContainText('USD via');
  // the price panel comes first, then the counter strip (decorative terminal labels may sit between)
  const order = await page.evaluate(() => {
    let next = document.querySelector('.price-panel').nextElementSibling;
    while (next?.classList.contains('term')) next = next.nextElementSibling;
    return next === document.querySelector('.counters');
  });
  expect(order).toBe(true);
  await expect(page.locator('.hero, .chart-card')).toHaveCount(0);
});

test('market cap is green when the 24h price change is up, red when down, plain when flat or unknown; supply stays white', async ({ page }) => {
  let changePct24h = 2.4;
  await page.route('**/api/snapshot', (r) => r.fulfill({ json: { ...snapshot, price: { ...snapshot.price, changePct24h } } }));
  await page.clock.setFixedTime(FRESH);
  const cap = page.locator('[data-k="price.marketCap"]');
  const color = (l) => l.evaluate((e) => getComputedStyle(e).color);
  const WHITE = 'rgb(250, 250, 250)';
  for (const [pct, dir, want] of [[2.4, 'up', 'rgb(108, 192, 74)'], [-2.4, 'down', 'rgb(255, 90, 78)'], [0.001, 'flat', WHITE], [null, 'flat', WHITE]]) {
    changePct24h = pct;
    await page.goto('/');
    await expect(cap).toHaveText('$17,137,114,039');
    await expect(cap).toHaveAttribute('data-dir', dir);
    expect(await color(cap)).toBe(want);
    expect(await color(page.locator('[data-k="chain.supplyWhole"]'))).toBe(WHITE);
  }
});

test('without a rank its label, number and credit are gone, and nothing else moves', async ({ page }) => {
  await page.clock.setFixedTime(FRESH);
  for (const width of [1160, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const places = [];
    for (const rank of [18, null]) {
      await page.route('**/api/snapshot', (r) => r.fulfill({ json: { ...snapshot, price: { ...snapshot.price, rank } } }));
      await page.goto('/');
      await expect(page.locator('[data-k="price.marketCap"]')).toHaveText('$17,137,114,039');
      await expect(page.locator('.market-rank')).toBeVisible({ visible: rank != null });
      if (rank == null) await expect(page.locator('[data-k="price.sources"]')).not.toContainText('rank');
      places.push(await page.evaluate(() => ['.hero-price', '[data-k="price.marketCap"]', '[data-k="chain.supplyWhole"]', '.price-stats'].map((q) => {
        const b = document.querySelector(q).getBoundingClientRect();
        return [Math.round(b.left), Math.round(b.top)];
      })));
    }
    expect(places[1]).toEqual(places[0]);
  }
});

test('market cap keeps the 24h color when another chart range is picked', async ({ page }) => {
  await marketsOff(page);
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  await page.locator('#price-chart [data-range="7d"]').click();
  await expect(page.locator('[data-k="price.changeLine"]')).toHaveAttribute('data-dir', 'up');
  await expect(page.locator('[data-k="price.marketCap"]')).toHaveAttribute('data-dir', 'down');
});

test('the supply bar lights the issued share of 21M', async ({ page }) => {
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  const bar = page.locator('.market-size .leds');
  await expect(bar.locator('.on').first()).toBeVisible();
  const { lit, all } = await bar.evaluate((b) => ({ lit: b.querySelectorAll('i.on').length, all: b.children.length }));
  expect(all).toBeGreaterThan(20);
  expect(lit).toBe(Math.floor((snapshot.chain.percentIssued / 100) * all));
});

for (const [width, perRow] of [[1280, 6], [960, 6], [959, 3], [768, 3], [700, 3], [390, 2]]) {
  test(`the six price stats fill even rows of ${perRow} at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.clock.setFixedTime(FRESH);
    await page.goto('/');
    await expect(page.locator('[data-k="price.ath"]')).toHaveText('$1,187.00');
    const tops = await page.locator('.price-stats dt').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect([...new Set(tops)].map((t) => tops.filter((x) => x === t).length)).toEqual(Array(6 / perRow).fill(perRow));
  });
}

for (const width of [1280, 1024, 768, 700, 430, 390, 375]) {
  test(`rank, market cap and supply fit at ${width}px, beside the price from 700px up`, async ({ page }) => {
    // Ten times the December 2026 price, half as much again as the all-time high.
    await page.route('**/api/snapshot', (r) => r.fulfill({ json: { ...snapshot, price: { ...snapshot.price, usd: 2499.99, marketCapUsd: 50_368_000_000, rank: 18 } } }));
    await page.setViewportSize({ width, height: 900 });
    await page.clock.setFixedTime(FRESH);
    await page.goto('/');
    await expect(page.locator('[data-k="price.marketCap"]')).toHaveText('$50,368,000,000');
    await page.evaluate(() => document.fonts.ready);
    const r = await page.evaluate(() => {
      const box = (q) => document.querySelector(q).getBoundingClientRect();
      const text = (q) => { const g = document.createRange(); g.selectNodeContents(document.querySelector(q)); return g.getBoundingClientRect(); };
      return { panel: box('.price-panel'), price: text('.hero-price'), label: text('#price-title'), rank: text('[data-k="price.rank"]'), rankLabel: text('.market-rank dt'), block: box('.market-size'), cap: text('[data-k="price.marketCap"]'), supply: text('[data-k="chain.supplyWhole"]'),
        overflow: document.querySelector('.price-top').scrollWidth - document.querySelector('.price-top').clientWidth };
    });
    expect(r.overflow).toBeLessThanOrEqual(0);
    expect(r.cap.right).toBeLessThan(r.supply.left - 6); // a visible gap
    expect(r.supply.right).toBeLessThan(r.panel.right - 10);
    expect(Math.abs(r.cap.top - r.supply.top)).toBeLessThan(2);
    expect(r.rank.left).toBeGreaterThan(r.price.right + 6);
    expect(r.rankLabel.left).toBeGreaterThan(r.label.right + 6);
    expect(r.rank.right).toBeLessThan(r.panel.right - 10);
    if (width >= 700) {
      expect(r.rank.right).toBeLessThan(r.cap.left - 6);
      expect(Math.abs(r.rank.top - r.cap.top)).toBeLessThan(2);
      expect(r.block.top).toBeLessThan(r.price.bottom);
      expect(r.block.left).toBeGreaterThan(r.price.right);
    } else {
      expect(r.rank.bottom).toBeLessThan(r.block.top); // on the price's line, in the room to its right
      expect(r.block.top).toBeGreaterThan(r.price.bottom);
    }
  });
}

test('without a price the panel shows dashes', async ({ page }) => {
  await page.route('**/api/snapshot', (r) => r.fulfill({ json: empty }));
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  await expect(page.locator('[data-k="price.bitsPerUsd"]')).toHaveText('—');
  await expect(page.locator('[data-k="price.marketCap"]')).toHaveText('—');
  await expect(page.locator('[data-k="price.marketCap"]')).toHaveAttribute('data-dir', 'flat');
  await expect(page.locator('[data-k="price.ath"]')).not.toHaveAttribute('title', /./);
  await expect(page.locator('[data-k="price.changeLine"]')).toHaveText('—');
  await expect(page.locator('[data-k="price.changeLine"]')).toHaveAttribute('data-dir', 'flat');
});

test('the change under the price follows the selected chart range', async ({ page }) => {
  await marketsOff(page);
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  const change = page.locator('[data-k="price.changeLine"]');
  const period = page.locator('[data-k="price.changePeriod"]');
  await expect(change).toHaveText('−20.95 (−2.40%)');
  await expect(period).toHaveText('24H');
  await page.locator('#price-chart [data-range="7d"]').click();
  // history fixture starts at 840; snapshot price 851.99 → up
  await expect(change).toHaveText('+11.99 (1.43%)');
  await expect(change).toHaveAttribute('data-dir', 'up');
  await expect(period).toHaveText('7D');
  await page.locator('#price-chart [data-range="1d"]').click();
  await expect(change).toHaveText('−20.95 (−2.40%)');
  await expect(period).toHaveText('24H');
});

test('the Mining card estimates when the first locked reward matures', async ({ page }) => {
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  const row = page.locator('section[aria-labelledby="h-mining"] .row', { has: page.locator('[data-k="fork.maturity"]') });
  await expect(row.locator('dt')).toHaveText('First 180-day maturity (est.)');
  await expect(row.locator('dd')).toHaveText('Feb 22, 2027'); // the same date as on the Nodes page
  await expect(row.locator('dd')).toHaveAttribute('title', /block 973,440 can be spent from block 999,360/);
});

test('without the node census the maturity date is a dash and the rest of the dashboard works', async ({ page }) => {
  await page.route('**/api/nodes', (r) => r.fulfill({ status: 404, json: { error: 'not found' } }));
  await page.clock.setFixedTime(FRESH);
  await page.goto('/');
  await expect(page.locator('[data-k="mining.subsidy"]')).not.toHaveText('—');
  await expect(page.locator('[data-k="fork.maturity"]')).toHaveText('—');
  await expect(page.locator('#notice-offline')).toBeHidden();
});
