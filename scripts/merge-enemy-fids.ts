/**
 * Merge enemy list with FID data
 */
import * as fs from 'fs';
import * as path from 'path';

const enemyFile = path.join(process.cwd(), 'output', 'protardio_enemy_list_1767572684869.csv');
const fcFile = path.join(process.cwd(), 'output', 'nft_holders_farcaster_1767572958754.csv');
const outputFile = path.join(process.cwd(), 'output', 'protardio_enemy_list_with_fids.csv');

// Parse FC data
const fcMap = new Map<string, { fid: string; username: string; followers: string }>();
const fcLines = fs.readFileSync(fcFile, 'utf-8').trim().split('\n');
for (const line of fcLines.slice(1)) {
  const parts = line.split(',');
  const addr = parts[0].toLowerCase();
  fcMap.set(addr, {
    fid: parts[1],
    username: parts[2],
    followers: parts[4],
  });
}

// Parse enemy list and merge
const enemyLines = fs.readFileSync(enemyFile, 'utf-8').trim().split('\n');
const output = ['address,low_sale_count,min_price_eth,fid,username,followers'];

let withFc = 0;
let withoutFc = 0;

for (const line of enemyLines.slice(1)) {
  const [addr, count, minPrice] = line.split(',');
  const fc = fcMap.get(addr.toLowerCase());
  if (fc) {
    output.push(`${addr},${count},${minPrice},${fc.fid},${fc.username},${fc.followers}`);
    withFc++;
  } else {
    output.push(`${addr},${count},${minPrice},,,`);
    withoutFc++;
  }
}

fs.writeFileSync(outputFile, output.join('\n'));

console.log(`\n✅ Merged enemy list with FIDs`);
console.log(`   With Farcaster: ${withFc}`);
console.log(`   Without Farcaster: ${withoutFc}`);
console.log(`   Output: ${outputFile}\n`);

// Print top 30
console.log('='.repeat(80));
console.log('TOP 30 ENEMIES WITH FARCASTER ACCOUNTS');
console.log('='.repeat(80));
console.log('');

const withFcLines = output.slice(1).filter(l => l.split(',')[3]);
for (const line of withFcLines.slice(0, 30)) {
  const [addr, count, minPrice, fid, username, followers] = line.split(',');
  console.log(`@${username.padEnd(20)} | FID ${fid.padStart(7)} | ${count.padStart(2)} sales | min ${minPrice} ETH | ${followers} followers`);
}
