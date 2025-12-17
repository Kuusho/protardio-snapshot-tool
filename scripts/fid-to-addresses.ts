/**
 * FID → Addresses Lookup
 *
 * Takes a list of Farcaster FIDs and returns associated Ethereum addresses
 * (both custody and verified addresses).
 *
 * Input: data/fids.txt (one FID per line) or data/fids.csv
 * Output: CSV and JSON files in output/
 *
 * Usage: npm run fid-to-addresses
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

interface FidResult {
  fid: number;
  username: string;
  displayName: string;
  followers: number;
  custodyAddress: string;
  verifiedAddresses: string[];
  allAddresses: string[];
}

// Parse FIDs from input file
function parseFidFile(): number[] {
  const dataDir = path.join(process.cwd(), 'data');
  const fids: number[] = [];

  // Try fids.txt first, then fids.csv
  const possibleFiles = ['fids.txt', 'fids.csv'];

  for (const filename of possibleFiles) {
    const filepath = path.join(dataDir, filename);
    if (fs.existsSync(filepath)) {
      const content = fs.readFileSync(filepath, 'utf-8');
      const lines = content.trim().split('\n');

      for (const line of lines) {
        // Skip header
        if (line.toLowerCase().startsWith('fid')) continue;

        const fidStr = line.split(',')[0].trim();
        const fid = parseInt(fidStr);
        if (!isNaN(fid) && fid > 0) {
          fids.push(fid);
        }
      }

      console.log(`📄 Loaded ${fids.length} FIDs from ${filename}`);
      return fids;
    }
  }

  console.log('❌ No input file found. Create data/fids.txt with one FID per line.');
  return fids;
}

// Lookup FIDs on Neynar
async function lookupFids(fids: number[]): Promise<FidResult[]> {
  const results: FidResult[] = [];

  console.log(`\n🔍 Looking up ${fids.length.toLocaleString()} FIDs on Neynar...`);

  const batchSize = 100; // Neynar bulk FID lookup limit
  let processed = 0;

  for (let i = 0; i < fids.length; i += batchSize) {
    const batch = fids.slice(i, i + batchSize);

    try {
      const url = `https://api.neynar.com/v2/farcaster/user/bulk?fids=${batch.join(',')}`;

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

      if (data.users && Array.isArray(data.users)) {
        for (const user of data.users) {
          const custodyAddress = user.custody_address?.toLowerCase() || '';
          const verifiedAddresses = (user.verified_addresses?.eth_addresses || []).map((a: string) => a.toLowerCase());

          // Combine all unique addresses
          const allAddresses = [...new Set([custodyAddress, ...verifiedAddresses].filter(Boolean))];

          results.push({
            fid: user.fid,
            username: user.username,
            displayName: user.display_name || user.username,
            followers: user.follower_count || 0,
            custodyAddress,
            verifiedAddresses,
            allAddresses,
          });
        }
      }

      processed += batch.length;
      process.stdout.write(`\r   ${processed.toLocaleString()} / ${fids.length.toLocaleString()} | Found: ${results.length.toLocaleString()} users`);

      // Rate limiting
      await new Promise(resolve => setTimeout(resolve, 200));
    } catch (error) {
      console.error(`\n❌ Error:`, error);
    }
  }

  console.log('\n');
  return results;
}

async function main() {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║              FID → ADDRESSES LOOKUP                       ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');

  // Parse input
  const fids = parseFidFile();

  if (fids.length === 0) {
    return;
  }

  // Dedupe
  const uniqueFids = [...new Set(fids)];
  console.log(`✅ ${uniqueFids.length.toLocaleString()} unique FIDs`);

  // Lookup
  const results = await lookupFids(uniqueFids);

  if (results.length === 0) {
    console.log('❌ No users found for the provided FIDs');
    return;
  }

  // Stats
  const totalAddresses = results.reduce((sum, r) => sum + r.allAddresses.length, 0);
  const withVerified = results.filter(r => r.verifiedAddresses.length > 0);

  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║                       RESULTS                             ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`📊 FIDs queried: ${uniqueFids.length.toLocaleString()}`);
  console.log(`👤 Users found: ${results.length.toLocaleString()}`);
  console.log(`📍 Total addresses: ${totalAddresses.toLocaleString()}`);
  console.log(`✅ With verified addresses: ${withVerified.length.toLocaleString()}`);
  console.log('');

  // Top by followers
  results.sort((a, b) => b.followers - a.followers);

  console.log('─'.repeat(70));
  console.log('TOP 15 BY FOLLOWERS');
  console.log('─'.repeat(70));

  for (const r of results.slice(0, 15)) {
    console.log(`@${r.username.padEnd(20)} | FID ${r.fid.toString().padStart(7)} | ${r.followers.toLocaleString().padStart(8)} followers | ${r.allAddresses.length} addr`);
  }

  // Export
  const timestamp = Date.now();
  const outputDir = path.join(process.cwd(), 'output');

  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  // Full CSV - one row per FID with addresses joined
  const fullCsv = [
    'fid,username,display_name,followers,custody_address,verified_addresses,all_addresses',
    ...results.map(r => `${r.fid},${r.username},"${r.displayName}",${r.followers},${r.custodyAddress},"${r.verifiedAddresses.join(';')}","${r.allAddresses.join(';')}"`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `fid_addresses_full_${timestamp}.csv`), fullCsv);

  // Simple - one row per address
  const addressRows: string[] = ['address,fid,username'];
  for (const r of results) {
    for (const addr of r.allAddresses) {
      addressRows.push(`${addr},${r.fid},${r.username}`);
    }
  }
  fs.writeFileSync(path.join(outputDir, `fid_addresses_simple_${timestamp}.csv`), addressRows.join('\n'));

  // Addresses only (for easy import elsewhere)
  const allAddrs = [...new Set(results.flatMap(r => r.allAddresses))];
  fs.writeFileSync(path.join(outputDir, `fid_addresses_list_${timestamp}.txt`), allAddrs.join('\n'));

  // JSON
  const json = {
    timestamp: new Date().toISOString(),
    stats: {
      fidsQueried: uniqueFids.length,
      usersFound: results.length,
      totalAddresses,
      uniqueAddresses: allAddrs.length,
    },
    users: results,
  };
  fs.writeFileSync(path.join(outputDir, `fid_addresses_${timestamp}.json`), JSON.stringify(json, null, 2));

  console.log('');
  console.log('📁 Output files in ./output/');
  console.log(`   ✅ fid_addresses_full_${timestamp}.csv`);
  console.log(`   ✅ fid_addresses_simple_${timestamp}.csv`);
  console.log(`   ✅ fid_addresses_list_${timestamp}.txt`);
  console.log(`   ✅ fid_addresses_${timestamp}.json`);
}

main().catch(console.error);
