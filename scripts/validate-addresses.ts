/**
 * Validate Addresses Against Primary Farcaster Addresses
 *
 * Takes a CSV with addresses and checks if each address matches
 * the user's PRIMARY Farcaster address. Outputs mismatches.
 *
 * Input: CSV file path as argument (must have 'address' column)
 * Output: Report of mismatches with correct primary addresses
 *
 * Usage: npx tsx scripts/validate-addresses.ts <csv-file>
 */

import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';

interface ValidationResult {
  originalAddress: string;
  fid: number;
  username: string;
  primaryAddress: string;
  isPrimary: boolean;
  isVerified: boolean;
  allVerified: string[];
}

// Batch lookup addresses on Neynar
async function lookupAddresses(addresses: string[]): Promise<Map<string, any>> {
  const results = new Map<string, any>();
  const batchSize = CONFIG.NEYNAR_BATCH_SIZE;

  for (let i = 0; i < addresses.length; i += batchSize) {
    const batch = addresses.slice(i, i + batchSize);
    const addressesParam = batch.join(',');

    try {
      const url = `https://api.neynar.com/v2/farcaster/user/bulk-by-address?addresses=${encodeURIComponent(addressesParam)}`;
      const response = await fetch(url, {
        headers: {
          'accept': 'application/json',
          'x-api-key': CONFIG.NEYNAR_API_KEY,
        },
      });

      if (response.ok) {
        const data = await response.json();
        // Response is keyed by address
        for (const [addr, users] of Object.entries(data)) {
          if (Array.isArray(users) && users.length > 0) {
            results.set(addr.toLowerCase(), users[0]);
          }
        }
      }
    } catch (error) {
      console.error(`Error looking up batch:`, error);
    }

    process.stdout.write(`\r   ${Math.min(i + batchSize, addresses.length)} / ${addresses.length} addresses checked`);
  }

  console.log('');
  return results;
}

// Get primary address from user data
function getPrimaryAddress(user: any): string {
  return (
    user.verified_addresses?.primary?.eth_address?.toLowerCase() ||
    user.verified_addresses?.eth_addresses?.[0]?.toLowerCase() ||
    user.custody_address?.toLowerCase() ||
    ''
  );
}

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    console.log('Usage: npx tsx scripts/validate-addresses.ts <csv-file>');
    console.log('');
    console.log('The CSV must have an "address" column (case-insensitive).');
    console.log('Optional columns: fid, username, tier');
    process.exit(1);
  }

  const inputFile = args[0];

  if (!fs.existsSync(inputFile)) {
    console.error(`File not found: ${inputFile}`);
    process.exit(1);
  }

  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║       VALIDATE ADDRESSES AGAINST PRIMARY                  ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');

  // Parse CSV
  const content = fs.readFileSync(inputFile, 'utf-8');
  const lines = content.trim().split('\n');
  const header = lines[0].toLowerCase();
  const headers = header.split(',').map(h => h.trim());

  const addressIdx = headers.findIndex(h => h === 'address');
  const fidIdx = headers.findIndex(h => h === 'fid');
  const usernameIdx = headers.findIndex(h => h === 'username');
  const tierIdx = headers.findIndex(h => h === 'tier');

  if (addressIdx === -1) {
    console.error('CSV must have an "address" column');
    process.exit(1);
  }

  interface Row {
    address: string;
    fid?: string;
    username?: string;
    tier?: string;
    line: number;
  }

  const rows: Row[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map(c => c.trim());
    const address = cols[addressIdx]?.toLowerCase();
    if (address && address.startsWith('0x')) {
      rows.push({
        address,
        fid: fidIdx >= 0 ? cols[fidIdx] : undefined,
        username: usernameIdx >= 0 ? cols[usernameIdx] : undefined,
        tier: tierIdx >= 0 ? cols[tierIdx] : undefined,
        line: i + 1,
      });
    }
  }

  console.log(`📄 Loaded ${rows.length} addresses from ${path.basename(inputFile)}`);
  console.log('');

  // Look up all addresses
  console.log('🔍 Looking up addresses on Neynar...');
  const addresses = rows.map(r => r.address);
  const userMap = await lookupAddresses(addresses);

  // Validate
  const results: ValidationResult[] = [];
  const mismatches: (Row & { primaryAddress: string; username: string; isVerified: boolean; isCustody: boolean })[] = [];
  const noFarcaster: Row[] = [];

  for (const row of rows) {
    const user = userMap.get(row.address);

    if (!user) {
      noFarcaster.push(row);
      continue;
    }

    const primaryAddress = getPrimaryAddress(user);
    const isPrimary = row.address === primaryAddress;
    const verifiedAddresses = (user.verified_addresses?.eth_addresses || []).map((a: string) => a.toLowerCase());
    const isVerified = verifiedAddresses.includes(row.address);
    const custodyAddress = user.custody_address?.toLowerCase() || '';
    const isCustody = row.address === custodyAddress;

    results.push({
      originalAddress: row.address,
      fid: user.fid,
      username: user.username,
      primaryAddress,
      isPrimary,
      isVerified,
      allVerified: verifiedAddresses,
    });

    if (!isPrimary) {
      mismatches.push({
        ...row,
        primaryAddress,
        username: user.username,
        isVerified,
        isCustody,
      });
    }
  }

  // Report
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║                       RESULTS                             ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  const verifiedButNotPrimary = mismatches.filter(m => m.isVerified);
  const custodyOnly = mismatches.filter(m => m.isCustody && !m.isVerified);
  const otherMismatches = mismatches.filter(m => !m.isVerified && !m.isCustody);

  console.log(`📊 Total addresses: ${rows.length}`);
  console.log(`✅ Using primary address: ${results.filter(r => r.isPrimary).length}`);
  console.log(`⚠️  NOT primary (need fix): ${mismatches.length}`);
  console.log(`   ├─ Verified but not primary: ${verifiedButNotPrimary.length}`);
  console.log(`   ├─ Custody address (bad): ${custodyOnly.length}`);
  console.log(`   └─ Other/unknown: ${otherMismatches.length}`);
  console.log(`👻 No Farcaster account: ${noFarcaster.length}`);
  console.log('');

  if (mismatches.length > 0) {
    console.log('─'.repeat(70));
    console.log('MISMATCHES - These addresses need to be updated:');
    console.log('─'.repeat(70));
    console.log('');
    console.log('username,current_address,correct_primary_address,tier,status');

    for (const m of mismatches) {
      const status = m.isVerified ? 'VERIFIED' : m.isCustody ? 'CUSTODY' : 'UNKNOWN';
      console.log(`${m.username},${m.address},${m.primaryAddress},${m.tier || ''},${status}`);
    }
  }

  if (noFarcaster.length > 0 && noFarcaster.length <= 20) {
    console.log('');
    console.log('─'.repeat(70));
    console.log('NO FARCASTER ACCOUNT:');
    console.log('─'.repeat(70));
    for (const r of noFarcaster) {
      console.log(`Line ${r.line}: ${r.address}`);
    }
  }

  // Export results
  const timestamp = Date.now();
  const outputDir = path.join(process.cwd(), 'output');
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  // Corrected CSV - same as input but with primary addresses
  const correctedRows = ['tier,address,fid,username'];
  for (const row of rows) {
    const user = userMap.get(row.address);
    if (user) {
      const primaryAddress = getPrimaryAddress(user);
      correctedRows.push(`${row.tier || 'T1'},${primaryAddress},${user.fid},${user.username}`);
    } else {
      // Keep original for non-FC addresses
      correctedRows.push(`${row.tier || 'T1'},${row.address},${row.fid || ''},${row.username || ''}`);
    }
  }

  const correctedFile = path.join(outputDir, `validated_corrected_${timestamp}.csv`);
  fs.writeFileSync(correctedFile, correctedRows.join('\n'));

  // Mismatches only
  if (mismatches.length > 0) {
    const mismatchRows = ['username,current_address,correct_primary_address,tier,status'];
    for (const m of mismatches) {
      const status = m.isVerified ? 'VERIFIED' : m.isCustody ? 'CUSTODY' : 'UNKNOWN';
      mismatchRows.push(`${m.username},${m.address},${m.primaryAddress},${m.tier || ''},${status}`);
    }
    const mismatchFile = path.join(outputDir, `validated_mismatches_${timestamp}.csv`);
    fs.writeFileSync(mismatchFile, mismatchRows.join('\n'));
    console.log('');
    console.log(`📁 Output: ${path.basename(mismatchFile)}`);
  }

  console.log(`📁 Output: ${path.basename(correctedFile)} (corrected with primary addresses)`);
}

main().catch(console.error);
