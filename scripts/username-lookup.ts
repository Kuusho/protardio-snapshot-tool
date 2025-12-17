/**
 * Username → FID + Addresses Lookup
 *
 * Takes a list of Farcaster usernames and returns FIDs and associated addresses.
 *
 * Input: data/usernames.txt (one username per line) or data/usernames.csv
 * Output: CSV and JSON files in output/
 *
 * Usage: npm run username-lookup
 */

import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';

interface UserResult {
  username: string;
  fid: number;
  displayName: string;
  followers: number;
  primaryAddress: string;
  custodyAddress: string;
  verifiedAddresses: string[];
  allAddresses: string[];
}

// Parse usernames from input file
function parseUsernameFile(): string[] {
  const dataDir = path.join(process.cwd(), 'data');
  const usernames: string[] = [];

  const possibleFiles = ['usernames.txt', 'usernames.csv'];

  for (const filename of possibleFiles) {
    const filepath = path.join(dataDir, filename);
    if (fs.existsSync(filepath)) {
      const content = fs.readFileSync(filepath, 'utf-8');
      const lines = content.trim().split('\n');

      for (const line of lines) {
        // Skip header
        if (line.toLowerCase().startsWith('username')) continue;

        let username = line.split(',')[0].trim();
        // Remove @ prefix if present
        if (username.startsWith('@')) {
          username = username.slice(1);
        }
        if (username.length > 0) {
          usernames.push(username.toLowerCase());
        }
      }

      console.log(`📄 Loaded ${usernames.length} usernames from ${filename}`);
      return usernames;
    }
  }

  console.log('❌ No input file found. Create data/usernames.txt with one username per line.');
  return usernames;
}

// Lookup usernames on Neynar (one at a time - no bulk endpoint for usernames)
async function lookupUsernames(usernames: string[]): Promise<{ found: UserResult[]; notFound: string[] }> {
  const found: UserResult[] = [];
  const notFound: string[] = [];

  console.log(`\n🔍 Looking up ${usernames.length.toLocaleString()} usernames on Neynar...`);

  let processed = 0;

  for (const username of usernames) {
    try {
      const url = `https://api.neynar.com/v2/farcaster/user/by_username?username=${encodeURIComponent(username)}`;

      const response = await fetch(url, {
        headers: {
          'accept': 'application/json',
          'x-api-key': CONFIG.NEYNAR_API_KEY,
        },
      });

      if (response.status === 404) {
        notFound.push(username);
      } else if (response.ok) {
        const data = await response.json();
        const user = data.user;

        if (user) {
          const custodyAddress = user.custody_address?.toLowerCase() || '';
          const verifiedAddresses = (user.verified_addresses?.eth_addresses || []).map((a: string) => a.toLowerCase());
          // Primary address from Neynar, fallback to first verified, then custody
          const primaryAddress = (
            user.verified_addresses?.primary?.eth_address?.toLowerCase() ||
            verifiedAddresses[0] ||
            custodyAddress
          );
          const allAddresses = [...new Set([primaryAddress, custodyAddress, ...verifiedAddresses].filter(Boolean))];

          found.push({
            username: user.username,
            fid: user.fid,
            displayName: user.display_name || user.username,
            followers: user.follower_count || 0,
            primaryAddress,
            custodyAddress,
            verifiedAddresses,
            allAddresses,
          });
        }
      } else {
        const errorText = await response.text();
        console.error(`\n⚠️  Error for @${username}: ${response.status} - ${errorText}`);
        notFound.push(username);
      }

      processed++;
      process.stdout.write(`\r   ${processed.toLocaleString()} / ${usernames.length.toLocaleString()} | Found: ${found.length.toLocaleString()} | Not found: ${notFound.length.toLocaleString()}`);

      // Rate limiting - be gentle since we're doing one at a time
      await new Promise(resolve => setTimeout(resolve, 100));
    } catch (error) {
      console.error(`\n❌ Error for @${username}:`, error);
      notFound.push(username);
    }
  }

  console.log('\n');
  return { found, notFound };
}

async function main() {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║          USERNAME → FID + ADDRESSES LOOKUP                ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');

  // Parse input
  const usernames = parseUsernameFile();

  if (usernames.length === 0) {
    return;
  }

  // Dedupe
  const uniqueUsernames = [...new Set(usernames)];
  console.log(`✅ ${uniqueUsernames.length.toLocaleString()} unique usernames`);

  // Lookup
  const { found, notFound } = await lookupUsernames(uniqueUsernames);

  if (found.length === 0) {
    console.log('❌ No users found for the provided usernames');
    return;
  }

  // Stats
  const totalAddresses = found.reduce((sum, r) => sum + r.allAddresses.length, 0);
  const withVerified = found.filter(r => r.verifiedAddresses.length > 0);

  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║                       RESULTS                             ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`📊 Usernames queried: ${uniqueUsernames.length.toLocaleString()}`);
  console.log(`👤 Users found: ${found.length.toLocaleString()}`);
  console.log(`❓ Not found: ${notFound.length.toLocaleString()}`);
  console.log(`📍 Total addresses: ${totalAddresses.toLocaleString()}`);
  console.log(`✅ With verified addresses: ${withVerified.length.toLocaleString()}`);
  console.log('');

  // Top by followers
  found.sort((a, b) => b.followers - a.followers);

  console.log('─'.repeat(70));
  console.log('TOP 15 BY FOLLOWERS');
  console.log('─'.repeat(70));

  for (const r of found.slice(0, 15)) {
    console.log(`@${r.username.padEnd(20)} | FID ${r.fid.toString().padStart(7)} | ${r.followers.toLocaleString().padStart(8)} followers | ${r.allAddresses.length} addr`);
  }

  if (notFound.length > 0 && notFound.length <= 20) {
    console.log('');
    console.log('─'.repeat(70));
    console.log('NOT FOUND');
    console.log('─'.repeat(70));
    console.log(notFound.map(u => `@${u}`).join(', '));
  }

  // Export
  const timestamp = Date.now();
  const outputDir = path.join(process.cwd(), 'output');

  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  // Full CSV - primary_address is the main address to use
  const fullCsv = [
    'username,fid,display_name,followers,primary_address,custody_address,verified_addresses,all_addresses',
    ...found.map(r => `${r.username},${r.fid},"${r.displayName}",${r.followers},${r.primaryAddress},${r.custodyAddress},"${r.verifiedAddresses.join(';')}","${r.allAddresses.join(';')}"`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `username_lookup_full_${timestamp}.csv`), fullCsv);

  // Simple primary address CSV - one row per user with their PRIMARY address
  const primaryCsv = [
    'address,fid,username',
    ...found.map(r => `${r.primaryAddress},${r.fid},${r.username}`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `username_lookup_primary_${timestamp}.csv`), primaryCsv);

  // Simple - one row per address
  const addressRows: string[] = ['address,fid,username'];
  for (const r of found) {
    for (const addr of r.allAddresses) {
      addressRows.push(`${addr},${r.fid},${r.username}`);
    }
  }
  fs.writeFileSync(path.join(outputDir, `username_lookup_addresses_${timestamp}.csv`), addressRows.join('\n'));

  // FID list
  const fidList = ['fid,username', ...found.map(r => `${r.fid},${r.username}`)].join('\n');
  fs.writeFileSync(path.join(outputDir, `username_lookup_fids_${timestamp}.csv`), fidList);

  // Not found list
  if (notFound.length > 0) {
    fs.writeFileSync(path.join(outputDir, `username_lookup_notfound_${timestamp}.txt`), notFound.join('\n'));
  }

  // JSON
  const json = {
    timestamp: new Date().toISOString(),
    stats: {
      queried: uniqueUsernames.length,
      found: found.length,
      notFound: notFound.length,
      totalAddresses,
    },
    users: found,
    notFoundUsernames: notFound,
  };
  fs.writeFileSync(path.join(outputDir, `username_lookup_${timestamp}.json`), JSON.stringify(json, null, 2));

  console.log('');
  console.log('📁 Output files in ./output/');
  console.log(`   ✅ username_lookup_primary_${timestamp}.csv (USE THIS - primary addresses)`);
  console.log(`   ✅ username_lookup_full_${timestamp}.csv`);
  console.log(`   ✅ username_lookup_addresses_${timestamp}.csv`);
  console.log(`   ✅ username_lookup_fids_${timestamp}.csv`);
  if (notFound.length > 0) {
    console.log(`   ⚠️  username_lookup_notfound_${timestamp}.txt`);
  }
  console.log(`   ✅ username_lookup_${timestamp}.json`);
}

main().catch(console.error);
