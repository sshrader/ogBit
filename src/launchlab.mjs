// Raydium LaunchLab side of Epoch One: builds one launch, checks it, has the wallet approve it, sends it, and handles creator fees.
// Used when the server's VENUE is launchlab. Bundled into dist/launch.js with the pump.fun code (see launch.mjs).
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { NATIVE_MINT, TOKEN_PROGRAM_ID, createCloseAccountInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import {
  Raydium, TxVersion, DEV_API_URLS, LaunchpadConfig, PlatformConfig, getPdaLaunchpadConfigId, getPdaPlatformId
} from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import { checkLaunchTx } from './ll-guard.mjs';
import { vaultPair, swapKeys, withUpgradedVaults } from './ll-vaults.mjs';
import { explorerTx, message, open, phase, sendAndPoll, signAndSend, signInTime } from './common.mjs';

const COST = 0.03; // rough rent and network fees for one launch, in SOL

function loadRaydium(cfg, conn, owner) {
  return Raydium.load(Object.assign(
    { connection: conn, owner, cluster: cfg.mainnet ? 'mainnet' : 'devnet', disableFeatureCheck: true, disableLoadToken: true, blockhashCommitment: 'confirmed' },
    cfg.mainnet ? {} : { urlConfigs: DEV_API_URLS }
  ));
}
const priority = (cfg, units) => (cfg.priority ? { units, microLamports: cfg.priority } : undefined);

// One coin. Same result shape as the pump.fun createCoin: { signature, mint, buySignature, buyError, splitSignature, splitError, atomic }.
export async function launchLabCoin({ cluster, wallet, user, programId, platformId, name, symbol, uri, devBuySol }, step) {
  const userKey = new PublicKey(user), program = new PublicKey(programId), platformKey = new PublicKey(platformId);
  const buy = devBuySol || 0;

  const ctx = await phase(step, 'Network check', async (done) => {
    const { cfg, conn } = await open(cluster);
    const configId = getPdaLaunchpadConfigId(program, NATIVE_MINT, 0, 0).publicKey; // SOL pairs, constant product curve
    const [conf, plat, bal] = await Promise.all([conn.getAccountInfo(configId), conn.getAccountInfo(platformKey), conn.getBalance(userKey)]);
    if (!conf) throw new Error('The curve settings were not found on ' + cfg.label + '.');
    if (!plat || !plat.owner.equals(program)) throw new Error('The platform account was not found on ' + cfg.label + '. Check PLATFORM_ID.');
    const need = buy * 1.03 + COST;
    if (bal / LAMPORTS_PER_SOL < need) throw new Error('This wallet has ' + (bal / LAMPORTS_PER_SOL).toFixed(3) + ' SOL and the launch needs about ' + need.toFixed(3) + ' SOL.');
    done('ok', cfg.label + ', balance ' + (bal / LAMPORTS_PER_SOL).toFixed(3) + ' SOL');
    return { cfg, conn, configId, configInfo: LaunchpadConfig.decode(conf.data), platform: PlatformConfig.decode(plat.data) };
  });
  const { cfg, conn } = ctx;
  const raydium = await loadRaydium(cfg, conn, userKey);

  const mint = Keypair.generate();
  const lamports = new BN(Math.round(buy * LAMPORTS_PER_SOL));
  const built = await phase(step, 'Build create transaction', async (done) => {
    const out = await raydium.launchpad.createLaunchpad({
      programId: program, platformId: platformKey, mintA: mint.publicKey, decimals: 6,
      name, symbol, uri, migrateType: 'cpmm',
      configId: ctx.configId, configInfo: ctx.configInfo, platformAllowConfig: !!ctx.platform.restrictGlobalConfig,
      txVersion: TxVersion.V0, slippage: new BN(100), buyAmount: lamports, createOnly: lamports.isZero(),
      extraSigners: [mint], computeBudgetConfig: priority(cfg, 400000)
    });
    const txs = out.transactions;
    for (let i = 0; i < txs.length; i++) await checkLaunchTx(conn, txs[i], { user: userKey, mint: mint.publicKey, program, platform: platformKey, lamports, first: i === 0 });
    done('ok', 'Mint ' + mint.publicKey.toBase58() + '. ' + (txs.length === 1 ? 'One transaction' : txs.length + ' transactions: the first buy is NOT in the same transaction as the launch') + ', checked');
    return { txs };
  });
  let txs = built.txs;

  await phase(step, 'Dry run', async (done) => {
    const simulate = (tx) => conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
    const pairs = [vaultPair.platform(program, platformKey, NATIVE_MINT), vaultPair.creator(program, userKey, NATIVE_MINT)];
    let sim = await simulate(txs[0]);
    // InvalidInput (6002) on the first buy: this program version wants the newer fee vault addresses.
    if (sim.value.err && /"Custom":6002/.test(JSON.stringify(sim.value.err)) && (sim.value.logs || []).some((l) => /buy_exact_in/.test(l))) {
      const next = [];
      for (let i = 0; i < txs.length; i++) {
        const tx = await withUpgradedVaults(conn, txs[i], program, pairs);
        await checkLaunchTx(conn, tx, { user: userKey, mint: mint.publicKey, program, platform: platformKey, lamports, first: i === 0 });
        next.push(tx);
      }
      txs = next;
      sim = await simulate(txs[0]);
    }
    if (sim.value.err) throw new Error('The network rejected the launch: ' + JSON.stringify(sim.value.err) + '. ' + (sim.value.logs || []).slice(-4).join(' | '));
    done('ok', 'Passed');
  });

  let latest;
  await phase(step, 'Approve in your wallet', async (done) => {
    if (typeof wallet.signAllTransactions !== 'function') throw new Error('This wallet cannot approve several transactions at once.');
    const approved = await signInTime(conn, (blockhash) => {
      for (const t of txs) { t.message.recentBlockhash = blockhash; t.signatures = t.signatures.map(() => new Uint8Array(64)); }
      return wallet.signAllTransactions(txs);
    }, (text) => done('run', text));
    latest = approved.latest;
    txs = approved.signed;
    // The wallet signs first, then the new coin signs its own transaction.
    for (const t of txs) {
      const signers = t.message.staticAccountKeys.slice(0, t.message.header.numRequiredSignatures);
      if (signers.some((k) => k.equals(mint.publicKey))) t.sign([mint]);
    }
    done('ok', txs.length + ' transaction' + (txs.length === 1 ? '' : 's') + ' approved');
  });

  const result = { signature: null, mint: mint.publicKey.toBase58(), buySignature: null, buyError: null, splitSignature: null, splitError: null, atomic: txs.length === 1 };
  const done = step('Send and confirm');
  try {
    result.signature = await sendAndPoll(conn, txs[0].serialize(), latest.lastValidBlockHeight);
    if (txs.length === 1) result.buySignature = buy > 0 ? result.signature : null;
  } catch (e) {
    done('err', message(e), e.signature ? explorerTx(cfg, e.signature) : '');
    throw e;
  }
  done('ok', 'Confirmed', explorerTx(cfg, result.signature));
  // A first buy that did not fit in the same transaction goes second. The coin exists either way.
  if (txs.length > 1) {
    const d2 = step('First buy');
    try { result.buySignature = await sendAndPoll(conn, txs[1].serialize(), latest.lastValidBlockHeight); d2('ok', 'Confirmed', explorerTx(cfg, result.buySignature)); }
    catch (e) { result.buyError = message(e); d2('warn', 'The coin was created, but the first buy did not go through: ' + result.buyError); }
  }
  return result;
}

// ---------- creator fees ----------

const vaultBalance = async (conn, vault) => {
  const info = await conn.getAccountInfo(vault);
  return info ? Number((await conn.getTokenAccountBalance(vault)).value.uiAmountString) : 0;
};
// The upgraded program's vault is used once it exists; otherwise the address the SDK knows.
async function liveVault(conn, pair) { return (await conn.getAccountInfo(pair.upgraded)) ? { key: pair.upgraded, upgraded: true } : { key: pair.sdk, upgraded: false }; }

export async function launchLabFees(cluster, programId, address) {
  const { conn } = await open(cluster);
  const v = await liveVault(conn, vaultPair.creator(new PublicKey(programId), new PublicKey(address), NATIVE_MINT));
  return vaultBalance(conn, v.key);
}

// A claim states its own compute limit and priority fee, so the wallet has less to work out before it shows the fee.
function setBudget(tx, cfg) {
  if (tx.instructions.some((i) => i.programId.equals(ComputeBudgetProgram.programId))) return;
  tx.instructions.unshift(ComputeBudgetProgram.setComputeUnitLimit({ units: 200000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: cfg.priority || 10000 }));
}
// Fees arrive as wrapped SOL. Closing that account in the same transaction turns it back into ordinary SOL.
const unwrap = (userKey) => createCloseAccountInstruction(getAssociatedTokenAddressSync(NATIVE_MINT, userKey, false, TOKEN_PROGRAM_ID), userKey, userKey);

export async function launchLabClaim({ cluster, programId, wallet, user }, step) {
  const { cfg, conn } = await open(cluster);
  const userKey = new PublicKey(user);
  const raydium = await loadRaydium(cfg, conn, userKey);
  const program = new PublicKey(programId), pair = vaultPair.creator(program, userKey, NATIVE_MINT);
  const { transaction } = await raydium.launchpad.claimCreatorFee({ programId: program, mintB: NATIVE_MINT, txVersion: TxVersion.LEGACY });
  if ((await liveVault(conn, pair)).upgraded) swapKeys(transaction.instructions, program, [pair]);
  transaction.add(unwrap(userKey));
  setBudget(transaction, cfg);
  return signAndSend(step, conn, cfg, wallet, userKey, transaction, 'claim');
}

export async function launchLabPlatformFees(cluster, programId, platformId) {
  const { conn } = await open(cluster);
  const v = await liveVault(conn, vaultPair.platform(new PublicKey(programId), new PublicKey(platformId), NATIVE_MINT));
  return vaultBalance(conn, v.key);
}

export async function launchLabClaimPlatform({ cluster, programId, platformId, wallet, user }, step) {
  const { cfg, conn } = await open(cluster);
  const userKey = new PublicKey(user);
  const raydium = await loadRaydium(cfg, conn, userKey);
  const program = new PublicKey(programId), pair = vaultPair.platform(program, new PublicKey(platformId), NATIVE_MINT);
  const { transaction } = await raydium.launchpad.claimVaultPlatformFee({ programId: program, platformId: new PublicKey(platformId), mintB: NATIVE_MINT, txVersion: TxVersion.LEGACY });
  if ((await liveVault(conn, pair)).upgraded) swapKeys(transaction.instructions, program, [pair]);
  transaction.add(unwrap(userKey));
  setBudget(transaction, cfg);
  return signAndSend(step, conn, cfg, wallet, userKey, transaction, 'platform fee claim');
}

// The owner's one-time setup: creates Epoch One's own LaunchLab platform account, so the platform fee goes to the signing wallet.
export async function launchLabCreatePlatform({ cluster, programId, wallet, user, web, img, feeBps, creatorFeeBps }, step) {
  const { cfg, conn } = await open(cluster);
  const userKey = new PublicKey(user), program = new PublicKey(programId);
  const platformId = getPdaPlatformId(program, userKey).publicKey;
  if (await conn.getAccountInfo(platformId)) { step('Platform')('ok', 'This wallet already has a platform account'); return platformId.toBase58(); }
  if (!(feeBps >= 0 && feeBps <= 200)) throw new Error('The platform fee must be 0 to 2%.');
  if (!(creatorFeeBps >= 0 && creatorFeeBps <= 50)) throw new Error('The creator fee must be 0 to 0.5%.');
  const raydium = await loadRaydium(cfg, conn, userKey);
  const cpmm = await raydium.api.getCpmmConfigs();
  const first = cpmm.find((c) => c.index === 0) || cpmm[0];
  if (!first) throw new Error('Could not read the pool settings from the launchpad.');
  const { transaction } = await raydium.launchpad.createPlatformConfig({
    programId: program, platformAdmin: userKey, platformClaimFeeWallet: userKey, platformLockNftWallet: userKey, platformVestingWallet: userKey,
    cpConfigId: new PublicKey(first.id), transferFeeExtensionAuth: userKey,
    // At graduation 90% of the pool's liquidity is burned and 10% is locked for the platform.
    migrateCpLockNftScale: { platformScale: new BN(100000), creatorScale: new BN(0), burnScale: new BN(900000) },
    feeRate: new BN(Math.round(feeBps * 100)), creatorFeeRate: new BN(Math.round(creatorFeeBps * 100)),
    name: 'Epoch One', web, img, txVersion: TxVersion.LEGACY
  });
  await signAndSend(step, conn, cfg, wallet, userKey, transaction, 'platform setup');
  return platformId.toBase58();
}
