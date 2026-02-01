/**
 * NFT Holder → Farcaster FID Lookup (Aggregated)
 * 
 * Takes snapshot files from data/snapshots/ and cross-references with Neynar
 * to find which holders have Farcaster accounts.
 * Groups by FID to sum holdings across multiple verified addresses.
 * 
 * Usage: npm run nft-to-fid
 */

import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';

interface FarcasterUser {
  fid: number;
  username: string;
  displayName: string;
  followerCount: number;
  custodyAddress: string;
  verifiedAddresses: string[];
}

interface AggregatedHolder {
  fid?: number;
  username?: string;
  displayName?: string;
  followerCount: number;
  addresses: Set<string>;
  totalHoldings: number;
}

// Parse all snapshot files in data/snapshots/
function parseSnapshotFiles(): Map<string, number> {
  const holdings = new Map<string, number>();
  const snapshotDir = path.join(process.cwd(), 'data', 'snapshots');

  if (!fs.existsSync(snapshotDir)) {
    console.log('❌ No data/snapshots directory found');
    return holdings;
  }

  const files = fs.readdirSync(snapshotDir).filter(f => f.endsWith('.txt') || f.endsWith('.csv'));

  for (const filename of files) {
    const filepath = path.join(snapshotDir, filename);
    const content = fs.readFileSync(filepath, 'utf-8');
    const lines = content.trim().split('\n');

    let count = 0;
    for (const line of lines) {
      // Skip header if present
      if (line.toLowerCase().startsWith('address')) continue;

      const parts = line.split(',');
      const address = parts[0];
      if (!address || !address.startsWith('0x')) continue;

      const addr = address.toLowerCase().trim();
      const amount = parseInt(parts[1]?.trim()) || 1;

      holdings.set(addr, (holdings.get(addr) || 0) + amount);
      count++;
    }

    console.log(`📄 ${filename}: ${count} entries`);
  }

  return holdings;
}

// Lookup addresses on Neynar
async function lookupFarcasterUsers(addresses: string[]): Promise<Map<string, FarcasterUser>> {
  const farcasterMap = new Map<string, FarcasterUser>();

  console.log(`\n🔍 Looking up ${addresses.length.toLocaleString()} addresses on Neynar...`);

  const batchSize = CONFIG.NEYNAR_BATCH_SIZE;
  let processed = 0;

  for (let i = 0; i < addresses.length; i += batchSize) {
    const batch = addresses.slice(i, i + batchSize);

    try {
      const url = `https://api.neynar.com/v2/farcaster/user/bulk-by-address?addresses=${batch.join(',')}`;

      const response = await fetch(url, {
        headers: {
          'accept': 'application/json',
          'x-api-key': CONFIG.NEYNAR_API_KEY,
        },
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`\n❌ Neynar API error: ${response.status} - ${errorText}`);
        continue;
      }

      const data = await response.json();

      for (const [addr, users] of Object.entries(data)) {
        if (Array.isArray(users) && users.length > 0) {
          const user = users[0] as any;
          farcasterMap.set(addr.toLowerCase(), {
            fid: user.fid,
            username: user.username,
            displayName: user.display_name || user.username,
            followerCount: user.follower_count || 0,
            custodyAddress: user.custody_address,
            verifiedAddresses: user.verified_addresses?.eth_addresses || [],
          });
        }
      }

      processed += batch.length;
      process.stdout.write(`\r   ${processed.toLocaleString()} / ${addresses.length.toLocaleString()} | Found: ${farcasterMap.size.toLocaleString()} FC users`);

      // Rate limiting
      await new Promise(resolve => setTimeout(resolve, 100));
    } catch (error) {
      console.error(`\n❌ Error:`, error);
    }
  }

  console.log('\n');
  return farcasterMap;
}

async function main() {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║       PROTARDIO FID AGGREGATOR (5+ HOLDERS)               ║');
  console.log('║       Grouped by FID | Correct Balance Summing            ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');

  // Parse snapshots
  console.log('📂 Parsing snapshot files...\n');
  const holdings = parseSnapshotFiles();

  if (holdings.size === 0) {
    console.log('❌ No addresses found. Add snapshot files to data/snapshots/');
    return;
  }

  console.log(`\n✅ ${holdings.size.toLocaleString()} unique addresses`);
  console.log(`📊 ${Array.from(holdings.values()).reduce((a, b) => a + b, 0).toLocaleString()} total NFTs held`);

  // Lookup on Neynar
  const addresses = Array.from(holdings.keys());
  const farcasterUsers = await lookupFarcasterUsers(addresses);

  // Aggregation logic
  const fidMap = new Map<number, AggregatedHolder>();
  const nonFcMap = new Map<string, AggregatedHolder>();

  for (const [address, amount] of holdings) {
    const fc = farcasterUsers.get(address);
    if (fc) {
      if (!fidMap.has(fc.fid)) {
        fidMap.set(fc.fid, {
          fid: fc.fid,
          username: fc.username,
          displayName: fc.displayName,
          followerCount: fc.followerCount,
          addresses: new Set(),
          totalHoldings: 0,
        });
      }
      const existing = fidMap.get(fc.fid)!;
      existing.addresses.add(address);
      existing.totalHoldings += amount;
    } else {
      nonFcMap.set(address, {
        followerCount: 0,
        addresses: new Set([address]),
        totalHoldings: amount,
      });
    }
  }

  // Combine and Filter for 5+
  const MIN_THRESHOLD = 5;
  const allAggregated = [...fidMap.values(), ...nonFcMap.values()];
  const finalHolders = allAggregated
    .filter(h => h.totalHoldings >= MIN_THRESHOLD)
    .sort((a, b) => b.totalHoldings - a.totalHoldings);

  const holdersWithFC = finalHolders.filter(h => h.fid);
  const holdersWithoutFC = finalHolders.filter(h => !h.fid);

  // Stats
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║                       RESULTS (5+)                        ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`📊 Groups meeting 5+ threshold: ${finalHolders.length.toLocaleString()}`);
  console.log(`🎭 With Farcaster (Grouped by FID): ${holdersWithFC.length.toLocaleString()}`);
  console.log(`👻 Without Farcaster: ${holdersWithoutFC.length.toLocaleString()}`);
  console.log('');

  // Top holders
  console.log('─'.repeat(80));
  console.log('TOP 25 HOLDERS (Grouped by FID)');
  console.log('─'.repeat(80));

  for (const h of finalHolders.slice(0, 25)) {
    const identifier = h.username ? `@${h.username}` : Array.from(h.addresses)[0];
    console.log(`${identifier.padEnd(30)} | ${h.totalHoldings.toString().padStart(5)} NFTs | ${h.addresses.size} addresses | ${h.followerCount.toLocaleString()} followers`);
  }

  // Export
  const timestamp = Date.now();
  const outputDir = path.join(process.cwd(), 'output');
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  // Full CSV
  const fullCsv = [
    'fid,username,display_name,followers,total_holdings,addresses',
    ...finalHolders.map(h => `${h.fid || ''},${h.username || ''},"${h.displayName || ''}",${h.followerCount},${h.totalHoldings},"${Array.from(h.addresses).join(';')}"`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `grouped_holders_5_plus_${timestamp}.csv`), fullCsv);

  // Simple FID list
  const fidList = ['fid,username,total_holdings', ...holdersWithFC.map(h => `${h.fid},${h.username},${h.totalHoldings}`)].join('\n');
  fs.writeFileSync(path.join(outputDir, `grouped_fids_5_plus_${timestamp}.csv`), fidList);

  // JSON
  fs.writeFileSync(path.join(outputDir, `grouped_holders_5_plus_${timestamp}.json`), JSON.stringify(finalHolders, (key, value) => (value instanceof Set ? Array.from(value) : value), 2));

  console.log('');
  console.log('📁 Output files in ./output/');
  console.log(`   ✅ grouped_holders_5_plus_${timestamp}.csv`);
  console.log(`   ✅ grouped_fids_5_plus_${timestamp}.csv`);
  console.log(`   ✅ grouped_holders_5_plus_${timestamp}.json`);
}

main().catch(console.error);
