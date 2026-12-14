'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58encode(buf) {
  const digits = [0];
  for (const byte of buf) {
    let carry = byte;
    for (let j = 0; j < digits.length; j++) { carry += digits[j] << 8; digits[j] = carry % 58; carry = (carry / 58) | 0; }
    while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let out = '';
  for (const byte of buf) { if (byte === 0) out += '1'; else break; }
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}
function newWallet() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { address: b58encode(raw), sign: (msg) => crypto.sign(null, Buffer.from(msg), privateKey).toString('base64') };
}

let failed = 0;
function check(label, ok, extra) { console.log((ok ? 'PASS ' : 'FAIL ') + label + (ok ? '' : ' ' + (extra || ''))); if (!ok) failed++; }

(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ogbit-'));
  process.env.IMAGE_SECRET = 'test-secret';
  process.env.LAUNCH_RETRY_MS = '5';
  process.env.ADMIN_TOKEN = 'a'.repeat(32);
  const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';

  // A fake chain: transactions by signature.
  const txs = {};
  const fake = { chain: null };
  const fakeRpc = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c));
    req.on('end', () => {
      const j = JSON.parse(b);
      let result = null;
      if (j.method === 'getTransaction') result = txs[j.params[0]] || null;
      else if (j.method === 'getSlot') result = 123;
      else if (fake.chain && fake.chain[j.method]) result = fake.chain[j.method](j.params);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', id: j.id || 1, result }));
    });
  });
  await new Promise((ok) => fakeRpc.listen(0, '127.0.0.1', ok));
  process.env.RPC_URL = 'http://127.0.0.1:' + fakeRpc.address().port;
  process.env.DEVNET_RPC_URL = process.env.RPC_URL;

  const server = require('../server.js');
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (p, body, tok) => fetch(base + p, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}), body: JSON.stringify(body) });

  async function reserve(w, opts) {
    opts = opts || {};
    const ch = await (await post('/api/challenge', { wallet: w.address })).json();
    const sig = opts.badSig ? crypto.randomBytes(64).toString('base64') : w.sign(ch.message);
    const body = { wallet: w.address, nonce: ch.nonce, signature: sig };
    const r = await post('/api/reserve', body);
    return { status: r.status, json: await r.json(), body };
  }
  const sigOf = () => b58encode(crypto.randomBytes(64));
  const launchTx = (wallet, mint, err) => ({ meta: { err: err || null }, transaction: { message: { header: { numRequiredSignatures: 2 }, accountKeys: [wallet, mint, PUMP, '11111111111111111111111111111111'] } } });
  const { encodePng } = require('../png.js');
  const coinImg = (n) => 'data:image/png;base64,' + encodePng(Buffer.alloc(n * n * 3, 200), n, n).toString('base64');

  let r = await (await fetch(base + '/api/state')).json();
  check('starts on devnet with no launches', r.cluster === 'devnet' && r.count === 0 && r.launches.length === 0 && r.maxBuy === 5, JSON.stringify(r).slice(0, 200));
  check('no platform split until a wallet is set', r.platform === null);
  check('no contract address bar until TOKEN_CA is set', r.ca === null);
  process.env.TOKEN_CA = newWallet().address;
  check('the contract address is shown when set', (await (await fetch(base + '/api/state')).json()).ca === process.env.TOKEN_CA);
  delete process.env.TOKEN_CA;
  const platformWallet = newWallet().address;
  process.env.PLATFORM_WALLET = platformWallet;
  r = await (await fetch(base + '/api/state')).json();
  check('platform wallet and 5% are shown when set', r.platform && r.platform.wallet === platformWallet && r.platform.bps === 500);
  r = await fetch(base + '/style.css');
  check('the style sheet is served', r.status === 200 && /text\/css/.test(r.headers.get('content-type')) && (await r.text()).includes('.band'));
  check('the old badge, 3D and cave routes are gone', (await fetch(base + '/api/preview/1.png')).status === 404 && (await fetch(base + '/cave.js')).status === 404 && (await fetch(base + '/api/bears')).status === 404);
  check('the old admin launch page is gone', (await fetch(base + '/launch')).status === 404);
  const home = await fetch(base + '/');
  check('home page is Epoch One', home.status === 200 && (await home.text()).includes('Epoch One'));
  const icon = await fetch(base + '/apple-touch-icon.png'), ib = Buffer.from(await icon.arrayBuffer());
  check('the site icon is a PNG', icon.status === 200 && ib.subarray(1, 4).toString() === 'PNG' && ib.readUInt32BE(16) === 180);

  const a = newWallet(), b = newWallet(), c = newWallet();

  const bad = await reserve(a, { badSig: true });
  check('wrong signature is refused', bad.status === 401);
  const replay = await post('/api/reserve', bad.body);
  check('a used sign-in cannot be replayed', replay.status === 401);
  const chA = await (await post('/api/challenge', { wallet: a.address })).json();
  const steal = await post('/api/reserve', { wallet: b.address, nonce: chA.nonce, signature: b.sign(chA.message) });
  check('a sign-in only works for the wallet it was issued to', steal.status === 401);
  check('bad wallet address rejected', (await post('/api/challenge', { wallet: 'nope' })).status === 400);

  const xa = await reserve(a), xb = await reserve(b);
  check('any wallet can start a launch session', xa.status === 200 && xa.json.token.length >= 32 && xa.json.founder === false && xb.status === 200, JSON.stringify(xa.json));
  const xa2 = await reserve(a);
  check('asking again replaces the wallet’s session', xa2.status === 200 && xa2.json.token !== xa.json.token);
  r = await post('/api/release', {}, xa.json.token);
  check('the replaced session is dead', r.status === 401);

  // coin details: needs the session token and a coin image
  const meta = (body, tok) => post('/api/metadata', body, tok);
  r = await meta({ name: 'Honey', symbol: 'HONEY', logo: coinImg(64) }, 'nope'.repeat(10));
  check('coin details need a live session', r.status === 401);
  r = await meta({ name: 'Honey', symbol: 'HONEY' }, xa2.json.token);
  check('a coin image is required', r.status === 400);
  r = await meta({ name: 'Honey', symbol: 'HONEY', logo: 'data:image/png;base64,AAAA' }, xa2.json.token);
  check('a bad image is refused', r.status === 400);
  r = await meta({ name: 'Honey', symbol: 'HONEY', logo: coinImg(32) }, xa2.json.token);
  check('a tiny image is refused', r.status === 400);
  r = await meta({ name: 'Honey', symbol: 'HONEY', description: 'grr', twitter: '@Honey_Coin', website: 'honey.xyz', logo: coinImg(64) }, xa2.json.token);
  const jm = await r.json();
  const dm = jm.uri ? await (await fetch(base + new URL(jm.uri).pathname)).json() : {};
  check('metadata saved with cleaned socials', r.status === 201 && dm.name === 'Honey' && dm.twitter === 'https://x.com/Honey_Coin' && dm.website === 'https://honey.xyz/' && /\/images\/[a-f0-9]{16}\.png$/.test(dm.image || ''), JSON.stringify(jm));
  const im = await fetch(base + new URL(dm.image).pathname);
  const png = Buffer.from(await im.arrayBuffer());
  check('the coin image is the launcher’s own upload', im.status === 200 && im.headers.get('content-type') === 'image/png' && png.equals(Buffer.from(coinImg(64).split(',')[1], 'base64')));
  r = await meta({ name: 'Honey', symbol: 'HONEY', website: 'javascript:alert(1)', logo: coinImg(64) }, xa2.json.token);
  check('bad website rejected', r.status === 400);
  r = await meta({ name: 'Honey', symbol: 'bad ticker!', logo: coinImg(64) }, xa2.json.token);
  check('bad ticker rejected', r.status === 400);
  r = await meta({ name: 'Nazi Bear', symbol: 'HONEY', logo: coinImg(64) }, xa2.json.token);
  check('blocked words rejected', r.status === 400);
  r = await meta({ name: '', symbol: 'HONEY', logo: coinImg(64) }, xa2.json.token);
  check('name is required', r.status === 400);
  r = await meta({ name: 'Honey', symbol: 'HONEY', description: 'x'.repeat(501), logo: coinImg(64) }, xa2.json.token);
  check('a long description is cut, not refused', r.status === 201);
  r = await meta({ name: 'Honey', symbol: 'HONEY', description: 'grr', twitter: '@Honey_Coin', website: 'honey.xyz', logo: coinImg(64) }, xa2.json.token);

  // listing after the launch is checked on the chain
  const mint = b58encode(crypto.randomBytes(32));
  r = await post('/api/launched', { mint: 'nope', signature: sigOf() }, xa2.json.token);
  check('bad coin address rejected', r.status === 400);
  r = await post('/api/launched', { mint, signature: sigOf() }, xa2.json.token);
  check('a launch that is not on the chain is refused', r.status === 422);
  const s1 = sigOf(); txs[s1] = launchTx(b.address, mint);
  r = await post('/api/launched', { mint, signature: s1 }, xa2.json.token);
  check("someone else's launch cannot be listed by me", r.status === 422);
  const s2 = sigOf(); txs[s2] = launchTx(a.address, mint, { InstructionError: 1 });
  r = await post('/api/launched', { mint, signature: s2 }, xa2.json.token);
  check('a failed transaction is refused', r.status === 422);
  const s3 = sigOf(); txs[s3] = { meta: { err: null }, transaction: { message: { header: { numRequiredSignatures: 2 }, accountKeys: [a.address, mint, '11111111111111111111111111111111'] } } };
  r = await post('/api/launched', { mint, signature: s3 }, xa2.json.token);
  check('a transaction that is not a pump.fun launch is refused', r.status === 422);
  const s4 = sigOf(); txs[s4] = launchTx(a.address, mint);
  r = await post('/api/launched', { mint, signature: s4, splitSignature: sigOf() }, xa2.json.token); r = { status: r.status, json: await r.json() };
  check('a real launch is listed', r.status === 200 && r.json.ok, r.status + ' ' + JSON.stringify(r.json));
  r = await (await fetch(base + '/api/state')).json();
  check('the launch list shows the coin, its image and its dev', r.count === 1 && r.launches[0].mint === mint && r.launches[0].symbol === 'HONEY' && /^\/images\/[a-f0-9]{16}\.png$/.test(r.launches[0].image) && r.launches[0].dev === a.address.slice(0, 4) + '…' + a.address.slice(-4));
  check('the full wallet is not in the public list', !JSON.stringify(r).includes(a.address) && r.mine.length === 0);
  r = await (await fetch(base + '/api/state?wallet=' + a.address)).json();
  check('a wallet can ask for its own launches', r.mine.length === 1 && r.mine[0].mint === mint && r.mine[0].split === true);
  check('another wallet sees none of them as its own', (await (await fetch(base + '/api/state?wallet=' + b.address)).json()).mine.length === 0);

  // the coin's own page
  const chainMod = require('../chain.js');
  const curveAddr = chainMod.curveFor(mint);
  check('the bonding curve address is a program address (off the curve)', !chainMod.isOnCurve(chainMod.b58decode(curveAddr)) && chainMod.b58decode(curveAddr).length === 32);
  const curveData = Buffer.alloc(81); curveData.writeBigUInt64LE(1000000000000000n, 8); curveData.writeBigUInt64LE(40000000000n, 16); curveData.writeBigUInt64LE(693100000000000n, 24); curveData.writeBigUInt64LE(10000000000n, 32); curveData.writeBigUInt64LE(1000000000000000n, 40);
  fake.chain = {
    getTokenSupply: () => ({ value: { amount: '1000000000000000', decimals: 6, uiAmountString: '1000000000' } }),
    getAccountInfo: () => ({ value: { data: [curveData.toString('base64'), 'base64'] } }),
    getTokenLargestAccounts: () => ({ value: [{ address: 'AcctCurve', amount: '693100000000000' }, { address: 'AcctDev', amount: '50000000000000' }, { address: 'AcctOther', amount: '20000000000000' }] }),
    getMultipleAccounts: () => ({ value: [curveAddr, a.address, b.address].map((o) => ({ data: { parsed: { info: { owner: o } } } })) }),
    getTokenAccountsByOwner: () => ({ value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: '50000000000000' } } } } } }] }),
  };
  r = await fetch(base + '/api/coin/' + mint);
  let cj = await r.json();
  check('coin page data has the launch details', r.status === 200 && cj.name === 'Honey' && cj.symbol === 'HONEY' && cj.dev === a.address && cj.feeSplit === true && cj.platformBps === 500 && /^\/images\//.test(cj.image) && cj.founder === false, JSON.stringify(cj).slice(0, 200));
  check('coin page data has supply and the bonding curve', cj.onchain.supply === 1000000000 && cj.onchain.curve && Math.abs(cj.onchain.curve.progress - 12.6) < 0.1 && cj.onchain.curve.raisedSol === 10 && cj.onchain.curve.marketCapSol > 0, JSON.stringify(cj.onchain.curve));
  check('coin page data has holders, the dev share and top 10 without the curve', cj.onchain.holders.length === 3 && cj.onchain.holders[0].isCurve && cj.onchain.holders[1].isDev && cj.onchain.devHoldPct === 5 && cj.onchain.top10Pct === 7, JSON.stringify(cj.onchain).slice(0, 300));
  check('coin page data has a report built from the chain numbers', cj.report && /^Epoch One /.test(cj.report.headline) && cj.report.lines.some((l) => l.kind === 'curve' && /12\.6% full/.test(l.text)) && cj.report.lines.some((l) => l.kind === 'dev' && /holds 5% of the supply/.test(l.text)) && cj.report.status === 'steady' && /not advice/.test(cj.report.note), JSON.stringify(cj.report).slice(0, 300));
  check('every coin page runs the full check', cj.report.ability && cj.report.ability.name === 'Full check' && cj.report.ability.lines.length === 11);
  check('an unknown coin has no page', (await fetch(base + '/api/coin/' + b58encode(crypto.randomBytes(32)))).status === 404);
  r = await fetch(base + '/coin/' + mint);
  check('the coin page is served', r.status === 200 && (await r.text()).includes('Top holders'));
  r = await post('/api/launched', { mint, signature: s4 }, xa2.json.token);
  check('a used session cannot list again', r.status === 401);
  const xa3 = await reserve(a);
  r = await post('/api/launched', { mint, signature: s4 }, xa3.json.token);
  check('the same coin cannot be listed twice', r.status === 409);

  // ending a session
  r = await post('/api/release', {}, xb.json.token);
  check('a launcher can end their session', r.status === 200);
  r = await post('/api/release', {}, xb.json.token);
  check('an ended session is dead', r.status === 401);

  // the lookup table is remembered per wallet and needs the session token
  r = await fetch(base + '/api/lut');
  check('lookup table needs a session', r.status === 401);
  const table = b58encode(crypto.randomBytes(32));
  const xc = await reserve(c);
  r = await post('/api/lut', { table }, xc.json.token);
  const got = await (await fetch(base + '/api/lut', { headers: { Authorization: 'Bearer ' + xc.json.token } })).json();
  check('lookup table is remembered on the server', r.status === 200 && got.table === table);

  // owner tools
  r = await post('/api/admin/release', { id: '1' }, 'wrong');
  check('removing a coin needs the admin password', r.status === 401);
  r = await post('/api/admin/release', { id: '99' }, 'a'.repeat(32));
  check('removing an unknown entry is a 404', r.status === 404);
  r = await post('/api/admin/release', { id: '1' }, 'a'.repeat(32));
  const after = await (await fetch(base + '/api/state')).json();
  check('the owner can take a coin off the list', r.status === 200 && after.count === 0);

  // the founder wallet: its launches are marked, so the page can open GMGN
  const f = newWallet();
  check('no founder is shown until a founder wallet is set', (await (await fetch(base + '/api/state')).json()).founder === null);
  process.env.FOUNDER_WALLET = f.address;
  const fs0 = await (await fetch(base + '/api/state')).json();
  check('the founder is shown without the full wallet', fs0.founder.short === f.address.slice(0, 4) + '…' + f.address.slice(-4) && !JSON.stringify(fs0).includes(f.address));
  const xf = await reserve(f);
  check('the founder wallet is told it is the founder', xf.status === 200 && xf.json.founder === true && (await reserve(c)).json.founder === false, JSON.stringify(xf.json));
  r = await meta({ name: 'Epoch One', symbol: 'OGB', description: 'Epoch One coin', logo: coinImg(128) }, xf.json.token);
  check('the founder uploads an image like everyone else', r.status === 201);
  const fmint = b58encode(crypto.randomBytes(32)), fs4 = sigOf(); txs[fs4] = launchTx(f.address, fmint);
  r = await post('/api/launched', { mint: fmint, signature: fs4 }, xf.json.token);
  check('the founder launch is listed', r.status === 200);
  cj = await (await fetch(base + '/api/coin/' + fmint)).json();
  check('the founder coin page data is marked as the founder', cj.founder === true && cj.name === 'Epoch One');
  // listing a coin that is already on the chain (when the automatic listing failed)
  const amint = b58encode(crypto.randomBytes(32)), asig = sigOf(); txs[asig] = launchTx(c.address, amint);
  r = await post('/api/admin/attach', { mint: amint, signature: asig, name: 'Late', symbol: 'LATE' }, 'wrong');
  check('attaching needs the admin password', r.status === 401);
  r = await post('/api/admin/attach', { mint: amint, signature: sigOf(), name: 'Late', symbol: 'LATE' }, 'a'.repeat(32));
  check('attaching checks the launch on the chain', r.status === 422);
  r = await post('/api/admin/attach', { mint: amint, signature: asig, name: 'Late', symbol: 'LATE' }, 'a'.repeat(32));
  const fs1 = await (await fetch(base + '/api/state')).json();
  check('the owner can list an existing coin', r.status === 200 && fs1.count === 2 && fs1.launches.some((x) => x.mint === amint));
  r = await post('/api/admin/attach', { mint: amint, signature: asig, name: 'Late', symbol: 'LATE' }, 'a'.repeat(32));
  check('a coin cannot be listed twice', r.status === 409);

  // admin page
  check('the admin page is served', (await fetch(base + '/admin')).status === 200);
  r = await post('/api/admin/state', {}, 'wrong');
  check('admin state needs the password', r.status === 401);
  r = await post('/api/admin/state', {}, 'a'.repeat(32));
  const as = await r.json();
  check('admin state lists launches and open sessions', r.status === 200 && as.cluster === 'devnet' && as.rows.filter((x) => x.state === 'launched').length === 2 && as.rows.some((x) => x.state === 'held'), JSON.stringify(as).slice(0, 200));
  delete process.env.FOUNDER_WALLET;

  // a second network keeps its own books
  process.env.CLUSTER = 'mainnet';
  const mainState = await (await fetch(base + '/api/state')).json();
  check('mainnet keeps a separate list from devnet', mainState.cluster === 'mainnet' && mainState.count === 0 && mainState.maxBuy === 10);
  r = await post('/api/rpc/mainnet', { method: 'getSlot', params: [] });
  check('rpc proxy forwards an allowed call', r.status === 200);
  r = await post('/api/rpc/mainnet', { method: 'requestAirdrop', params: [] });
  check('rpc proxy blocks other calls', r.status === 400);
  r = await post('/api/rpc/mainnet', [{ method: 'getSlot' }]);
  check('rpc proxy blocks batches', r.status === 400);
  delete process.env.CLUSTER;

  // Raydium LaunchLab venue
  {
    const chain = require('../chain.js');
    process.env.VENUE = 'launchlab';
    const ls = await (await fetch(base + '/api/state')).json();
    check('launchlab venue is reported with its program and a default platform', ls.venue === 'launchlab' && ls.launchlab && ls.launchlab.program === chain.PROGRAMS.devnet && !!ls.launchlab.platformId && ls.platform === null, JSON.stringify(ls).slice(0, 220));
    const llw = newWallet(), llMint = b58encode(crypto.randomBytes(32)), llSig = sigOf();
    const xl = await reserve(llw); await post('/api/metadata', { name: 'Lab', symbol: 'LAB', description: '', logo: coinImg(128) }, xl.json.token);
    // a pump.fun transaction is refused on this venue
    const ps = sigOf(); txs[ps] = launchTx(llw.address, llMint);
    r = await post('/api/launched', { mint: llMint, signature: ps }, xl.json.token);
    check('launchlab venue refuses a pump.fun launch', r.status === 422, String(r.status));
    // a LaunchLab transaction lists
    txs[llSig] = { meta: { err: null }, transaction: { message: { header: { numRequiredSignatures: 2 }, accountKeys: [llw.address, llMint, chain.PROGRAMS.devnet, chain.poolFor(llMint, chain.PROGRAMS.devnet), '11111111111111111111111111111111'] } } };
    r = await post('/api/launched', { mint: llMint, signature: llSig }, xl.json.token);
    check('launchlab venue lists a LaunchLab launch', r.status === 200, String(r.status));
    // reading a pool: status 0 = on the curve, 1 = ready to graduate
    const pool = Buffer.alloc(429);
    pool[17] = 0; pool[18] = 6; pool[19] = 9;
    pool.writeBigUInt64LE(1000000000000000n, 21); pool.writeBigUInt64LE(1073000000000000n, 37); pool.writeBigUInt64LE(30000000000n, 45);
    pool.writeBigUInt64LE(100000000000000n, 53); pool.writeBigUInt64LE(5000000000n, 61); pool.writeBigUInt64LE(85000000000n, 69);
    const pr = chain.readPool(pool.toString('base64'));
    check('a LaunchLab pool is read', pr && pr.status === 0 && pr.realB === 5000000000n && pr.target === 85000000000n && pr.decimals === 6, JSON.stringify(pr, (k, v) => typeof v === 'bigint' ? String(v) : v));
    const poolAddr = chain.poolFor(llMint, chain.PROGRAMS.devnet);
    fake.chain = { getAccountInfo: (p) => ({ value: p[0] === poolAddr ? { data: [pool.toString('base64'), 'base64'] } : null }), getTokenSupply: () => ({ value: { amount: '1000000000000000', decimals: 6, uiAmountString: '1000000000' } }) };
    const oc = await chain.coinChain((m, pa) => Promise.resolve(fake.chain[m] ? fake.chain[m](pa) : null), llMint, llw.address, '', chain.PROGRAMS.devnet);
    check('coinChain reads a LaunchLab curve in the shared shape', oc.curve && !oc.curve.complete && Math.abs(oc.curve.progress - 5.88) < 0.05 && oc.curve.raisedSol === 5 && oc.curve.vSol > 0 && oc.curve.vTok > 0 && oc.curve.address === poolAddr, JSON.stringify(oc.curve));
    fake.chain = null;
    delete process.env.VENUE;
  }

  server.close(); fakeRpc.close();
  // agent art and the agent report, no server needed
  {
    const { statusReport } = require('../report.js'), abilities = require('../checks.js').ABILITIES;
    const og = require('../og.js'), ic = og.brandPng(64);
    check('the site icon is a PNG of the size asked for', ic.subarray(1, 4).toString() === 'PNG' && ic.readUInt32BE(16) === 64);
    const calm = statusReport({ name: 'NOVA', role: 'ANALYST' }, { launchedAt: 1000 }, { curve: { complete: false, progress: 52, raisedSol: 30, marketCapSol: 80 }, devHoldPct: 3, top10Pct: 20, holderCount: 41, errors: [] }, 1000 + 5 * 60000);
    check('a calm coin gets a steady report with no flags', calm.status === 'steady' && /sees nothing to flag/.test(calm.headline) && calm.lines.every((l) => l.level !== 'warn') && calm.lines[0].kind === 'cap' && calm.lines.some((l) => /passed the 50% mark/.test(l.text)) && calm.lines.some((l) => /5 minutes ago/.test(l.text)), JSON.stringify(calm).slice(0, 300));
    const risky = statusReport({ name: 'TORQUE', role: 'SENTRY' }, { launchedAt: 1000 }, { curve: { complete: false, progress: 10, raisedSol: 2, marketCapSol: 30 }, devHoldPct: 40, top10Pct: 70, errors: ['holders'] }, 2000);
    check('a concentrated coin gets flags, led by the sentry, plus a gap note', risky.status === 'attention' && /2 things to flag/.test(risky.headline) && risky.lines[0].level === 'warn' && risky.lines[0].kind === 'dev' && risky.lines.some((l) => l.kind === 'gap'));
    {
      const chainM = require('../chain.js'), MINT = 'MintMintMintMintMintMintMintMintMint11111', DEV = 'DevDevDevDevDevDevDevDevDevDevDevDev111', SN = 'SniperSniperSniperSniperSniperSniper111';
      const calls = [];
      const mock = async (method, params) => {
        calls.push(method);
        if (method === 'getTokenSupply') return { value: { amount: '1000000000000000', decimals: 6, uiAmountString: '1000000000' } };
        if (method === 'getAccountInfo') return params[0] === MINT ? { value: { data: { parsed: { info: { mintAuthority: null, freezeAuthority: 'FreezeFreezeFreeze1111' } } } } } : { value: null };
        if (method === 'getTokenLargestAccounts') return { value: [{ address: 'a1', amount: '200000000000000' }, { address: 'a2', amount: '50000000000000' }] };
        if (method === 'getMultipleAccounts') return { value: [{ data: { parsed: { info: { owner: SN } } } }, { data: { parsed: { info: { owner: 'Other' } } } }] };
        if (method === 'getTokenAccountsByOwner') return { value: [] };
        if (method === 'getSignaturesForAddress') return [{ signature: 's3', slot: 101, err: null }, { signature: 's2', slot: 100, err: null }, { signature: 's1', slot: 100, err: null }];
        if (method === 'getTransaction') return { transaction: { message: { accountKeys: [{ pubkey: params[0] === 's2' ? SN : DEV }] } } };
        return null;
      };
      const cc = await chainM.coinChain(mock, MINT, DEV, '');
      check('the audit reads the mint and freeze authorities', cc.authority && cc.authority.mint === null && cc.authority.freeze === 'FreezeFreezeFreeze1111');
      check('the launch scan finds early buyers and what they hold', cc.launch && cc.launch.early === 2 && cc.launch.wallets === 1 && cc.launch.heldCount === 1 && cc.launch.heldPct === 20, JSON.stringify(cc.launch));
      const au = statusReport({ name: 'A', role: 'AUDITOR', ability: abilities.AUDITOR }, {}, cc, 1).ability, hu = statusReport({ name: 'H', role: 'HUNTER', ability: abilities.HUNTER }, {}, cc, 1).ability;
      check('auditor and hunter report what they found', au.lines[0].level === 'good' && au.lines[1].level === 'warn' && hu.lines[1].level === 'warn' && /20%/.test(hu.lines[1].text));
      const wd = statusReport({ name: 'W', role: 'WARDEN', ability: abilities.WARDEN }, {}, { supply: 1e9, devHoldPct: 10, holders: [], curve: { complete: false, progress: 40, raisedSol: 30, vSol: 60, vTok: 700e6 } }, 1).ability;
      check('warden works out a sale from the curve reserves', /sold everything/.test(wd.lines[1].text) && /fall about/.test(wd.lines[1].text), JSON.stringify(wd.lines));
    }
    const abs = abilities, rr = (role, w) => statusReport({ name: 'X', role, ability: abs[role] }, { launchedAt: 1000 }, { curve: { complete: false, progress: 52, raisedSol: 44, marketCapSol: 80 }, devHoldPct: 3, top10Pct: 20, holderCount: 41, errors: [] }, 3 * 3600000, w).ability;
    const hist = { first: { at: 0, cap: 50, holders: 20, dev: 8, top10: 30 }, peak: { cap: { v: 100, at: 1e5 }, holders: { v: 45, at: 2e5 }, curve: { v: 55, at: 2e5 } }, marks: { 25: 6e4 }, devMax: 8, n: 6 };
    check('every class has its own named ability', Object.keys(abs).length === 9 && new Set(Object.values(abs).map((a) => a.name)).size === 9);
    check('abilities compare now with what the agent saw before', /up 21/.test(rr('SCOUT', hist).lines[1].text) && /up 60%/.test(rr('ANALYST', hist).lines[1].text) && rr('SENTRY', hist).lines.some((l) => l.level === 'warn' && /fell from 8%/.test(l.text)) && /25%/.test(rr('ARCHIVIST', hist).lines[0].text));
    check('abilities work with no history and the flagship sweeps them all', Object.keys(abs).every((k) => rr(k, null).lines.length > 0) && rr('FLAGSHIP', hist).lines.length === 11);
    const done = statusReport({ name: 'ZED', role: 'NAVIGATOR' }, {}, { curve: { complete: true, progress: 100, raisedSol: 85, marketCapSol: 400 } }, 1);
    check('a graduated coin says so', done.lines[0].level === 'good' && /graduated/.test(done.lines[0].text));
    const empty = statusReport({ name: 'WREN', role: 'SCRIBE' }, {}, { errors: ['supply', 'curve'] }, 1);
    check('with no chain data the report says so and does not invent numbers', empty.lines.length === 2 && empty.lines.every((l) => l.level === 'info') && !/%|SOL/.test(empty.lines.map((l) => l.text).join(' ')));
  }
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
