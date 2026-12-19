import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNonkyc, parseAnonkyc, fetchQuotes, aggregate, VENUES } from '../../worker/src/price.js';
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

test('while NonKYC is paused, only AnonKyc is fetched and it alone sets the price', async () => {
  const fetchFn = fakeFetch({ [NONKYC_URL]: nonkycBody(), [ANONKYC_URL]: anonkycBody() });
  const quotes = await fetchQuotes(fetchFn, 0);
  assert.deepEqual(quotes.map((q) => q.venue), ['anonkyc:XBT_USDC']);
  assert.equal(fetchFn.calls.includes(NONKYC_URL), false);
  const agg = aggregate(quotes);
  assert.equal(agg.price, 845);
  assert.equal(agg.marketsDisagree, false);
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
  const agg = aggregate([other({ changePct: null, volUsd: 900000 }), other({ venue: 'test:C', label: 'Test C', price: 1000, volUsd: 10, changePct: 2 })]);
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
