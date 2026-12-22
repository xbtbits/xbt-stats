import { fetchJson, UpstreamError } from './http.js';
import { ValidationError } from './validate.js';

// The US dollar price of BTC (the SHA256 chain), for one field of the converter only.
// Never used for XBT's own price.
export const BTC_SOURCES = [
  { name: 'Coinbase', url: 'https://api.coinbase.com/v2/prices/BTC-USD/spot', parse: (d) => (d?.data?.base === 'BTC' && d.data.currency === 'USD' ? d.data.amount : null) },
  { name: 'Kraken', url: 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD', parse: (d) => d?.result?.XXBTZUSD?.c?.[0] }, // Kraken's own code for BTC is XBT
];

// Both send the price as text, like "47663.87".
export function parseBtcPrice(text) {
  const usd = typeof text === 'string' && /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
  if (!Number.isFinite(usd) || usd <= 0) throw new ValidationError('btc: bad price');
  return usd;
}

export async function fetchBtc(fetchFn, nowMs) {
  for (const src of BTC_SOURCES) {
    try {
      return { usd: parseBtcPrice(src.parse(await fetchJson(fetchFn, src.url))), source: src.name, updatedAt: nowMs };
    } catch {
      // try the next source
    }
  }
  throw new UpstreamError('all BTC price sources failed');
}
