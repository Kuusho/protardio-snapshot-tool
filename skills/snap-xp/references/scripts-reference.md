# Scripts Reference

Detailed documentation for all scripts in the Snap-XP toolkit.

## Directory Structure

```
snapshot/
├── config.ts                          # API keys, tier config, batch sizes
├── data/
│   ├── snapshots/                     # Input: address CSVs/TXTs
│   ├── fids.txt                       # Input: FID list
│   └── usernames.txt                  # Input: username list
├── output/                            # All exports go here
└── scripts/
    ├── nft-to-farcaster.ts            # Address → FID
    ├── fid-to-addresses.ts            # FID → Addresses
    ├── username-lookup.ts             # Username → FID + Addresses
    ├── higher-snapshot.ts             # Token snapshot with tiers
    ├── merge-whitelists.ts            # Merge allowlists
    ├── scrape-protardio-analytics.ts  # Profile analytics
    └── protardio-enemy-list.ts        # Flipper detection
```

---

## nft-to-farcaster.ts

**Purpose:** Lookup Farcaster accounts for NFT/token holder addresses

**Command:** `npm run addresses-to-fid`

**Input:** CSV/TXT files in `data/snapshots/` with format:
```
address,amount
0x1234...,5
0x5678...,3
```
Also accepts plain address lists (one per line).

**Output:**
- `output/grouped_holders_5_plus_{timestamp}.csv` — Full data
- `output/grouped_fids_5_plus_{timestamp}.csv` — FID list only
- `output/grouped_holders_5_plus_{timestamp}.json` — JSON format

**Key Logic:**
1. Parses ALL .txt/.csv files in data/snapshots/ automatically
2. Batches addresses (350 per Neynar request)
3. **Aggregates holdings by FID** (sums across all verified addresses)
4. Filters for 5+ holdings threshold
5. Sorts by total holdings descending

**Observed Performance:**
- 2,137 addresses → 2,017 FC matches (94%) in ~30 seconds
- Top result: @grunt with 834 NFTs across 3 addresses

**Modification:** Change `MIN_THRESHOLD` constant for different cutoffs.

---

## fid-to-addresses.ts

**Purpose:** Get all Ethereum addresses for given Farcaster FIDs

**Command:** `npm run fid-to-addresses`

**Input:** `data/fids.txt` or `data/fids.csv` with one FID per line

**Output:**
- `output/fid_addresses_full_{timestamp}.csv` — FID with all addresses
- `output/fid_addresses_simple_{timestamp}.csv` — One row per address
- `output/fid_addresses_list_{timestamp}.txt` — Plain address list
- `output/fid_addresses_{timestamp}.json` — Full JSON

**Key Logic:**
- Batches FIDs (100 per Neynar request)
- Returns custody_address + all verified_addresses
- Deduplicates addresses

**Observed Performance:**
- 585 FIDs → 2,145 addresses (~3.7 addresses per user on average)
- Top user: @horsefacts.eth with 12 addresses

**Use Case:** Chain after `nft-to-farcaster.ts` to discover additional wallets:
```bash
jq -r '.[] | select(.fid) | .fid' output/grouped_holders_*.json > data/fids.txt
npm run fid-to-addresses
```

---

## username-lookup.ts

**Purpose:** Resolve Farcaster usernames to FIDs and addresses

**Command:** `npm run username-lookup`

**Input:** `data/usernames.txt` or `data/usernames.csv` (one per line, @ optional)

**Output:**
- `output/username_lookup_primary_{timestamp}.csv` — Primary address per user
- `output/username_lookup_full_{timestamp}.csv` — All data
- `output/username_lookup_addresses_{timestamp}.csv` — One row per address
- `output/username_lookup_fids_{timestamp}.csv` — FID list
- `output/username_lookup_notfound_{timestamp}.txt` — Failed lookups

**Key Logic:**
- **No bulk endpoint exists** — queries one username at a time (slower)
- Returns primary address (from Neynar) or falls back to first verified
- Strips @ prefix automatically

**Observed Performance:**
- 3 usernames → 10 addresses (~3.3 addresses per user)
- Slower than FID/address lookups due to no bulk endpoint

**Output Fields:**
```json
{
  "username": "aldirus",
  "fid": 259597,
  "displayName": "aldiruss.base.eth",
  "followers": 4755,
  "primaryAddress": "0x76b...",
  "custodyAddress": "0x286...",
  "verifiedAddresses": ["0x76b...", "0x6a7..."],
  "allAddresses": ["0x76b...", "0x286...", "0x6a7..."]
}
```

---

## higher-snapshot.ts

**Purpose:** Snapshot $HIGHER token holders with tiered allowlist based on holding duration

**Command:** `npm run higher-snapshot`

**Input:** None (fetches from chain via Alchemy)

**Output:**
- `output/higher_whitelist_full_{timestamp}.csv` — Complete data
- `output/higher_whitelist_simple_{timestamp}.csv` — address,mints only
- `output/higher_whitelist_fc_only_{timestamp}.csv` — Only FC users
- `output/higher_whitelist_{timestamp}.json` — Full JSON

**Key Logic:**
1. Fetches ALL Transfer events via Alchemy Asset Transfers API
2. Builds balance history chronologically
3. Tracks first-received timestamp (resets if balance goes to zero)
4. Filters for minimum balance (444,437 HIGHER)
5. Calculates holding duration in days
6. Assigns tiers:
   - Diamond (444+ days): 3 mints
   - Gold (111+ days): 2 mints
   - Base (<111 days): 1 mint
7. Cross-references with Neynar for Farcaster data

**Configuration in config.ts:**
```typescript
HIGHER_TOKEN: '0x0578d8a44db98b23bf096a382e016e29a5ce0ffe',
HIGHER_MIN_BALANCE: 444437,
TIERS: {
  DIAMOND: { minDays: 444, mints: 3 },
  GOLD: { minDays: 111, mints: 2 },
  BASE: { minDays: 0, mints: 1 }
}
```

**Performance Warning:**
- $HIGHER has 750,000+ transfers → **12-15 minute runtime**
- Always estimate transfer count before running large tokens
- Consider running overnight for popular tokens

---

## merge-whitelists.ts

**Purpose:** Combine multiple allowlist CSVs, highest tier wins

**Command:** `npm run merge-lists`

**Input:** All CSV files in `output/` containing "whitelist" (excluding "merged")

**Output:**
- `output/merged_whitelist_full_{timestamp}.csv`
- `output/merged_whitelist_simple_{timestamp}.csv`
- `output/merged_whitelist_fc_only_{timestamp}.csv`
- `output/merged_whitelist_{timestamp}.json`

**Key Logic:**
- Scans output/ for files matching `*whitelist*.csv`
- For duplicate addresses, **keeps highest mint count**
- Preserves FID data if available from any source
- Tracks source file for each entry

**Observed Performance:**
- 307,244 total entries → 134,840 unique addresses
- Tier distribution: 79,386 Diamond / 52,576 Gold / 2,878 Base

**Bug History:** Fixed stack overflow on large arrays (Feb 2026). Original used `push(...entries)` which overflows on 36k+ entries. Fixed with simple for loop.

---

## scrape-protardio-analytics.ts

**Purpose:** Deep analytics for a Farcaster profile

**Command:** `npx tsx scripts/scrape-protardio-analytics.ts`

**Target:** Hardcoded to `protardio` username (modify `USERNAME` constant on line 17)

**Output (in output/analytics/):**
- `growth_history.csv` — Daily follower counts reconstructed
- `all_casts_analytics.csv` — All casts with engagement scores
- `top_casts.csv` — Top 50 by engagement
- `quality_metrics.json` — Follower quality distribution
- `summary.md` — Markdown report

**Key Logic:**

1. **Follower Growth Reconstruction:**
   - Paginates through all followers
   - Decodes cursor timestamps (base64 JSON)
   - Builds checkpoint timeline
   - Interpolates daily counts

2. **Cast Engagement:**
   - Fetches up to 2000 casts
   - Calculates score: `likes + (recasts × 2) + replies`
   - Sorts by engagement

3. **Follower Quality:**
   - Extracts Neynar score for each follower
   - Buckets: High (≥0.7), Medium (0.3-0.7), Low (<0.3)
   - Calculates average score

**Observed Results (Protardio):**
- Followers: 11,048
- Average Neynar Score: 0.516
- High Quality: 24.3% / Medium: 55.5% / Low: 20.3%
- Top cast: 1,929 engagement (937 likes, 401 recasts, 190 replies)

---

## protardio-enemy-list.ts

**Purpose:** Detect minters who listed NFTs below threshold price

**Command:** `npm run protardio-enemies`

**Input:** None (fetches from chain + marketplace)

**Output:** `output/enemy-list.csv`

**Key Logic:**
1. Fetches all mint events (Transfer from 0x0) via viem
2. Queries OpenSea API for low listings
3. Cross-references minters with low listers
4. Looks up Farcaster FIDs via Neynar
5. Appends to existing enemy list (incremental)

**Configuration:**
```typescript
PROTARDIO_CONTRACT: '0x5d38451841ee7a2e824a88afe47b00402157b08d'
PRICE_THRESHOLD_ETH: 0.001
```

**Output Fields:**
```csv
address,low_sale_count,min_price_eth,fid,username,followers
0x6c4e...,55,0.0007,1040131,rakus,16
```

**Observed Results:**
- 263 enemy addresses identified
- Top offender: 55 low sales at 0.0007 ETH minimum

---

## Running Scripts

All scripts use `tsx` for TypeScript execution:

```bash
cd /home/kuusho/solSociety/snapshot

# Install dependencies
npm install

# Run via npm scripts
npm run addresses-to-fid
npm run fid-to-addresses
npm run username-lookup
npm run higher-snapshot
npm run merge-lists
npm run protardio-enemies

# Or directly with tsx
npx tsx scripts/script-name.ts
```

---

## Modifying for Custom Tokens/NFTs

### Custom Token Snapshot

1. Update `config.ts`:
```typescript
YOUR_TOKEN: '0x...contract-address',
YOUR_TOKEN_DECIMALS: 18,
YOUR_MIN_BALANCE: 1000,
```

2. Copy `higher-snapshot.ts` and modify:
   - Change contract address
   - Adjust minimum balance
   - Modify tier thresholds

3. **Important:** Set `fromBlock` to token's deploy block to reduce API calls

### Custom NFT Collection

Use viem's getLogs pattern from `protardio-enemy-list.ts`:

```typescript
const logs = await client.getLogs({
  address: YOUR_NFT_CONTRACT,
  event: parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'),
  fromBlock: 'earliest',
  toBlock: 'latest'
});
```
