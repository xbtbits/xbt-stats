import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRank, fetchRank, freshRank, RANK_URL, RANK_MAX_AGE, RANK_MAX_BYTES } from '../../worker/src/rank.js';
import { runPriceJob } from '../../worker/src/index.js';
import { getJson } from '../../worker/src/store.js';
import { buildPrice } from '../../worker/src/snapshot.js';
import { fakeD1 } from '../helpers/fake-d1.js';
import { fakeFetch } from '../helpers/fake-fetch.js';
import { nonkycBody, NONKYC_URL, anonkycBody, ANONKYC_URL } from '../helpers/price-fixture.js';

const body = (rank = 18, symbol = 'xbt') => ({ supply: { supply: 20147418.75 }, rank, coin: { symbol, rank } });

test('parseRank reads XBT\'s place and rejects anything that is not one', () => {
  assert.equal(parseRank(body()), 18);
  assert.equal(parseRank(body(1)), 1);
  for (const bad of [null, {}, body(0), body(-3), body(18.5), body('18th'), body(null), body(1_000_000), body(18, 'btc')]) {
    assert.throws(() => parseRank(bad), /rank/);
  }
});

test('fetchRank stamps the time, and is null when TrueCap is down, wrong or far too big', async () => {
  assert.deepEqual(await fetchRank(fakeFetch({ [RANK_URL]: body() }), 100), { place: 18, ts: 100 });
  assert.equal(await fetchRank(fakeFetch({}), 100), null);
  assert.equal(await fetchRank(fakeFetch({ [RANK_URL]: { status: 200, body: '<html>' } }), 100), null);
  assert.equal(await fetchRank(fakeFetch({ [RANK_URL]: { status: 200, body: JSON.stringify({ ...body(), pad: 'x'.repeat(RANK_MAX_BYTES) }) } }), 100), null);
});

test('freshRank drops a rank older than the limit', () => {
  const r = { place: 18, ts: 0 };
  assert.equal(freshRank(r, RANK_MAX_AGE), 18);
  assert.equal(freshRank(r, RANK_MAX_AGE + 1), null);
  assert.equal(freshRank(null, 0), null);
  assert.equal(freshRank(undefined, 0), null);
});

test('the price job reads the rank every 5th minute, keeps it in between, and hides it once it is old', async () => {
  const at = Date.UTC(2026, 11, 22, 12, 10, 0);
  const routes = { [NONKYC_URL]: nonkycBody(), [ANONKYC_URL]: anonkycBody(), [RANK_URL]: body() };
  const fetchFn = fakeFetch(routes);
  const db = fakeD1();
  await runPriceJob({ fetchFn, db, nowMs: at });
  assert.deepEqual((await getJson(db, 'price:summary')).rank, { place: 18, ts: at / 1000 });
  assert.equal((await buildPrice(db, at, null)).rank, 18);

  await runPriceJob({ fetchFn, db, nowMs: at + 60_000 });
  assert.equal(fetchFn.calls.filter((u) => u === RANK_URL).length, 1);
  assert.equal((await buildPrice(db, at + 60_000, null)).rank, 18);

  // TrueCap goes down: the price carries on, the rank stays for a while, then goes.
  const down = fakeFetch({ [NONKYC_URL]: nonkycBody(), [ANONKYC_URL]: anonkycBody() });
  await runPriceJob({ fetchFn: down, db, nowMs: at + 300_000 });
  const price = await buildPrice(db, at + 300_000, null);
  assert.equal(price.rank, 18);
  assert.ok(price.usd > 0);
  assert.equal((await buildPrice(db, at + (RANK_MAX_AGE + 60) * 1000, null)).rank, null);
});
