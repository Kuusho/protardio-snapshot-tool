# OpenSea API Reference

Reference for OpenSea API endpoints used in NFT listing data and flipper detection.

## Overview

OpenSea API provides NFT marketplace data including:
- Active listings and their prices
- Historical sales data
- Collection metadata

This is used primarily in the `protardio-enemy-list.ts` script for detecting low-price listers.

---

## Authentication

OpenSea API has free tier endpoints and authenticated endpoints:

**Free (no API key):**
- Rate limited
- Basic collection/asset data

**Authenticated:**
```typescript
headers: {
  'accept': 'application/json',
  'x-api-key': OPENSEA_API_KEY  // Optional but recommended
}
```

---

## Key Endpoints

### Get Listings for a Collection

**Endpoint:** `GET https://api.opensea.io/api/v2/listings/collection/{collection_slug}/all`

**Query params:**
- `limit` — Max 100 per request
- `next` — Pagination cursor

**Response:**
```json
{
  "listings": [
    {
      "order_hash": "0x...",
      "chain": "base",
      "protocol_address": "0x...",
      "price": {
        "current": {
          "currency": "ETH",
          "decimals": 18,
          "value": "1000000000000000"
        }
      },
      "protocol_data": {
        "parameters": {
          "offerer": "0x...",
          "offer": [
            {
              "token": "0x...",
              "identifierOrCriteria": "1234"
            }
          ]
        }
      }
    }
  ],
  "next": "cursor_string"
}
```

### Get Asset Events (Sales History)

**Endpoint:** `GET https://api.opensea.io/api/v2/events/collection/{collection_slug}`

**Query params:**
- `event_type` — `sale`, `transfer`, `listing`, etc.
- `after` — Unix timestamp
- `before` — Unix timestamp

**Response:**
```json
{
  "asset_events": [
    {
      "event_type": "sale",
      "event_timestamp": "2024-01-15T12:00:00Z",
      "payment": {
        "quantity": "1000000000000000",
        "token_address": "0x0000000000000000000000000000000000000000"
      },
      "nft": {
        "identifier": "1234",
        "contract": "0x..."
      },
      "seller": "0x...",
      "buyer": "0x..."
    }
  ],
  "next": "cursor_string"
}
```

---

## Usage Patterns

### Fetching Low Listings

```typescript
interface Listing {
  tokenId: string;
  seller: string;
  priceEth: number;
}

async function fetchLowListings(
  collectionSlug: string,
  priceThresholdEth: number
): Promise<Listing[]> {
  const listings: Listing[] = [];
  let cursor: string | null = null;

  do {
    const url = cursor
      ? `https://api.opensea.io/api/v2/listings/collection/${collectionSlug}/all?limit=100&next=${cursor}`
      : `https://api.opensea.io/api/v2/listings/collection/${collectionSlug}/all?limit=100`;

    const response = await fetch(url, {
      headers: {
        'accept': 'application/json',
        // 'x-api-key': OPENSEA_API_KEY  // If you have one
      }
    });

    if (!response.ok) {
      console.error(`OpenSea API error: ${response.status}`);
      break;
    }

    const data = await response.json();

    for (const listing of data.listings || []) {
      const priceWei = BigInt(listing.price?.current?.value || '0');
      const priceEth = Number(priceWei) / 1e18;
      const seller = listing.protocol_data?.parameters?.offerer?.toLowerCase();
      const tokenId = listing.protocol_data?.parameters?.offer?.[0]?.identifierOrCriteria;

      if (seller && tokenId) {
        listings.push({ tokenId, seller, priceEth });
      }
    }

    cursor = data.next || null;
    await new Promise(r => setTimeout(r, 200)); // Rate limit

  } while (cursor);

  // Filter for low listings
  return listings.filter(l => l.priceEth < priceThresholdEth);
}
```

### Cross-Reference with Minters

```typescript
async function findFlippers(
  minters: Map<string, Minter>,
  collectionSlug: string,
  priceThreshold: number
): Promise<string[]> {
  const lowListings = await fetchLowListings(collectionSlug, priceThreshold);

  const flippers: string[] = [];

  for (const listing of lowListings) {
    const seller = listing.seller.toLowerCase();

    // Check if seller was a minter
    if (minters.has(seller)) {
      flippers.push(seller);
      console.log(`Flipper found: ${seller} listed #${listing.tokenId} at ${listing.priceEth} ETH`);
    }
  }

  return [...new Set(flippers)]; // Deduplicate
}
```

---

## Collection Slug vs Contract Address

OpenSea uses collection slugs (human-readable names) rather than contract addresses for most endpoints.

**Finding the slug:**
1. Go to collection on OpenSea
2. URL format: `opensea.io/collection/{collection_slug}`
3. Or use the collection stats endpoint with contract address

**Resolving contract to slug:**
```typescript
async function getCollectionSlug(contractAddress: string, chain: string = 'base'): Promise<string> {
  const url = `https://api.opensea.io/api/v2/chain/${chain}/contract/${contractAddress}`;
  const response = await fetch(url);
  const data = await response.json();
  return data.collection;  // Returns slug
}
```

---

## Rate Limits

- **Without API key:** ~2 requests/second
- **With API key:** Higher limits (apply at OpenSea)

**Best practices:**
```typescript
// Add delay between requests
await new Promise(r => setTimeout(r, 500));

// Implement retry with backoff
async function fetchWithRetry(url: string, maxRetries = 3) {
  let delay = 1000;
  for (let i = 0; i < maxRetries; i++) {
    try {
      const response = await fetch(url);
      if (response.status === 429) {
        // Rate limited
        await new Promise(r => setTimeout(r, delay));
        delay *= 2;
        continue;
      }
      return response;
    } catch (e) {
      if (i === maxRetries - 1) throw e;
      await new Promise(r => setTimeout(r, delay));
      delay *= 2;
    }
  }
}
```

---

## Alternative: Direct On-Chain Queries

For some use cases, querying on-chain events directly via Alchemy may be more reliable:

```typescript
// OpenSea Seaport contract events
const SEAPORT_ADDRESS = '0x0000000000000068f116a894984e2db1123eb395';

const orderFulfilledEvent = parseAbiItem(
  'event OrderFulfilled(bytes32 orderHash, address indexed offerer, address indexed zone, address recipient, tuple(uint8 itemType, address token, uint256 identifier, uint256 amount)[] offer, tuple(uint8 itemType, address token, uint256 identifier, uint256 amount, address recipient)[] consideration)'
);

// Query sales for specific NFT contract
const logs = await client.getLogs({
  address: SEAPORT_ADDRESS,
  event: orderFulfilledEvent,
  fromBlock: startBlock,
  toBlock: 'latest'
});

// Filter for your collection
const collectionSales = logs.filter(log => {
  return log.args.offer?.some(item => item.token.toLowerCase() === NFT_CONTRACT.toLowerCase());
});
```

This approach bypasses OpenSea's API entirely but requires more complex event parsing.

---

## Integration with Enemy Detection

The `protardio-enemy-list.ts` script combines:

1. **Alchemy RPC** — Fetch all mint events (Transfer from 0x0)
2. **OpenSea API** — Fetch current low listings
3. **Cross-reference** — Find minters who are low-listing
4. **Neynar API** — Look up Farcaster profiles for social context

This multi-source pipeline provides comprehensive flipper detection.
