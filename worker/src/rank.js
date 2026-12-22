import { fetchBytes } from './http.js';
import { ValidationError } from './validate.js';

// XBT's place by market cap, from TrueCap: CoinGecko's list (stablecoins and tokens included)
// with XBT added at its full mined supply. Only the place is used, never TrueCap's price.
// `/api/xbt` (about 100 kB) has it; the full list is over 1 MB, too heavy for a cron run.
export const RANK_URL = 'https://truecap.net/api/xbt';
export const RANK_MAX_AGE = 3600; // seconds; an older place is not shown
export const RANK_MAX_BYTES = 500_000;

export function parseRank(json) {
  const place = json?.rank;
  if (json?.coin?.symbol !== 'xbt' || !Number.isInteger(place) || place < 1 || place > 99_999) {
    throw new ValidationError('truecap: no rank for XBT');
  }
  return place;
}

// { place, ts } or null. Never throws: the price must not depend on it.
export async function fetchRank(fetchFn, nowSec) {
  try {
    const bytes = await fetchBytes(fetchFn, RANK_URL, { timeoutMs: 5000, maxBytes: RANK_MAX_BYTES });
    return { place: parseRank(JSON.parse(new TextDecoder().decode(bytes))), ts: nowSec };
  } catch {
    return null;
  }
}

export const freshRank = (rank, nowSec) => (rank && nowSec - rank.ts <= RANK_MAX_AGE ? rank.place : null);
