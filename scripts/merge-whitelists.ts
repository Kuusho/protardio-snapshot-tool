/**
 * Merge Multiple Whitelists
 * 
 * Combines multiple whitelist sources, handles overlaps (highest tier wins),
 * and outputs final consolidated whitelist.
 * 
 * Usage: npm run merge-lists
 */

import * as fs from 'fs';
import * as path from 'path';

interface WhitelistEntry {
  address: string;
  mints: number;
  source: string;
  fid?: number;
  username?: string;
}

function loadCsv(filepath: string, source: string): WhitelistEntry[] {
  if (!fs.existsSync(filepath)) {
    console.log(`⚠️  File not found: ${filepath}`);
    return [];
  }
  
  const content = fs.readFileSync(filepath, 'utf-8');
  const lines = content.trim().split('\n');
  const entries: WhitelistEntry[] = [];
  
  // Skip header
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',');
    const address = parts[0]?.toLowerCase().trim();
    const mints = parseInt(parts[1]) || 1;
    const fid = parts[2] ? parseInt(parts[2]) : undefined;
    const username = parts[3]?.trim();
    
    if (address && address.startsWith('0x')) {
      entries.push({ address, mints, source, fid, username });
    }
  }
  
  return entries;
}

async function main() {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║           MERGE WHITELISTS - PROTARDIO                    ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');

  const outputDir = path.join(process.cwd(), 'output');
  
  // Find all whitelist files
  const files = fs.readdirSync(outputDir).filter(f => 
    f.includes('whitelist') && f.endsWith('.csv') && !f.includes('merged')
  );
  
  console.log('📂 Found whitelist files:');
  files.forEach(f => console.log(`   - ${f}`));
  console.log('');

  // Load all entries
  const allEntries: WhitelistEntry[] = [];
  
  for (const file of files) {
    const source = file.replace(/_\d+\.csv$/, '');
    const entries = loadCsv(path.join(outputDir, file), source);
    // Use concat instead of spread to avoid stack overflow on large arrays
    for (const entry of entries) {
      allEntries.push(entry);
    }
    console.log(`📄 ${file}: ${entries.length} entries`);
  }

  // Merge - highest mints wins for duplicates
  const merged = new Map<string, WhitelistEntry>();
  
  for (const entry of allEntries) {
    const existing = merged.get(entry.address);
    if (!existing || entry.mints > existing.mints) {
      merged.set(entry.address, entry);
    } else if (entry.fid && !existing.fid) {
      // Keep higher mints but add FID if missing
      existing.fid = entry.fid;
      existing.username = entry.username;
    }
  }

  const finalList = Array.from(merged.values());
  finalList.sort((a, b) => b.mints - a.mints);

  // Stats
  const totalMints = finalList.reduce((s, e) => s + e.mints, 0);
  const withFid = finalList.filter(e => e.fid);
  const tier3 = finalList.filter(e => e.mints === 3);
  const tier2 = finalList.filter(e => e.mints === 2);
  const tier1 = finalList.filter(e => e.mints === 1);

  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║                    MERGED RESULTS                         ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`📊 Unique Addresses: ${finalList.length.toLocaleString()}`);
  console.log(`🎭 With Farcaster: ${withFid.length.toLocaleString()}`);
  console.log('');
  console.log('📈 By Mint Count:');
  console.log(`   3 mints: ${tier3.length.toLocaleString()} addresses`);
  console.log(`   2 mints: ${tier2.length.toLocaleString()} addresses`);
  console.log(`   1 mint:  ${tier1.length.toLocaleString()} addresses`);
  console.log('');
  console.log(`🎟️  Total Mints: ${totalMints.toLocaleString()}`);

  // Export
  const timestamp = Date.now();

  // Full merged CSV
  const fullCsv = [
    'address,mints,fid,username,source',
    ...finalList.map(e => `${e.address},${e.mints},${e.fid || ''},${e.username || ''},${e.source}`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `merged_whitelist_full_${timestamp}.csv`), fullCsv);

  // Simple (address,mints only)
  const simpleCsv = ['address,mints', ...finalList.map(e => `${e.address},${e.mints}`)].join('\n');
  fs.writeFileSync(path.join(outputDir, `merged_whitelist_simple_${timestamp}.csv`), simpleCsv);

  // FC only
  const fcCsv = [
    'address,mints,fid,username',
    ...withFid.map(e => `${e.address},${e.mints},${e.fid},${e.username}`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `merged_whitelist_fc_only_${timestamp}.csv`), fcCsv);

  // JSON
  const json = {
    mergedAt: new Date().toISOString(),
    sources: files,
    stats: { total: finalList.length, withFid: withFid.length, totalMints, tier3: tier3.length, tier2: tier2.length, tier1: tier1.length },
    whitelist: finalList,
  };
  fs.writeFileSync(path.join(outputDir, `merged_whitelist_${timestamp}.json`), JSON.stringify(json, null, 2));

  console.log('');
  console.log('📁 Output:');
  console.log(`   ✅ merged_whitelist_full_${timestamp}.csv`);
  console.log(`   ✅ merged_whitelist_simple_${timestamp}.csv`);
  console.log(`   ✅ merged_whitelist_fc_only_${timestamp}.csv`);
  console.log(`   ✅ merged_whitelist_${timestamp}.json`);
}

main().catch(console.error);
