/**
 * NFT Holder → Farcaster FID Lookup
 * 
 * Takes snapshot files from data/snapshots/ and cross-references with Neynar
 * to find which holders have Farcaster accounts.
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

interface HolderWithFC {
  address: string;
  totalHoldings: number;
  farcaster: FarcasterUser;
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
      
      const [address, amountStr] = line.split(',');
      if (!address || !address.startsWith('0x')) continue;
      
      const addr = address.toLowerCase().trim();
      const amount = parseInt(amountStr?.trim()) || 1;
      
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
      await new Promise(resolve => setTimeout(resolve, 200));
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
  console.log('║       NFT HOLDER → FARCASTER FID LOOKUP                   ║');
  console.log('║       Lil Gents | HB 1-3 | HB Obscura | Farcats           ║');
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

  // Build results
  const holdersWithFC: HolderWithFC[] = [];
  const holdersWithoutFC: { address: string; holdings: number }[] = [];

  for (const [address, totalHeld] of holdings) {
    const fc = farcasterUsers.get(address);
    if (fc) {
      holdersWithFC.push({ address, totalHoldings: totalHeld, farcaster: fc });
    } else {
      holdersWithoutFC.push({ address, holdings: totalHeld });
    }
  }

  // Sort by follower count
  holdersWithFC.sort((a, b) => b.farcaster.followerCount - a.farcaster.followerCount);

  // Stats
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║                       RESULTS                             ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`📊 Total addresses: ${holdings.size.toLocaleString()}`);
  console.log(`🎭 With Farcaster: ${holdersWithFC.length.toLocaleString()} (${((holdersWithFC.length / holdings.size) * 100).toFixed(1)}%)`);
  console.log(`👻 Without Farcaster: ${holdersWithoutFC.length.toLocaleString()}`);
  console.log('');

  // Top holders
  console.log('─'.repeat(70));
  console.log('TOP 20 BY FARCASTER FOLLOWERS');
  console.log('─'.repeat(70));
  
  for (const h of holdersWithFC.slice(0, 20)) {
    console.log(`@${h.farcaster.username.padEnd(20)} | FID ${h.farcaster.fid.toString().padStart(7)} | ${h.farcaster.followerCount.toLocaleString().padStart(8)} followers | ${h.totalHoldings} NFTs`);
  }

  // Export
  const timestamp = Date.now();
  const outputDir = path.join(process.cwd(), 'output');
  
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  // Full CSV
  const fullCsv = [
    'address,fid,username,display_name,followers,total_nfts',
    ...holdersWithFC.map(h => `${h.address},${h.farcaster.fid},${h.farcaster.username},"${h.farcaster.displayName}",${h.farcaster.followerCount},${h.totalHoldings}`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `nft_holders_farcaster_${timestamp}.csv`), fullCsv);

  // Simple FID list
  const fidList = ['address,fid', ...holdersWithFC.map(h => `${h.address},${h.farcaster.fid}`)].join('\n');
  fs.writeFileSync(path.join(outputDir, `nft_holders_fids_${timestamp}.csv`), fidList);

  // No FC list
  const noFcList = ['address,nfts', ...holdersWithoutFC.map(h => `${h.address},${h.holdings}`)].join('\n');
  fs.writeFileSync(path.join(outputDir, `nft_holders_no_fc_${timestamp}.csv`), noFcList);

  // JSON
  const json = {
    timestamp: new Date().toISOString(),
    stats: { total: holdings.size, withFC: holdersWithFC.length, withoutFC: holdersWithoutFC.length },
    holders: holdersWithFC.map(h => ({
      address: h.address,
      fid: h.farcaster.fid,
      username: h.farcaster.username,
      followers: h.farcaster.followerCount,
      nfts: h.totalHoldings,
    })),
  };
  fs.writeFileSync(path.join(outputDir, `nft_holders_farcaster_${timestamp}.json`), JSON.stringify(json, null, 2));

  console.log('');
  console.log('📁 Output files in ./output/');
  console.log(`   ✅ nft_holders_farcaster_${timestamp}.csv`);
  console.log(`   ✅ nft_holders_fids_${timestamp}.csv`);
  console.log(`   ✅ nft_holders_no_fc_${timestamp}.csv`);
  console.log(`   ✅ nft_holders_farcaster_${timestamp}.json`);
}

main().catch(console.error);
