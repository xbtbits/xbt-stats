import { fetchJson } from './http.js';
import { num, nonNeg, validPrice, ValidationError } from './validate.js';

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
// NonKYC paused 2026-12-19: the two markets were more than 10% apart, and Chris chose AnonKyc for now.
export const VENUES = [
  { id: 'nonkyc:XBT_USDT', paused: true, label: 'NonKYC XBT/USDT', url: 'https://api.nonkyc.io/api/v2/tickers', parse: parseNonkyc('XBT_USDT'), link: 'https://nonkyc.io/market/XBT_USDT' },
  { id: 'anonkyc:XBT_USDC', label: 'AnonKyc XBT/USDC', url: 'https://anonkyc.com/api/v1/market-data?ticker_id=XBT_USDC', parse: parseAnonkyc('XBT_USDC'), link: 'https://anonkyc.com/trade/XBT_USDC' },
];

export const ACTIVE_VENUES = VENUES.filter((v) => !v.paused);

export async function fetchQuotes(fetchFn, nowMs, venues = ACTIVE_VENUES) {
  const ts = Math.floor(nowMs / 1000);
  return Promise.all(venues.map(async (v) => {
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

export function aggregate(quotes) {
  const ok = quotes.filter((q) => q && q.ok && q.inPrice !== false);
  if (ok.length === 0) return null;
  const prices = ok.map((q) => q.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const top = ok.reduce((a, b) => (b.volUsd > a.volUsd ? b : a));
  const marketsDisagree = ok.length > 1 && (max - min) / min > 0.10;
  const weights = ok.map((q) => Math.max(q.volUsd, 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const weighted = (pick) => (ok.length === 1
    ? pick(ok[0])
    : ok.reduce((sum, q, i) => sum + pick(q) * weights[i], 0) / totalWeight);
  // 24h change: only markets that publish one (AnonKyc doesn't), weighted the same way.
  const withChange = ok.map((q, i) => [q, weights[i]]).filter(([q]) => Number.isFinite(q.changePct));
  const changeWeight = withChange.reduce((a, [, w]) => a + w, 0);
  const weightedChange = withChange.length === 0 ? null
    : withChange.reduce((sum, [q, w]) => sum + q.changePct * w, 0) / changeWeight;
  const topChange = Number.isFinite(top.changePct) ? top.changePct : weightedChange;
  return {
    price: marketsDisagree ? top.price : weighted((q) => q.price),
    marketsDisagree,
    volBase: ok.reduce((s, q) => s + q.volBase, 0),
    volUsd: ok.reduce((s, q) => s + q.volUsd, 0),
    high: top.high,
    low: top.low,
    changePct: marketsDisagree ? topChange : weightedChange,
    venues: ok.map((q) => ({ label: q.label, price: q.price, volUsd: q.volUsd })),
  };
}
