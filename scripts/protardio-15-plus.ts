/**
 * Count Protardio holders with >15 NFTs
 */

import * as fs from 'fs';
import * as path from 'path';
import { createPublicClient, http, parseAbiItem } from 'viem';
import { base } from 'viem/chains';
import { CONFIG } from '../config.js';

const PROTARDIO_CONTRACT = '0x5d38451841ee7a2e824a88afe47b00402157b08d' as const;
const MIN_HOLDINGS = 16;

const client = createPublicClient({
    chain: base,
    transport: http(CONFIG.BASE_RPC_URL),
});

async function main() {
    console.log('');
    console.log('╔═══════════════════════════════════════════════════════════╗');
    console.log('║          PROTARDIO WHALE COUNT                            ║');
    console.log('║          Addresses holding >15 NFTs                       ║');
    console.log('╚═══════════════════════════════════════════════════════════╝');
    console.log('');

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
        const startBlock = currentBlock > 1000000n ? currentBlock - 1000000n : 0n;
        const chunkSize = 100000n;
        let fromBlock = startBlock;

        while (fromBlock <= currentBlock) {
            const toBlock = fromBlock + chunkSize > currentBlock ? currentBlock : fromBlock + chunkSize;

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

            process.stdout.write(`\r   Blocks ${fromBlock.toString()} - ${toBlock.toString()}`);
            fromBlock = toBlock + 1n;
        }
        console.log('');
    }

    // Filter for holders with >15 NFTs
    const whales: Array<{ address: string; balance: number }> = [];
    for (const [address, balance] of balances) {
        if (balance >= MIN_HOLDINGS) {
            whales.push({ address, balance });
        }
    }

    // Sort by balance descending
    whales.sort((a, b) => b.balance - a.balance);

    console.log('');
    console.log('─'.repeat(60));
    console.log(`RESULTS: Addresses holding ${MIN_HOLDINGS}+ Protardios`);
    console.log('─'.repeat(60));
    console.log(`\n🐋 Count: ${whales.length} addresses\n`);

    if (whales.length > 0) {
        console.log('Top holders:');
        for (const whale of whales.slice(0, 20)) {
            console.log(`  ${whale.address} - ${whale.balance} NFTs`);
        }
        if (whales.length > 20) {
            console.log(`  ... and ${whales.length - 20} more`);
        }

        // Lookup Farcaster accounts
        console.log(`\n🔍 Looking up Farcaster accounts for ${whales.length} addresses...\n`);
        const fcMap = new Map<string, { fid: number; username: string }>();

        const batchSize = 350;
        for (let i = 0; i < whales.length; i += batchSize) {
            const batch = whales.slice(i, i + batchSize).map(w => w.address);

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

        console.log(`✅ Found ${fcMap.size} Farcaster accounts\n`);

        // Show FC accounts
        console.log('Farcaster users among whales:');
        for (const whale of whales) {
            const fc = fcMap.get(whale.address);
            if (fc) {
                console.log(`  @${fc.username} (FID ${fc.fid}) - ${whale.balance} NFTs`);
            }
        }

        // Export to CSV
        const outputDir = path.join(process.cwd(), 'output');
        if (!fs.existsSync(outputDir)) {
            fs.mkdirSync(outputDir, { recursive: true });
        }

        const csv = [
            'address,balance,fid,username',
            ...whales.map(w => {
                const fc = fcMap.get(w.address);
                return `${w.address},${w.balance},${fc?.fid || ''},${fc?.username || ''}`;
            })
        ].join('\n');

        const filepath = path.join(outputDir, 'protardio-15-plus.csv');
        fs.writeFileSync(filepath, csv + '\n');
        console.log(`\n📁 Exported to output/protardio-15-plus.csv`);
    }
}

main().catch(console.error);
