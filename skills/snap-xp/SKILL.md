---
name: Snap-XP
description: This skill should be used when the user asks to "lookup a wallet address", "find FID for address", "get addresses for FID", "snapshot token holders", "snapshot NFT holders", "build an allowlist", "build a whitelist", "check Farcaster account", "analyze followers", "get engagement metrics", "find early buyers", "find smart money", "detect anti-signal", "track deployers", "merge whitelists", "detect flippers", "find paper hands", "analyze holder quality", "cross-reference blockchain with Farcaster", "analyze Clanker tokens", "find rug wallets", or needs to bridge on-chain data with social identity via Neynar API.
version: 2.1.0
---

# Snap-XP: Blockchain-to-Social Identity Toolkit

> The bridge between **what people hold** (blockchain) and **who they are** (Farcaster).

## Overview

Snap-XP is a comprehensive toolkit for:
- **Identity Resolution** — Bidirectional lookup between addresses, FIDs, and usernames
- **Token/NFT Snapshots** — Capture holder lists with duration-based tiers
- **Farcaster Analytics** — Engagement scoring, follower growth, community quality
- **Allowlist Building** — Merge multiple sources with intelligent tier logic
- **Flipper Detection** — Identify paper hands who list below threshold prices
- **Smart Money Profiling** — Find wallets that consistently ape winners early
- **Anti-Signal Detection** — Flag wallets with high loss rates (potential rug insiders)

## Architecture: Two Worlds, One Bridge

```
┌─────────────────────────────────────────────────────────────────┐
│                        THE BLOCKCHAIN                            │
│  "I know 0x7a3b... holds 47 NFTs. I don't know who they are."   │
└─────────────────────────────────────────────────────────────────┘
                              │
                              │  Alchemy RPC
                              │  (Asset Transfers API, getLogs)
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                        SNAP-XP TOOLKIT                           │
│       Batch processing, FID aggregation, tier assignment         │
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

---

## Core Capabilities

### 1. Identity Resolution

Bidirectional lookup between wallet addresses, Farcaster FIDs, and usernames:

| Direction | Script | Batch Size | Use Case |
|-----------|--------|------------|----------|
| Address → FID | `nft-to-farcaster.ts` | 350 | "Who are my NFT holders?" |
| FID → Addresses | `fid-to-addresses.ts` | 100 | "What wallets does this user control?" |
| Username → All | `username-lookup.ts` | 1 | "Get everything about @degen_chad" |

**Critical Insight: FID Aggregation**

Users often have multiple verified addresses. Always aggregate holdings by FID, not address:

```typescript
// WRONG: Treats same person as 3 different holders
{ '0xabc': 50, '0xdef': 50, '0x123': 50 }

// RIGHT: Aggregates by identity
{ fid: 12345, addresses: ['0xabc', '0xdef', '0x123'], total: 150 }
```

### 2. Token/NFT Snapshots

Capture holder lists with Farcaster cross-referencing and duration-based tiers:

| Tier | Holding Duration | Mints |
|------|-----------------|-------|
| Diamond | 444+ days | 3 |
| Gold | 111+ days | 2 |
| Base | <111 days | 1 |

**Process:**
1. Fetch all Transfer events via Alchemy Asset Transfers API
2. Build balance history, track first-received timestamps
3. Filter by minimum balance threshold
4. Cross-reference with Neynar (350 addresses/batch)
5. Assign tiers, export CSV/JSON

### 3. Farcaster Analytics

Deep profile analysis via Neynar API:

**Engagement Scoring:**
```
engagement_score = (likes × 1) + (recasts × 2) + (replies × 1)
```
Recasts weighted 2x because they're active endorsement, not passive engagement.

**Follower Quality Buckets:**
| Bucket | Neynar Score | Interpretation |
|--------|--------------|----------------|
| High | ≥ 0.7 | Active, engaged, real accounts |
| Medium | 0.3 - 0.7 | Casual users |
| Low | < 0.3 | Inactive, bots, low engagement |

**Follower Growth Reconstruction:**
Neynar cursors are base64-encoded JSON containing timestamps. Decode them to reconstruct historical growth:
```typescript
function decodeCursor(cursor: string): { timestamp?: string } {
  const json = Buffer.from(cursor, 'base64').toString('utf-8');
  return JSON.parse(json);
}
```

### 4. Allowlist Building

Merge multiple sources with intelligent conflict resolution:

- **Highest tier wins** — Same address in multiple sources keeps max mints
- **FID preservation** — Maintain Farcaster data when merging
- **Source tracking** — Know which file each entry came from

### 5. Flipper Detection

Identify minters who list NFTs below threshold:

1. Fetch mint events (Transfer from 0x0) via viem
2. Query OpenSea API for low listings
3. Cross-reference minters with low listers
4. Lookup Farcaster FIDs for social context
5. Append to enemy list for phase 2 blacklist

### 6. Smart Money Profiling

Find wallets that consistently buy winning tokens early:

**Process:**
1. Fetch recent Clanker tokens (by deploy date—captures winners AND losers)
2. For each token, find who bought in first 6 hours
3. Calculate **hit rate** (% of early buys that reached $500K+ mcap)
4. Calculate **miss rate** (% of early buys that failed)
5. Qualify smart money: 3+ early buys AND 20%+ hit rate
6. Flag anti-signal: 3+ early buys AND 70%+ miss rate
7. Cross-reference with Farcaster

**Tier System (by Hit Rate):**
| Tier | Hit Rate | Mints |
|------|----------|-------|
| Alpha | 50%+ | 3 |
| Sharp | 33%+ | 2 |
| Edge | 20%+ | 1 |

**Anti-Signal Detection:**
Wallets with 70%+ miss rate are flagged. These could be:
- Bad pickers (avoid their trades)
- Rug insiders (always "early" because they know it's a scam)

**Output Files:**
- `smart_money_leaderboard_*.csv` — Ranked by hit rate
- `anti_signal_*.csv` — High loss rate wallets
- `tokens_analyzed_*.csv` — All tokens with market caps
- `smart_money_*.json` — Full data with token details

---

## Available Scripts

| Script | Command | Purpose |
|--------|---------|---------|
| `nft-to-farcaster.ts` | `npm run addresses-to-fid` | Address → FID lookup |
| `fid-to-addresses.ts` | `npm run fid-to-addresses` | FID → Addresses lookup |
| `username-lookup.ts` | `npm run username-lookup` | Username → FID + Addresses |
| `higher-snapshot.ts` | `npm run higher-snapshot` | Token snapshot with tiers |
| `smart-money-profiler.ts` | `npm run smart-money` | Find smart money + anti-signal |
| `merge-whitelists.ts` | `npm run merge-lists` | Merge multiple allowlists |
| `scrape-protardio-analytics.ts` | `npx tsx scripts/scrape-protardio-analytics.ts` | Profile analytics |
| `protardio-enemy-list.ts` | `npm run protardio-enemies` | Detect low-price sellers |

---

## Data Flow

```
Input Sources:
├── data/snapshots/*.csv   → Address,Amount format
├── data/fids.txt          → One FID per line
└── data/usernames.txt     → One username per line

APIs:
├── Neynar API             → Farcaster identity data
├── Alchemy RPC            → Token/NFT transfer history
├── Clanker API            → Token deployment data (for smart money)
├── OpenSea API            → NFT listing data (for flipper detection)
└── viem                   → On-chain event parsing

Output Formats:
├── output/*_full.csv      → Complete data with all fields
├── output/*_simple.csv    → Address,mints only
├── output/*_fc_only.csv   → Only Farcaster users
└── output/*.json          → Full structured data
```

---

## API Quick Reference

### Neynar Batch Limits
| Endpoint | Max Batch | Rate Limit |
|----------|-----------|------------|
| `/user/bulk-by-address` | 350 addresses | 100-200ms delay |
| `/user/bulk` | 100 FIDs | 100-200ms delay |
| `/user/by_username` | 1 (no bulk) | 100-200ms delay |
| `/followers` | 100 per page | 200ms delay |
| `/feed/user/casts` | 150 per page | 200ms delay |

### Alchemy Asset Transfers
- **Max per page:** 1000 transfers
- **Pagination:** Use `pageKey` from response
- **Categories:** `erc20`, `erc721`, `erc1155`

### OpenSea API
Used for NFT listing data in flipper detection. Query active listings and filter by price threshold.

---

## Configuration

```typescript
// config.ts
export const CONFIG = {
  NEYNAR_API_KEY: 'your-key',
  BASE_RPC_URL: 'https://base-mainnet.g.alchemy.com/v2/your-key',

  TIERS: {
    DIAMOND: { minDays: 444, mints: 3 },
    GOLD: { minDays: 111, mints: 2 },
    BASE: { minDays: 0, mints: 1 },
  },

  NEYNAR_BATCH_SIZE: 350,
  FID_BATCH_SIZE: 100,
};
```

---

## Common Workflows

### Workflow 1: Snapshot NFT Holders with FC Cross-Reference

```bash
# 1. Put holder addresses in data/snapshots/holders.csv
# 2. Run the lookup
npm run addresses-to-fid
# 3. Check output/grouped_holders_*.csv
```

### Workflow 2: Get All Addresses for Known Users

```bash
# 1. Create data/fids.txt with FIDs
echo "3621
4407
1689" > data/fids.txt
# 2. Run reverse lookup
npm run fid-to-addresses
# 3. Results in output/fid_addresses_*.csv
```

### Workflow 3: Chain Scripts for Complete Coverage

```bash
# Get FIDs from holder addresses
npm run addresses-to-fid

# Extract FIDs from output
jq -r '.[] | select(.fid) | .fid' output/grouped_holders_*.json > data/fids.txt

# Get ALL addresses for those FIDs (may find wallets not in original snapshot)
npm run fid-to-addresses
```

### Workflow 4: Analyze Profile Engagement

```bash
# Modify USERNAME in script first
npx tsx scripts/scrape-protardio-analytics.ts
# Check output/analytics/summary.md
```

### Workflow 5: Find Smart Money (Clanker Early Buyers)

```bash
# Run the smart money profiler
npm run smart-money

# Check results:
# - output/smart_money_leaderboard_*.csv  → Top wallets by hit rate
# - output/anti_signal_*.csv              → High loss rate wallets to avoid
# - output/tokens_analyzed_*.csv          → Token market caps
# - output/smart_money_*.json             → Full data for analysis
```

**Configuration (in config.ts):**
```typescript
SMART_MONEY: {
  TOP_TOKENS_COUNT: 50,       // How many tokens to analyze
  SUCCESS_MARKET_CAP: 500_000, // $500K = "winner"
  EARLY_WINDOW_HOURS: 6,       // "Early" = first 6 hours
  MIN_EARLY_BUYS: 3,           // Minimum buys to qualify
  MIN_HIT_RATE: 0.20,          // 20% min for smart money
}
```

---

## Known Issues & Solutions

### Issue 1: Stack Overflow on Large Arrays

**Symptom:** `RangeError: Maximum call stack size exceeded`

**Cause:** Using spread operator on arrays with 10k+ elements:
```typescript
allEntries.push(...entries);  // DANGEROUS with large arrays
```

**Fix:**
```typescript
for (const entry of entries) {
  allEntries.push(entry);
}
```

### Issue 2: Large Token Snapshots Take Forever

**Symptom:** $HIGHER snapshot takes 12-15 minutes (750k+ transfers)

**Mitigation:**
- Estimate transfer count before running (check block explorer)
- Run overnight for very large tokens
- Future: Add checkpoint/resume capability

### Issue 3: Silent API Truncation

**Symptom:** Missing data, no error messages

**Cause:** Neynar silently truncates results beyond 350 addresses

**Fix:** Always use conservative batch sizes, validate response sizes

### Issue 4: Address Case Sensitivity

**Symptom:** Duplicate entries, missing matches

**Cause:** `'0x7A3B...' !== '0x7a3b...'`

**Fix:** Always normalize addresses:
```typescript
const normalized = address.toLowerCase();
```

---

## Best Practices

### 1. Batch Everything
Never make N API calls when you can make N/batchSize calls:
```typescript
// 333x faster
for (let i = 0; i < addresses.length; i += 350) {
  const batch = addresses.slice(i, i + 350);
  await fetchBatch(batch);
}
```

### 2. Fail Loud, Fail Fast
```typescript
if (!response.ok) {
  const error = await response.text();
  console.error(`API error: ${response.status} - ${error.slice(0, 200)}`);
  throw new Error(`Request failed: ${response.status}`);
}
```

### 3. Multiple Output Formats
Always export multiple formats for different consumers:
- `*_full.csv` — For humans reviewing
- `*_simple.csv` — For smart contracts/airdrops
- `*.json` — For further processing

### 4. Rate Limit with Delays
```typescript
await new Promise(r => setTimeout(r, 100)); // Between requests
```

### 5. Retry with Exponential Backoff
```typescript
let delay = 1000;
for (let i = 0; i < 3; i++) {
  try { return await fetch(url); }
  catch { await sleep(delay); delay *= 2; }
}
```

---

## Additional Resources

- **`references/neynar-api.md`** — Complete Neynar API documentation
- **`references/alchemy-patterns.md`** — Alchemy RPC and viem patterns
- **`references/scripts-reference.md`** — Detailed script documentation
- **`references/creative-patterns.md`** — 10 advanced usage patterns
- **`FORKUUSHO.md`** — Deep dive into project architecture and lessons learned
- **`implementation_log.md`** — Complete usage history and bug documentation

---

## Quick Start

```bash
cd /home/kuusho/solSociety/snapshot
npm install

# Put your data in the right places
# - Addresses → data/snapshots/*.csv
# - FIDs → data/fids.txt
# - Usernames → data/usernames.txt

# Run scripts
npm run addresses-to-fid    # Address → FID
npm run fid-to-addresses    # FID → Addresses
npm run username-lookup     # Username → Everything
npm run higher-snapshot     # Token snapshot (slow for large tokens!)
npm run smart-money         # Find smart money + anti-signal wallets
npm run merge-lists         # Combine whitelists
npm run protardio-enemies   # Detect flippers

# Check results
ls -la output/
```
