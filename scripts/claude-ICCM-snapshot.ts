/**
 * claude-ICCM Protardio Snapshot
 * Fetches ALL holders, then filters into 5+ and <5 groups
 */

import * as fs from 'fs';
import * as path from 'path';
import { createPublicClient, http, parseAbiItem } from 'viem';
import { base } from 'viem/chains';
import { CONFIG } from '../config.js';

const PROTARDIO_CONTRACT = '0x5d38451841ee7a2e824a88afe47b00402157b08d' as const;

const client = createPublicClient({
    chain: base,
    transport: http(CONFIG.BASE_RPC_URL),
});

async function main() {
    console.log('\n╔═══════════════════════════════════════════════════════════╗');
    console.log('║          claude-ICCM PROTARDIO SNAPSHOT                   ║');
    console.log('╚═══════════════════════════════════════════════════════════╝\n');

    // Step 1: Fetch all transfers and compute balances
    const balances = new Map<string, number>();
    const zeroAddress = '0x0000000000000000000000000000000000000000';

    console.log('🔍 Fetching all transfer events...\n');

    try {
        const logs = await client.getLogs({
            address: PROTARDIO_CONTRACT,
            event: parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'),
            fromBlock: 'earliest',
            toBlock: 'latest',
        });

        console.log(`   Found ${logs.length.toLocaleString()} transfers`);

        for (const log of logs) {
            const from = log.args.from?.toLowerCase();
            const to = log.args.to?.toLowerCase();
            if (from && from !== zeroAddress) balances.set(from, (balances.get(from) || 0) - 1);
            if (to && to !== zeroAddress) balances.set(to, (balances.get(to) || 0) + 1);
        }
    } catch {
        console.log('   Paginated fallback...');
        const currentBlock = await client.getBlockNumber();
        let fromBlock = 0n;
        const chunkSize = 100000n;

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
                    if (from && from !== zeroAddress) balances.set(from, (balances.get(from) || 0) - 1);
                    if (to && to !== zeroAddress) balances.set(to, (balances.get(to) || 0) + 1);
                }
            } catch {}
            process.stdout.write(`\r   Blocks ${fromBlock} - ${toBlock}`);
            fromBlock = toBlock + 1n;
        }
        console.log('');
    }

    // Remove zero/negative balances
    for (const [addr, bal] of balances) {
        if (bal <= 0) balances.delete(addr);
    }

    const holders = Array.from(balances.entries())
        .map(([address, count]) => ({ address, count }))
        .sort((a, b) => b.count - a.count);

    console.log(`\n✅ ${holders.length.toLocaleString()} holders with balance > 0\n`);

    // Step 2: Lookup Farcaster for all addresses
    console.log('🔍 Looking up Farcaster accounts...\n');
    const fcMap = new Map<string, { fid: number; username: string; displayName: string; followers: number }>();
    const batchSize = 350;

    for (let i = 0; i < holders.length; i += batchSize) {
        const batch = holders.slice(i, i + batchSize).map(h => h.address);
        try {
            const res = await fetch(`https://api.neynar.com/v2/farcaster/user/bulk-by-address?addresses=${batch.join(',')}`, {
                headers: { 'accept': 'application/json', 'x-api-key': CONFIG.NEYNAR_API_KEY },
            });
            if (res.ok) {
                const data = await res.json();
                for (const [addr, users] of Object.entries(data)) {
                    if (Array.isArray(users) && users.length > 0) {
                        const u = users[0] as any;
                        fcMap.set(addr.toLowerCase(), {
                            fid: u.fid,
                            username: u.username,
                            displayName: u.display_name || u.username,
                            followers: u.follower_count || 0,
                        });
                    }
                }
            }
        } catch (e) { console.error('Neynar error:', e); }
        process.stdout.write(`\r   ${Math.min(i + batchSize, holders.length)} / ${holders.length} | FC users: ${fcMap.size}`);
        await new Promise(r => setTimeout(r, 150));
    }

    console.log(`\n\n✅ Found ${fcMap.size} Farcaster accounts\n`);

    // Step 3: Build full dataset
    const fullData = holders.map(h => {
        const fc = fcMap.get(h.address);
        return {
            address: h.address,
            count: h.count,
            fid: fc?.fid || null,
            username: fc?.username || null,
            displayName: fc?.displayName || null,
            followers: fc?.followers || null,
        };
    });

    // Step 4: Export
    const outputDir = path.join(process.cwd(), 'output');
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
    const timestamp = new Date().toISOString().split('T')[0];

    const whales = fullData.filter(h => h.count >= 5);
    const regular = fullData.filter(h => h.count < 5);

    // Full CSVs (all details)
    const toFullCsv = (data: typeof fullData) => [
        'address,count,fid,username,display_name,followers',
        ...data.map(h => `${h.address},${h.count},${h.fid || ''},${h.username || ''},"${(h.displayName || '').replace(/"/g, '""')}",${h.followers || ''}`)
    ].join('\n');

    // Simple CSVs (address, fid, username with "-" for missing)
    const toSimpleCsv = (data: typeof fullData) => [
        'address,fid,username',
        ...data.map(h => `${h.address},${h.fid || '-'},${h.username || '-'}`)
    ].join('\n');

    // Write files
    const files = [
        [`claude-ICCM-5plus-full-${timestamp}.csv`, toFullCsv(whales)],
        [`claude-ICCM-5plus-simple-${timestamp}.csv`, toSimpleCsv(whales)],
        [`claude-ICCM-under5-full-${timestamp}.csv`, toFullCsv(regular)],
        [`claude-ICCM-under5-simple-${timestamp}.csv`, toSimpleCsv(regular)],
    ];

    console.log('─'.repeat(60));
    console.log('OUTPUT FILES');
    console.log('─'.repeat(60));

    for (const [name, content] of files) {
        const filePath = path.join(outputDir, name);
        fs.writeFileSync(filePath, content + '\n');
        console.log(`📁 ${filePath}`);
    }

    console.log('\n─'.repeat(60));
    console.log('SUMMARY');
    console.log('─'.repeat(60));
    console.log(`Total holders: ${fullData.length}`);
    console.log(`5+ (whales): ${whales.length}`);
    console.log(`<5 (regular): ${regular.length}`);
    console.log(`With Farcaster: ${fcMap.size}`);
    console.log('');
}

main().catch(console.error);
