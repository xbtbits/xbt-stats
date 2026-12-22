// Pure helpers for the converter: parsing what people type, converting between
// XBT, bits (100 sats, BIP 176) and USD, and formatting the results. No DOM in here.
const BITS_PER_XBT = 1e6;
const MAX = { xbt: 21_000_000, bits: 2.1e13, spm: 21_000_000, usd: 1e13 };

const xbtFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 8 });
const wholeFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const centsFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Digits with one optional decimal point; thousands commas and spaces are ignored.
export function parseAmount(text) {
  if (typeof text !== 'string') return null;
  const t = text.replace(/[,\s]/g, '');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export const xbtToBits = (x) => Math.round(x * 1e8) / 100; // to the whole sat
export const bitsToXbt = (b) => b / BITS_PER_XBT;
export const xbtToUsd = (x, price) => x * price;
export const usdToXbt = (u, price) => u / price;

export const formatXbt = (x) => xbtFmt.format(x);
export const formatBits = (b) => (Number.isInteger(b) ? wholeFmt : centsFmt).format(b); // 1,000,000 or 1,173.73
export const formatUsd = (u) => centsFmt.format(u);

// field is 'xbt' | 'bits' | 'spm' | 'usd'. Returns all the numbers, or { error } when the input is over its
// limit. `spm` is whole BTC (the SHA256 chain), left out without a BTC price.
export function convertFrom(field, value, price, btcPrice = null) {
  if (!(value <= MAX[field])) return { error: 'Too large' };
  const xbt = {
    xbt: () => value,
    bits: () => bitsToXbt(value),
    spm: () => usdToXbt(value * btcPrice, price),
    usd: () => usdToXbt(value, price),
  }[field]();
  const all = { xbt, bits: xbtToBits(xbt), usd: xbtToUsd(xbt, price) };
  if (btcPrice > 0) all.spm = all.usd / btcPrice;
  return { ...all, [field]: value }; // what was typed comes back exactly
}

// One XBT in a currency, with its usual symbol (en-US style: €, £, CA$, CHF …):
// whole units from 1,000 up, cents below. As [kind, text] pieces, kind 'symbol' or
// 'text', so the page can draw the symbol in another font; null if not a positive number.
export function fiatParts(amount, code) {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const digits = amount >= 1000 ? 0 : 2;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits })
    .formatToParts(amount).map((p) => [p.type === 'currency' ? 'symbol' : 'text', p.value]);
}

export function formatFiat(amount, code) {
  return fiatParts(amount, code)?.map(([, v]) => v).join('') ?? '—';
}

// Bits (100 sats) one unit of a currency buys, to the whole sat, given the XBT price in USD and
// USD -> currency rate.
export function bitsPerUnit(priceUsd, rate) {
  if (!(priceUsd > 0) || !(rate > 0)) return null;
  return Math.floor(1e8 / (priceUsd * rate)) / 100;
}
