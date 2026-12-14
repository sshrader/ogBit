'use strict';
// The checks Epoch One runs on every coin page. Each one works from real, public chain numbers (fn names the report in report.js).
// None of them trades, holds funds or predicts a price.
const ABILITIES = {
  HUNTER: { name: 'Launch Block Scan', fn: 'HUNTER', does: 'Finds the wallets that bought in the same block as the launch or the next, and how much of the supply they hold now.' },
  ARCHIVIST: { name: 'Milestone Log', fn: 'ARCHIVIST', does: 'Writes down the moment the coin first passes 25%, 50%, 75% and 90% of the curve, and when it graduates.' },
  SCOUT: { name: 'Holder Radar', fn: 'SCOUT', does: 'Tracks how many wallets hold the coin and how that count has changed since it first looked.' },
  COURIER: { name: 'Record Board', fn: 'COURIER', does: 'Keeps the coin’s records: its highest market cap, most holders and furthest curve progress, with when each was seen.' },
  SENTRY: { name: 'Dev Watch', fn: 'SENTRY', does: 'Watches the dev wallet and the top ten holders, and raises a flag if the dev’s share drops.' },
  ANALYST: { name: 'Cap Tracker', fn: 'ANALYST', does: 'Follows market cap against where it started and where it peaked, and shows how far it is from the high.' },
  WARDEN: { name: 'Sell Impact', fn: 'WARDEN', does: 'Uses the curve’s real reserves to work out what would happen if the dev or the biggest holder sold everything right now.' },
  AUDITOR: { name: 'Authority Audit', fn: 'AUDITOR', does: 'Reads the token itself and says whether its mint authority and freeze authority are revoked.' },
  FLAGSHIP: { name: 'Full check', fn: 'FLAGSHIP', does: 'Runs every check below on the coin at once and reports the headline from each: launch block, milestones, holders, records, dev watch, market cap, sell impact and authorities.' },
};

module.exports = { ABILITIES };
