# Implementation Log - Farcaster/Neynar Analytics Scripts

> **Purpose:** Document all script usage, modifications, edge cases, and creative solutions to build comprehensive skill knowledge for AI agent usage.

---

## Table of Contents

1. [Technical Decisions](#technical-decisions)
2. [File Change Log](#file-change-log)
3. [Phase Summaries](#phase-summaries)
4. [Script Usage Log](#script-usage-log)
5. [Issues & Resolutions](#issues--resolutions)
6. [TODOs](#todos)

---

## Technical Decisions

| Date       | Decision                                   | Rationale                                                  | Alternatives Considered                    |
| ---------- | ------------------------------------------ | ---------------------------------------------------------- | ------------------------------------------ |
| 2026-02-01 | Created farcaster-neynar-analytics skill   | Enable conversational access to snapshot tools             | Web UI (rejected - security/complexity)    |
| 2026-02-01 | Use Alchemy RPC for all blockchain queries | Single provider, Asset Transfers API efficient for history | Basescan (rate limits), direct node (cost) |
| 2026-02-01 | Batch size 350 for Neynar address lookup   | Neynar API maximum per request                             | Smaller batches (slower)                   |
| 2026-02-01 | Batch size 100 for Neynar FID lookup       | Neynar API maximum per request                             | -                                          |
| 2026-02-03 | Hit rate as primary smart money metric     | Measures consistency of alpha, not just presence           | Simple early-buyer count (too noisy)       |
| 2026-02-03 | 6-hour early window for Clanker tokens     | Memecoin velocity - most price action in first hours       | 24h (too long), 1h (too narrow)            |
| 2026-02-03 | Time-windowed Alchemy fetching             | Stop fetching once past window, much more efficient        | Fetch all then filter (wasteful)           |
| 2026-02-03 | Calculate mcap from price*supply           | Clanker API returns components, not computed value         | API returning computed field (unavailable) |
| 2026-02-03 | Use cursor-only pagination for Clanker     | API doesn't have hasMore flag, cursor presence = more data | hasMore boolean (not supported)            |

---

## File Change Log

| Date       | Action  | File                                                                          | Description                              |
| ---------- | ------- | ----------------------------------------------------------------------------- | ---------------------------------------- |
| 2026-02-01 | Created | `~/.claude/skills/farcaster-neynar-analytics/SKILL.md`                        | Main skill file                          |
| 2026-02-01 | Created | `~/.claude/skills/farcaster-neynar-analytics/references/neynar-api.md`        | Neynar API reference                     |
| 2026-02-01 | Created | `~/.claude/skills/farcaster-neynar-analytics/references/alchemy-patterns.md`  | Alchemy/viem patterns                    |
| 2026-02-01 | Created | `~/.claude/skills/farcaster-neynar-analytics/references/scripts-reference.md` | Script documentation                     |
| 2026-02-01 | Created | `snapshot-product-spec.md`                                                    | Original web app product spec (archived) |
| 2026-02-01 | Created | `implementation_log.md`                                                       | This file                                |
| 2026-02-01 | Fixed   | `scripts/merge-whitelists.ts`                                                 | Fixed stack overflow on large arrays (line 71) |
| 2026-02-03 | Modified| `config.ts`                                                                   | Added CLANKER_API_KEY, CLANKER_API_BASE, SMART_MONEY config block |
| 2026-02-03 | Created | `scripts/smart-money-profiler.ts`                                             | New smart money profiler script (~700 lines) |
| 2026-02-03 | Modified| `package.json`                                                                | Added "smart-money" npm script           |
| 2026-02-03 | Modified| `scripts/smart-money-profiler.ts`                                             | Added miss rate tracking, anti-signal detection, token export |

---

## Phase Summaries

### Phase 1: Skill Creation (Complete)

- Created skill structure in `~/.claude/skills/`
- Documented all Neynar API endpoints
- Documented Alchemy RPC patterns
- Documented all existing scripts

### Phase 2: Script Usage Simulation (Complete)

- Goal: Run each script, document inputs/outputs/edge cases
- Build knowledge of creative script modifications
- **Completed:** 7 usage sessions documented
- **Bugs Found:** 2 (merge-whitelists stack overflow, higher-snapshot performance)
- **Bugs Fixed:** 1 (merge-whitelists - 2026-02-01)

### Phase 3: Smart Money Profiler (2026-02-03)

- Goal: Identify "smart money" addresses by finding repeat early buyers of successful Clanker tokens
- **Key Innovation:** Hit rate scoring - measures % of early buys that reached $500K+ mcap
- **New APIs:** Clanker token API (with API key authentication)
- **Tier System:** Alpha (50%+ hit rate), Sharp (33%+), Edge (20%+)
- **Files Created:** `scripts/smart-money-profiler.ts`, updated `config.ts`, `package.json`

### Phase 3.1: Anti-Signal & Miss Rate Tracking (2026-02-03)

- **Key Update:** Changed from `market-cap` sorting to `deployed-at` to capture BOTH winners AND losers
- **Miss Rate Metric:** Now tracks `missRate = failedBuys / totalEarlyBuys` alongside hit rate
- **Anti-Signal Detection:** Wallets with 70%+ miss rate flagged as potential bad pickers OR rug insiders
- **Token Data Export:** Full token list with market caps exported for analysis
- **Infrastructure Filtering:** Locker, factory, and system addresses filtered out
- **New Output Files:** `anti_signal_*.csv`, `tokens_analyzed_*.csv`

---

## Script Usage Log

### Template

```
### [Script Name] - [Date]

**Prompt/Goal:** What the user asked for

**Script Used:** script-name.ts
**Command:** npm run command

**Input:**
- Description of input data

**Output:**
- Description of output data

**Issues Encountered:**
- Any errors or unexpected behavior

**Modifications Made:**
- Changes to script (if any)

**Key Insights:**
- What we learned for future use
```

---

### Usage Session 1: Username Lookup - 2026-02-01

**Prompt/Goal:** "Get wallet addresses for @aldirus, @bradenwolf, and @zoldy.eth"

**Script Used:** `username-lookup.ts`
**Command:** `npm run username-lookup`

**Input:**

- `data/usernames.txt` with 3 usernames (one per line, no @ prefix)

```
aldirus
bradenwolf
zoldy.eth
```

**Output:**

- 3 users found, 10 total addresses across all users
- Files: `username_lookup_primary_*.csv`, `username_lookup_full_*.csv`, `username_lookup_addresses_*.csv`

**Sample Output (JSON):**

```json
{
  "username": "aldirus",
  "fid": 259597,
  "displayName": "aldiruss.base.eth",
  "followers": 4755,
  "primaryAddress": "0x76b9d2f5bf9b1661f135c230f3bc7843ada11bc7",
  "allAddresses": ["0x76b...", "0x286...", "0x6a7..."]
}
```

**Issues Encountered:** None

**Key Insights:**

- Users can have multiple addresses (custody + verified)
- `primaryAddress` = Neynar's primary or first verified or custody (fallback)
- Use `*_primary.csv` for one address per user, `*_addresses.csv` for all addresses
- No bulk endpoint for usernames - queries one at a time (slower than FID/address)

---

### Usage Session 2: FID to Addresses - 2026-02-01

**Prompt/Goal:** "Get all wallet addresses for these 585 Farcaster users"

**Script Used:** `fid-to-addresses.ts`
**Command:** `npm run fid-to-addresses`

**Input:**

- `data/fids.txt` with 585 FIDs (one per line)

```
3621
4407
1689
...
```

**Output:**

- 585 users found
- 2,145 total addresses extracted
- 581 users have verified addresses
- Top user: @horsefacts.eth (FID 3621) with 382k followers, 12 addresses

**Sample Output CSV (`fid_addresses_simple_*.csv`):**

```
address,fid,username
0x1234...,3621,horsefacts.eth
0x5678...,3621,horsefacts.eth
```

**Issues Encountered:** None

**Key Insights:**

- Batch size = 100 FIDs per Neynar request
- Heavy users can have 10+ verified addresses
- Use `*_list.txt` for plain address list (for other tools)
- Use `*_simple.csv` when you need address→FID mapping

---

### Usage Session 3: NFT to Farcaster - 2026-02-01

**Prompt/Goal:** "Find all Farcaster users in our NFT holder snapshots"

**Script Used:** `nft-to-farcaster.ts`
**Command:** `npm run addresses-to-fid`

**Input:**

- All files in `data/snapshots/` directory
- Parsed: betrtardio_oe.txt (1620), blue_birds.txt (260), enemy_addresses.csv (263), etc.
- Total: 2,137 unique addresses, 41,550 NFTs

**Output:**

- 2,017 addresses matched to Farcaster accounts (94%)
- Aggregated by FID to sum holdings across verified addresses
- Filtered to 5+ holdings = 857 groups (842 FC, 15 no-FC)

**Top Holder:** @grunt with 834 NFTs across 3 addresses

**Issues Encountered:** None

**Key Insights:**

- Script auto-parses all .txt/.csv files in snapshots/
- **FID aggregation is critical** - same user may hold via multiple wallets
- The 5+ threshold is hardcoded (line 184) - modify for different cutoffs
- Output format includes aggregated holdings per FID

**Creative Modification Potential:**

- Change MIN_THRESHOLD constant for different filters
- Add whale detection logic (e.g., top 1%)
- Cross-reference with engagement data

---

### Usage Session 4: Token Snapshot ($HIGHER) - 2026-02-01 (In Progress)

**Prompt/Goal:** "Snapshot $HIGHER holders with tiered allowlist based on holding duration"

**Script Used:** `higher-snapshot.ts`
**Command:** `npm run higher-snapshot`

**Input:**

- Token contract: 0x0578d8a44db98b23bf096a382e016e29a5ce0ffe
- Min balance: 444,437 HIGHER
- Tier thresholds: 444+ days (Diamond/3), 111+ days (Gold/2), <111 days (Base/1)

**Processing:**

- Fetching all ERC-20 Transfer events via Alchemy Asset Transfers API
- Currently at 600k+ transfers (still running)
- Builds full balance history to track first-received timestamp

**Key Insights:**

- Large tokens have hundreds of thousands of transfers
- Alchemy Asset Transfers API paginates at 1000/page
- Script builds balance map chronologically to track holding duration
- First-received timestamp resets if balance goes to zero

**Performance (Observed):**

- 751,000+ transfers fetched before stopping
- ~100ms delay between pages
- Rate: ~1000 transfers per page, ~1 page/second
- **Estimated total runtime for $HIGHER: 12-15 minutes** (750k+ transfers)

**Key Insight:** Large/popular tokens have massive transfer histories. Consider:

- Running overnight for very large tokens
- Adding checkpoint/resume capability for interruptions
- Caching transfer data locally to avoid re-fetching

**Modification Suggestion for Resume Capability:**

```typescript
// Save progress to file
fs.writeFileSync(
  "transfer_cache.json",
  JSON.stringify({ pageKey, transfers: allTransfers }),
);
// On restart, check for cache and resume
```

### Usage Session 5: Merge Whitelists - 2026-02-01

**Prompt/Goal:** "Combine all whitelist CSVs into a single merged list"

**Script Used:** `merge-whitelists.ts`
**Command:** `npm run merge-lists`

**Input:**

- Auto-scans `output/` for files containing "whitelist" and ending in `.csv`
- Found 6 files:
  - `higher_whitelist_fc_only_1764945192182.csv` (36,905 entries)
  - `higher_whitelist_fc_only_1765042542528.csv` (85 entries)
  - `higher_whitelist_full_*.csv` (2 files)
  - `higher_whitelist_simple_*.csv` (2 files)

**Output:**

- **FAILED** - Stack overflow error

**Issues Encountered:**

- `RangeError: Maximum call stack size exceeded` at line 71
- Cause: `allEntries.push(...entries)` with 36,905+ entries overflows the call stack
- The spread operator creates a function call with N arguments, exceeding stack limits

**Key Insights:**

- Script works for small/medium datasets (<10,000 entries)
- Large datasets require modification to avoid spread operator
- **Bug Fix Required**: Replace `allEntries.push(...entries)` with `allEntries = allEntries.concat(entries)` or a loop

**Fix Applied:**

```typescript
// Line 71 changed from:
// allEntries.push(...entries);
// To:
for (const entry of entries) {
  allEntries.push(entry);
}
```

**Successful Run After Fix:**

- Total entries loaded: 307,244 (across 6 files)
- Unique addresses after merge: **134,840**
- With Farcaster: 134,840 (100% in this dataset)
- **Tier Distribution:**
  - 3 mints (Diamond): 79,386 addresses
  - 2 mints (Gold): 52,576 addresses
  - 1 mint (Base): 2,878 addresses
- **Total Mints:** 346,188

**Output Files:**
- `merged_whitelist_full_1769958434430.csv`
- `merged_whitelist_simple_1769958434430.csv`
- `merged_whitelist_fc_only_1769958434430.csv`
- `merged_whitelist_1769958434430.json`
```

---

### Usage Session 6: Profile Analytics (Protardio) - 2026-01-25 (Previous Run)

**Prompt/Goal:** "Deep analytics on @protardio Farcaster account"

**Script Used:** `scrape-protardio-analytics.ts`
**Command:** `npx tsx scripts/scrape-protardio-analytics.ts`

**Input:**

- Hardcoded username: `protardio`
- Fetches via Neynar API

**Output (from `output/analytics/`):**

- `summary.md` - Markdown report
- `growth_history.csv` - 76 days of follower data reconstructed
- `all_casts_analytics.csv` - All casts with engagement scores
- `top_casts.csv` - Top 50 casts by engagement
- `quality_metrics.json` - Follower quality distribution

**Metrics Captured:**

- **Followers:** 11,048
- **Average Neynar Score:** 0.516 (quality indicator)
- **Quality Distribution:**
  - High (≥0.7): 2,681 (24.3%)
  - Medium (0.3-0.7): 6,126 (55.5%)
  - Low (<0.3): 2,241 (20.3%)

**Top Performing Cast:**

```
"fuck it, it's time. we want YOU for protardio..."
Score: 1929 (❤️ 937 | 🔁 401 | 💬 190)
Date: 2025-12-11
```

**Key Insights:**

1. **Cursor Timestamp Decoding**: Neynar cursors are base64-encoded JSON containing timestamps - script decodes these to reconstruct growth history
2. **Engagement Formula**: `(likes × 1) + (recasts × 2) + (replies × 1)` - recasts weighted higher
3. **Follower Quality**: Neynar scores 0-1, categorized into High/Medium/Low buckets
4. **Rate Limiting**: 200ms delay between requests to avoid hitting limits

**Modification for Different User:**

```typescript
// Line 17: Change USERNAME constant
const USERNAME = "your-target-username";
```

---

### Usage Session 7: Enemy List Detection - 2026-01-04 (Previous Run)

**Prompt/Goal:** "Find minters who listed NFTs below 0.001 ETH threshold"

**Script Used:** `protardio-enemy-list.ts`
**Command:** `npm run protardio-enemies`

**Input:**

- Contract: `0x5d38451841ee7a2e824a88afe47b00402157b08d` (Protardio)
- Price threshold: < 0.001 ETH
- Sources: Alchemy RPC (mint events) + Reservoir API (listings)

**Output (from `output/protardio_enemy_list_with_fids.csv`):**

- 263 enemy addresses identified
- Top offender: `0x6c4e...` with 55 low sales, min price 0.0007 ETH

**Sample Output:**

```csv
address,low_sale_count,min_price_eth,fid,username,followers
0x6c4e79dc...,55,0.0007,1040131,rakus,16
0xfa783aa5...,45,0.0005,1026207,grbgtv,14
0x3268d0f2...,39,0.0005,291049,bocchi,1927
```

**Key Insights:**

1. **Multi-Source Data Pipeline:**
   - Step 1: Fetch mint events (Transfer from 0x0) via Alchemy RPC
   - Step 2: Fetch current listings from Reservoir API
   - Step 3: Cross-reference minters with low listers
   - Step 4: Lookup Farcaster FIDs via Neynar

2. **viem Fallback Pattern:** Uses single getLogs call first, falls back to paginated block ranges if data too large

3. **Incremental Updates:** Loads existing enemy-list.csv, only adds new enemies, preserves history

4. **Reservoir API Note:** Script uses Reservoir API (free tier) for listing data - works without API key for basic queries

**Modification for Different Collection:**

```typescript
// Line 16-17: Change contract and threshold
const PROTARDIO_CONTRACT = "0x...new-contract" as const;
const PRICE_THRESHOLD_ETH = 0.005; // Different threshold
```

---

### Usage Session 8: Smart Money Profiler - 2026-02-03

**Prompt/Goal:** "Identify smart money addresses by finding repeat early buyers of successful Clanker tokens with hit rate scoring"

**Script Used:** `smart-money-profiler.ts`
**Command:** `npm run smart-money`

**Input:**
- Clanker API: Top 100 tokens by market cap (configurable)
- Alchemy RPC: First-6-hour transfers for each token
- Neynar API: Farcaster profile enrichment

**Configuration (config.ts):**
```typescript
SMART_MONEY: {
  MIN_MARKET_CAP: 100_000,      // $100k min to analyze
  SUCCESS_MARKET_CAP: 500_000,  // $500k = "successful" for hit rate
  TOP_TOKENS_COUNT: 100,        // Tokens to analyze
  EARLY_WINDOW_HOURS: 6,        // "Early" = first 6 hours
  MIN_EARLY_BUYS: 3,            // Min buys to qualify
  MIN_HIT_RATE: 0.20,           // 20%+ success rate required
  TIERS: {
    ALPHA: { minRate: 0.50, mints: 3 },  // 50%+ hit rate
    SHARP: { minRate: 0.33, mints: 2 },  // 33%+ hit rate
    EDGE: { minRate: 0.20, mints: 1 },   // 20%+ hit rate
  },
}
```

**Output Files:**
- `smart_money_leaderboard_<ts>.csv` - Ranked by hit rate (primary output)
- `smart_money_full_<ts>.csv` - Complete data with all columns
- `smart_money_fc_only_<ts>.csv` - Only Farcaster users
- `smart_money_simple_<ts>.csv` - address,mints (merge-compatible)
- `anti_signal_<ts>.csv` - High loss rate wallets (70%+ miss rate)
- `tokens_analyzed_<ts>.csv` - All tokens with market caps
- `smart_money_<ts>.json` - Full data + summary + tokens

**Key Algorithm - Hit Rate & Miss Rate Calculation:**
```
For each address:
1. Find all tokens they bought in first 6 hours
2. Check current mcap of each token
3. hitRate = (tokens >= $500K mcap) / (total early buys)
4. missRate = (tokens < $500K mcap) / (total early buys)
5. Smart Money: earlyBuys >= 3 AND hitRate >= 20%
6. Anti-Signal: earlyBuys >= 3 AND missRate >= 70%
```

**Data Flow:**
```
Clanker API (recent tokens by deploy date) → Alchemy (early transfers) →
Aggregate by address → Calculate hit/miss rates → Filter qualified →
Neynar (FC profiles) → Export (smart money + anti-signal + tokens)
```

**Key Insights:**
1. **Time-windowed fetching** - Stop fetching transfers once past 6hr window (efficient)
2. **Block estimation** - Estimate deploy block from timestamp (Base ~2s blocks)
3. **First-buy deduplication** - Only count first buy per address per token
4. **Best pick tracking** - Track highest mcap token bought early per address

**Performance Considerations:**
- 100 tokens × variable transfers = potentially long runtime
- Consider reducing TOP_TOKENS_COUNT for testing (e.g., 10)
- Each token requires paginated Alchemy calls within time window

**Verification Plan:**
1. Run with `TOP_TOKENS_COUNT=10` to verify API calls work
2. Spot check top leaderboard addresses on Basescan
3. Feed `smart_money_simple.csv` to `merge-whitelists.ts`

**Test Run Results (2026-02-03):**
- Successfully fetched 100 tokens (79 at $500K+ mcap)
- Early buyer fetching works - observed 2,844 early buys in first 23 tokens
- Some tokens are extremely popular (one token had 2,661 early buyers alone)
- Runtime is variable based on token popularity

**Issues Found During Testing:**

1. **Clanker API sortBy parameter** - Uses `market-cap` (hyphen) not `marketCap` (camelCase)
   - Fixed: Updated URLSearchParams

2. **Market cap not returned directly** - API returns `priceUsd` and `supply` separately
   - Fixed: Calculate mcap = priceUsd * (supply / 10^18)

3. **Pagination uses cursor only** - No `hasMore` boolean, just presence of `cursor` field
   - Fixed: Check `if (!data.cursor) break`

---

## Issues & Resolutions

| Date       | Issue                                                      | Resolution                                                     | Prevention                       |
| ---------- | ---------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------- |
| 2026-02-01 | merge-whitelists.ts stack overflow on 36k+ entries         | **FIXED:** Replaced `push(...entries)` with for loop (line 71) | Avoid spread operator on large arrays |
| 2026-02-01 | higher-snapshot.ts very slow for $HIGHER (750k+ transfers) | Documented: script works, takes 12-15 min for large tokens     | Add checkpoint/resume (future)   |
| 2026-02-03 | Clanker API returns 400 on sortBy=marketCap                | **FIXED:** Changed to sortBy=market-cap (hyphen format)        | Test API endpoints with curl first |
| 2026-02-03 | Clanker API doesn't return marketCap field directly        | **FIXED:** Calculate from priceUsd * (supply / 10^18)          | Read API response carefully      |
| 2026-02-03 | Clanker pagination uses cursor only, no hasMore boolean    | **FIXED:** Check `if (!data.cursor) break`                     | Document API quirks              |

---

## TODOs

| Priority | Task                                                     | Context                             | Status                                       |
| -------- | -------------------------------------------------------- | ----------------------------------- | -------------------------------------------- |
| High     | Run nft-to-farcaster.ts simulation                       | Need sample data in data/snapshots/ | ✅ Complete                                  |
| High     | Run fid-to-addresses.ts simulation                       | Need sample FIDs in data/fids.txt   | ✅ Complete                                  |
| High     | Run username-lookup.ts simulation                        | Need sample usernames               | ✅ Complete                                  |
| High     | Run higher-snapshot.ts                                   | Test token snapshot                 | ⚠️ Partial (interrupted due to long runtime) |
| Medium   | Run merge-whitelists.ts                                  | Need multiple whitelists to merge   | ✅ Complete (bug fixed, rerun successful)    |
| Medium   | Run scrape-protardio-analytics.ts                        | Test profile analytics              | ✅ Complete (previous run documented)        |
| Low      | Run protardio-enemy-list.ts                              | Test enemy detection                | ✅ Complete (previous run documented)        |
| High     | **FIX:** merge-whitelists.ts spread operator bug         | Replace push(...entries) with loop  | ✅ Fixed 2026-02-01                          |
| Medium   | **FEATURE:** Add checkpoint/resume to higher-snapshot.ts | Large tokens take too long          | Pending                                      |
| High     | Implement smart-money-profiler.ts                        | Hit rate scoring for early buyers   | ✅ Complete 2026-02-03                       |
| Medium   | Test smart-money-profiler with reduced token count       | Verify Clanker + Alchemy integration| Pending                                      |
| Low      | Add deployer success tracking to smart-money-profiler    | Future enhancement                  | Pending                                      |
| Low      | Add cluster detection to smart-money-profiler            | Detect coordinated alpha groups     | Pending                                      |

---

## Architectural Patterns

### Data Flow Pattern

```
Input → Parse → API Calls (batched) → Aggregate → Filter → Export
```

### Output Formats

- `*_full.csv` - All columns, complete data
- `*_simple.csv` - Minimal columns (address, mints)
- `*_fc_only.csv` - Only Farcaster users
- `*.json` - Structured data with metadata

### Rate Limiting Pattern

```typescript
await new Promise((r) => setTimeout(r, 100)); // Between requests
```

### Error Handling Pattern

```typescript
let retries = 3;
while (retries > 0) {
  try {
    /* request */ break;
  } catch {
    retries--;
    await sleep(2000);
  }
}
```

---

## Creative Usage Patterns

### Pattern 1: Chaining Scripts for Complex Lookups

**Use Case:** "Find all verified addresses for NFT holders who have Farcaster"

**Workflow:**

1. Run `nft-to-farcaster.ts` → Get FIDs from holder addresses
2. Extract FIDs from output → Create `data/fids.txt`
3. Run `fid-to-addresses.ts` → Get ALL addresses for those FIDs
4. Result: Complete address set (may find addresses not in original snapshot)

**Command Sequence:**

```bash
npm run addresses-to-fid
# Extract FIDs from output JSON
jq -r '.[] | select(.fid) | .fid' output/grouped_holders_*.json > data/fids.txt
npm run fid-to-addresses
```

---

### Pattern 2: Modifying Threshold Filters

**Use Case:** "I need holders with 10+ NFTs instead of 5+"

**Modification in `nft-to-farcaster.ts` line 184:**

```typescript
// Change: const MIN_THRESHOLD = 5;
const MIN_THRESHOLD = 10; // Or make it a CLI arg
```

**Alternative: Post-processing the JSON:**

```bash
jq '[.[] | select(.totalHoldings >= 10)]' output/grouped_holders_*.json > filtered.json
```

---

### Pattern 3: Custom Token Snapshot

**Use Case:** "Snapshot a different ERC-20 token"

**Modifications to `higher-snapshot.ts`:**

```typescript
// Update config.ts
export const CONFIG = {
  // ... existing config
  CUSTOM_TOKEN: "0x...your-token-address",
  CUSTOM_TOKEN_DECIMALS: 18,
  CUSTOM_MIN_BALANCE: 1000, // Minimum tokens to qualify
};

// Or modify script directly:
const TOKEN_ADDRESS = "0x...";
const MIN_BALANCE = 1000;
```

**Key Changes:**

1. Change `fromBlock` to token's deploy block (reduces API calls)
2. Adjust `minBalance` calculation for token decimals
3. Modify tier thresholds if needed

---

### Pattern 4: Combining Multiple NFT Collections

**Use Case:** "Aggregate holders across 3 different NFT collections"

**Workflow:**

1. Create separate snapshot files for each collection
2. Place all in `data/snapshots/`
3. Run `nft-to-farcaster.ts` → Auto-aggregates all

**Insight:** Script already handles multiple input files and sums holdings per address.

---

### Pattern 5: Excluding Known Addresses

**Use Case:** "Remove treasury/team addresses from snapshot"

**Pre-processing approach:**

```bash
# Create exclusion list
echo "0xtreasury..." > data/exclude.txt
echo "0xteam..." >> data/exclude.txt

# Filter snapshot
grep -vf data/exclude.txt data/snapshots/holders.csv > data/snapshots/holders_filtered.csv
```

**Or modify script to read exclusion list:**

```typescript
const excludeAddresses = new Set(
  fs
    .readFileSync("data/exclude.txt", "utf-8")
    .trim()
    .split("\n")
    .map((a) => a.toLowerCase()),
);

// In processing loop:
if (excludeAddresses.has(address)) continue;
```

---

### Pattern 6: Finding Overlap Between Collections

**Use Case:** "Which addresses hold BOTH collection A and collection B?"

**Workflow:**

1. Run separate lookups for each collection
2. Compare output address sets

```bash
# Extract addresses from each output
cut -d',' -f1 output/collection_a.csv | tail -n+2 | sort > a_addresses.txt
cut -d',' -f1 output/collection_b.csv | tail -n+2 | sort > b_addresses.txt

# Find overlap
comm -12 a_addresses.txt b_addresses.txt > overlap.txt
```

---

### Pattern 7: Reverse Lookup (Address → Full Profile)

**Use Case:** "Get complete Farcaster profile for a single address"

**Quick method using username-lookup pattern:**

```typescript
// One-off fetch
const url = `https://api.neynar.com/v2/farcaster/user/bulk-by-address?addresses=${address}`;
```

**Or create single-address script:**

```bash
echo "0x1234..." > data/snapshots/single.csv
npm run addresses-to-fid
```

---

### Pattern 8: Engagement-Weighted Allowlist

**Use Case:** "Give more mints to holders with higher FC engagement"

**Combine scripts:**

1. Run holder snapshot → Get FIDs
2. For each FID, fetch engagement via Neynar casts endpoint
3. Calculate engagement score
4. Assign tiers by engagement instead of (or combined with) holding duration

---

### Pattern 9: Time-Bounded Snapshots

**Use Case:** "Only count tokens held during a specific period"

**Modification to `higher-snapshot.ts`:**

```typescript
// Filter transfers by timestamp
const START_DATE = new Date("2024-01-01").getTime() / 1000;
const END_DATE = new Date("2024-06-01").getTime() / 1000;

// In processing:
if (tx.timestamp < START_DATE || tx.timestamp > END_DATE) continue;
```

---

### Pattern 10: Early Buyer Detection

**Use Case:** "Find addresses that bought within first 24 hours of token launch"

**Modification:**

```typescript
const LAUNCH_TIMESTAMP = transfers[0].timestamp; // First transfer
const EARLY_WINDOW = 24 * 60 * 60; // 24 hours in seconds

const earlyBuyers = transfers
  .filter((tx) => tx.timestamp <= LAUNCH_TIMESTAMP + EARLY_WINDOW)
  .map((tx) => tx.to);
```

---
