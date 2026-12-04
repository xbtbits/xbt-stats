import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNonkyc, fetchQuotes, aggregate } from '../../worker/src/price.js';
import { fakeFetch } from '../helpers/fake-fetch.js';
import { nonkycBody, NONKYC_URL } from '../helpers/price-fixture.js';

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

test('the price comes from NonKYC XBT/USDT, linked to its market page', async () => {
  const quotes = await fetchQuotes(fakeFetch({ [NONKYC_URL]: nonkycBody() }), 1_791_660_000_000);
  assert.deepEqual(quotes.map((q) => [q.venue, q.label, q.ok, q.inPrice, q.link, q.ts]), [
    ['nonkyc:XBT_USDT', 'NonKYC XBT/USDT', true, true, 'https://nonkyc.io/market/XBT_USDT', 1_791_660_000],
  ]);
  assert.equal(aggregate(quotes).price, 849.52);
});

test('a missing pair fails the market', async () => {
  const body = nonkycBody().filter((t) => t.ticker_id !== 'XBT_USDT');
  const [q] = await fetchQuotes(fakeFetch({ [NONKYC_URL]: body }), 0);
  assert.equal(q.ok, false);
  assert.match(q.error, /XBT_USDT missing/);
  assert.equal(aggregate([q]), null);
});

test('a market with no trades in 24 hours is kept out of the price', async () => {
  // A dead exchange can keep publishing its last price; zero volume gives it away.
  const body = nonkycBody();
  Object.assign(usdt(body), { base_volume: '0', target_volume: '0' });
  const [q] = await fetchQuotes(fakeFetch({ [NONKYC_URL]: body }), 0);
  assert.equal(q.ok, false);
  assert.match(q.error, /no trades/);
});

test('aggregate is volume-weighted when markets agree', async () => {
  const quotes = [...await fetchQuotes(fakeFetch({ [NONKYC_URL]: nonkycBody() }), 0), other()];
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
  const quotes = [...await fetchQuotes(fakeFetch({ [NONKYC_URL]: nonkycBody() }), 0), other({ price: 1000 })];
  const agg = aggregate(quotes);
  assert.equal(agg.marketsDisagree, true);
  assert.equal(agg.price, 849.52);
  assert.equal(agg.changePct, -3);
});

test('a display-only market cannot move the price or trip "markets disagree"', async () => {
  const quotes = [...await fetchQuotes(fakeFetch({ [NONKYC_URL]: nonkycBody() }), 0), other({ price: 2000, inPrice: false })];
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
  const [q] = await fetchQuotes(fakeFetch({ [NONKYC_URL]: body }), 0);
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
