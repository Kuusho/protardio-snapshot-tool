/**
 * Check Custody vs Primary Addresses
 *
 * Reads the Tier1 list and checks if addresses are custody addresses
 * instead of verified/primary addresses.
 *
 * Input: output/Tier1/Tier1.csv
 * Output: Console report + CSV with corrections
 *
 * Usage: npm run check-custody
 */

import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';

interface Tier1Entry {
  tier: string;
  address: string;
  fid: number;
  username: string;
}

interface AddressCheck {
  tier: string;
  originalAddress: string;
  fid: number;
  username: string;
  isCustody: boolean;
  isVerified: boolean;
  custodyAddress: string;
  verifiedAddresses: string[];
  suggestedAddress: string | null;
}

// Parse Tier1 CSV
function parseTier1Csv(): Tier1Entry[] {
  const filepath = path.join(process.cwd(), 'output', 'Tier1', 'Tier1.csv');

  if (!fs.existsSync(filepath)) {
    console.log('❌ Tier1.csv not found at output/Tier1/Tier1.csv');
    return [];
  }

  const content = fs.readFileSync(filepath, 'utf-8');
  const lines = content.trim().split('\n');
  const entries: Tier1Entry[] = [];

  for (let i = 1; i < lines.length; i++) { // Skip header
    const parts = lines[i].split(',');
    if (parts.length >= 4) {
      entries.push({
        tier: parts[0].trim(),
        address: parts[1].trim().toLowerCase(),
        fid: parseInt(parts[2].trim()),
        username: parts[3].trim(),
      });
    }
  }

  console.log(`📄 Loaded ${entries.length} entries from Tier1.csv`);
  return entries;
}

// Lookup FIDs on Neynar and check address types
async function checkAddresses(entries: Tier1Entry[]): Promise<AddressCheck[]> {
  const results: AddressCheck[] = [];
  const uniqueFids = [...new Set(entries.map(e => e.fid))];

  console.log(`\n🔍 Looking up ${uniqueFids.length} unique FIDs on Neynar...`);

  // Build a map of FID -> user data
  const fidToUser: Map<number, { custodyAddress: string; verifiedAddresses: string[] }> = new Map();

  const batchSize = 100;
  let processed = 0;

  for (let i = 0; i < uniqueFids.length; i += batchSize) {
    const batch = uniqueFids.slice(i, i + batchSize);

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

          fidToUser.set(user.fid, {
            custodyAddress,
            verifiedAddresses,
          });
        }
      }

      processed += batch.length;
      process.stdout.write(`\r   ${processed} / ${uniqueFids.length} FIDs processed`);

      // Rate limiting
      await new Promise(resolve => setTimeout(resolve, 200));
    } catch (error) {
      console.error(`\n❌ Error:`, error);
    }
  }

  console.log('\n');

  // Now check each entry
  for (const entry of entries) {
    const userData = fidToUser.get(entry.fid);

    if (!userData) {
      results.push({
        ...entry,
        originalAddress: entry.address,
        isCustody: false,
        isVerified: false,
        custodyAddress: '',
        verifiedAddresses: [],
        suggestedAddress: null,
      });
      continue;
    }

    const isCustody = entry.address === userData.custodyAddress;
    const isVerified = userData.verifiedAddresses.includes(entry.address);

    // Suggest verified address if currently using custody
    let suggestedAddress: string | null = null;
    if (isCustody && !isVerified && userData.verifiedAddresses.length > 0) {
      // Prefer the first verified address
      suggestedAddress = userData.verifiedAddresses[0];
    }

    results.push({
      tier: entry.tier,
      originalAddress: entry.address,
      fid: entry.fid,
      username: entry.username,
      isCustody,
      isVerified,
      custodyAddress: userData.custodyAddress,
      verifiedAddresses: userData.verifiedAddresses,
      suggestedAddress,
    });
  }

  return results;
}

async function main() {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║          CUSTODY ADDRESS CHECK - TIER1 LIST               ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');

  const entries = parseTier1Csv();
  if (entries.length === 0) return;

  const results = await checkAddresses(entries);

  // Analyze results
  const custodyOnly = results.filter(r => r.isCustody && !r.isVerified);
  const verifiedOnly = results.filter(r => !r.isCustody && r.isVerified);
  const both = results.filter(r => r.isCustody && r.isVerified);
  const neither = results.filter(r => !r.isCustody && !r.isVerified);
  const hasSuggestion = results.filter(r => r.suggestedAddress);

  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║                       RESULTS                             ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`📊 Total entries: ${results.length}`);
  console.log(`✅ Verified addresses: ${verifiedOnly.length}`);
  console.log(`⚠️  Custody addresses (not verified): ${custodyOnly.length}`);
  console.log(`🔗 Both custody & verified: ${both.length}`);
  console.log(`❓ Neither (not found): ${neither.length}`);
  console.log('');

  if (custodyOnly.length > 0) {
    console.log('─'.repeat(70));
    console.log('⚠️  ENTRIES USING CUSTODY ADDRESS (may want to use verified instead):');
    console.log('─'.repeat(70));

    for (const r of custodyOnly) {
      console.log(`\n@${r.username} (FID: ${r.fid}) - ${r.tier}`);
      console.log(`   Current:  ${r.originalAddress} (CUSTODY)`);
      if (r.verifiedAddresses.length > 0) {
        console.log(`   Verified: ${r.verifiedAddresses.join(', ')}`);
        console.log(`   ➡️  Suggested: ${r.suggestedAddress}`);
      } else {
        console.log(`   ❌ No verified addresses available`);
      }
    }
  }

  if (neither.length > 0) {
    console.log('');
    console.log('─'.repeat(70));
    console.log('❓ ENTRIES WHERE ADDRESS NOT FOUND IN FID DATA:');
    console.log('─'.repeat(70));

    for (const r of neither) {
      console.log(`@${r.username.padEnd(20)} | FID ${r.fid.toString().padStart(8)} | ${r.originalAddress}`);
    }
  }

  // Export results
  const timestamp = Date.now();
  const outputDir = path.join(process.cwd(), 'output', 'Tier1');

  // Full analysis CSV
  const analysisCsv = [
    'tier,address,fid,username,is_custody,is_verified,custody_address,verified_addresses,suggested_address',
    ...results.map(r =>
      `${r.tier},${r.originalAddress},${r.fid},${r.username},${r.isCustody},${r.isVerified},${r.custodyAddress},"${r.verifiedAddresses.join(';')}",${r.suggestedAddress || ''}`
    )
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `tier1_address_check_${timestamp}.csv`), analysisCsv);

  // Corrected list (using verified addresses where available)
  const correctedEntries = results.map(r => ({
    tier: r.tier,
    address: r.suggestedAddress || r.originalAddress,
    fid: r.fid,
    username: r.username,
  }));

  const correctedCsv = [
    'tier,address,fid,username',
    ...correctedEntries.map(e => `${e.tier},${e.address},${e.fid},${e.username}`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `tier1_corrected_${timestamp}.csv`), correctedCsv);

  console.log('');
  console.log('📁 Output files:');
  console.log(`   📊 tier1_address_check_${timestamp}.csv (full analysis)`);
  console.log(`   ✅ tier1_corrected_${timestamp}.csv (with verified addresses)`);

  // Summary
  if (hasSuggestion.length > 0) {
    console.log('');
    console.log(`💡 ${hasSuggestion.length} entries can be updated to use verified addresses`);
  }
}

main().catch(console.error);
