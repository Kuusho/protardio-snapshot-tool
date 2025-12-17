/**
 * $HIGHER Holder Snapshot with Tiered Whitelist
 * 
 * Fetches $HIGHER holders, calculates holding duration, assigns tiers,
 * and cross-references with Farcaster.
 * 
 * Tiers:
 *   💎 Diamond: 444+ days → 3 mints
 *   🥇 Gold: 111+ days → 2 mints
 *   🎫 Base: < 111 days → 1 mint
 * 
 * Usage: npm run higher-snapshot
 */

import * as fs from 'fs';
import * as path from 'path';
import { createPublicClient, http, formatUnits, parseAbiItem, type Log } from 'viem';
import { base } from 'viem/chains';
import { CONFIG } from '../config.js';

// Create viem client for Base
const client = createPublicClient({
  chain: base,
  transport: http(CONFIG.BASE_RPC_URL),
});

// ERC-20 Transfer event
const transferEvent = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');

interface Transfer {
  blockNumber: bigint;
  timestamp: number;
  from: string;
  to: string;
  value: bigint;
}

interface FarcasterUser {
  fid: number;
  username: string;
  displayName: string;
  followerCount: number;
}

interface HolderInfo {
  address: string;
  balance: bigint;
  balanceFormatted: string;
  firstReceived: number;
  holdingDays: number;
  tier: number;
  mints: number;
  tierLabel: string;
  farcaster?: FarcasterUser;
}

// Alchemy Asset Transfers API response types
interface AlchemyTransfer {
  blockNum: string;
  from: string;
  to: string;
  value: number;
  rawContract: { value: string };
  metadata: { blockTimestamp: string };
}

interface AlchemyResponse {
  result: {
    transfers: AlchemyTransfer[];
    pageKey?: string;
  };
}

// Fetch all $HIGHER transfers via Alchemy Asset Transfers API
async function fetchTransfers(): Promise<Transfer[]> {
  console.log('📥 Fetching $HIGHER transfers via Alchemy Asset Transfers API...');
  console.log(`   Token: ${CONFIG.HIGHER_TOKEN}`);

  const allTransfers: Transfer[] = [];
  let pageKey: string | undefined;
  let pageCount = 0;

  while (true) {
    const body: any = {
      id: 1,
      jsonrpc: '2.0',
      method: 'alchemy_getAssetTransfers',
      params: [{
        fromBlock: '0x213cde', // Block 2178270 ($HIGHER deploy)
        toBlock: 'latest',
        contractAddresses: [CONFIG.HIGHER_TOKEN],
        category: ['erc20'],
        withMetadata: true,
        maxCount: '0x3e8', // 1000 per page
        order: 'asc',
        ...(pageKey ? { pageKey } : {}),
      }],
    };

    let data: AlchemyResponse | null = null;
    let retries = 3;

    while (retries > 0) {
      try {
        const response = await fetch(CONFIG.BASE_RPC_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

        const text = await response.text();
        if (!text || text === 'undefined') {
          throw new Error('Empty response from API');
        }
        data = JSON.parse(text);
        break;
      } catch (e) {
        retries--;
        if (retries === 0) {
          console.error(`\n❌ API error after retries: ${e}`);
          throw e;
        }
        console.log(`\n⚠️ Retry ${3 - retries}/3...`);
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }

    if (!data || !data.result?.transfers) {
      console.error('API Error:', JSON.stringify(data).slice(0, 500));
      break;
    }

    for (const tx of data.result.transfers) {
      const timestamp = new Date(tx.metadata.blockTimestamp).getTime() / 1000;
      allTransfers.push({
        blockNumber: BigInt(tx.blockNum),
        timestamp: Math.floor(timestamp),
        from: tx.from.toLowerCase(),
        to: (tx.to || '0x0000000000000000000000000000000000000000').toLowerCase(),
        value: BigInt(tx.rawContract.value),
      });
    }

    pageCount++;
    process.stdout.write(`\r   Page ${pageCount} | ${allTransfers.length.toLocaleString()} transfers`);

    if (!data.result.pageKey) break;
    pageKey = data.result.pageKey;

    // Small delay to avoid rate limits
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  console.log(`\n✅ ${allTransfers.length.toLocaleString()} transfers fetched\n`);
  return allTransfers;
}

// Lookup Farcaster users
async function lookupFarcaster(addresses: string[]): Promise<Map<string, FarcasterUser>> {
  const fcMap = new Map<string, FarcasterUser>();
  
  console.log(`🔍 Looking up ${addresses.length.toLocaleString()} addresses on Neynar...`);
  
  const batchSize = CONFIG.NEYNAR_BATCH_SIZE;
  let processed = 0;
  
  for (let i = 0; i < addresses.length; i += batchSize) {
    const batch = addresses.slice(i, i + batchSize);
    
    try {
      const response = await fetch(
        `https://api.neynar.com/v2/farcaster/user/bulk-by-address?addresses=${batch.join(',')}`,
        { headers: { 'accept': 'application/json', 'x-api-key': CONFIG.NEYNAR_API_KEY } }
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
      await new Promise(resolve => setTimeout(resolve, 200));
    } catch (e) {
      console.error('\n❌ Neynar error:', e);
    }
  }
  
  console.log('\n');
  return fcMap;
}

function getTier(days: number): { tier: number; mints: number; label: string } {
  if (days >= CONFIG.TIERS.DIAMOND.minDays) return { tier: 3, mints: 3, label: CONFIG.TIERS.DIAMOND.label };
  if (days >= CONFIG.TIERS.GOLD.minDays) return { tier: 2, mints: 2, label: CONFIG.TIERS.GOLD.label };
  return { tier: 1, mints: 1, label: CONFIG.TIERS.BASE.label };
}

async function main() {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║       $HIGHER HOLDER SNAPSHOT - PROTARDIO WHITELIST       ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`💰 Minimum: ${CONFIG.HIGHER_MIN_BALANCE.toLocaleString()} $HIGHER`);
  console.log(`💎 Tier 3: ${CONFIG.TIERS.DIAMOND.minDays}+ days → ${CONFIG.TIERS.DIAMOND.mints} mints`);
  console.log(`🥇 Tier 2: ${CONFIG.TIERS.GOLD.minDays}+ days → ${CONFIG.TIERS.GOLD.mints} mints`);
  console.log(`🎫 Tier 1: < ${CONFIG.TIERS.GOLD.minDays} days → ${CONFIG.TIERS.BASE.mints} mint`);
  console.log('');

  const currentTimestamp = Math.floor(Date.now() / 1000);
  
  // Fetch transfers
  const transfers = await fetchTransfers();
  if (transfers.length === 0) {
    console.log('❌ No transfers found. Check RPC connection.');
    return;
  }

  // Build balances and first-received tracking
  console.log('🔧 Building holder history...');
  
  const balances: Record<string, bigint> = {};
  const firstReceived: Record<string, number> = {};
  const ZERO = '0x0000000000000000000000000000000000000000';

  for (const tx of transfers) {
    const from = tx.from;
    const to = tx.to;
    const value = tx.value;
    const timestamp = tx.timestamp;

    if (from !== ZERO) {
      balances[from] = (balances[from] || 0n) - value;
      if (balances[from] <= 0n) {
        delete firstReceived[from];
        balances[from] = 0n;
      }
    }

    if (to !== ZERO) {
      const prev = balances[to] || 0n;
      balances[to] = prev + value;
      if (prev === 0n && !firstReceived[to]) {
        firstReceived[to] = timestamp;
      }
    }
  }

  // Filter holders with balance >= minimum
  const minBalance = BigInt(CONFIG.HIGHER_MIN_BALANCE) * BigInt(10 ** CONFIG.HIGHER_DECIMALS);
  const holdersWithBalance = Object.entries(balances)
    .filter(([addr, bal]) => bal >= minBalance && firstReceived[addr])
    .map(([addr]) => addr);

  console.log(`📍 ${holdersWithBalance.length.toLocaleString()} addresses with ${CONFIG.HIGHER_MIN_BALANCE.toLocaleString()}+ $HIGHER\n`);

  // Lookup Farcaster
  const fcUsers = await lookupFarcaster(holdersWithBalance);

  // Build final list
  const holders: HolderInfo[] = [];

  for (const address of holdersWithBalance) {
    const balance = balances[address];
    const holdingDays = Math.floor((currentTimestamp - firstReceived[address]) / 86400);
    const { tier, mints, label } = getTier(holdingDays);
    const farcaster = fcUsers.get(address);

    holders.push({
      address,
      balance,
      balanceFormatted: formatUnits(balance, CONFIG.HIGHER_DECIMALS),
      firstReceived: firstReceived[address],
      holdingDays,
      tier,
      mints,
      tierLabel: label,
      farcaster,
    });
  }

  // Sort by tier desc, then holding days desc
  holders.sort((a, b) => b.tier !== a.tier ? b.tier - a.tier : b.holdingDays - a.holdingDays);

  // Stats
  const tier3 = holders.filter(h => h.tier === 3);
  const tier2 = holders.filter(h => h.tier === 2);
  const tier1 = holders.filter(h => h.tier === 1);
  const withFC = holders.filter(h => h.farcaster);
  const totalMints = holders.reduce((s, h) => s + h.mints, 0);

  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║                       RESULTS                             ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`📊 Total Holders: ${holders.length.toLocaleString()}`);
  console.log(`🎭 With Farcaster: ${withFC.length.toLocaleString()} (${((withFC.length / holders.length) * 100).toFixed(1)}%)`);
  console.log('');
  console.log('📈 Tier Breakdown:');
  console.log(`   💎 Tier 3: ${tier3.length.toLocaleString()} holders → ${(tier3.length * 3).toLocaleString()} mints`);
  console.log(`   🥇 Tier 2: ${tier2.length.toLocaleString()} holders → ${(tier2.length * 2).toLocaleString()} mints`);
  console.log(`   🎫 Tier 1: ${tier1.length.toLocaleString()} holders → ${tier1.length.toLocaleString()} mints`);
  console.log('');
  console.log(`🎟️  Total Mints: ${totalMints.toLocaleString()}`);
  console.log('');

  // Top tier 3
  console.log('─'.repeat(70));
  console.log('TOP 15 TIER 3 (💎 Diamond Hands)');
  console.log('─'.repeat(70));
  for (const h of tier3.slice(0, 15)) {
    const fc = h.farcaster ? `@${h.farcaster.username}` : 'no FC';
    const bal = parseFloat(h.balanceFormatted).toLocaleString(undefined, { maximumFractionDigits: 0 });
    console.log(`${h.address.slice(0, 12)}... | ${h.holdingDays} days | ${bal.padStart(15)} HIGHER | ${fc}`);
  }

  // Export
  const timestamp = Date.now();
  const outputDir = path.join(process.cwd(), 'output');
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  // Full CSV
  const fullCsv = [
    'address,tier,mints,holding_days,balance,fid,username,followers',
    ...holders.map(h => `${h.address},${h.tier},${h.mints},${h.holdingDays},${h.balanceFormatted},${h.farcaster?.fid || ''},${h.farcaster?.username || ''},${h.farcaster?.followerCount || ''}`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `higher_whitelist_full_${timestamp}.csv`), fullCsv);

  // Simple whitelist
  const simpleWl = ['address,mints', ...holders.map(h => `${h.address},${h.mints}`)].join('\n');
  fs.writeFileSync(path.join(outputDir, `higher_whitelist_simple_${timestamp}.csv`), simpleWl);

  // FC only whitelist
  const fcWl = [
    'address,mints,fid,username',
    ...withFC.map(h => `${h.address},${h.mints},${h.farcaster!.fid},${h.farcaster!.username}`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `higher_whitelist_fc_only_${timestamp}.csv`), fcWl);

  // JSON
  const json = {
    snapshotDate: new Date().toISOString(),
    tiers: CONFIG.TIERS,
    stats: { total: holders.length, withFC: withFC.length, tier3: tier3.length, tier2: tier2.length, tier1: tier1.length, totalMints },
    holders: holders.map(h => ({
      address: h.address, tier: h.tier, mints: h.mints, holdingDays: h.holdingDays,
      balance: h.balanceFormatted, fid: h.farcaster?.fid, username: h.farcaster?.username,
    })),
  };
  fs.writeFileSync(path.join(outputDir, `higher_whitelist_${timestamp}.json`), JSON.stringify(json, null, 2));

  console.log('');
  console.log('📁 Output files in ./output/');
  console.log(`   ✅ higher_whitelist_full_${timestamp}.csv`);
  console.log(`   ✅ higher_whitelist_simple_${timestamp}.csv`);
  console.log(`   ✅ higher_whitelist_fc_only_${timestamp}.csv`);
  console.log(`   ✅ higher_whitelist_${timestamp}.json`);
}

main().catch(console.error);
