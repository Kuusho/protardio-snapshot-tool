/**
 * Protardio holders with >= 5 NFTs + Farcaster lookup
 * Output prefixed with "claude-opus"
 */

import * as fs from 'fs';
import * as path from 'path';
import { createPublicClient, http, parseAbiItem } from 'viem';
import { base } from 'viem/chains';
import { CONFIG } from '../config.js';

const PROTARDIO_CONTRACT = '0x5d38451841ee7a2e824a88afe47b00402157b08d' as const;
const MIN_HOLDINGS = 5;

const client = createPublicClient({
    chain: base,
    transport: http(CONFIG.BASE_RPC_URL),
});

async function main() {
    console.log('');
    console.log('╔═══════════════════════════════════════════════════════════╗');
    console.log('║          PROTARDIO 5+ HOLDER SNAPSHOT                     ║');
    console.log('║          With Farcaster FID & Username Lookup             ║');
    console.log('╚═══════════════════════════════════════════════════════════╝');
    console.log('');

    const balances = new Map<string, number>();
    const zeroAddress = '0x0000000000000000000000000000000000000000';

    console.log('🔍 Fetching all transfer events from Base chain...\n');

    try {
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

            if (from && from !== zeroAddress) {
                balances.set(from, (balances.get(from) || 0) - 1);
            }
            if (to && to !== zeroAddress) {
                balances.set(to, (balances.get(to) || 0) + 1);
            }
        }
    } catch (error: any) {
        console.log('   Falling back to paginated query...');

        const currentBlock = await client.getBlockNumber();
        const startBlock = 0n; // Start from genesis to get all transfers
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

                    if (from && from !== zeroAddress) {
                        balances.set(from, (balances.get(from) || 0) - 1);
                    }
                    if (to && to !== zeroAddress) {
                        balances.set(to, (balances.get(to) || 0) + 1);
                    }
                }
            } catch (e) {
                // Some ranges might fail, continue
            }

            process.stdout.write(`\r   Blocks ${fromBlock.toString()} - ${toBlock.toString()}`);
            fromBlock = toBlock + 1n;
        }
        console.log('');
    }

    // Filter for holders with >= 5 NFTs
    const holders: Array<{ address: string; balance: number }> = [];
    for (const [address, balance] of balances) {
        if (balance >= MIN_HOLDINGS) {
            holders.push({ address, balance });
        }
    }

    // Sort by balance descending
    holders.sort((a, b) => b.balance - a.balance);

    console.log('');
    console.log('─'.repeat(60));
    console.log(`RESULTS: Addresses holding ${MIN_HOLDINGS}+ Protardios`);
    console.log('─'.repeat(60));
    console.log(`\n🐋 Count: ${holders.length} addresses\n`);

    if (holders.length === 0) {
        console.log('No holders found with 5+ NFTs');
        return;
    }

    // Show top holders
    console.log('Top holders:');
    for (const holder of holders.slice(0, 20)) {
        console.log(`  ${holder.address} - ${holder.balance} NFTs`);
    }
    if (holders.length > 20) {
        console.log(`  ... and ${holders.length - 20} more`);
    }

    // Lookup Farcaster accounts
    console.log(`\n🔍 Looking up Farcaster accounts for ${holders.length} addresses...\n`);
    const fcMap = new Map<string, { fid: number; username: string; displayName: string; followers: number }>();

    const batchSize = 350;
    for (let i = 0; i < holders.length; i += batchSize) {
        const batch = holders.slice(i, i + batchSize).map(h => h.address);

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
                            displayName: user.display_name || user.username,
                            followers: user.follower_count || 0,
                        });
                    }
                }
            }
        } catch (error) {
            console.error('❌ Neynar error:', error);
        }

        process.stdout.write(`\r   Processed ${Math.min(i + batchSize, holders.length)} / ${holders.length}`);
        await new Promise(r => setTimeout(r, 200));
    }

    console.log(`\n\n✅ Found ${fcMap.size} Farcaster accounts\n`);

    // Show Farcaster users
    const fcHolders = holders.filter(h => fcMap.has(h.address));
    console.log('─'.repeat(60));
    console.log('FARCASTER USERS (sorted by NFT count):');
    console.log('─'.repeat(60));
    for (const holder of fcHolders.slice(0, 30)) {
        const fc = fcMap.get(holder.address)!;
        console.log(`  @${fc.username.padEnd(20)} | FID ${fc.fid.toString().padStart(7)} | ${holder.balance} NFTs | ${fc.followers.toLocaleString()} followers`);
    }
    if (fcHolders.length > 30) {
        console.log(`  ... and ${fcHolders.length - 30} more`);
    }

    // Export to CSV
    const outputDir = path.join(process.cwd(), 'output');
    if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
    }

    const timestamp = new Date().toISOString().split('T')[0];

    // Full CSV with all data
    const fullCsv = [
        'address,balance,fid,username,display_name,followers',
        ...holders.map(h => {
            const fc = fcMap.get(h.address);
            const displayName = fc?.displayName ? `"${fc.displayName.replace(/"/g, '""')}"` : '';
            return `${h.address},${h.balance},${fc?.fid || ''},${fc?.username || ''},${displayName},${fc?.followers || ''}`;
        })
    ].join('\n');

    const fullPath = path.join(outputDir, `claude-opus-protardio-5plus-full-${timestamp}.csv`);
    fs.writeFileSync(fullPath, fullCsv + '\n');

    // FC-only CSV (only holders with Farcaster accounts)
    const fcOnlyCsv = [
        'address,balance,fid,username,display_name,followers',
        ...fcHolders.map(h => {
            const fc = fcMap.get(h.address)!;
            const displayName = fc.displayName ? `"${fc.displayName.replace(/"/g, '""')}"` : '';
            return `${h.address},${h.balance},${fc.fid},${fc.username},${displayName},${fc.followers}`;
        })
    ].join('\n');

    const fcOnlyPath = path.join(outputDir, `claude-opus-protardio-5plus-fc-only-${timestamp}.csv`);
    fs.writeFileSync(fcOnlyPath, fcOnlyCsv + '\n');

    // Simple username list (just usernames)
    const usernameList = fcHolders.map(h => fcMap.get(h.address)!.username).join('\n');
    const usernamePath = path.join(outputDir, `claude-opus-protardio-5plus-usernames-${timestamp}.txt`);
    fs.writeFileSync(usernamePath, usernameList + '\n');

    // JSON export
    const jsonData = {
        timestamp: new Date().toISOString(),
        minHoldings: MIN_HOLDINGS,
        stats: {
            totalHolders: holders.length,
            withFarcaster: fcMap.size,
            withoutFarcaster: holders.length - fcMap.size,
        },
        holders: holders.map(h => {
            const fc = fcMap.get(h.address);
            return {
                address: h.address,
                balance: h.balance,
                fid: fc?.fid || null,
                username: fc?.username || null,
                displayName: fc?.displayName || null,
                followers: fc?.followers || null,
            };
        }),
    };

    const jsonPath = path.join(outputDir, `claude-opus-protardio-5plus-${timestamp}.json`);
    fs.writeFileSync(jsonPath, JSON.stringify(jsonData, null, 2));

    console.log('');
    console.log('─'.repeat(60));
    console.log('OUTPUT FILES');
    console.log('─'.repeat(60));
    console.log(`📁 ${fullPath}`);
    console.log(`📁 ${fcOnlyPath}`);
    console.log(`📁 ${usernamePath}`);
    console.log(`📁 ${jsonPath}`);
    console.log('');
    console.log('SUMMARY:');
    console.log(`  Total holders (5+ NFTs): ${holders.length}`);
    console.log(`  With Farcaster: ${fcMap.size} (${((fcMap.size / holders.length) * 100).toFixed(1)}%)`);
    console.log(`  Without Farcaster: ${holders.length - fcMap.size}`);
}

main().catch(console.error);
