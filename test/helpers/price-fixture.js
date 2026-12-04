export const NONKYC_URL = 'https://api.nonkyc.io/api/v2/tickers';

export function nonkycBody() {
  return [
    { ticker_id: 'XBT_BTC', base_currency: 'XBT', target_currency: 'BTC', last_price: '0.01025411', base_volume: '728.6116', target_volume: '7.8360', high: '0.0115', low: '0.0099', change_percent: '-2.75' },
    { ticker_id: 'XBT_USDT', base_currency: 'XBT', target_currency: 'USDT', last_price: '849.52', base_volume: '862.1255', target_volume: '766921.9755', high: '930', low: '839.07', change_percent: '-3.00', bid: '847.10', ask: '851.30' },
  ];
}
