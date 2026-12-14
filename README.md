# Epoch One

The original coin launchpad, dressed as a 2011 website: a solid blue page, a serif title band with a yellow rule, one grey-bordered card with Step 1 / 2 / 3 boxes, and bevelled buttons. The layout follows a plain "create coin" form: Create Coin, Launches, Creator Fees and Launch Guide tabs, an optional contract-address bar, and a Review Coin Launch step before anything is signed.

Anyone can launch a coin on pump.fun's bonding curve from their own wallet. The launcher uploads a coin image (the browser crops it to a square PNG), names the coin, sets a first buy and signs. The first buy goes in the same transaction as the launch. There is nothing to pick or claim.

- **Create Coin**: name, ticker, description, first buy, image, optional links. Review, then Launch Coin.
- **Launches**: every coin launched here, newest first, each with a coin page at `/coin/<mint>`.
- **Coin pages**: public numbers read from the chain (curve progress, market cap, holders, dev share, authorities, launch-block buyers, sell impact) with a plain-language report (`report.js`, `checks.js`). It only reads public data. It does not trade, hold funds, predict prices or give advice.
- **Creator Fees**: the launcher's own fees. Trading creator fees are split 95% to the launcher and 5% to `PLATFORM_WALLET`, set up by the launcher's wallet after the launch. The launcher approves that step, so the 5% is a request the page makes, not something the server can force. The split is still untested on-chain.
- **Founder wallet**: launches from `FOUNDER_WALLET` keep all creator fees, and on mainnet a tab opens on GMGN for the new coin (with an "Open on GMGN" fallback button).
- **Admin** (`/admin`, needs `ADMIN_TOKEN`): remove a coin from the list, clear a launch session, or list a coin that did not get listed automatically.

Files: `server.js` (API and hosting), `chain.js` and `report.js` (chain reads and reports), `checks.js`, `style.css` (the whole look), `index.html`, `coin.html`, `admin.html`, `og.js` and `png.js` (the site icon), `src/launch.mjs` (the browser launch code).

## Run

```
npm install
npm run build  # bundles the pump.fun launch code to dist/launch.js
npm start      # http://localhost:3000
npm test
```

Needs Node 20 or newer. The server itself uses no packages; only the browser launch bundle needs `npm install`.

## Settings (environment variables)

| Variable | Purpose |
| --- | --- |
| `CLUSTER` | `devnet` (default) or `mainnet`. Each keeps its own list of launches. |
| `RPC_URL` | Your private **mainnet** RPC URL (for example Helius). Used only when `CLUSTER=mainnet`. A Helius URL also gives full holder counts. |
| `DEVNET_RPC_URL` | Optional private devnet endpoint. |
| `VENUE` | `pump` (default) launches on pump.fun. `launchlab` launches on Raydium LaunchLab (SOL pair, graduates to Raydium CPMM). |
| `PLATFORM_ID` | LaunchLab only. The LaunchLab platform account that earns the platform fee. If unset, Raydium's own platform is used, so Epoch One earns nothing. A platform made from the same wallet in Vert Pad can be reused here. |
| `PLATFORM_WALLET` | pump.fun only: receives 5% of each coin's creator fees. If unset, there is no split. |
| `FOUNDER_WALLET` | Launches from this wallet keep all fees and open GMGN on mainnet. |
| `TOKEN_CA` | Optional. Shows a contract-address bar with a Copy button on the Create Coin tab. |
| `PUBLIC_URL` | This service's domain, used in each coin's metadata and image links. Set it before any mainnet launch: those links are permanent. |
| `BLOCKED_WORDS` | Optional, comma separated. Extra words refused in names, tickers and descriptions. |
| `ADMIN_TOKEN` | Password for `/admin`. Off while unset. |
| `DATA_DIR` | Where launches, coin images and metadata are stored. Defaults to `/data` if it exists. Attach a volume at `/data`: a coin's image link points here. |

## Notes

- Starts on **devnet**. Set `CLUSTER=mainnet` only when you are ready for real SOL.
- Names, tickers and descriptions go through a basic word filter only. Epoch One does not vouch for any coin.
- Back up the data folder. It holds the launch list and every coin image.
- Nothing here is financial advice.

## LaunchLab venue
Set `VENUE=launchlab`, run `npm run build` (the bundle now includes the Raydium SDK), and redeploy. Creator fees are set by the platform account, so there is no 95/5 wallet split and no holder-rewards option; creators claim their fees from the Creator Fees tab. Ported from the Vert Pad code and not yet tested in this repo on devnet.
