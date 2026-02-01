/**
 * Count Protardio holders with >= 5 NFTs
 */

import * as fs from 'fs';
import * as path from 'path';
import { createPublicClient, http, parseAbiItem } from 'viem';
import { base } from 'viem/chains';
import { CONFIG } from '../config.js';

const PROTARDIO_CONTRACT = '0x5d38451841ee7a2e824a88afe47b00402157b08d' as const;
const MIN_HOLDINGS = 1;

const client = createPublicClient({
    chain: base,
    transport: http(CONFIG.BASE_RPC_URL),
});

async function main() {
    console.log('');
    console.log('╔═══════════════════════════════════════════════════════════╗');
    console.log('║          PROTARDIO HOLDER COUNT                           ║');
    console.log('║          Addresses holding >= 1 NFTs                      ║');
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

    // Export to CSV
    const outputDir = path.join(process.cwd(), 'output');
    if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
    }

    // We don't fetch Farcaster info for everyone to check quickly, just balance
    const csv = [
        'address,balance',
        ...holders.map(w => `${w.address},${w.balance}`)
    ].join('\n');

    const filepath = path.join(outputDir, 'protardio-all.csv');
    fs.writeFileSync(filepath, csv + '\n');
    console.log(`\n📁 Exported to output/protardio-all.csv`);
}

main().catch(console.error);
