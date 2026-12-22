# Deploying XBT Stats

## One-time setup (owner)
1. Create a Cloudflare account with a dedicated email address. Turn on two-factor authentication or a passkey.
2. On this machine run `npx wrangler login` and approve in the browser.
3. Run `npx playwright install chromium` once, before the browser tests.
4. For a local preview, run `npx wrangler d1 execute xbt-stats --local --file=worker/schema.sql` once, then `npm run dev`.

## Create the database
```bash
npx wrangler d1 create xbt-stats
```
Copy the printed `database_id` into `wrangler.toml` (replacing the zeros), then:
```bash
npx wrangler d1 execute xbt-stats --remote --file=worker/schema.sql
```

## Deploy
```bash
npm test && npm run test:browser && npm run smoke:live
npx wrangler deploy
```
Wrangler prints the address, `https://xbt-stats.<account>.workers.dev`.

Worker errors: observability is off, so nothing is stored. Run `npx wrangler tail` to watch errors as they happen.

Note: the Cloudflare Cache API does not store responses on `*.workers.dev`. Until a custom domain is attached, only the in-memory 30-second cache works, which is fine at low traffic.

## Verify (about 15 minutes after the first deploy)
- `curl -s https://<address>/api/health`: `"ok": true` once the cron has run and a snapshot has been built. The cron fires every minute: the price job runs on every run, and the chain refresh (snapshot rebuild) runs every 5 minutes (when the UTC minute is a multiple of 5).
- Open the site on a phone and a computer. The price appears after the first cron run: the price job also maintains a one-row price summary in D1, so the price shows up about a minute after deploy.
- The first cron run also imports older price history once from Neoxa daily and hourly candles; the kv row `backfill:v1` records when. Check it with `npx wrangler d1 execute xbt-stats --remote --command "SELECT v FROM kv WHERE k = 'backfill:v1'"`. If it is missing after a few minutes, `npx wrangler tail` shows `backfill failed` with the reason; it retries at most once every 15 minutes and gives up after 20 failed attempts (`backfill gave up …` in the log; kv row `backfill:attempts` holds the count). To retry after that, delete `backfill:attempts`.
- Check the security headers: `curl -sI https://<address>/ | grep -iE 'content-security-policy|referrer-policy'`.
- Request every history series and range once while `npx wrangler tail` runs in another terminal. Any 503 or error 1102 means that series needs narrowing:
  ```bash
  for s in hashrate difficulty fees mempool blocksize; do for r in 1d 7d 1m 3m ytd 1y 5y 10y all; do curl -s -o /dev/null -w "$s $r %{http_code}\n" "https://<address>/api/history?series=$s&range=$r"; done; done
  for r in 1h 1d 7d 1m ytd 1y 5y all 30d 3m 10y; do curl -s -o /dev/null -w "price $r %{http_code}\n" "https://<address>/api/history?series=price&range=$r"; done
  ```
- After 15 quiet minutes (no visitors), check that `/api/health` is still `"ok": true`.
- Compare with mempool.guide and with an independent node: block height, difficulty, hashrate and fee estimates.
- Compare the price with the NonKYC XBT/USDT and AnonKyc XBT/USDC market pages.
- Check that the supply matches the theoretical schedule at the current height.

## D1 budget
Free tier: 5,000,000 rows read and 100,000 rows written per day. Approximate use with the minute cron:
- Every minute: about 3 rows read and 4 written (quotes, the price summary, health).
- Every 5th minute: one 24-hour scan for the stored series `series:24h` (about 1,450 rows read per market), the hourly and daily roll-ups (about 400 rows read), and about 15 rows written. This is most of the reads: roughly 0.95 million a day.
- Visitors: the snapshot reads a handful of kv rows per rebuild (cached 30 s). `1d` history reads the stored series plus a few tail rows; longer ranges read the hourly and daily tables and are cached for an hour.
- Expected total: about 1 million rows read and 10,000 to 12,000 rows written per day, mostly independent of traffic.

Watch it in the Cloudflare dashboard: Storage & Databases → D1 → xbt-stats → Metrics (rows read and rows written per day). If rows read climb toward 2 million a day, look first for history requests that miss the cache (`npx wrangler tail`).

## If a market closes
The price comes from the markets in `VENUES` in `worker/src/price.js` that are not `paused` (NonKYC XBT/USDT and AnonKyc XBT/USDC; add `paused: true` to a venue to stop fetching it. AnonKyc was added 2026-12-17; AnonKyc's public API v1 at `anonkyc.com/api/v1/market-data` skips their Cloudflare check, and they asked for at most one request a minute). A market fails quietly, and the others carry on, when its pair disappears (`npm run smoke:live` prints FAILED with `XBT_USDT missing`) or when it reports no trades in 24 hours: a closed exchange can keep publishing its last price, and zero volume gives it away. With no working market the price shows its age and stops moving. The Converter page's Exchanges card drops a market an hour after its last good quote.

When the markets are more than 10% apart, the one closest to the explorers' USD price (`/api/v1/prices` on mempool.guide, then mempool.kilombino.com) sets the price alone. The price job fetches it every 5th minute into `reference` in the `price:summary` kv row; it is ignored once older than 3 hours, and the busier market wins instead. The explorers don't say where their price comes from, and it tends to follow NonKYC, so treat it as a tiebreak, never as a market. Only markets with at least 1% of the combined 24-hour volume count here (`MIN_DISAGREE_SHARE` in `worker/src/price.js`); a smaller one can't trigger the notice or set the price, and is left out of the headline price while it is more than 10% (`MAX_SPREAD`) off. The stored chart history still averages every market.

The market cap rank comes from TrueCap (`https://truecap.net/api/xbt`, field `rank`; `worker/src/rank.js`). The price job fetches it every 5th minute into `rank` in the `price:summary` row, so it costs no extra D1 writes. If TrueCap is down the price carries on, and the dashboard hides the rank once it is an hour old.

History: Neoxa's feed froze at $199 on 2026-12-01 while NonKYC renamed its pair from `BTCB2_USDT` to `XBT_USDT` (same coin), so the site showed a flat $199 until 2026-12-04. Neoxa was removed and the frozen hours were refilled from NonKYC's hourly closes. If a pair is renamed again, check the exchange's asset page names the BLAKE2b chain before switching.

## Market lines on the price chart (MARKETS button)

The dashboard's MARKETS button draws each market's own price (red NonKYC, violet AnonKyc) over the gold average, which is labelled "Price Ave" while they show. It covers 1H, 1D, 7D and 1M only (`markets=1` on `/api/history?series=price`). Where the lines come from:
- 1H: raw rows in `price_points`.
- 1D: `series:24h:markets` in kv, written by the same 5-minute scan as `series:24h` (no extra rows read).
- 7D and 1M: the `price_hourly_venue` table (one row per market per hour), filled by the 5-minute rollup. The first rollup after deploy copies every older hour still in the raw rows, once (kv row `backfill:venueHourly`).

**Before deploying the first version with market lines, create the table** (every statement in the schema is `IF NOT EXISTS`, so this changes nothing else):
```bash
npx wrangler d1 execute xbt-stats --remote --file=worker/schema.sql
```
Without it the 5-minute price work fails (`5-minute price work failed` in `npx wrangler tail`) and the 24h stats stop updating.

D1 cost: about 360 more rows read every 5th minute (the per-market hourly roll-up, about 0.1 million a day), plus about 90,000 once for the first fill.

## Mempool chart long ranges

The explorer's mempool statistics have no "all" interval, so the Mempool chart's YTD, 1Y, 5Y, 10Y and ALL use the shortest interval that reaches back to the BLAKE2b switch (`statsInterval` in `worker/src/history.js`): 3m, then 6m (from 2026-11-26), 1y (from 2027-02-25), and so on up to the explorer's longest, 4y. Nothing to change by hand until the chain is about four years old.

## Before announcing
- The repository is public (MIT license) at https://github.com/xbtbits/xbt-stats, linked from the About page and every footer.
- Donation address: set in `site/index.html` (`data-address` on `<section id="donate">`), from a donation-only wallet, and pinned by a browser test. After any change, scan the QR on the live page with an XBT wallet and check every character before announcing.

## Custom domain
The site is served on `xbtstats.com` (`routes` in `wrangler.toml`, `custom_domain = true`; the domain uses Cloudflare DNS). With a custom domain set, the `workers.dev` address is off.

`www.xbtstats.com` is a separate redirect-only Worker (`worker/www/index.js`) that answers every request with a 301 to the same path on `https://xbtstats.com`. It is separate because the main Worker serves static files before its code runs, so it never sees requests for pages. Deploy it with:
```bash
npx wrangler deploy -c wrangler.www.toml
```

## Link previews
Every page carries a canonical link and Open Graph / Twitter tags (title and description match the page's own `<title>` and description) pointing at `https://xbtstats.com/og.png?v=2`, a 1200 x 630 image. Regenerate the image after a brand change with `node scripts/make-og.js` (it renders `scripts/og/og.html` with the site's CSS and LED wordmark), then bump `?v=` on its link in `site/*.html` and in `previews.spec.js`: apps keep a picture they have already fetched from the same address. After deploying, check a page in a preview tool such as the X Card Validator or by pasting the link into a Discord DM; previews are cached by each app, sometimes for days.
