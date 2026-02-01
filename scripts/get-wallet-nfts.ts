
import * as fs from 'fs';
import * as path from 'path';
import { createPublicClient, http, parseAbiItem } from 'viem';
import { base } from 'viem/chains';
import { CONFIG } from '../config.js';

const TARGET_WALLET = '0xCc688b935Cf7B434f823c9B53c97C917d81763C1'.toLowerCase();
const PROTARDIO_TX = '0x5d38451841ee7a2e824a88afe47b00402157b08d';

const client = createPublicClient({
    chain: base,
    transport: http(CONFIG.BASE_RPC_URL),
});

async function main() {
    console.log(`🔍 Checking Protardio inventory for: ${TARGET_WALLET}`);
    console.log(`   Contract: ${PROTARDIO_TX}`);
    console.log('   Method: Scanning Transfer events (RPC fallback)...');

    const ownedTokens = new Set<string>();

    // 1. Get all Transfers TO the wallet
    const logsTo = await client.getLogs({
        address: PROTARDIO_TX,
        event: parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'),
        args: { to: TARGET_WALLET as `0x${string}` },
        fromBlock: 'earliest'
    });

    console.log(`\n📥 Found ${logsTo.length} Incoming Transfers`);

    for (const log of logsTo) {
        if (log.args.tokenId) {
            ownedTokens.add(log.args.tokenId.toString());
        }
    }

    // 2. Get all Transfers FROM the wallet (to see if they sold/sent any)
    const logsFrom = await client.getLogs({
        address: PROTARDIO_TX,
        event: parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'),
        args: { from: TARGET_WALLET as `0x${string}` },
        fromBlock: 'earliest'
    });

    console.log(`📤 Found ${logsFrom.length} Outgoing Transfers`);

    for (const log of logsFrom) {
        if (log.args.tokenId) {
            ownedTokens.delete(log.args.tokenId.toString());
        }
    }

    const result = Array.from(ownedTokens).sort((a, b) => Number(a) - Number(b));

    console.log(`\n✅ Validated Ownership: ${result.length} Protardios`);

    if (result.length > 0) {
        console.log('\nToken IDs:');
        console.log(result.join(', '));

        fs.writeFileSync('output/treasury_ids.txt', result.join('\n'));
        console.log('\n📄 Saved list to output/treasury_ids.txt');
    }
}

main().catch(console.error);
