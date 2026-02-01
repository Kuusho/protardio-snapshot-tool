/**
 * Protardio NFT Low Sales Snapshot
 *
 * Finds addresses that sold Protardio NFTs for under 0.001 ETH.
 * Uses OpenSea API to fetch sale events directly (much faster than decoding Seaport).
 *
 * Usage: npm run protardio-low-sales
 */

import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from '../config.js';

const PROTARDIO_NFT = '0x5d38451841ee7a2e824a88afe47b00402157b08d'.toLowerCase();
const PRICE_THRESHOLD = 0.001; // ETH

interface LowSale {
  seller: string;
  buyer: string;
  tokenId: string;
  priceEth: number;
  txHash: string;
  timestamp: string;
}

async function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Fetch sales from OpenSea API
async function fetchOpenSeaSales(): Promise<LowSale[]> {
  console.log('📥 Fetching sales from OpenSea API...');

  const allSales: LowSale[] = [];
  let cursor: string | null = null;
  let pageCount = 0;

  while (true) {
    const url = new URL('https://api.opensea.io/api/v2/events/collection/protardio-citizens');
    url.searchParams.set('event_type', 'sale');
    url.searchParams.set('limit', '50');
    if (cursor) url.searchParams.set('next', cursor);

    try {
      const response = await fetch(url.toString(), {
        headers: {
          'accept': 'application/json',
          'x-api-key': CONFIG.OPENSEA_API_KEY,
        },
      });

      if (!response.ok) {
        const text = await response.text();
        console.error(`\n❌ OpenSea API error: ${response.status} ${text}`);
        break;
      }

      const data = await response.json();

      if (!data.asset_events || data.asset_events.length === 0) break;

      for (const event of data.asset_events) {
        // Get price in ETH (payment is in wei for native token)
        const payment = event.payment;
        if (!payment) continue;

        // Convert to ETH (assuming 18 decimals for ETH/WETH)
        const priceWei = BigInt(payment.quantity || '0');
        const priceEth = Number(priceWei) / 1e18;

        if (priceEth < PRICE_THRESHOLD && priceEth > 0) {
          allSales.push({
            seller: (event.seller || '').toLowerCase(),
            buyer: (event.buyer || '').toLowerCase(),
            tokenId: event.nft?.identifier || '',
            priceEth,
            txHash: event.transaction || '',
            timestamp: event.event_timestamp || '',
          });
        }
      }

      pageCount++;
      process.stdout.write(`\r   Page ${pageCount} | ${allSales.length} sales under ${PRICE_THRESHOLD} ETH`);

      cursor = data.next;
      if (!cursor) break;

      await sleep(250); // Rate limit
    } catch (e) {
      console.error(`\n❌ Error: ${e}`);
      break;
    }
  }

  console.log(`\n✅ Found ${allSales.length} sales under ${PRICE_THRESHOLD} ETH\n`);
  return allSales;
}

async function main() {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║      PROTARDIO LOW SALES SNAPSHOT - ENEMY LIST           ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`🎯 NFT Contract: ${PROTARDIO_NFT}`);
  console.log(`💰 Price Threshold: < ${PRICE_THRESHOLD} ETH`);
  console.log('');

  // Fetch sales directly from OpenSea
  const lowSales = await fetchOpenSeaSales();

  if (lowSales.length === 0) {
    console.log('✅ No sales under threshold found!');
    return;
  }

  // Dedupe sellers
  const sellerMap = new Map<string, { count: number; totalEth: number; minPrice: number; sales: LowSale[] }>();

  for (const sale of lowSales) {
    const existing = sellerMap.get(sale.seller) || { count: 0, totalEth: 0, minPrice: Infinity, sales: [] };
    existing.count++;
    existing.totalEth += sale.priceEth;
    existing.minPrice = Math.min(existing.minPrice, sale.priceEth);
    existing.sales.push(sale);
    sellerMap.set(sale.seller, existing);
  }

  // Sort by count (worst offenders first)
  const sellers = Array.from(sellerMap.entries())
    .sort((a, b) => b[1].count - a[1].count);

  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║                       RESULTS                             ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`🚨 Unique Sellers: ${sellers.length}`);
  console.log(`📉 Total Low Sales: ${lowSales.length}`);
  console.log('');

  console.log('─'.repeat(70));
  console.log('TOP OFFENDERS');
  console.log('─'.repeat(70));
  for (const [addr, data] of sellers.slice(0, 20)) {
    console.log(`${addr.slice(0, 14)}... | ${data.count} sales | min: ${data.minPrice.toFixed(6)} ETH`);
  }

  // Export
  const timestamp = Date.now();
  const outputDir = path.join(process.cwd(), 'output');
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  // Full CSV with all sales
  const fullCsv = [
    'seller,buyer,token_id,price_eth,tx_hash,timestamp',
    ...lowSales.map(s => `${s.seller},${s.buyer},${s.tokenId},${s.priceEth},${s.txHash},${s.timestamp}`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `protardio_low_sales_${timestamp}.csv`), fullCsv);

  // Simple list of seller addresses
  const simpleCsv = ['address,low_sale_count,min_price_eth',
    ...sellers.map(([addr, data]) => `${addr},${data.count},${data.minPrice}`)
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, `protardio_enemy_list_${timestamp}.csv`), simpleCsv);

  // JSON
  const json = {
    snapshotDate: new Date().toISOString(),
    nftContract: PROTARDIO_NFT,
    priceThreshold: PRICE_THRESHOLD,
    stats: {
      uniqueSellers: sellers.length,
      totalLowSales: lowSales.length,
    },
    sellers: sellers.map(([addr, data]) => ({
      address: addr,
      saleCount: data.count,
      minPrice: data.minPrice,
      totalEth: data.totalEth,
    })),
    sales: lowSales,
  };
  fs.writeFileSync(path.join(outputDir, `protardio_low_sales_${timestamp}.json`), JSON.stringify(json, null, 2));

  console.log('');
  console.log('📁 Output files in ./output/');
  console.log(`   ✅ protardio_low_sales_${timestamp}.csv (all sales)`);
  console.log(`   ✅ protardio_enemy_list_${timestamp}.csv (seller addresses)`);
  console.log(`   ✅ protardio_low_sales_${timestamp}.json`);
}

main().catch(console.error);
