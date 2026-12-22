# XBT Stats

Live statistics for XBT, the Bitcoin BLAKE2b chain: price, blocks, mining, difficulty, fees, mempool, supply, halving and nodes.

**Site:** https://xbtstats.com

Free, ad-free and tracker-free. No cookies, no analytics, no accounts.

## Where the numbers come from

- **Chain data:** public mempool explorers for the BLAKE2b chain ([mempool.guide](https://mempool.guide), cross-checked against [mempool.kilombino.com](https://mempool.kilombino.com)).
- **Price:** the NonKYC XBT/USDT and AnonKyc XBT/USDC markets (USDT and USDC counted as $1), averaged by 24-hour volume. If they differ by more than 10%, the market closest to the block explorer's published USD price is used alone (the busier market when there is no recent explorer price). A market with under 1% of the combined volume can't trigger this; it is left out of the price while it is more than 10% off. A market with no trades in 24 hours is left out. No BTC-quoted pairs.
- **Rank:** XBT's place by market cap on TrueCap (CoinGecko's list with XBT added at its full mined supply). Hidden when there is no recent answer.
- **Node counts:** the [B2B Node Census](https://github.com/LionThunderFingers/Bitcoin-Node-census). The site shows counts only, never node addresses.
- **SPM (SHA256) in the converter:** whole BTC at the live BTC price from Coinbase, with Kraken as backup. Never used for XBT's own price.
- **World currencies:** daily exchange rates from [ExchangeRate-API](https://www.exchangerate-api.com), with the public-domain [Currency API](https://github.com/fawazahmed0/exchange-api) as backup.

Every number shows how old it is. If a source stops answering, the site keeps the last good data and labels it.

Your browser only talks to xbtstats.com. A Cloudflare Worker fetches the sources, caches them and records price history in a D1 database.

## How it is built

- `site/`: plain HTML, CSS and JavaScript. No framework, no build step. Charts use [uPlot](https://github.com/leeoniya/uPlot), self-hosted with the fonts.
- `worker/`: the Cloudflare Worker. It serves the site and the `/api/*` endpoints, and a cron runs every minute to record prices and refresh the snapshot.
- `test/`: unit tests (Node's built-in runner) and browser tests (Playwright).
- `scripts/`: icon and link-preview image generators, and a live smoke check.

## Run it locally

Needs Node 24 or newer.

```bash
npm install
npx playwright install chromium
npm test                # unit tests
npm run test:browser    # browser tests against fixtures
```

For a local preview with the Worker, see [docs/deploy.md](docs/deploy.md).

## Deploy your own

[docs/deploy.md](docs/deploy.md) covers the Cloudflare account, D1 database, deploy and checks.

## API

The site's own JSON endpoints are public and read-only:

- `GET /api/snapshot`: everything on the dashboard (refreshed every minute, cached 30 s).
- `GET /api/history?series=<name>&range=<range>`: chart data. Series: `price`, `hashrate`, `difficulty`, `fees`, `mempool`, `blocksize`, `pools`.
- `GET /api/nodes`: node counts from the census.
- `GET /api/block`: data found in the newest block (OP_RETURN and inscriptions).
- `GET /api/fx`: USD exchange rates for the world-currencies card.
- `GET /api/btc`: BTC price in USD for the converter's SPM (SHA256) field.
- `GET /api/health`: data freshness.

Please cache on your side and keep requests modest.

## Support

If you find it useful, a donation in XBT helps keep it running:

`bc1q0m70hu6z59l2kffwwk0sfdd0f94z9y6gjzta2s`

## License

MIT. See [LICENSE](LICENSE).

Not financial advice. Data is provided as is. XBT is not BTC: they are separate coins on separate chains.
