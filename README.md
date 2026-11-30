# ogBit

The original coin launchpad, dressed as a 2011 website: fixed-width page, bevelled blue title bars, glossy orange buttons, Verdana and a BETA ribbon.

It is the SadPad launcher (pump.fun bonding curve, launcher's first buy in the same transaction, 95/5 creator-fee split, founder flagship, GMGN auto-open on founder launches, admin page, coin pages) with a new theme:

- **Coin badges** (`og.js`): eight embossed coin pictures drawn by code (no libraries) in two teams. Miners: gear, block, chip, bolt. Traders: diamond, star, shield, key. Even slots are miners and odd slots are traders. The flagship is a gold block with a star, launchable only by `FOUNDER_WALLET`.
- **Classes**: Scanner, Bookkeeper, Prospector, Recorder (miners) and Watchman, Ticker, Escrow, Notary (traders). Each maps to a report in `report.js` that works from real chain numbers. None of them trades or predicts.
- **Look**: `style.css`, shared by `index.html`, `coin.html` and `admin.html`. The 3D intro, voxel viewer and cave background from SadPad are gone.

## Run

```
npm install
npm run build  # bundles the pump.fun launch code to dist/launch.js
npm start      # http://localhost:3000
npm test
```

Needs Node 20 or newer. Settings are the same environment variables as SadPad (`CLUSTER`, `RPC_URL`, `PLATFORM_WALLET`, `FOUNDER_WALLET`, `SLOTS`, `PUBLIC_URL`, `IMAGE_SECRET`, `BLOCKED_WORDS`, `ADMIN_TOKEN`, `DATA_DIR`). It starts on devnet; set `CLUSTER=mainnet` only when you are ready for real SOL.

## Notes

- The 5% fee split depends on the launcher signing it. It is still untested on-chain.
- Back up the data folder: it holds which badge belongs to which coin.
- Nothing here is financial advice, and ogBit does not vouch for any coin launched on it.
