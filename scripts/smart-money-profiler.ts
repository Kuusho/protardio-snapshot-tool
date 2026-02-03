/**
 * Smart Money Profiler
 *
 * Identifies "smart money" addresses by finding repeat early buyers of Clanker
 * tokens, tracking BOTH wins AND losses to calculate true hit rates.
 *
 * Hit Rate = (successful early buys) / (total early buys)
 * Miss Rate = (failed early buys) / (total early buys)
 *
 * Also generates ANTI-SIGNAL: wallets with highest loss rates (either bad at
 * picking OR potentially rug insiders who are always suspiciously "early").
 *
 * Qualification (Smart Money):
 *   - Minimum 3 early buys
 *   - Minimum 20% hit rate
 *
 * Qualification (Anti-Signal):
 *   - Minimum 3 early buys
 *   - 70%+ miss rate
 *
 * Tiers:
 *   Alpha: 50%+ hit rate → 3 mints
 *   Sharp: 33%+ hit rate → 2 mints
 *   Edge: 20%+ hit rate → 1 mint
 *
 * Usage: npm run smart-money
 */

import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';

// =============================================================================
// Types
// =============================================================================

interface ClankerToken {
  id: number;
  contractAddress: string;
  name: string;
  symbol: string;
  deployedAt: number; // Unix timestamp
  poolAddress: string;
  marketCap: number;
  isSuccessful: boolean; // >= $500K mcap
}

interface EarlyBuy {
  address: string;
  tokenAddress: string;
  tokenSymbol: string;
  timestamp: number;
  blockNumber: string;
  isSuccessful: boolean;
}

interface AddressStats {
  address: string;
  earlyBuys: EarlyBuy[];
  totalEarlyBuys: number;
  successfulBuys: number;
  failedBuys: number;
  hitRate: number;
  missRate: number;
  avgEntryMinutes: number;
  bestPick: string; // Symbol of highest mcap token bought early
  bestPickMcap: number;
  worstPick: string; // Symbol of lowest mcap token (potential rug)
  worstPickMcap: number;
}

interface SmartMoneyProfile extends AddressStats {
  tier: number;
  mints: number;
  tierLabel: string;
  isAntiSignal: boolean; // true if this is a high-loss-rate wallet
  farcaster?: {
    fid: number;
    username: string;
    displayName: string;
    followerCount: number;
  };
}

// Known infrastructure addresses to filter out
const INFRASTRUCTURE_ADDRESSES = new Set([
  '0x0000000000000000000000000000000000000000', // Zero address
  '0x63d2dfea64b3433f4071a98665bcd7ca14d93496', // Clanker locker
  '0xe85a59c628f7d27878aceb4bf3b35733630083a9', // Clanker factory
  '0x00000000009726632680fb29d3f7a9734e3010e2', // System address
]);

interface ClankerApiResponse {
  data: Array<{
    id: number;
    contract_address: string;
    name: string;
    symbol: string;
    created_at: string;
    deployed_at: string;
    pool_address: string;
    priceUsd?: number;
    supply?: string;
    starting_market_cap?: number;
  }>;
  total: number;
  cursor?: string;
}

interface AlchemyTransfer {
  blockNum: string;
  from: string;
  to: string;
  value: number;
  rawContract: { value: string; address: string };
  metadata: { blockTimestamp: string };
}

interface AlchemyResponse {
  result: {
    transfers: AlchemyTransfer[];
    pageKey?: string;
  };
}

// =============================================================================
// Clanker API
// =============================================================================

async function fetchClankerTokens(): Promise<ClankerToken[]> {
  const { CLANKER_API_BASE, SMART_MONEY } = CONFIG;
  const tokens: ClankerToken[] = [];
  let cursor: string | undefined;
  let page = 0;

  console.log(`📥 Fetching ${SMART_MONEY.TOP_TOKENS_COUNT} recent Clanker tokens (winners AND losers)...`);

  while (tokens.length < SMART_MONEY.TOP_TOKENS_COUNT) {
    const params = new URLSearchParams({
      sortBy: 'deployed-at',  // Get by deploy time, not market cap - captures both W's and L's
      sort: 'desc',           // Newest first
      limit: '20',
      chainId: SMART_MONEY.CHAIN_ID.toString(),
      ...(cursor ? { cursor } : {}),
    });

    try {
      const response = await fetch(`${CLANKER_API_BASE}/tokens?${params}`, {
        headers: {
          'x-api-key': CONFIG.CLANKER_API_KEY,
        },
      });

      if (!response.ok) {
        console.error(`\n❌ Clanker API error: ${response.status}`);
        break;
      }

      const data: ClankerApiResponse = await response.json();

      if (!data.data || data.data.length === 0) break;

      for (const token of data.data) {
        // Calculate market cap from price * supply
        // Supply is in wei (18 decimals), so we divide by 10^18
        const supply = token.supply ? BigInt(token.supply) : 0n;
        const supplyFloat = Number(supply) / 1e18;
        const price = token.priceUsd || 0;
        const mcap = price * supplyFloat;

        // Include ALL tokens - we need both winners AND losers for true hit rate
        tokens.push({
          id: token.id,
          contractAddress: token.contract_address.toLowerCase(),
          name: token.name,
          symbol: token.symbol,
          deployedAt: new Date(token.deployed_at || token.created_at).getTime() / 1000,
          poolAddress: token.pool_address?.toLowerCase() || '',
          marketCap: mcap,
          isSuccessful: mcap >= SMART_MONEY.SUCCESS_MARKET_CAP,
        });

        if (tokens.length >= SMART_MONEY.TOP_TOKENS_COUNT) break;
      }

      const successful = tokens.filter(t => t.isSuccessful).length;
      const failed = tokens.length - successful;
      page++;
      process.stdout.write(`\r   Page ${page} | ${tokens.length} tokens (✅ ${successful} winners, ❌ ${failed} losers)`);

      // Use cursor for pagination - if no cursor, we're done
      if (!data.cursor) break;
      cursor = data.cursor;

      await new Promise(resolve => setTimeout(resolve, 200));
    } catch (e) {
      console.error(`\n❌ Error fetching Clanker tokens:`, e);
      break;
    }
  }

  const successful = tokens.filter(t => t.isSuccessful).length;
  const failed = tokens.length - successful;
  console.log(`\n✅ ${tokens.length} tokens fetched (✅ ${successful} winners at $500K+, ❌ ${failed} losers)\n`);

  return tokens;
}

// =============================================================================
// Alchemy Transfers (Time-Windowed)
// =============================================================================

async function fetchEarlyBuyers(token: ClankerToken): Promise<EarlyBuy[]> {
  const { BASE_RPC_URL, SMART_MONEY } = CONFIG;
  const earlyBuys: EarlyBuy[] = [];

  // Calculate time window
  const deployTimestamp = token.deployedAt;
  const windowEndTimestamp = deployTimestamp + (SMART_MONEY.EARLY_WINDOW_HOURS * 3600);

  // Convert to approximate block range (Base ~2s blocks)
  // We fetch all and filter by timestamp for accuracy
  const deployBlock = await getBlockAtTimestamp(deployTimestamp);
  if (!deployBlock) return earlyBuys;

  let pageKey: string | undefined;
  const seenAddresses = new Set<string>();
  const ZERO = '0x0000000000000000000000000000000000000000';

  while (true) {
    const body = {
      id: 1,
      jsonrpc: '2.0',
      method: 'alchemy_getAssetTransfers',
      params: [{
        fromBlock: `0x${deployBlock.toString(16)}`,
        toBlock: 'latest',
        contractAddresses: [token.contractAddress],
        category: ['erc20'],
        withMetadata: true,
        maxCount: '0x3e8',
        order: 'asc',
        ...(pageKey ? { pageKey } : {}),
      }],
    };

    let data: AlchemyResponse | null = null;
    let retries = 3;

    while (retries > 0) {
      try {
        const response = await fetch(BASE_RPC_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

        const text = await response.text();
        if (!text) throw new Error('Empty response');
        data = JSON.parse(text);
        break;
      } catch (e) {
        retries--;
        if (retries === 0) throw e;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }

    if (!data?.result?.transfers) break;

    for (const tx of data.result.transfers) {
      const timestamp = new Date(tx.metadata.blockTimestamp).getTime() / 1000;

      // Only include transfers within the early window
      if (timestamp > windowEndTimestamp) {
        // We're past the window, stop processing this token
        return earlyBuys;
      }

      const buyer = tx.to?.toLowerCase();

      // Skip mints, burns, and pool addresses
      if (!buyer || buyer === ZERO || buyer === token.poolAddress) continue;
      if (tx.from?.toLowerCase() === ZERO) continue; // Skip mints

      // Skip known infrastructure addresses (lockers, factories, etc.)
      if (INFRASTRUCTURE_ADDRESSES.has(buyer)) continue;

      // Only count first buy per address per token
      if (seenAddresses.has(buyer)) continue;
      seenAddresses.add(buyer);

      earlyBuys.push({
        address: buyer,
        tokenAddress: token.contractAddress,
        tokenSymbol: token.symbol,
        timestamp,
        blockNumber: tx.blockNum,
        isSuccessful: token.isSuccessful,
      });
    }

    if (!data.result.pageKey) break;
    pageKey = data.result.pageKey;

    await new Promise(resolve => setTimeout(resolve, 100));
  }

  return earlyBuys;
}

async function getBlockAtTimestamp(timestamp: number): Promise<number | null> {
  // Estimate block number from timestamp
  // Base started around block 0 at timestamp ~1686789347 (June 2023)
  // Average block time is ~2 seconds
  const BASE_GENESIS_TIMESTAMP = 1686789347;
  const BLOCK_TIME = 2;

  const estimatedBlock = Math.max(0, Math.floor((timestamp - BASE_GENESIS_TIMESTAMP) / BLOCK_TIME));
  return estimatedBlock;
}

// =============================================================================
// Hit Rate Calculation
// =============================================================================

interface CalculationResult {
  smartMoney: Map<string, AddressStats>;
  antiSignal: Map<string, AddressStats>;
  allStats: Map<string, AddressStats>;
}

function calculateHitRates(allBuys: EarlyBuy[]): CalculationResult {
  const addressStats = new Map<string, AddressStats>();
  const { MIN_EARLY_BUYS, MIN_HIT_RATE } = CONFIG.SMART_MONEY;
  const MIN_MISS_RATE = 0.70; // 70%+ loss rate = anti-signal

  // Group buys by address
  for (const buy of allBuys) {
    if (!addressStats.has(buy.address)) {
      addressStats.set(buy.address, {
        address: buy.address,
        earlyBuys: [],
        totalEarlyBuys: 0,
        successfulBuys: 0,
        failedBuys: 0,
        hitRate: 0,
        missRate: 0,
        avgEntryMinutes: 0,
        bestPick: '',
        bestPickMcap: 0,
        worstPick: '',
        worstPickMcap: Infinity,
      });
    }
    addressStats.get(buy.address)!.earlyBuys.push(buy);
  }

  // Calculate stats for each address
  for (const [address, stats] of addressStats) {
    stats.totalEarlyBuys = stats.earlyBuys.length;
    stats.successfulBuys = stats.earlyBuys.filter(b => b.isSuccessful).length;
    stats.failedBuys = stats.totalEarlyBuys - stats.successfulBuys;
    stats.hitRate = stats.totalEarlyBuys > 0
      ? stats.successfulBuys / stats.totalEarlyBuys
      : 0;
    stats.missRate = stats.totalEarlyBuys > 0
      ? stats.failedBuys / stats.totalEarlyBuys
      : 0;
  }

  // Filter to qualified smart money (high hit rate)
  const smartMoney = new Map<string, AddressStats>();
  for (const [address, stats] of addressStats) {
    if (stats.totalEarlyBuys >= MIN_EARLY_BUYS && stats.hitRate >= MIN_HIT_RATE) {
      smartMoney.set(address, stats);
    }
  }

  // Filter to anti-signal (high miss rate - potential bad pickers or rug insiders)
  const antiSignal = new Map<string, AddressStats>();
  for (const [address, stats] of addressStats) {
    if (stats.totalEarlyBuys >= MIN_EARLY_BUYS && stats.missRate >= MIN_MISS_RATE) {
      antiSignal.set(address, stats);
    }
  }

  return { smartMoney, antiSignal, allStats: addressStats };
}

// =============================================================================
// Farcaster Enrichment
// =============================================================================

async function enrichWithFarcaster(
  profiles: SmartMoneyProfile[]
): Promise<SmartMoneyProfile[]> {
  const addresses = profiles.map(p => p.address);

  console.log(`🔍 Looking up ${addresses.length.toLocaleString()} addresses on Neynar...`);

  const fcMap = new Map<string, SmartMoneyProfile['farcaster']>();
  const batchSize = CONFIG.NEYNAR_BATCH_SIZE;
  let processed = 0;

  for (let i = 0; i < addresses.length; i += batchSize) {
    const batch = addresses.slice(i, i + batchSize);

    try {
      const response = await fetch(
        `https://api.neynar.com/v2/farcaster/user/bulk-by-address?addresses=${batch.join(',')}`,
        {
          headers: {
            'accept': 'application/json',
            'x-api-key': CONFIG.NEYNAR_API_KEY,
          },
        }
      );

      if (response.ok) {
        const data = await response.json();
        for (const [addr, users] of Object.entries(data)) {
          if (Array.isArray(users) && users.length > 0) {
            const u = users[0] as any;
            fcMap.set(addr.toLowerCase(), {
              fid: u.fid,
              username: u.username,
              displayName: u.display_name || u.username,
              followerCount: u.follower_count || 0,
            });
          }
        }
      }

      processed += batch.length;
      process.stdout.write(`\r   ${processed.toLocaleString()} / ${addresses.length.toLocaleString()} | Found: ${fcMap.size.toLocaleString()}`);

      await new Promise(resolve => setTimeout(resolve, 100));
    } catch (e) {
      console.error('\n❌ Neynar error:', e);
    }
  }

  console.log('\n');

  // Attach Farcaster data to profiles
  for (const profile of profiles) {
    profile.farcaster = fcMap.get(profile.address);
  }

  return profiles;
}

// =============================================================================
// Tier Assignment
// =============================================================================

function assignTier(hitRate: number): { tier: number; mints: number; label: string } {
  const { TIERS } = CONFIG.SMART_MONEY;

  if (hitRate >= TIERS.ALPHA.minRate) {
    return { tier: 3, mints: TIERS.ALPHA.mints, label: TIERS.ALPHA.label };
  }
  if (hitRate >= TIERS.SHARP.minRate) {
    return { tier: 2, mints: TIERS.SHARP.mints, label: TIERS.SHARP.label };
  }
  return { tier: 1, mints: TIERS.EDGE.mints, label: TIERS.EDGE.label };
}

// =============================================================================
// Export
// =============================================================================

function exportResults(
  profiles: SmartMoneyProfile[],
  antiSignalProfiles: SmartMoneyProfile[],
  tokens: ClankerToken[],
  allBuysCount: number
): void {
  const timestamp = Date.now();
  const outputDir = path.join(process.cwd(), 'output');
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  // Sort by hit rate descending for leaderboard
  const ranked = [...profiles].sort((a, b) => {
    if (b.hitRate !== a.hitRate) return b.hitRate - a.hitRate;
    return b.totalEarlyBuys - a.totalEarlyBuys;
  });

  // Leaderboard CSV
  const leaderboardCsv = [
    'rank,address,hit_rate,miss_rate,early_buys,successes,fails,best_pick,avg_entry_minutes,tier,mints,fid,username,followers',
    ...ranked.map((p, i) =>
      `${i + 1},${p.address},${p.hitRate.toFixed(3)},${p.missRate.toFixed(3)},${p.totalEarlyBuys},${p.successfulBuys},${p.failedBuys},${p.bestPick},${Math.round(p.avgEntryMinutes)},${p.tier},${p.mints},${p.farcaster?.fid || ''},${p.farcaster?.username || ''},${p.farcaster?.followerCount || ''}`
    ),
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `smart_money_leaderboard_${timestamp}.csv`), leaderboardCsv);

  // Full CSV
  const fullCsv = [
    'address,tier,mints,hit_rate,miss_rate,early_buys,successes,fails,avg_entry_minutes,best_pick,worst_pick,fid,username,followers',
    ...profiles.map(p =>
      `${p.address},${p.tier},${p.mints},${p.hitRate.toFixed(3)},${p.missRate.toFixed(3)},${p.totalEarlyBuys},${p.successfulBuys},${p.failedBuys},${Math.round(p.avgEntryMinutes)},${p.bestPick},${p.worstPick},${p.farcaster?.fid || ''},${p.farcaster?.username || ''},${p.farcaster?.followerCount || ''}`
    ),
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `smart_money_full_${timestamp}.csv`), fullCsv);

  // FC-only CSV
  const fcProfiles = profiles.filter(p => p.farcaster);
  const fcCsv = [
    'address,tier,mints,hit_rate,miss_rate,early_buys,successes,fails,fid,username,followers',
    ...fcProfiles.map(p =>
      `${p.address},${p.tier},${p.mints},${p.hitRate.toFixed(3)},${p.missRate.toFixed(3)},${p.totalEarlyBuys},${p.successfulBuys},${p.failedBuys},${p.farcaster!.fid},${p.farcaster!.username},${p.farcaster!.followerCount}`
    ),
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `smart_money_fc_only_${timestamp}.csv`), fcCsv);

  // Simple whitelist (for merge-whitelists.ts compatibility)
  const simpleCsv = ['address,mints', ...profiles.map(p => `${p.address},${p.mints}`)].join('\n');
  fs.writeFileSync(path.join(outputDir, `smart_money_simple_${timestamp}.csv`), simpleCsv);

  // Anti-signal CSV (sorted by miss rate)
  if (antiSignalProfiles.length > 0) {
    const antiRanked = [...antiSignalProfiles].sort((a, b) => {
      if (b.missRate !== a.missRate) return b.missRate - a.missRate;
      return b.totalEarlyBuys - a.totalEarlyBuys;
    });

    const antiCsv = [
      'rank,address,miss_rate,hit_rate,early_buys,fails,successes,worst_pick,best_pick,fid,username,followers',
      ...antiRanked.map((p, i) =>
        `${i + 1},${p.address},${p.missRate.toFixed(3)},${p.hitRate.toFixed(3)},${p.totalEarlyBuys},${p.failedBuys},${p.successfulBuys},${p.worstPick},${p.bestPick},${p.farcaster?.fid || ''},${p.farcaster?.username || ''},${p.farcaster?.followerCount || ''}`
      ),
    ].join('\n');
    fs.writeFileSync(path.join(outputDir, `anti_signal_${timestamp}.csv`), antiCsv);
  }

  // Tokens CSV (all analyzed tokens with market caps)
  const tokensCsv = [
    'contract_address,symbol,name,market_cap,market_cap_formatted,is_successful,deployed_at',
    ...tokens
      .sort((a, b) => b.marketCap - a.marketCap) // Sort by mcap descending
      .map(t => {
        const mcapFormatted = t.marketCap >= 1_000_000
          ? `$${(t.marketCap / 1_000_000).toFixed(2)}M`
          : t.marketCap >= 1_000
            ? `$${(t.marketCap / 1_000).toFixed(1)}K`
            : `$${t.marketCap.toFixed(2)}`;
        return `${t.contractAddress},${t.symbol},"${t.name}",${Math.round(t.marketCap)},${mcapFormatted},${t.isSuccessful},${new Date(t.deployedAt * 1000).toISOString()}`;
      }),
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `tokens_analyzed_${timestamp}.csv`), tokensCsv);

  // Summary stats
  const tierCounts = {
    alpha: profiles.filter(p => p.tier === 3).length,
    sharp: profiles.filter(p => p.tier === 2).length,
    edge: profiles.filter(p => p.tier === 1).length,
  };

  const avgHitRate = profiles.length > 0
    ? profiles.reduce((sum, p) => sum + p.hitRate, 0) / profiles.length
    : 0;

  const topHitRate = profiles.length > 0
    ? Math.max(...profiles.map(p => p.hitRate))
    : 0;

  const avgMissRate = antiSignalProfiles.length > 0
    ? antiSignalProfiles.reduce((sum, p) => sum + p.missRate, 0) / antiSignalProfiles.length
    : 0;

  // JSON with full data + summary (including anti-signal)
  const json = {
    generatedAt: new Date().toISOString(),
    config: CONFIG.SMART_MONEY,
    summary: {
      tokensAnalyzed: tokens.length,
      successfulTokens: tokens.filter(t => t.isSuccessful).length,
      failedTokens: tokens.filter(t => !t.isSuccessful).length,
      totalEarlyBuyers: allBuysCount,
      qualifiedSmartMoney: profiles.length,
      qualifiedAntiSignal: antiSignalProfiles.length,
      avgHitRate: parseFloat(avgHitRate.toFixed(3)),
      topHitRate: parseFloat(topHitRate.toFixed(3)),
      avgMissRate: parseFloat(avgMissRate.toFixed(3)),
      tierDistribution: tierCounts,
      withFarcaster: fcProfiles.length,
    },
    leaderboard: ranked.slice(0, 50).map((p, i) => ({
      rank: i + 1,
      address: p.address,
      hitRate: parseFloat(p.hitRate.toFixed(3)),
      missRate: parseFloat(p.missRate.toFixed(3)),
      earlyBuys: p.totalEarlyBuys,
      successes: p.successfulBuys,
      fails: p.failedBuys,
      bestPick: p.bestPick,
      tier: p.tier,
      mints: p.mints,
      fid: p.farcaster?.fid,
      username: p.farcaster?.username,
    })),
    antiSignal: antiSignalProfiles.length > 0 ? [...antiSignalProfiles]
      .sort((a, b) => b.missRate - a.missRate)
      .slice(0, 50)
      .map((p, i) => ({
        rank: i + 1,
        address: p.address,
        missRate: parseFloat(p.missRate.toFixed(3)),
        hitRate: parseFloat(p.hitRate.toFixed(3)),
        earlyBuys: p.totalEarlyBuys,
        fails: p.failedBuys,
        successes: p.successfulBuys,
        worstPick: p.worstPick,
        fid: p.farcaster?.fid,
        username: p.farcaster?.username,
      })) : [],
    profiles: profiles.map(p => ({
      address: p.address,
      tier: p.tier,
      mints: p.mints,
      hitRate: parseFloat(p.hitRate.toFixed(3)),
      missRate: parseFloat(p.missRate.toFixed(3)),
      earlyBuys: p.totalEarlyBuys,
      successes: p.successfulBuys,
      fails: p.failedBuys,
      avgEntryMinutes: Math.round(p.avgEntryMinutes),
      bestPick: p.bestPick,
      worstPick: p.worstPick,
      fid: p.farcaster?.fid,
      username: p.farcaster?.username,
      followerCount: p.farcaster?.followerCount,
    })),
    // Full token data for analysis
    tokens: tokens.map(t => ({
      contractAddress: t.contractAddress,
      symbol: t.symbol,
      name: t.name,
      marketCap: Math.round(t.marketCap),
      marketCapFormatted: t.marketCap >= 1_000_000
        ? `$${(t.marketCap / 1_000_000).toFixed(2)}M`
        : t.marketCap >= 1_000
          ? `$${(t.marketCap / 1_000).toFixed(1)}K`
          : `$${t.marketCap.toFixed(2)}`,
      isSuccessful: t.isSuccessful,
      deployedAt: new Date(t.deployedAt * 1000).toISOString(),
    })),
  };
  fs.writeFileSync(
    path.join(outputDir, `smart_money_${timestamp}.json`),
    JSON.stringify(json, null, 2)
  );

  console.log('');
  console.log('📁 Output files in ./output/');
  console.log(`   ✅ smart_money_leaderboard_${timestamp}.csv`);
  console.log(`   ✅ smart_money_full_${timestamp}.csv`);
  console.log(`   ✅ smart_money_fc_only_${timestamp}.csv`);
  console.log(`   ✅ smart_money_simple_${timestamp}.csv`);
  console.log(`   📊 tokens_analyzed_${timestamp}.csv`);
  if (antiSignalProfiles.length > 0) {
    console.log(`   ⚠️  anti_signal_${timestamp}.csv`);
  }
  console.log(`   ✅ smart_money_${timestamp}.json`);
}

// =============================================================================
// Main
// =============================================================================

async function main() {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║         SMART MONEY PROFILER - CLANKER EARLY BUYERS       ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`🎯 Success threshold: $${(CONFIG.SMART_MONEY.SUCCESS_MARKET_CAP / 1000).toFixed(0)}K mcap`);
  console.log(`⏰ Early window: ${CONFIG.SMART_MONEY.EARLY_WINDOW_HOURS} hours`);
  console.log(`📊 Min early buys: ${CONFIG.SMART_MONEY.MIN_EARLY_BUYS}`);
  console.log(`📈 Min hit rate: ${(CONFIG.SMART_MONEY.MIN_HIT_RATE * 100).toFixed(0)}%`);
  console.log('');

  // Step 1: Fetch Clanker tokens
  const tokens = await fetchClankerTokens();
  if (tokens.length === 0) {
    console.log('❌ No tokens found. Check Clanker API.');
    return;
  }

  // Step 2: Fetch early buyers for each token
  console.log('📥 Fetching early buyers for each token...');
  const allBuys: EarlyBuy[] = [];
  const tokenMcapMap = new Map<string, { symbol: string; mcap: number }>();

  for (const token of tokens) {
    tokenMcapMap.set(token.contractAddress, {
      symbol: token.symbol,
      mcap: token.marketCap,
    });
  }

  let processed = 0;
  for (const token of tokens) {
    try {
      const buys = await fetchEarlyBuyers(token);
      allBuys.push(...buys);
      processed++;
      process.stdout.write(`\r   ${processed}/${tokens.length} tokens | ${allBuys.length.toLocaleString()} early buys found`);
    } catch (e) {
      console.error(`\n⚠️ Error fetching ${token.symbol}:`, e);
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  console.log(`\n✅ ${allBuys.length.toLocaleString()} total early buys across ${tokens.length} tokens\n`);

  // Step 3: Calculate hit rates (for both smart money AND anti-signal)
  console.log('🔧 Calculating hit rates and miss rates...');
  const { smartMoney, antiSignal, allStats } = calculateHitRates(allBuys);
  console.log(`✅ ${smartMoney.size.toLocaleString()} addresses qualify as smart money`);
  console.log(`⚠️  ${antiSignal.size.toLocaleString()} addresses flagged as anti-signal (70%+ loss rate)\n`);

  if (smartMoney.size === 0 && antiSignal.size === 0) {
    console.log('❌ No addresses meet any qualification criteria.');
    return;
  }

  // Helper to build profile from stats
  function buildProfile(stats: AddressStats, isAntiSignal: boolean): SmartMoneyProfile {
    const { tier, mints, label } = assignTier(stats.hitRate);

    // Find best pick (highest mcap token they bought early)
    let bestPick = '';
    let bestPickMcap = 0;
    let worstPick = '';
    let worstPickMcap = Infinity;

    for (const buy of stats.earlyBuys) {
      const tokenInfo = tokenMcapMap.get(buy.tokenAddress);
      if (tokenInfo) {
        if (tokenInfo.mcap > bestPickMcap) {
          bestPickMcap = tokenInfo.mcap;
          bestPick = tokenInfo.symbol;
        }
        if (tokenInfo.mcap < worstPickMcap) {
          worstPickMcap = tokenInfo.mcap;
          worstPick = tokenInfo.symbol;
        }
      }
    }

    // Calculate average entry time (minutes after deploy)
    const entryTimes = stats.earlyBuys.map(buy => {
      const token = tokens.find(t => t.contractAddress === buy.tokenAddress);
      return token ? (buy.timestamp - token.deployedAt) / 60 : 0;
    });
    const avgEntryMinutes = entryTimes.length > 0
      ? entryTimes.reduce((a, b) => a + b, 0) / entryTimes.length
      : 0;

    return {
      ...stats,
      avgEntryMinutes,
      bestPick,
      bestPickMcap,
      worstPick,
      worstPickMcap: worstPickMcap === Infinity ? 0 : worstPickMcap,
      tier: isAntiSignal ? 0 : tier,
      mints: isAntiSignal ? 0 : mints,
      tierLabel: isAntiSignal ? '🚩 Anti-Signal' : label,
      isAntiSignal,
    };
  }

  // Step 4: Build profiles for smart money
  const profiles: SmartMoneyProfile[] = [];
  for (const [address, stats] of smartMoney) {
    profiles.push(buildProfile(stats, false));
  }

  // Build profiles for anti-signal
  const antiSignalProfiles: SmartMoneyProfile[] = [];
  for (const [address, stats] of antiSignal) {
    antiSignalProfiles.push(buildProfile(stats, true));
  }

  // Step 5: Enrich with Farcaster (both smart money and anti-signal)
  const allProfiles = [...profiles, ...antiSignalProfiles];
  await enrichWithFarcaster(allProfiles);

  // Step 6: Display results
  const alpha = profiles.filter(p => p.tier === 3);
  const sharp = profiles.filter(p => p.tier === 2);
  const edge = profiles.filter(p => p.tier === 1);
  const withFC = profiles.filter(p => p.farcaster);
  const totalMints = profiles.reduce((s, p) => s + p.mints, 0);

  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║                    SMART MONEY RESULTS                    ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`📊 Smart Money Addresses: ${profiles.length.toLocaleString()}`);
  console.log(`🎭 With Farcaster: ${withFC.length.toLocaleString()} (${profiles.length > 0 ? ((withFC.length / profiles.length) * 100).toFixed(1) : 0}%)`);
  console.log('');
  console.log('📈 Tier Breakdown:');
  console.log(`   🔮 Alpha (50%+): ${alpha.length.toLocaleString()} → ${(alpha.length * 3).toLocaleString()} mints`);
  console.log(`   ⚡ Sharp (33%+): ${sharp.length.toLocaleString()} → ${(sharp.length * 2).toLocaleString()} mints`);
  console.log(`   📍 Edge (20%+): ${edge.length.toLocaleString()} → ${edge.length.toLocaleString()} mints`);
  console.log('');
  console.log(`🎟️  Total Mints: ${totalMints.toLocaleString()}`);
  console.log('');

  // Top smart money leaderboard
  const ranked = [...profiles].sort((a, b) => {
    if (b.hitRate !== a.hitRate) return b.hitRate - a.hitRate;
    return b.totalEarlyBuys - a.totalEarlyBuys;
  });

  console.log('─'.repeat(80));
  console.log('TOP 15 SMART MONEY (by Hit Rate)');
  console.log('─'.repeat(80));
  for (const p of ranked.slice(0, 15)) {
    const fc = p.farcaster ? `@${p.farcaster.username}` : 'no FC';
    const rate = `${(p.hitRate * 100).toFixed(0)}%`;
    const picks = `${p.successfulBuys}/${p.totalEarlyBuys}`;
    console.log(
      `${p.address.slice(0, 12)}... | ${rate.padStart(4)} hit rate | ${picks.padStart(5)} picks | ${p.bestPick.padEnd(10)} | ${fc}`
    );
  }

  // Anti-signal leaderboard (highest loss rates)
  if (antiSignalProfiles.length > 0) {
    const antiRanked = [...antiSignalProfiles].sort((a, b) => {
      if (b.missRate !== a.missRate) return b.missRate - a.missRate;
      return b.totalEarlyBuys - a.totalEarlyBuys;
    });
    const antiWithFC = antiSignalProfiles.filter(p => p.farcaster);

    console.log('');
    console.log('╔═══════════════════════════════════════════════════════════╗');
    console.log('║              🚩 ANTI-SIGNAL (HIGH LOSS RATE)              ║');
    console.log('╚═══════════════════════════════════════════════════════════╝');
    console.log('');
    console.log(`⚠️  Anti-Signal Addresses: ${antiSignalProfiles.length.toLocaleString()}`);
    console.log(`🎭 With Farcaster: ${antiWithFC.length.toLocaleString()}`);
    console.log('');
    console.log('─'.repeat(80));
    console.log('TOP 15 ANTI-SIGNAL (by Miss Rate) - Avoid these picks OR potential rug insiders');
    console.log('─'.repeat(80));
    for (const p of antiRanked.slice(0, 15)) {
      const fc = p.farcaster ? `@${p.farcaster.username}` : 'no FC';
      const rate = `${(p.missRate * 100).toFixed(0)}%`;
      const picks = `${p.failedBuys}/${p.totalEarlyBuys}`;
      console.log(
        `${p.address.slice(0, 12)}... | ${rate.padStart(4)} miss rate | ${picks.padStart(5)} L's | ${p.worstPick.padEnd(10)} | ${fc}`
      );
    }
  }

  // Step 7: Export
  exportResults(profiles, antiSignalProfiles, tokens, allBuys.length);
}

main().catch(console.error);
