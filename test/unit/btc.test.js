import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchBtc, parseBtcPrice, BTC_SOURCES } from '../../worker/src/btc.js';
import { ALLOWED_ORIGINS } from '../../worker/src/http.js';
import { createWorker } from '../../worker/src/index.js';
import { fakeFetch } from '../helpers/fake-fetch.js';

const NOW = 1_791_660_030_000;
const [COINBASE, KRAKEN] = BTC_SOURCES.map((s) => s.url);
const coinbase = (over = {}) => ({ data: { amount: '47663.87', base: 'BTC', currency: 'USD', ...over } });
const kraken = { error: [], result: { XXBTZUSD: { c: ['47666.10000', '0.00014383'] } } };

test('both BTC price sources are on the outbound allowlist', () => {
  for (const s of BTC_SOURCES) assert.ok(ALLOWED_ORIGINS.has(new URL(s.url).origin), s.url);
});

test('reads Coinbase first and leaves Kraken alone', async () => {
  const fetchFn = fakeFetch({ [COINBASE]: coinbase(), [KRAKEN]: kraken });
  assert.deepEqual(await fetchBtc(fetchFn, NOW), { usd: 47663.87, source: 'Coinbase', updatedAt: NOW });
  assert.deepEqual(fetchFn.calls, [COINBASE]);
});

test('falls back to Kraken when Coinbase is down or its answer is wrong', async () => {
  for (const bad of [{ status: 500, body: 'down' }, {}, coinbase({ amount: '0' }), coinbase({ amount: null }), coinbase({ base: 'ETH' }), coinbase({ currency: 'EUR' })]) {
    assert.deepEqual(await fetchBtc(fakeFetch({ [COINBASE]: bad, [KRAKEN]: kraken }), NOW), { usd: 47666.1, source: 'Kraken', updatedAt: NOW });
  }
});

test('parseBtcPrice takes only a positive plain number as text', () => {
  assert.equal(parseBtcPrice('47663.87'), 47663.87);
  for (const bad of [undefined, null, '', '-1', '0', 'abc', '1e5', 47663.87]) assert.throws(() => parseBtcPrice(bad), /btc/, String(bad));
});

test('/api/btc is cached 60 s, and 503 when both sources are down', async () => {
  const env = { DB: null, ASSETS: null };
  const ctx = { waitUntil: () => {} };
  const get = (worker) => worker.fetch(new Request('https://xbt.test/api/btc'), env, ctx);
  const fetchFn = fakeFetch({ [COINBASE]: coinbase() });
  const up = createWorker({ fetchFn, now: () => NOW });
  const res = await get(up);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=60');
  assert.deepEqual(await res.json(), { usd: 47663.87, source: 'Coinbase', updatedAt: NOW });
  await get(up);
  assert.equal(fetchFn.calls.length, 1);
  const { error } = console;
  console.error = () => {};
  try {
    assert.equal((await get(createWorker({ fetchFn: fakeFetch({}), now: () => NOW }))).status, 503);
  } finally {
    console.error = error;
  }
});
