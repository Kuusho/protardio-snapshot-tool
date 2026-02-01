/**
 * Trace who sent Protardio NFTs to addresses without FIDs
 * Then check those senders for FIDs
 */
import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';

const PROTARDIO_NFT = '0x5d38451841ee7a2e824a88afe47b00402157b08d';

// Addresses without FIDs
const NO_FID_ADDRESSES = [
  '0x20733812046be2e2c9b1e69e690adc296155e1ca',
  '0xf1e33f115021b91afd12e0f2fd826236d7f7d9b1',
  '0xb8898bb87b07bac7ba9c2268e6d0640d5a208a7a',
  '0x0132a7ca99dd1657d8d2722fe4d94de8fa5180c9',
  '0xb181f91b27b23daaca7b201d876ad07d6f466f2a',
  '0x3bcdfef845dd28fbd180d0f7c6d64c4489d511f2',
  '0x0e02cd52fb71926226df470f984865bd4c9ee6d1',
  '0x8f7ad3b6dd9f7e7d51206ff7189797568796acc0',
  '0xe86d0bb7960f0abe7f1ac3092af6b989b71bdc91',
  '0x5bd29243620bcc11297bfb99ea45bc00ebdc55d4',
  '0xd8d5ac7b8b55f435cd1e1fc697c7416d54b65520',
  '0x0e88a6d42f6835d12f6e93db4c4a8bb5f91b494b',
  '0x7ab6decab0050ca7b566f73e91bf097f05b5484a',
  '0x1e2f7ac77218a91ab75fbcf575104ad2e224aee7',
  '0x9e230ee7d1190d37cdd3d75f4250e40e2cc8785f',
  '0xa703ccd9a9791017a5753ae5c5fa0ceea2f78a9d',
  '0x4f5a94e7ac62390323243a9047ff384054baec19',
  '0x379b29b4590aaa356ba999c699adbac3f48c3207',
  '0xe6387b9e9a1eaca929445118513fe971f41d068b',
  '0x1547a8d02667fbdfacf7767e12844edb4d71e185',
  '0xae5ddd062d4adecd395743a48c09650ae80be223',
  '0x101eb380d06e443c7d456aed63961b16e290d8c7',
  '0xe64d213226de504eb5f9a6325b867fd3460a17a5',
  '0xab35ce92730a5c4ade105f6666f6be7ca596b734',
  '0xac69b89e43bbabf69ab587b94f331a374e47d378',
  '0xa67d5abf8a5b4b7d62c277a95a0cd09d89ea2a2e',
  '0x0677cc37fb6f776b5900e5e0f499b24676d80a1e',
  '0x15690a30c593f2773ed60942b6055e6389635045',
  '0x7b2ad5a2dc91ccd7e787880c1f4e05d716154a59',
  '0xac135504c7f76bf15c92a4497f3a668c538fa77d',
  '0x6c7e14d8833d4493d492625e32254ab8ece14e81',
  '0x96dd3f69085a23c4068046e5c7b6f79173450c45',
  '0x5cea121752a93edb6a83a078c7ebd8503cc703af',
  '0x6d4a0536d36371897f29c687654d302314f6d171',
  '0x92fc13c97c66144afa5b7c4377ba1cf6070c2943',
  '0x0fe06d1352c882c48607b9d36462ac4c785cacf7',
  '0x8e76aebb0ead4362f7cec6f0fcb6b01b9577b64d',
  '0x40d3bd390dcd2ba0683faa1f727751219529b43e',
  '0xf26619bda997eb0cf2ce6740396c49fa6a23d29e',
  '0x7577b50aead383327d31ed36ae4b685b0e3602bc',
  '0x08eb577cd1a6d1369a27dbff3d01128426c85ceb',
  '0x780a910e1362fcc76193d7d078bc59a3f9d72ff3',
];

async function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function alchemyRequest(method: string, params: any[]): Promise<any> {
  const response = await fetch(CONFIG.BASE_RPC_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }),
  });
  const data = await response.json();
  return data.result;
}

async function findSenders(): Promise<Map<string, Set<string>>> {
  console.log('📥 Finding who sent Protardios to addresses without FIDs...\n');

  const senderMap = new Map<string, Set<string>>(); // receiver -> Set of senders

  for (let i = 0; i < NO_FID_ADDRESSES.length; i++) {
    const addr = NO_FID_ADDRESSES[i];

    const result = await alchemyRequest('alchemy_getAssetTransfers', [{
      fromBlock: '0x0',
      toBlock: 'latest',
      toAddress: addr,
      contractAddresses: [PROTARDIO_NFT],
      category: ['erc721'],
      maxCount: '0x64', // 100 max
    }]);

    const senders = new Set<string>();
    if (result?.transfers) {
      for (const tx of result.transfers) {
        if (tx.from && tx.from !== '0x0000000000000000000000000000000000000000') {
          senders.add(tx.from.toLowerCase());
        }
      }
    }

    senderMap.set(addr, senders);
    process.stdout.write(`\r   ${i + 1}/${NO_FID_ADDRESSES.length} addresses checked`);

    await sleep(100);
  }

  console.log('\n');
  return senderMap;
}

async function lookupFIDs(addresses: string[]): Promise<Map<string, any>> {
  console.log(`🔍 Looking up ${addresses.length} sender addresses for FIDs...\n`);

  const fcMap = new Map<string, any>();
  const batchSize = 350;

  for (let i = 0; i < addresses.length; i += batchSize) {
    const batch = addresses.slice(i, i + batchSize);

    try {
      const response = await fetch(
        `https://api.neynar.com/v2/farcaster/user/bulk-by-address?addresses=${batch.join(',')}`,
        { headers: { 'accept': 'application/json', 'x-api-key': CONFIG.NEYNAR_API_KEY } }
      );

      if (response.ok) {
        const data = await response.json();
        for (const [addr, users] of Object.entries(data)) {
          if (Array.isArray(users) && users.length > 0) {
            const u = users[0] as any;
            fcMap.set(addr.toLowerCase(), {
              fid: u.fid,
              username: u.username,
              followers: u.follower_count || 0,
            });
          }
        }
      }

      process.stdout.write(`\r   ${Math.min(i + batchSize, addresses.length)}/${addresses.length} checked`);
      await sleep(250);
    } catch (e) {
      console.error('\n❌ Neynar error:', e);
    }
  }

  console.log('\n');
  return fcMap;
}

async function main() {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║     TRACE NFT SENDERS FOR NO-FID ADDRESSES                ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');

  // Find who sent NFTs to these addresses
  const senderMap = await findSenders();

  // Collect all unique senders
  const allSenders = new Set<string>();
  for (const senders of senderMap.values()) {
    for (const s of senders) {
      allSenders.add(s);
    }
  }

  console.log(`📊 Found ${allSenders.size} unique sender addresses\n`);

  // Look up FIDs for senders
  const fcMap = await lookupFIDs(Array.from(allSenders));

  console.log(`🎭 ${fcMap.size} senders have Farcaster accounts\n`);

  // Output results
  console.log('='.repeat(80));
  console.log('RESULTS: ADDRESSES WITHOUT FID → THEIR NFT SENDERS');
  console.log('='.repeat(80));
  console.log('');

  const outputLines = ['no_fid_address,sender_address,sender_fid,sender_username,sender_followers'];
  let foundViaTracing = 0;

  for (const [receiver, senders] of senderMap) {
    const senderList = Array.from(senders);

    if (senderList.length === 0) {
      console.log(`${receiver.slice(0, 14)}... → (minted directly, no sender)`);
      outputLines.push(`${receiver},,,,`);
      continue;
    }

    for (const sender of senderList) {
      const fc = fcMap.get(sender);
      if (fc) {
        console.log(`${receiver.slice(0, 14)}... → ${sender.slice(0, 14)}... → @${fc.username} (FID ${fc.fid}, ${fc.followers} followers)`);
        outputLines.push(`${receiver},${sender},${fc.fid},${fc.username},${fc.followers}`);
        foundViaTracing++;
      } else {
        outputLines.push(`${receiver},${sender},,,`);
      }
    }
  }

  // Save output
  const outputPath = path.join(process.cwd(), 'output', 'protardio_traced_senders.csv');
  fs.writeFileSync(outputPath, outputLines.join('\n'));

  console.log('');
  console.log(`✅ Found ${foundViaTracing} Farcaster accounts via tracing`);
  console.log(`📁 Saved to: ${outputPath}`);
}

main().catch(console.error);
