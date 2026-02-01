# Neynar API Reference

Complete reference for Neynar Farcaster API endpoints.

## Authentication

All requests require the `x-api-key` header:
```typescript
headers: {
  'accept': 'application/json',
  'x-api-key': CONFIG.NEYNAR_API_KEY
}
```

---

## Batch Limits (Critical!)

| Endpoint | Max Items | What Happens If Exceeded |
|----------|-----------|-------------------------|
| `/user/bulk-by-address` | **350** | Silent truncation (no error!) |
| `/user/bulk` | **100** | Silent truncation |
| `/user/by_username` | **1** | No bulk endpoint exists |

**Warning:** Neynar silently truncates results beyond these limits. Always validate response size.

---

## Endpoints

### Bulk Address Lookup

**Endpoint:** `GET https://api.neynar.com/v2/farcaster/user/bulk-by-address`

**Query params:**
- `addresses` — Comma-separated list of Ethereum addresses (max 350)

**Response:**
```json
{
  "0x1234...": [
    {
      "fid": 12345,
      "username": "alice",
      "display_name": "Alice",
      "follower_count": 1500,
      "custody_address": "0xabc...",
      "verified_addresses": {
        "eth_addresses": ["0x1234...", "0x5678..."]
      }
    }
  ],
  "0x5678...": []
}
```

**Key insight:** Empty array means no Farcaster account for that address.

**Usage pattern:**
```typescript
async function lookupAddresses(addresses: string[]): Promise<Map<string, FarcasterUser>> {
  const results = new Map();
  const batchSize = 350;  // NEVER exceed this

  for (let i = 0; i < addresses.length; i += batchSize) {
    const batch = addresses.slice(i, i + batchSize);
    const url = `https://api.neynar.com/v2/farcaster/user/bulk-by-address?addresses=${batch.join(',')}`;

    const response = await fetch(url, {
      headers: { 'accept': 'application/json', 'x-api-key': NEYNAR_API_KEY }
    });

    const data = await response.json();

    // Validate response size
    if (Object.keys(data).length < batch.length) {
      console.warn(`Response may be truncated: sent ${batch.length}, got ${Object.keys(data).length}`);
    }

    for (const [addr, users] of Object.entries(data)) {
      if (Array.isArray(users) && users.length > 0) {
        results.set(addr.toLowerCase(), users[0]);
      }
    }

    await new Promise(r => setTimeout(r, 100)); // Rate limit
  }

  return results;
}
```

---

### Bulk FID Lookup

**Endpoint:** `GET https://api.neynar.com/v2/farcaster/user/bulk`

**Query params:**
- `fids` — Comma-separated list of Farcaster IDs (max 100)

**Response:**
```json
{
  "users": [
    {
      "fid": 12345,
      "username": "alice",
      "display_name": "Alice",
      "follower_count": 1500,
      "custody_address": "0xabc...",
      "verified_addresses": {
        "eth_addresses": ["0x1234...", "0x5678..."],
        "primary": {
          "eth_address": "0x1234..."
        }
      }
    }
  ]
}
```

**Address extraction pattern:**
```typescript
function extractAllAddresses(user: FarcasterUser): string[] {
  const custody = user.custody_address?.toLowerCase() || '';
  const verified = (user.verified_addresses?.eth_addresses || [])
    .map((a: string) => a.toLowerCase());

  // Deduplicate and filter empty
  return [...new Set([custody, ...verified].filter(Boolean))];
}
```

---

### Username Lookup (Single Only)

**Endpoint:** `GET https://api.neynar.com/v2/farcaster/user/by_username`

**Query params:**
- `username` — Farcaster username (without @)

**Response:**
```json
{
  "user": {
    "fid": 12345,
    "username": "alice",
    "display_name": "Alice",
    "follower_count": 1500,
    "custody_address": "0xabc...",
    "verified_addresses": {
      "eth_addresses": ["0x1234..."],
      "primary": { "eth_address": "0x1234..." }
    }
  }
}
```

**Important notes:**
- Returns 404 if username not found
- Always strip @ prefix before querying
- **No bulk endpoint** — must query one at a time (slow for large lists)

---

### Followers with Pagination

**Endpoint:** `GET https://api.neynar.com/v2/farcaster/followers`

**Query params:**
- `fid` — Target user's FID
- `limit` — Max 100 per request
- `cursor` — Pagination cursor from previous response

**Response:**
```json
{
  "users": [
    {
      "user": {
        "fid": 123,
        "username": "bob",
        "score": 0.75
      }
    }
  ],
  "next": {
    "cursor": "base64-encoded-cursor"
  }
}
```

**Cursor magic for growth reconstruction:**

Neynar cursors contain timestamps! Decode to reconstruct historical follower growth:

```typescript
function decodeCursor(cursor: string): { timestamp?: string } {
  try {
    const jsonStr = Buffer.from(cursor, 'base64').toString('utf-8');
    return JSON.parse(jsonStr);
  } catch {
    return {};
  }
}

// Use timestamps to build growth checkpoints
async function reconstructGrowth(fid: number, currentFollowers: number) {
  const checkpoints = [];
  let cursor;
  let runningCount = currentFollowers;

  do {
    const data = await fetchFollowers(fid, cursor);
    runningCount -= data.users.length;

    cursor = data.next?.cursor;
    if (cursor) {
      const decoded = decodeCursor(cursor);
      if (decoded.timestamp) {
        checkpoints.push({ timestamp: decoded.timestamp, count: runningCount });
      }
    }
  } while (cursor);

  return checkpoints.reverse();
}
```

---

### User Casts Feed

**Endpoint:** `GET https://api.neynar.com/v2/farcaster/feed/user/casts`

**Query params:**
- `fid` — User's FID
- `limit` — Max 150 per request
- `cursor` — Pagination cursor
- `include_replies` — Boolean, set false to exclude replies

**Response:**
```json
{
  "casts": [
    {
      "hash": "0xabc...",
      "text": "Cast content here",
      "timestamp": "2024-01-15T12:00:00Z",
      "reactions": {
        "likes_count": 50,
        "recasts_count": 10
      },
      "replies": {
        "count": 5
      },
      "author": {
        "username": "alice"
      }
    }
  ],
  "next": {
    "cursor": "..."
  }
}
```

**Engagement calculation:**
```typescript
const engagementScore = (likes * 1) + (recasts * 2) + (replies * 1);
```

Why weight recasts 2x? A like is passive (one click). A recast is active endorsement—you're putting your reputation behind it.

---

## Common Patterns

### Aggregate by FID

When holders have multiple addresses, aggregate holdings by FID to avoid undercounting:

```typescript
const fidMap = new Map<number, AggregatedHolder>();

for (const [address, amount] of holdings) {
  const fc = farcasterUsers.get(address);
  if (fc) {
    const existing = fidMap.get(fc.fid) || {
      fid: fc.fid,
      username: fc.username,
      addresses: new Set(),
      total: 0
    };
    existing.addresses.add(address);
    existing.total += amount;
    fidMap.set(fc.fid, existing);
  }
}
```

### Follower Quality Distribution

```typescript
const distribution = {
  high: scores.filter(s => s >= 0.7).length,    // Quality followers
  medium: scores.filter(s => s >= 0.3 && s < 0.7).length,
  low: scores.filter(s => s < 0.3).length       // Bots/inactive
};

const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;
```

### Rate Limiting with Exponential Backoff

```typescript
async function fetchWithRetry(url: string, maxRetries = 3): Promise<any> {
  let delay = 1000;

  for (let i = 0; i < maxRetries; i++) {
    try {
      const response = await fetch(url, {
        headers: { 'accept': 'application/json', 'x-api-key': NEYNAR_API_KEY }
      });

      if (response.status === 429) {
        throw new Error('Rate limited');
      }

      return await response.json();
    } catch (e) {
      if (i === maxRetries - 1) throw e;
      console.log(`Retry ${i + 1}/${maxRetries}, waiting ${delay}ms...`);
      await new Promise(r => setTimeout(r, delay));
      delay *= 2;
    }
  }
}
```
