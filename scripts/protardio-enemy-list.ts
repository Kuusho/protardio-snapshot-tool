/**
 * Protardio Enemy List Generator
 *
 * Finds minters who listed their NFT below threshold price on OpenSea
 * and adds them to the enemy-list.csv for phase 2 blacklist.
 *
 * Usage: npm run protardio-enemies
 */

import * as fs from 'fs';
import * as path from 'path';
import { createPublicClient, http, parseAbiItem } from 'viem';
import { base } from 'viem/chains';
import { CONFIG } from '../config.js';

const PROTARDIO_CONTRACT = '0x5d38451841ee7a2e824a88afe47b00402157b08d' as const;
const PRICE_THRESHOLD_ETH = 0.001;

interface Minter {
  address: string;
  tokenIds: string[];
}

interface Listing {
  tokenId: string;
  seller: string;
  priceEth: number;
}

interface Enemy {
  address: string;
  fid: number | null;
  username: string | null;
  reason: string;
}

// Create viem client with Alchemy RPC
const client = createPublicClient({
  chain: base,
  transport: http(CONFIG.BASE_RPC_URL),
});

// Fetch all mint events using viem
async function fetchMinters(): Promise<Map<string, Minter>> {
  console.log('🔍 Fetching mint events via Alchemy RPC...\n');

  const minters = new Map<string, Minter>();
  const zeroAddress = '0x0000000000000000000000000000000000000000';

  try {
    // Try fetching all logs at once first (works for newer contracts with fewer events)
    const logs = await client.getLogs({
      address: PROTARDIO_CONTRACT,
      event: parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'),
      fromBlock: 'earliest',
      toBlock: 'latest',
    });

    console.log(`   Found ${logs.length} transfer events`);

    for (const log of logs) {
      const from = log.args.from?.toLowerCase();
      const to = log.args.to?.toLowerCase();
      const tokenId = log.args.tokenId?.toString();

      // Only count mints (from zero address)
      if (from === zeroAddress && to && tokenId) {
        const existing = minters.get(to) || { address: to, tokenIds: [] };
        existing.tokenIds.push(tokenId);
        minters.set(to, existing);
      }
    }
  } catch (error: any) {
    // If logs are too large, fall back to block-based pagination
    console.log(`   Falling back to paginated query...`);

    const currentBlock = await client.getBlockNumber();
    // Start from a recent block - Protardio is a new contract
    // Base mainnet is around 25M blocks, start from last 1M blocks
    const startBlock = currentBlock > 1000000n ? currentBlock - 1000000n : 0n;
    const chunkSize = 100000n;

    let fromBlock = startBlock;

    while (fromBlock <= currentBlock) {
      const toBlock = fromBlock + chunkSize > currentBlock ? currentBlock : fromBlock + chunkSize;

      try {
        const logs = await client.getLogs({
          address: PROTARDIO_CONTRACT,
          event: parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'),
          fromBlock,
          toBlock,
        });

        for (const log of logs) {
          const from = log.args.from?.toLowerCase();
          const to = log.args.to?.toLowerCase();
          const tokenId = log.args.tokenId?.toString();

          if (from === zeroAddress && to && tokenId) {
            const existing = minters.get(to) || { address: to, tokenIds: [] };
            existing.tokenIds.push(tokenId);
            minters.set(to, existing);
          }
        }

        process.stdout.write(`\r   Blocks ${fromBlock.toString()} - ${toBlock.toString()} | Found ${minters.size} minters`);
      } catch (err: any) {
        console.error(`\n❌ RPC Error:`, err.message);
      }

      fromBlock = toBlock + 1n;
    }
    console.log('');
  }

  console.log(`✅ Found ${minters.size} unique minters\n`);
  return minters;
}

// Fetch listings from Reservoir API (more reliable for Base)
async function fetchLowListings(): Promise<Listing[]> {
  console.log(`🔍 Checking Reservoir for listings under ${PRICE_THRESHOLD_ETH} ETH...\n`);

  const listings: Listing[] = [];
  let continuation: string | null = null;

  do {
    // Reservoir API - free tier works for basic queries
    const url = continuation
      ? `https://api-base.reservoir.tools/orders/asks/v5?contracts=${PROTARDIO_CONTRACT}&limit=100&continuation=${continuation}`
      : `https://api-base.reservoir.tools/orders/asks/v5?contracts=${PROTARDIO_CONTRACT}&limit=100`;

    try {
      const response = await fetch(url, {
        headers: {
          'accept': 'application/json',
        },
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.log(`⚠️  Reservoir API error: ${response.status} - ${errorText.slice(0, 200)}`);
        break;
      }

      const data = await response.json();

      if (data.orders) {
        for (const order of data.orders) {
          const priceEth = order.price?.amount?.native || 0;
          const seller = order.maker?.toLowerCase();
          const tokenId = order.criteria?.data?.token?.tokenId;

          if (seller && tokenId) {
            listings.push({
              tokenId: tokenId.toString(),
              seller,
              priceEth,
            });
          }
        }
      }

      continuation = data.continuation || null;
      process.stdout.write(`\r   Fetched ${listings.length} listings...`);

    } catch (error) {
      console.error('\n❌ Reservoir fetch error:', error);
      break;
    }

    await new Promise(r => setTimeout(r, 200)); // Rate limit
  } while (continuation);

  const lowListings = listings.filter(l => l.priceEth < PRICE_THRESHOLD_ETH);
  console.log(`\n✅ Found ${listings.length} total listings, ${lowListings.length} under ${PRICE_THRESHOLD_ETH} ETH\n`);

  return lowListings;
}

// Lookup Farcaster users
async function lookupFarcaster(addresses: string[]): Promise<Map<string, { fid: number; username: string }>> {
  const fcMap = new Map();

  if (addresses.length === 0) return fcMap;

  console.log(`🔍 Looking up ${addresses.length} addresses on Farcaster...\n`);

  const batchSize = 350;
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

      if (response.ok) {
        const data = await response.json();
        for (const [addr, users] of Object.entries(data)) {
          if (Array.isArray(users) && users.length > 0) {
            const user = users[0] as any;
            fcMap.set(addr.toLowerCase(), {
              fid: user.fid,
              username: user.username,
            });
          }
        }
      }
    } catch (error) {
      console.error('❌ Neynar error:', error);
    }

    await new Promise(r => setTimeout(r, 200));
  }

  return fcMap;
}

// Load existing enemy list
function loadExistingEnemies(): Set<string> {
  const filepath = path.join(process.cwd(), 'output', 'enemy-list.csv');
  const existing = new Set<string>();

  if (fs.existsSync(filepath)) {
    const content = fs.readFileSync(filepath, 'utf-8');
    const lines = content.trim().split('\n').slice(1); // Skip header
    for (const line of lines) {
      const [address] = line.split(',');
      if (address) existing.add(address.toLowerCase());
    }
  }

  return existing;
}

// Save enemy list
function saveEnemyList(enemies: Enemy[]) {
  const filepath = path.join(process.cwd(), 'output', 'enemy-list.csv');

  const csv = [
    'address,fid,username,reason',
    ...enemies.map(e => `${e.address},${e.fid || ''},${e.username || ''},${e.reason}`)
  ].join('\n');

  fs.writeFileSync(filepath, csv + '\n');
  console.log(`\n📁 Saved ${enemies.length} enemies to output/enemy-list.csv`);
}

async function main() {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║          PROTARDIO ENEMY LIST GENERATOR                   ║');
  console.log('║          Find flippers listing under 0.001 ETH            ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`Contract: ${PROTARDIO_CONTRACT}`);
  console.log(`Threshold: < ${PRICE_THRESHOLD_ETH} ETH`);
  console.log(`RPC: Alchemy`);
  console.log('');

  // Step 1: Get all minters
  const minters = await fetchMinters();

  // Step 2: Get low listings from OpenSea
  const lowListings = await fetchLowListings();

  // Step 3: Find minters who are low-listing
  const enemyAddresses = new Set<string>();
  const enemyDetails = new Map<string, { priceEth: number; tokenId: string }>();

  for (const listing of lowListings) {
    const seller = listing.seller.toLowerCase();
    if (minters.has(seller)) {
      enemyAddresses.add(seller);
      enemyDetails.set(seller, { priceEth: listing.priceEth, tokenId: listing.tokenId });
    }
  }

  console.log(`🎯 Found ${enemyAddresses.size} minters listing below threshold\n`);

  if (enemyAddresses.size === 0) {
    console.log('✅ No new enemies found from OpenSea listings.');

    // Still show existing enemies
    const existingEnemies = loadExistingEnemies();
    if (existingEnemies.size > 0) {
      console.log(`📋 Existing enemies in list: ${existingEnemies.size}`);
    }
    return;
  }

  // Step 4: Lookup Farcaster
  const fcUsers = await lookupFarcaster(Array.from(enemyAddresses));

  // Step 5: Load existing and merge
  const existingEnemies = loadExistingEnemies();
  const allEnemies: Enemy[] = [];

  // Keep existing enemies
  if (fs.existsSync(path.join(process.cwd(), 'output', 'enemy-list.csv'))) {
    const content = fs.readFileSync(path.join(process.cwd(), 'output', 'enemy-list.csv'), 'utf-8');
    const lines = content.trim().split('\n').slice(1);
    for (const line of lines) {
      const [address, fid, username, ...reasonParts] = line.split(',');
      allEnemies.push({
        address,
        fid: fid ? parseInt(fid) : null,
        username: username || null,
        reason: reasonParts.join(','), // Handle commas in reason
      });
    }
  }

  // Add new enemies
  let newCount = 0;
  for (const addr of enemyAddresses) {
    if (!existingEnemies.has(addr)) {
      const fc = fcUsers.get(addr);
      const details = enemyDetails.get(addr)!;
      allEnemies.push({
        address: addr,
        fid: fc?.fid || null,
        username: fc?.username || null,
        reason: `listed #${details.tokenId} at ${details.priceEth.toFixed(4)} ETH`,
      });
      newCount++;
    }
  }

  // Save
  saveEnemyList(allEnemies);

  // Summary
  console.log('');
  console.log('─'.repeat(60));
  console.log('SUMMARY');
  console.log('─'.repeat(60));
  console.log(`Total minters checked: ${minters.size}`);
  console.log(`Low listings found: ${lowListings.length}`);
  console.log(`New enemies added: ${newCount}`);
  console.log(`Total enemies: ${allEnemies.length}`);

  if (newCount > 0) {
    console.log('');
    console.log('New enemies:');
    for (const enemy of allEnemies.slice(-newCount)) {
      const fcTag = enemy.username ? ` (@${enemy.username})` : '';
      console.log(`  ${enemy.address}${fcTag} - ${enemy.reason}`);
    }
  }
}

main().catch(console.error);
