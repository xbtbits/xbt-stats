import { fetchJson } from './http.js';
import { num, nonNeg, validPrice, ValidationError } from './validate.js';
import { EXPLORERS } from './explorer.js';

// Best bid / ask when a market publishes them (order books); null otherwise.
function optionalPrice(v) {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) && n > 0 ? n : null;
}

export function parseNonkyc(tickerId) {
  return (json) => {
    if (!Array.isArray(json)) throw new ValidationError('nonkyc: not an array');
    const t = json.find((x) => x && x.ticker_id === tickerId);
    if (!t) throw new ValidationError(`nonkyc: ${tickerId} missing`);
    return {
      price: validPrice(t.last_price, 'price'),
      volBase: nonNeg(t.base_volume, 'base_volume'),
      volUsd: nonNeg(t.target_volume, 'target_volume'),
      high: validPrice(t.high, 'high'),
      low: validPrice(t.low, 'low'),
      changePct: num(t.change_percent, 'change_percent'),
      bid: optionalPrice(t.bid),
      ask: optionalPrice(t.ask),
    };
  };
}

// AnonKyc public API v1 (no auth; they asked for at most one request a minute, which the cron keeps).
// It publishes no 24h change, so changePct is null: the site works the change out from its own history.
export function parseAnonkyc(tickerId) {
  return (json) => {
    const t = Array.isArray(json?.data) ? json.data.find((x) => x && x.ticker_id === tickerId) : null;
    if (!t) throw new ValidationError(`anonkyc: ${tickerId} missing`);
    return {
      price: validPrice(t.lastPrice, 'price'),
      volBase: nonNeg(t.baseVolume24h, 'baseVolume24h'),
      volUsd: nonNeg(t.quoteVolume24h, 'quoteVolume24h'),
      high: validPrice(t.high24h, 'high'),
      low: validPrice(t.low24h, 'low'),
      changePct: null,
      bid: optionalPrice(t.bestBid),
      ask: optionalPrice(t.bestAsk),
    };
  };
}

// USD-stablecoin markets only (USDT and USDC treated as $1). No BTC-quoted markets.
// Labels use each exchange's own name for the coin (NonKYC renamed BTCB2 to XBT, 2026-12).
// `link`: the market's page, shown on the Converter tab.
// `inPrice: false` would list a market without counting it in the price (too thin).
// Neoxa was removed 2026-12-04: its feed froze at its last price with no trades.
// AnonKyc added 2026-12-17 (public API, outside their Cloudflare check).
// `paused: true` stops fetching a market (not shown, not in the price); delete the flag to bring it back.
// (NonKYC was paused for a few hours on 2026-12-19, then brought back with the explorer tiebreak below.)
export const VENUES = [
  { id: 'nonkyc:XBT_USDT', label: 'NonKYC XBT/USDT', url: 'https://api.nonkyc.io/api/v2/tickers', parse: parseNonkyc('XBT_USDT'), link: 'https://nonkyc.io/market/XBT_USDT' },
  { id: 'anonkyc:XBT_USDC', label: 'AnonKyc XBT/USDC', url: 'https://anonkyc.com/api/v1/market-data?ticker_id=XBT_USDC', parse: parseAnonkyc('XBT_USDC'), link: 'https://anonkyc.com/trade/XBT_USDC' },
];

export async function fetchQuotes(fetchFn, nowMs, venues = VENUES) {
  const ts = Math.floor(nowMs / 1000);
  return Promise.all(venues.filter((v) => !v.paused).map(async (v) => {
    const base = { venue: v.id, label: v.label, link: v.link ?? null, inPrice: v.inPrice !== false };
    try {
      const q = v.parse(await fetchJson(fetchFn, v.url));
      // A dead market can keep publishing its last price; no trades in 24 hours gives it away.
      if (q.volBase === 0) throw new ValidationError(`${v.id}: no trades in 24 hours`);
      return { ...base, ok: true, ts, ...q };
    } catch (err) {
      return { ...base, ok: false, error: err?.message ?? 'failed' };
    }
  }));
}

// Tiebreak reference: the USD price the block explorers publish (mempool's /api/v1/prices).
// It is not a market (no volume, no book, updated about hourly, often in whole dollars, and
// its origin isn't published), so it never sets the price: it only picks between markets
// that disagree. Older than REFERENCE_MAX_AGE, it is ignored.
export const REFERENCE_MAX_AGE = 3 * 3600;

export function parseReference(json) {
  return { usd: validPrice(json?.USD, 'USD'), ts: num(json?.time, 'time') };
}

export async function fetchReference(fetchFn, explorers = EXPLORERS) {
  for (const e of explorers) {
    try {
      return { ...parseReference(await fetchJson(fetchFn, `${e.base}/v1/prices`)), source: e.name };
    } catch {
      // next explorer
    }
  }
  return null;
}

export const freshReference = (ref, nowSec) => (ref && nowSec - ref.ts <= REFERENCE_MAX_AGE ? ref : null);

// A market with less than this share of the 24h volume can't trip "markets disagree" or be
// picked to set the price: a few trades aren't a second opinion. It counts in the average
// only while it is within MAX_SPREAD of the bigger markets, so one odd trade can't move the price.
export const MIN_DISAGREE_SHARE = 0.01;
export const MAX_SPREAD = 0.10;

const spread = (a, b) => Math.abs(a - b) / Math.min(a, b);

// Volume-weighted mean of one field.
function weightedMean(quotes, pick) {
  if (quotes.length === 1) return pick(quotes[0]);
  const weight = (q) => Math.max(q.volUsd, 1);
  return quotes.reduce((sum, q) => sum + pick(q) * weight(q), 0) / quotes.reduce((sum, q) => sum + weight(q), 0);
}

export function aggregate(quotes, reference = null) {
  const ok = quotes.filter((q) => q && q.ok && q.inPrice !== false);
  if (ok.length === 0) return null;
  const volUsd = ok.reduce((s, q) => s + q.volUsd, 0);
  const sizable = ok.filter((q) => q.volUsd >= volUsd * MIN_DISAGREE_SHARE);
  const prices = sizable.map((q) => q.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const top = ok.reduce((a, b) => (b.volUsd > a.volUsd ? b : a));
  const marketsDisagree = spread(min, max) > MAX_SPREAD;
  // When markets disagree, one market sets the price: the one closest to the explorers'
  // reference price, or without a reference the busiest one.
  const pickedBy = !marketsDisagree ? null : reference ? 'reference' : 'volume';
  const lead = pickedBy === 'reference'
    ? sizable.reduce((a, b) => (Math.abs(b.price - reference.usd) < Math.abs(a.price - reference.usd) ? b : a))
    : top;
  const base = marketsDisagree ? lead.price : weightedMean(sizable, (q) => q.price);
  const counted = ok.filter((q) => sizable.includes(q) || spread(q.price, base) <= MAX_SPREAD);
  // 24h change: only markets that publish one (AnonKyc doesn't), weighted the same way.
  const withChange = counted.filter((q) => Number.isFinite(q.changePct));
  const weightedChange = withChange.length === 0 ? null : weightedMean(withChange, (q) => q.changePct);
  const leadChange = Number.isFinite(lead.changePct) ? lead.changePct : weightedChange;
  return {
    price: marketsDisagree ? lead.price : weightedMean(counted, (q) => q.price),
    marketsDisagree,
    pickedBy,
    picked: marketsDisagree ? lead.label : null,
    reference: reference ? { usd: reference.usd, source: reference.source ?? null, at: reference.ts * 1000 } : null,
    volBase: ok.reduce((s, q) => s + q.volBase, 0),
    volUsd,
    high: lead.high,
    low: lead.low,
    changePct: marketsDisagree ? leadChange : weightedChange,
    venues: counted.map((q) => ({ label: q.label, price: q.price, volUsd: q.volUsd })),
  };
}
