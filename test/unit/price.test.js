import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNonkyc, parseAnonkyc, fetchQuotes, aggregate, fetchReference, freshReference, VENUES } from '../../worker/src/price.js';
import { fakeFetch } from '../helpers/fake-fetch.js';
import { nonkycBody, NONKYC_URL, anonkycBody, ANONKYC_URL } from '../helpers/price-fixture.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const usdt = (body) => body.find((t) => t.ticker_id === 'XBT_USDT');
// A second, made-up market, for the multi-market rules in aggregate().
const other = (fields) => ({
  ok: true, venue: 'test:B', label: 'Test B', inPrice: true, price: 858, volBase: 339.05801216, volUsd: 314650.22834067, high: 1087, low: 835.2, changePct: -3.878792478006718, ...fields,
});

test('the parser picks the USD-stablecoin pair only', () => {
  assert.deepEqual(parseNonkyc('XBT_USDT')(nonkycBody()), {
    price: 849.52, volBase: 862.1255, volUsd: 766921.9755, high: 930, low: 839.07, changePct: -3, bid: 847.1, ask: 851.3,
  });
});

test('the AnonKyc parser reads the XBT/USDC pair, with no 24h change of its own', () => {
  assert.deepEqual(parseAnonkyc('XBT_USDC')(anonkycBody()), {
    price: 845, volBase: 10, volUsd: 8450, high: 860, low: 830, changePct: null, bid: 840, ask: 850,
  });
  assert.throws(() => parseAnonkyc('XBT_USDC')({ timestamp: 1, data: [] }), /XBT_USDC missing/);
  assert.throws(() => parseAnonkyc('XBT_USDC')({ message: 'Origin not allowed' }), /XBT_USDC missing/);
});

test('a paused market is not fetched and cannot set the price', async () => {
  const fetchFn = fakeFetch({ [NONKYC_URL]: nonkycBody(), [ANONKYC_URL]: anonkycBody() });
  const quotes = await fetchQuotes(fetchFn, 0, [{ ...VENUES[0], paused: true }, VENUES[1]]);
  assert.deepEqual(quotes.map((q) => q.venue), ['anonkyc:XBT_USDC']);
  assert.equal(fetchFn.calls.includes(NONKYC_URL), false);
  assert.equal(aggregate(quotes).price, 845);
});

test('no market is paused: NonKYC and AnonKyc are both fetched by default', async () => {
  const quotes = await fetchQuotes(fakeFetch({ [NONKYC_URL]: nonkycBody(), [ANONKYC_URL]: anonkycBody() }), 0);
  assert.deepEqual(quotes.map((q) => q.venue), ['nonkyc:XBT_USDT', 'anonkyc:XBT_USDC']);
});

// Today's case: a busy market and a thin one more than 10% apart.
const busy = () => other({ venue: 'test:busy', label: 'Busy', price: 220, volUsd: 700000 });
const thin = () => other({ venue: 'test:thin', label: 'Thin', price: 293, volUsd: 19000, high: 305, low: 197, changePct: null });

test('when markets disagree, the one closest to the explorers\' price sets it, even if it is the thinner one', () => {
  const agg = aggregate([busy(), thin()], { usd: 290, ts: 0, source: 'mempool.guide' });
  assert.equal(agg.marketsDisagree, true);
  assert.equal(agg.pickedBy, 'reference');
  assert.equal(agg.picked, 'Thin');
  assert.equal(agg.price, 293);
  assert.deepEqual([agg.high, agg.low], [305, 197]); // from the chosen market
  assert.deepEqual(agg.reference, { usd: 290, source: 'mempool.guide', at: 0 });
});

test('the explorers\' price can confirm the busier market', () => {
  const agg = aggregate([busy(), thin()], { usd: 225, ts: 0, source: 'mempool.guide' });
  assert.equal(agg.picked, 'Busy');
  assert.equal(agg.price, 220);
});

// 2026-12-22: AnonKyc had 0.2% of the volume and was often more than 10% away.
const tiny = (price) => other({ venue: 'test:tiny', label: 'Tiny', price, volUsd: 1400, changePct: 50 });

test('a market with under 1% of the volume counts in the average while it is within 10%', () => {
  const agg = aggregate([busy(), tiny(230)]);
  assert.equal(agg.marketsDisagree, false);
  close(agg.price, (220 * 700000 + 230 * 1400) / 701400);
  assert.deepEqual(agg.venues.map((v) => v.label), ['Busy', 'Tiny']);
});

test('a market with under 1% of the volume and more than 10% away cannot move the price or trip "markets disagree"', () => {
  for (const price of [293, 22000, 0.01]) {
    const agg = aggregate([tiny(price), busy()], { usd: price, ts: 0, source: 'mempool.guide' });
    assert.deepEqual([agg.marketsDisagree, agg.pickedBy, agg.picked], [false, null, null]);
    assert.equal(agg.price, 220);
    close(agg.changePct, busy().changePct);
    assert.deepEqual([agg.high, agg.low], [busy().high, busy().low]);
    assert.deepEqual(agg.venues.map((v) => v.label), ['Busy']);
    assert.equal(agg.volUsd, 701400); // its trades are still real volume
  }
});

test('exactly 1% of the volume is enough to disagree', () => {
  const at = (volUsd) => aggregate([other({ price: 220, volUsd: 990000 }), other({ label: 'Edge', price: 293, volUsd })]).marketsDisagree;
  assert.equal(at(10000), true);
  assert.equal(at(9999), false);
});

test('when bigger markets disagree, a market with under 1% of the volume cannot be picked', () => {
  const agg = aggregate([busy(), other({ label: 'Second', price: 260, volUsd: 300000 }), tiny(290)], { usd: 290, ts: 0, source: 'x' });
  assert.equal(agg.marketsDisagree, true);
  assert.equal(agg.picked, 'Second');
});

test('without the explorers\' price, disagreeing markets fall back to the busiest', () => {
  const agg = aggregate([thin(), busy()]);
  assert.equal(agg.pickedBy, 'volume');
  assert.equal(agg.picked, 'Busy');
  assert.equal(agg.price, 220);
});

test('the explorers\' price never moves a price when markets agree', () => {
  const agg = aggregate([busy(), other({ venue: 'test:near', label: 'Near', price: 225, volUsd: 700000 })], { usd: 500, ts: 0, source: 'x' });
  assert.equal(agg.marketsDisagree, false);
  assert.equal(agg.pickedBy, null);
  assert.equal(agg.price, 222.5);
});

test('the explorers\' price comes from the first explorer that answers, and goes stale after 3 hours', async () => {
  const GUIDE = 'https://mempool.guide/api/v1/prices';
  const KILO = 'https://mempool.kilombino.com/api/v1/prices';
  assert.deepEqual(await fetchReference(fakeFetch({ [GUIDE]: { time: 100, USD: 225, EUR: 210 }, [KILO]: { time: 100, USD: 223 } })),
    { usd: 225, ts: 100, source: 'mempool.guide' });
  assert.deepEqual(await fetchReference(fakeFetch({ [GUIDE]: { time: 100, USD: -1 }, [KILO]: { time: 100, USD: 223 } })),
    { usd: 223, ts: 100, source: 'mempool.kilombino.com' });
  assert.equal(await fetchReference(fakeFetch({})), null);
  const ref = { usd: 225, ts: 0 };
  assert.equal(freshReference(ref, 3 * 3600), ref);
  assert.equal(freshReference(ref, 3 * 3600 + 1), null);
  assert.equal(freshReference(null, 0), null);
});

test('with every market on, the price comes from NonKYC XBT/USDT and AnonKyc XBT/USDC, each linked to its market page', async () => {
  const quotes = await fetchQuotes(fakeFetch({ [NONKYC_URL]: nonkycBody(), [ANONKYC_URL]: anonkycBody() }), 1_791_660_000_000, VENUES);
  assert.deepEqual(quotes.map((q) => [q.venue, q.label, q.ok, q.inPrice, q.link, q.ts]), [
    ['nonkyc:XBT_USDT', 'NonKYC XBT/USDT', true, true, 'https://nonkyc.io/market/XBT_USDT', 1_791_660_000],
    ['anonkyc:XBT_USDC', 'AnonKyc XBT/USDC', true, true, 'https://anonkyc.com/trade/XBT_USDC', 1_791_660_000],
  ]);
  const agg = aggregate(quotes);
  // Volume-weighted: (849.52 * 766921.9755 + 845 * 8450) / (766921.9755 + 8450)
  close(agg.price, (849.52 * 766921.9755 + 845 * 8450) / (766921.9755 + 8450));
  // AnonKyc publishes no 24h change, so only NonKYC's counts.
  close(agg.changePct, -3);
  assert.deepEqual(agg.venues.map((v) => v.label), ['NonKYC XBT/USDT', 'AnonKyc XBT/USDC']);
});

test('when NonKYC fails, AnonKyc alone carries the price and the 24h change is unknown', async () => {
  const quotes = await fetchQuotes(fakeFetch({ [ANONKYC_URL]: anonkycBody() }), 0, VENUES);
  assert.deepEqual(quotes.map((q) => q.ok), [false, true]);
  const agg = aggregate(quotes);
  assert.equal(agg.price, 845);
  assert.equal(agg.changePct, null);
});

test('when the busier market has no 24h change and markets disagree, the change falls back', () => {
  const agg = aggregate([other({ changePct: null, volUsd: 900000 }), other({ venue: 'test:C', label: 'Test C', price: 1000, volUsd: 90000, changePct: 2 })]);
  assert.equal(agg.marketsDisagree, true);
  assert.equal(agg.price, 858);
  assert.equal(agg.changePct, 2);
});

test('a missing pair fails the market', async () => {
  const body = nonkycBody().filter((t) => t.ticker_id !== 'XBT_USDT');
  const [q] = await fetchQuotes(fakeFetch({ [NONKYC_URL]: body }), 0, VENUES);
  assert.equal(q.ok, false);
  assert.match(q.error, /XBT_USDT missing/);
  assert.equal(aggregate([q]), null);
});

test('a market with no trades in 24 hours is kept out of the price', async () => {
  // A dead exchange can keep publishing its last price; zero volume gives it away.
  const body = nonkycBody();
  Object.assign(usdt(body), { base_volume: '0', target_volume: '0' });
  const [q] = await fetchQuotes(fakeFetch({ [NONKYC_URL]: body }), 0, VENUES);
  assert.equal(q.ok, false);
  assert.match(q.error, /no trades/);
});

test('aggregate is volume-weighted when markets agree', async () => {
  const quotes = [...await fetchQuotes(fakeFetch({ [NONKYC_URL]: nonkycBody() }), 0, VENUES), other()];
  const agg = aggregate(quotes);
  close(agg.price, 851.9869956632151);
  close(agg.changePct, -3.2556576924656353);
  close(agg.volUsd, 1081572.20384067);
  close(agg.volBase, 1201.18351216);
  assert.equal(agg.marketsDisagree, false);
  assert.equal(agg.high, 930); // from the highest-volume market
  assert.equal(agg.low, 839.07);
});

test('aggregate uses the highest-volume market when markets differ by more than 10%', async () => {
  const quotes = [...await fetchQuotes(fakeFetch({ [NONKYC_URL]: nonkycBody() }), 0, VENUES), other({ price: 1000 })];
  const agg = aggregate(quotes);
  assert.equal(agg.marketsDisagree, true);
  assert.equal(agg.price, 849.52);
  assert.equal(agg.changePct, -3);
});

test('a display-only market cannot move the price or trip "markets disagree"', async () => {
  const quotes = [...await fetchQuotes(fakeFetch({ [NONKYC_URL]: nonkycBody() }), 0, VENUES), other({ price: 2000, inPrice: false })];
  const agg = aggregate(quotes);
  assert.equal(agg.price, 849.52);
  assert.equal(agg.marketsDisagree, false);
  assert.deepEqual(agg.venues.map((v) => v.label), ['NonKYC XBT/USDT']);
});

test('aggregate returns null when nothing is ok', () => {
  assert.equal(aggregate([{ ok: false }]), null);
  assert.equal(aggregate([]), null);
});

test('junk price fails the market', async () => {
  const body = nonkycBody();
  usdt(body).last_price = '0';
  const [q] = await fetchQuotes(fakeFetch({ [NONKYC_URL]: body }), 0, VENUES);
  assert.equal(q.ok, false);
});

test('a bid or ask that is missing, zero or not a number becomes null', () => {
  const body = nonkycBody();
  usdt(body).bid = '';
  usdt(body).ask = '0';
  const t = parseNonkyc('XBT_USDT')(body);
  assert.equal(t.bid, null);
  assert.equal(t.ask, null);
});
