# FORKUUSHO.md

## The Protardio Snapshot Toolkit: A Deep Dive

> "The best tools don't just solve problems—they teach you how to think about problems."

---

## What Is This Thing, Actually?

Imagine you're throwing the most exclusive party in crypto. You've got an NFT collection launching, and you need to figure out:

1. **Who deserves an invite?** (Loyal holders, early supporters, community members)
2. **Who gets VIP access?** (Diamond hands who've held for 444+ days)
3. **Who's on the blacklist?** (Paper hands who listed at 0.0007 ETH the second they minted)

Now imagine doing this manually across 134,000 wallet addresses, cross-referencing them with Farcaster social accounts, tracking holding duration across 750,000 token transfers, and merging multiple data sources while keeping everything consistent.

Yeah, no.

This toolkit automates all of that. It's a collection of TypeScript scripts that bridge the gap between **blockchain data** (who holds what) and **social identity** (who these people actually are on Farcaster).

---

## The Big Picture: Two Worlds, One Bridge

```
┌─────────────────────────────────────────────────────────────────┐
│                        THE BLOCKCHAIN                            │
│  "I know 0x7a3b... holds 47 NFTs. I don't know who they are."   │
└─────────────────────────────────────────────────────────────────┘
                              │
                              │  Alchemy RPC
                              │  (Asset Transfers, getLogs)
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                     THIS TOOLKIT                                 │
│        Batch processing, aggregation, tier assignment            │
└─────────────────────────────────────────────────────────────────┘
                              │
                              │  Neynar API
                              │  (Address→FID, FID→Profile)
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                        FARCASTER                                 │
│  "0x7a3b... is @degen_chad with 15k followers and 0.87 score"   │
└─────────────────────────────────────────────────────────────────┘
```

The blockchain knows *what* people hold. Farcaster knows *who* people are. This toolkit is the translator between those two worlds.

---

## The Scripts: Your Swiss Army Knife

### The Core Four

Think of these as the "CRUD operations" of identity resolution:

| Script | What It Does | Real-World Analogy |
|--------|--------------|-------------------|
| `nft-to-farcaster.ts` | Addresses → FIDs | "I have a mailing list. Who has a Twitter account?" |
| `fid-to-addresses.ts` | FIDs → Addresses | "I know their Twitter. What's their mailing address?" |
| `username-lookup.ts` | Usernames → Everything | "I only know their handle. Tell me everything." |
| `higher-snapshot.ts` | Token holders + duration | "Who's held $HIGHER for 444+ days?" |

### The Alpha Hunter

| Script | What It Does | Real-World Analogy |
|--------|--------------|-------------------|
| `smart-money-profiler.ts` | Find early buyers + detect anti-signal | "Who catches winners? Who always picks losers?" |

This script is different from the others—it's not just about *who holds what*, but about *who has a track record of being early to winners AND losers*. It:

1. Fetches recent Clanker tokens (by deploy date, not market cap—so we get winners AND losers)
2. For each token, finds who bought in the first 6 hours
3. Calculates TWO metrics for each address:
   - **Hit rate:** what % of their early buys reached $500K+ mcap?
   - **Miss rate:** what % of their early buys are now worthless?
4. Ranks smart money into tiers: Alpha (50%+), Sharp (33%+), Edge (20%+)
5. Flags **anti-signal** addresses with 70%+ miss rate—either bad at picking OR suspiciously always early to rugs

The key insight: being early once is luck. Being early *repeatedly* to tokens that actually succeed is signal. Being early *repeatedly* to tokens that fail might be anti-signal (avoid their picks) OR insider knowledge of rugs.

### The Support Cast

| Script | Purpose |
|--------|---------|
| `merge-whitelists.ts` | Combine multiple sources, highest tier wins |
| `scrape-protardio-analytics.ts` | Deep profile analytics (engagement, growth, quality) |
| `protardio-enemy-list.ts` | Detect flippers who list below threshold |

---

## The Technical Architecture: Why It's Built This Way

### Decision 1: Alchemy RPC Over Everything Else

We tried Basescan. The rate limits are brutal—you'll hit them trying to snapshot any token with more than a few thousand holders. We tried direct node access. The costs add up fast when you're fetching 750,000 transfer events.

Alchemy's Asset Transfers API is the sweet spot:
- **1,000 transfers per page** with cursor-based pagination
- **No hard rate limits** for reasonable usage
- **Standardized response format** across all ERC-20/ERC-721 transfers

```typescript
// The magic endpoint
const response = await fetch(
  `${ALCHEMY_URL}`,
  {
    method: 'POST',
    body: JSON.stringify({
      method: 'alchemy_getAssetTransfers',
      params: [{
        fromBlock: '0x0',
        toBlock: 'latest',
        contractAddresses: [TOKEN_ADDRESS],
        category: ['erc20'],
        maxCount: '0x3e8', // 1000 in hex
        pageKey: cursor
      }]
    })
  }
);
```

**Lesson learned:** Always consider the full data volume before choosing an API. The "free tier" of most blockchain APIs is designed for dApps making occasional queries, not analytics tools pulling entire transfer histories.

### Decision 2: Neynar Batch Sizes (350 Addresses, 100 FIDs)

These numbers aren't arbitrary—they're Neynar's API maximums. Go over, and you get truncated results with no error message. Just... missing data.

```typescript
// The safe approach
const BATCH_SIZES = {
  addresses: 350,  // /user/bulk-by-address max
  fids: 100,       // /user/bulk max
  usernames: 1     // No bulk endpoint exists!
};
```

**Lesson learned:** API documentation lies by omission. The "limit" parameter often has an undocumented maximum. Test with edge cases before building your pipeline.

### Decision 3: FID Aggregation (The Non-Obvious Insight)

Here's something that'll bite you if you don't know it: **Farcaster users often have multiple verified addresses.**

One person might have:
- A custody address (generated by Warpcast)
- Their main wallet (verified)
- A hardware wallet (verified)
- A burner wallet (verified)

If you're counting NFT holdings and treat each address as a separate person, you'll massively undercount individual ownership. The whale with 834 NFTs across 3 wallets? Your naive analysis sees three small holders.

```typescript
// Wrong: Count by address
const holdings = { '0xabc...': 50, '0xdef...': 50, '0x123...': 50 };
// Sees: Three 50-NFT holders

// Right: Aggregate by FID first
const fidHoldings = {
  12345: { addresses: ['0xabc...', '0xdef...', '0x123...'], total: 150 }
};
// Sees: One 150-NFT whale
```

**Lesson learned:** Your data model should match reality, not just the API response shape. Ask "what entity am I actually trying to count?"

---

## The Codebase Structure: A Map

```
snapshot/
├── config.ts                    # API keys, tier thresholds, batch sizes
│                                # (The "settings.ini" of the project)
│
├── data/
│   ├── snapshots/               # Input: CSV/TXT files with addresses
│   ├── fids.txt                 # Input: FID list for reverse lookup
│   └── usernames.txt            # Input: Usernames for lookup
│
├── output/                      # All exports land here
│   ├── *_full.csv               # Everything
│   ├── *_simple.csv             # Just address + mints
│   ├── *_fc_only.csv            # Only Farcaster users
│   ├── *_leaderboard.csv        # Ranked lists (smart money)
│   └── *.json                   # Structured data
│
└── scripts/
    ├── nft-to-farcaster.ts      # Address → FID (the workhorse)
    ├── fid-to-addresses.ts      # FID → Addresses
    ├── username-lookup.ts       # Username → Everything
    ├── higher-snapshot.ts       # Token snapshot with tiers
    ├── smart-money-profiler.ts  # Clanker early buyer analysis
    ├── merge-whitelists.ts      # Combine multiple sources
    ├── scrape-protardio-analytics.ts  # Profile deep-dive
    └── protardio-enemy-list.ts  # Flipper detection
```

### Data Flow: How Everything Connects

```
     ┌────────────────┐
     │ data/snapshots │ ◄── You put CSVs here
     └───────┬────────┘
             │
             ▼
    ┌────────────────────┐
    │ nft-to-farcaster.ts│ ◄── Reads ALL files in snapshots/
    └───────┬────────────┘
             │
             │ Batch 350 addresses at a time
             │ to Neynar API
             ▼
    ┌────────────────────┐
    │ FID Aggregation    │ ◄── Sum holdings per person, not per wallet
    └───────┬────────────┘
             │
             │ Filter by threshold (5+, 10+, etc.)
             ▼
    ┌────────────────────┐
    │ output/*.csv       │ ◄── Ready for whitelist/airdrop
    └────────────────────┘
```

### The Smart Money Tier System: Alpha, Sharp, Edge

The smart money profiler uses a different tier system based on **hit rate**—what percentage of a wallet's early buys actually succeed?

```typescript
// config.ts
SMART_MONEY: {
  SUCCESS_MARKET_CAP: 500_000,  // $500k = "successful" token
  MIN_EARLY_BUYS: 3,           // Need at least 3 early buys
  MIN_HIT_RATE: 0.20,          // 20% minimum success rate

  TIERS: {
    ALPHA: { minRate: 0.50, mints: 3 },  // 50%+ hit rate = elite
    SHARP: { minRate: 0.33, mints: 2 },  // 33%+ hit rate = consistent
    EDGE:  { minRate: 0.20, mints: 1 },  // 20%+ hit rate = has edge
  },
}
```

**Why hit rate over simple counts?**

Anyone can be early to 100 tokens—just ape everything. The question is: *what percentage of those early bets actually paid off?*

- **Alpha (50%+):** More than half their early buys reached $500K+ mcap. These wallets have real alpha.
- **Sharp (33%+):** One in three hits. Still significantly above random chance.
- **Edge (20%+):** One in five. Not amazing, but better than the noise.

The leaderboard is sorted by hit rate, not total buys. A wallet with 3 early buys and 100% hit rate ranks higher than one with 50 buys and 25% hit rate.

### The Tier System: Diamond, Gold, Base

The tier system is borrowed from traditional loyalty programs, adapted for crypto:

```typescript
// config.ts
TIERS: {
  DIAMOND: { minDays: 444, mints: 3 },  // 444+ days holding
  GOLD:    { minDays: 111, mints: 2 },  // 111+ days holding
  BASE:    { minDays: 0,   mints: 1 },  // Everyone else
}
```

**Why these numbers?** 444 and 111 are "meme numbers" in the Farcaster/crypto community—they signal intentionality. If you've held for 444 days, you're not a flipper. You believe.

The tier assignment happens in `higher-snapshot.ts`:

```typescript
function getTier(holdingDays: number): { tier: string; mints: number } {
  if (holdingDays >= CONFIG.TIERS.DIAMOND.minDays)
    return { tier: 'DIAMOND', mints: 3 };
  if (holdingDays >= CONFIG.TIERS.GOLD.minDays)
    return { tier: 'GOLD', mints: 2 };
  return { tier: 'BASE', mints: 1 };
}
```

---

## The Bugs We Encountered (And What They Taught Us)

### Bug #1: The Stack Overflow That Wasn't

**The symptom:** `RangeError: Maximum call stack size exceeded` when merging whitelists.

**The culprit:** This innocent-looking line:

```typescript
allEntries.push(...entries);  // 36,905 entries in the spread
```

**The lesson:** JavaScript's spread operator (`...`) converts an array into function arguments. When you write `push(...entries)`, you're essentially calling:

```typescript
allEntries.push(entry1, entry2, entry3, ... /* 36,905 arguments */);
```

JavaScript engines have a maximum call stack size (usually around 100,000-250,000 depending on the engine). With large arrays, you blow right through it.

**The fix:**

```typescript
// Replace spread with a simple loop
for (const entry of entries) {
  allEntries.push(entry);
}
```

**The meta-lesson:** Syntactic sugar can hide performance cliffs. The spread operator is beautiful for small arrays. It's a footgun for large ones. Always ask: "What's the worst-case size of this data?"

### Bug #2: The 750,000 Transfer Problem

**The symptom:** `higher-snapshot.ts` ran for 15+ minutes on $HIGHER token.

**The root cause:** Popular tokens have *massive* transfer histories. $HIGHER had 750,000+ transfers at the time of our snapshot. At 1,000 transfers per page with 100ms delay between requests, that's:

```
750 pages × 100ms = 75 seconds minimum
Plus API latency: ~12-15 minutes total
```

**What we learned:**
1. **Estimate before running.** Check token activity on a block explorer first.
2. **Add checkpointing for long jobs.** Save progress to disk so you can resume after interruption.
3. **Consider caching.** Transfer history is append-only—yesterday's transfers don't change.

**Proposed fix (not yet implemented):**

```typescript
// Checkpoint pattern
const CACHE_FILE = 'transfer_cache.json';

function saveCheckpoint(pageKey: string, transfers: Transfer[]) {
  fs.writeFileSync(CACHE_FILE, JSON.stringify({ pageKey, transfers }));
}

function loadCheckpoint(): { pageKey?: string; transfers: Transfer[] } | null {
  if (fs.existsSync(CACHE_FILE)) {
    return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8'));
  }
  return null;
}
```

### Bug #3: The Silent Truncation

**The symptom:** Missing Farcaster users in results, no error messages.

**The root cause:** Neynar's bulk-by-address endpoint silently truncates results beyond 350 addresses. You send 500 addresses, you get back 350 results, zero indication that anything went wrong.

**The lesson:** APIs that silently truncate are worse than APIs that error. At least an error tells you something's wrong. Silent truncation means your data is wrong and you don't know it.

**The fix:** Hardcode conservative batch sizes, document them prominently, and validate response sizes:

```typescript
const BATCH_SIZE = 350;

const response = await fetchNeynar(batch);
if (Object.keys(response).length < batch.length) {
  console.warn(`⚠️ Response may be truncated: sent ${batch.length}, got ${Object.keys(response).length}`);
}
```

---

## Technologies Deep Dive

### viem: The Modern Ethereum Library

We use `viem` instead of `ethers.js` for blockchain interactions. Why?

1. **TypeScript-first.** Full type inference for contract ABIs.
2. **Tree-shakeable.** Only import what you use.
3. **Modern patterns.** Async iterators, explicit gas handling, no magic.

```typescript
import { createPublicClient, http, parseAbiItem } from 'viem';
import { base } from 'viem/chains';

const client = createPublicClient({
  chain: base,
  transport: http(CONFIG.BASE_RPC_URL),
});

// Type-safe event parsing
const logs = await client.getLogs({
  address: CONTRACT,
  event: parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'),
  fromBlock: 'earliest',
  toBlock: 'latest',
});
```

### tsx: TypeScript Without the Build Step

Every script runs via `tsx` (TypeScript Execute). No compilation, no build directory, no `tsc` configuration nightmare.

```bash
# Instead of:
tsc && node dist/script.js

# Just:
npx tsx scripts/script.ts
```

**Why this matters:** In a toolkit like this, you're constantly tweaking scripts. The feedback loop should be instant. `tsx` gives you that.

### Clanker: The Token Launch Data

Clanker is a token factory on Base where anyone can launch tokens with a few clicks. The Smart Money Profiler uses Clanker's API to:

1. Fetch the top tokens by market cap
2. Get deployment timestamps for time-window filtering
3. Identify which tokens are "successful" ($500K+ mcap)

```typescript
// Fetching tokens from Clanker
const params = new URLSearchParams({
  sortBy: 'marketCap',
  sort: 'desc',
  limit: '20',
  chainId: '8453',  // Base
});

const response = await fetch(
  `https://www.clanker.world/api/tokens?${params}`,
  { headers: { 'x-api-key': CONFIG.CLANKER_API_KEY } }
);
```

**Key insight:** Clanker tokens have extremely fast price discovery. Most of the action happens in the first 6 hours—which is why that's our "early buyer" window.

### Neynar: The Farcaster Data Layer

Neynar is to Farcaster what Alchemy is to Ethereum—a developer-friendly API layer over the raw protocol.

Key endpoints we use:

| Endpoint | Batch Size | Use Case |
|----------|------------|----------|
| `/user/bulk-by-address` | 350 | Address → FID |
| `/user/bulk` | 100 | FID → Profile |
| `/user/by_username` | 1 | Username → Everything |
| `/followers` | 100 | Follower list with pagination |
| `/feed/user/casts` | 150 | Cast history with engagement |

**Cursor magic:** Neynar's pagination cursors are base64-encoded JSON containing timestamps. We exploit this to reconstruct follower growth history:

```typescript
function decodeCursor(cursor: string): { timestamp?: string } {
  try {
    const json = Buffer.from(cursor, 'base64').toString('utf-8');
    return JSON.parse(json);
  } catch {
    return {};
  }
}
```

---

## How Good Engineers Think: Patterns From This Project

### Pattern 1: Input Flexibility, Output Consistency

Every script accepts messy input but produces clean output:

**Input:** CSVs, TXTs, with or without headers, various delimiters, extra whitespace.

```typescript
// Handles all of these:
// 0x123...,50
// 0x456..., 30
//   0x789...
// address,amount
// 0xabc...,10
```

**Output:** Always consistent CSV with headers, JSON with metadata, multiple format options.

**The principle:** Be liberal in what you accept, conservative in what you produce.

### Pattern 2: Fail Loud, Fail Fast

When something goes wrong, scripts should:
1. **Tell you immediately** (not silently continue)
2. **Tell you specifically** (not generic "error occurred")
3. **Tell you how to fix it** (if possible)

```typescript
// Bad
if (!response.ok) return null;

// Good
if (!response.ok) {
  const error = await response.text();
  console.error(`❌ Neynar API error: ${response.status} - ${error.slice(0, 200)}`);
  throw new Error(`Neynar request failed: ${response.status}`);
}
```

### Pattern 3: Batch Everything

Never make N API calls when you can make N/batchSize calls:

```typescript
// Bad: 1000 API calls
for (const address of addresses) {
  const result = await fetchOne(address);
}

// Good: 3 API calls
for (let i = 0; i < addresses.length; i += 350) {
  const batch = addresses.slice(i, i + 350);
  const results = await fetchBatch(batch);
}
```

**The math:** At 200ms latency per request, 1000 sequential calls = 200 seconds. 3 batch calls = 0.6 seconds. That's a 333x improvement.

### Pattern 4: Multiple Output Formats

Different consumers need different formats:

- **Humans reviewing data:** `*_full.csv` with all columns
- **Smart contracts/airdrops:** `*_simple.csv` with just address + amount
- **Further processing:** `*.json` with metadata and nesting
- **Quick FID lookups:** `*_fids.csv` for chaining to other scripts

```typescript
// Always export multiple formats
fs.writeFileSync(`${prefix}_full.csv`, fullCsv);
fs.writeFileSync(`${prefix}_simple.csv`, simpleCsv);
fs.writeFileSync(`${prefix}.json`, JSON.stringify(data, null, 2));
```

### Pattern 5: Idempotent Operations

Running the same script twice should produce the same result (given the same blockchain state):

```typescript
// Good: Uses deterministic timestamp from data
const timestamp = Date.now();
fs.writeFileSync(`output/whitelist_${timestamp}.csv`, data);

// Also good: Overwrites existing file
fs.writeFileSync('output/latest_whitelist.csv', data);

// Dangerous: Appends without dedup
fs.appendFileSync('output/whitelist.csv', newData);  // Duplicates!
```

---

## Potential Pitfalls (And How to Avoid Them)

### Pitfall 1: Address Case Sensitivity

Ethereum addresses are case-insensitive (checksum encoding is optional), but string comparison is case-sensitive.

```typescript
// These are the same address but !== each other
'0x7A3B...' !== '0x7a3b...'

// Always normalize
const normalized = address.toLowerCase();
```

### Pitfall 2: Rate Limit Avalanche

If you hit a rate limit and retry immediately in a loop, you'll amplify the problem:

```typescript
// Dangerous: Retry storm
while (true) {
  const resp = await fetch(url);
  if (resp.ok) break;
  // Immediately retries, making rate limit worse
}

// Safe: Exponential backoff
let delay = 1000;
for (let i = 0; i < 3; i++) {
  const resp = await fetch(url);
  if (resp.ok) break;
  await sleep(delay);
  delay *= 2;  // 1s, 2s, 4s
}
```

### Pitfall 3: The Pagination Trap

Many APIs return partial results if you don't paginate correctly:

```typescript
// Wrong: Assumes one page is everything
const { users } = await fetchFollowers(fid);

// Right: Follow pagination to completion
let cursor;
const allUsers = [];
do {
  const { users, next } = await fetchFollowers(fid, cursor);
  allUsers.push(...users);
  cursor = next?.cursor;
} while (cursor);
```

### Pitfall 4: Memory Bloat on Large Datasets

Loading 750,000 transfers into memory might work... until it doesn't:

```typescript
// Risky: All in memory
const allTransfers = [];
while (hasMore) {
  const page = await fetchPage();
  allTransfers.push(...page);  // Memory grows unbounded
}

// Better: Stream processing
while (hasMore) {
  const page = await fetchPage();
  processAndWriteToFile(page);  // Memory stays constant
}
```

---

## The Engagement Formula: Understanding Farcaster Metrics

The analytics script uses this formula for cast engagement:

```
engagement_score = (likes × 1) + (recasts × 2) + (replies × 1)
```

**Why weight recasts 2x?** A like is passive (one click). A recast is active endorsement—you're putting your reputation behind it by sharing to your followers. Replies are valuable but don't amplify reach the same way.

The follower quality buckets:

| Bucket | Neynar Score | Meaning |
|--------|--------------|---------|
| High | ≥ 0.7 | Active, engaged, real accounts |
| Medium | 0.3 - 0.7 | Casual users, some activity |
| Low | < 0.3 | Inactive, possibly bots, low engagement |

**Protardio's stats:**
- Average score: 0.516 (healthy—above median)
- High quality: 24.3% (good for an NFT community)
- Low quality: 20.3% (inevitable with any growth)

---

## Final Thoughts: What This Project Taught Me

### 1. Data Quality > Code Elegance

The prettiest code doesn't matter if it outputs wrong data. Every script has validation, logging, and sanity checks. The merge script logs exactly how many entries it loaded from each file. The lookup scripts report match rates. You should always know if something looks off.

### 2. APIs Are Contracts, Read the Fine Print

Neynar's silent truncation, Alchemy's pagination quirks, rate limits that aren't documented—you discover these through testing, not reading docs. Always test with realistic data volumes before building pipelines.

### 3. The 10x Speedup Is Usually Batching

Most performance wins in this codebase came from batching API calls. It's not glamorous optimization—it's just arithmetic. N/350 < N.

### 4. Output Files Are Documentation

Looking at `output/grouped_holders_5_plus_1769953868826.csv` tells you:
- What kind of data (grouped holders)
- What filter (5+)
- When it was generated (timestamp)

Future you will thank present you for descriptive filenames.

### 5. The Best Tool Is the One You'll Actually Use

We originally planned a full web app with Supabase, auth, dashboards. Then we asked: "What's the actual use case?" Running occasional snapshots for allowlists. A CLI toolkit is perfect for that. The web app would've been over-engineering.

Build for what you need, not what sounds impressive.

---

## Running This Yourself

```bash
# Clone and install
cd /home/kuusho/solSociety/snapshot
npm install

# Put your data in the right places
# - Addresses go in data/snapshots/*.csv
# - FIDs go in data/fids.txt
# - Usernames go in data/usernames.txt

# Run the scripts
npm run addresses-to-fid    # Address → FID
npm run fid-to-addresses    # FID → Addresses
npm run username-lookup     # Username → Everything
npm run higher-snapshot     # Token snapshot (slow for large tokens!)
npm run smart-money         # Clanker early buyer analysis (NEW!)
npm run merge-lists         # Combine whitelists
npm run protardio-enemies   # Detect flippers

# Check output/
ls -la output/
```

---

## The End (For Now)

This toolkit solved a real problem: building fair, data-driven allowlists for NFT mints. Along the way, it became a lesson in API design, data engineering, and the art of making tools that are pleasant to use.

The code isn't perfect. There's a checkpoint feature that should exist but doesn't. The analytics script has a hardcoded username. But it works, it's documented, and it's been battle-tested on real data.

That's software engineering: shipping something useful, knowing what's imperfect, and documenting the tradeoffs for whoever comes next.

Even if that's just future you.

---

*Written with love, bugs, and 750,000 token transfers.*

*— Kuusho & Claude, February 2026*
