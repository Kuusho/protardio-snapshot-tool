# Creative Usage Patterns

10 advanced patterns for combining and modifying Snap-XP scripts.

---

## Pattern 1: Chaining Scripts for Complete Coverage

**Use Case:** "Find ALL verified addresses for NFT holders who have Farcaster"

**Problem:** Your NFT snapshot only has the minting addresses, but users may hold via multiple wallets.

**Workflow:**
1. Run `nft-to-farcaster.ts` → Get FIDs from holder addresses
2. Extract FIDs from output → Create `data/fids.txt`
3. Run `fid-to-addresses.ts` → Get ALL addresses for those FIDs
4. Result: Complete address set (may discover wallets not in original snapshot)

**Command Sequence:**
```bash
# Step 1: Get FIDs from holder addresses
npm run addresses-to-fid

# Step 2: Extract FIDs from output
jq -r '.[] | select(.fid) | .fid' output/grouped_holders_*.json | sort -u > data/fids.txt

# Step 3: Get all addresses for those FIDs
npm run fid-to-addresses

# Step 4: Compare address sets
wc -l output/fid_addresses_list_*.txt  # May be larger than original!
```

**Insight:** This pattern often reveals 20-40% more addresses than the original snapshot because many users mint to one wallet but verify others on Farcaster.

---

## Pattern 2: Modifying Threshold Filters

**Use Case:** "I need holders with 10+ NFTs instead of 5+"

**Option A: Modify the script**
```typescript
// In nft-to-farcaster.ts, line 184
// Change:
const MIN_THRESHOLD = 5;
// To:
const MIN_THRESHOLD = 10;
```

**Option B: Post-process the JSON**
```bash
# Filter existing output without re-running
jq '[.[] | select(.totalHoldings >= 10)]' output/grouped_holders_*.json > filtered_10plus.json

# Or for CSV
awk -F',' 'NR==1 || $2 >= 10' output/grouped_holders_*.csv > filtered_10plus.csv
```

**Option C: Multiple thresholds in one run**
```typescript
const THRESHOLDS = [5, 10, 15, 25];
for (const threshold of THRESHOLDS) {
  const filtered = allHolders.filter(h => h.totalHoldings >= threshold);
  fs.writeFileSync(`output/holders_${threshold}_plus.csv`, toCsv(filtered));
}
```

---

## Pattern 3: Custom Token Snapshot

**Use Case:** "Snapshot a different ERC-20 token"

**Step 1: Find token details**
- Contract address (from block explorer)
- Decimals (usually 18, but check)
- Deploy block (to minimize API calls)

**Step 2: Update config.ts**
```typescript
export const CONFIG = {
  // ... existing config
  CUSTOM_TOKEN: '0x...your-token-address',
  CUSTOM_TOKEN_DECIMALS: 18,
  CUSTOM_MIN_BALANCE: 1000,  // Adjust for your use case
  CUSTOM_DEPLOY_BLOCK: '0x123456',  // Hex block number
};
```

**Step 3: Copy and modify higher-snapshot.ts**
```typescript
// Key changes:
const TOKEN_ADDRESS = CONFIG.CUSTOM_TOKEN;
const MIN_BALANCE = BigInt(CONFIG.CUSTOM_MIN_BALANCE) * BigInt(10 ** CONFIG.CUSTOM_TOKEN_DECIMALS);
const FROM_BLOCK = CONFIG.CUSTOM_DEPLOY_BLOCK;  // Much faster than '0x0'!

// Adjust tiers if needed
const TIERS = {
  WHALE: { minDays: 365, mints: 5 },
  DIAMOND: { minDays: 180, mints: 3 },
  GOLD: { minDays: 30, mints: 2 },
  BASE: { minDays: 0, mints: 1 },
};
```

---

## Pattern 4: Combining Multiple NFT Collections

**Use Case:** "Aggregate holders across 3 different NFT collections"

**Method:** The nft-to-farcaster script already handles this automatically!

**Workflow:**
1. Create separate snapshot files for each collection:
```
data/snapshots/
├── collection_a.csv
├── collection_b.csv
└── collection_c.csv
```

2. Run the script once:
```bash
npm run addresses-to-fid
```

3. Script auto-aggregates holdings per address across ALL files

**Weighted Collections:** If some collections should count more:
```bash
# In collection_a.csv, multiply amounts
address,amount
0x1234...,10  # Actually holds 2, but 5x weight
```

---

## Pattern 5: Excluding Known Addresses

**Use Case:** "Remove treasury/team addresses from snapshot"

**Option A: Pre-processing**
```bash
# Create exclusion list
cat > data/exclude.txt << 'EOF'
0x1234567890abcdef...treasury
0xabcdef1234567890...team1
0xfedcba0987654321...team2
EOF

# Filter snapshot before processing
grep -vif data/exclude.txt data/snapshots/holders.csv > data/snapshots/holders_filtered.csv
```

**Option B: Modify script to read exclusion list**
```typescript
// At top of script
const excludeAddresses = new Set(
  fs.readFileSync('data/exclude.txt', 'utf-8')
    .trim()
    .split('\n')
    .map(line => line.split(/[,\s]/)[0].toLowerCase())  // Handle comments
    .filter(Boolean)
);

// In processing loop
if (excludeAddresses.has(address.toLowerCase())) {
  console.log(`Excluding: ${address}`);
  continue;
}
```

---

## Pattern 6: Finding Overlap Between Collections

**Use Case:** "Which addresses hold BOTH collection A and collection B?"

**Method 1: Command line**
```bash
# Extract addresses from each collection's output
cut -d',' -f1 output/collection_a.csv | tail -n+2 | sort -u > a_addresses.txt
cut -d',' -f1 output/collection_b.csv | tail -n+2 | sort -u > b_addresses.txt

# Find overlap
comm -12 a_addresses.txt b_addresses.txt > overlap.txt

# Find A only (not in B)
comm -23 a_addresses.txt b_addresses.txt > a_only.txt

# Find B only (not in A)
comm -13 a_addresses.txt b_addresses.txt > b_only.txt
```

**Method 2: jq for JSON outputs**
```bash
# Get addresses from each
jq -r '.[].addresses[]' output/collection_a.json | sort -u > a.txt
jq -r '.[].addresses[]' output/collection_b.json | sort -u > b.txt

# Count overlap
comm -12 a.txt b.txt | wc -l
```

---

## Pattern 7: Reverse Lookup (Single Address → Full Profile)

**Use Case:** "Get complete Farcaster profile for a single address"

**Quick method:**
```bash
# Create single-address snapshot
echo "0x1234567890abcdef1234567890abcdef12345678,1" > data/snapshots/single.csv
npm run addresses-to-fid
```

**Direct API call:**
```typescript
const address = '0x1234...';
const url = `https://api.neynar.com/v2/farcaster/user/bulk-by-address?addresses=${address}`;
const response = await fetch(url, {
  headers: { 'accept': 'application/json', 'x-api-key': NEYNAR_API_KEY }
});
const data = await response.json();
console.log(data[address.toLowerCase()][0]);
```

---

## Pattern 8: Engagement-Weighted Allowlist

**Use Case:** "Give more mints to holders with higher Farcaster engagement"

**Workflow:**
1. Run holder snapshot → Get FIDs
2. For each FID, fetch engagement metrics
3. Calculate engagement tier
4. Combine holding tier + engagement tier

**Implementation sketch:**
```typescript
// After getting holder FIDs
for (const holder of holders) {
  if (!holder.fid) continue;

  // Fetch recent casts
  const casts = await fetchUserCasts(holder.fid, 50);

  // Calculate engagement
  const totalEngagement = casts.reduce((sum, cast) => {
    return sum + cast.likes + (cast.recasts * 2) + cast.replies;
  }, 0);

  const avgEngagement = totalEngagement / casts.length;

  // Engagement tier
  let engagementBonus = 0;
  if (avgEngagement >= 100) engagementBonus = 2;      // Influencer
  else if (avgEngagement >= 20) engagementBonus = 1;  // Active
  // else: Regular

  holder.finalMints = holder.holdingMints + engagementBonus;
}
```

---

## Pattern 9: Time-Bounded Snapshots

**Use Case:** "Only count tokens held during a specific period"

**Implementation:**
```typescript
// In higher-snapshot.ts, add date filters
const START_DATE = new Date('2024-01-01').getTime() / 1000;
const END_DATE = new Date('2024-06-01').getTime() / 1000;

// In transfer processing loop
if (tx.timestamp < START_DATE || tx.timestamp > END_DATE) {
  continue;  // Skip transfers outside window
}

// Alternative: Only count CURRENT holders who were holding during window
const wasHoldingDuringWindow = (
  firstReceived[address] <= END_DATE &&
  (lastSold[address] === undefined || lastSold[address] > START_DATE)
);
```

**Use Case Examples:**
- "Holders during bear market" (specific date range)
- "Pre-announcement holders" (before a specific block)
- "OG holders" (first 30 days of token launch)

---

## Pattern 10: Early Buyer Detection

**Use Case:** "Find addresses that bought within first 24 hours of token launch"

**Implementation:**
```typescript
// Get all transfers in chronological order
const transfers = await fetchAllTransfers(tokenAddress);

// Find launch time (first transfer)
const LAUNCH_TIMESTAMP = transfers[0].timestamp;

// Define windows
const WINDOWS = {
  '10min': 10 * 60,
  '1hour': 60 * 60,
  '24hours': 24 * 60 * 60,
  '7days': 7 * 24 * 60 * 60,
};

const earlyBuyers: Record<string, Set<string>> = {
  '10min': new Set(),
  '1hour': new Set(),
  '24hours': new Set(),
  '7days': new Set(),
};

for (const tx of transfers) {
  const timeSinceLaunch = tx.timestamp - LAUNCH_TIMESTAMP;

  for (const [window, seconds] of Object.entries(WINDOWS)) {
    if (timeSinceLaunch <= seconds) {
      earlyBuyers[window].add(tx.to);
    }
  }
}

// Output
console.log('Early buyers by window:');
for (const [window, buyers] of Object.entries(earlyBuyers)) {
  console.log(`  ${window}: ${buyers.size} addresses`);
}
```

**Bonus: Track which addresses are consistently early**
```typescript
// Find addresses that are early across multiple tokens
const multiTokenEarlyBuyers = new Map<string, number>();

for (const token of tokens) {
  const earlyBuyers = await findEarlyBuyers(token, '1hour');
  for (const address of earlyBuyers) {
    multiTokenEarlyBuyers.set(address, (multiTokenEarlyBuyers.get(address) || 0) + 1);
  }
}

// Addresses that were early on 3+ tokens = "alpha hunters"
const alphaHunters = [...multiTokenEarlyBuyers.entries()]
  .filter(([_, count]) => count >= 3)
  .map(([address]) => address);
```

---

## Combining Patterns

These patterns can be combined for complex workflows:

**Example: "Find engaged early buyers who still hold"**

```bash
# 1. Snapshot current holders
npm run addresses-to-fid

# 2. Get FIDs of 10+ holders
jq -r '.[] | select(.totalHoldings >= 10) | .fid' output/grouped_holders_*.json > data/fids.txt

# 3. Get all their addresses
npm run fid-to-addresses

# 4. Cross-reference with early buyer list (from Pattern 10)
comm -12 <(sort early_buyers_24h.txt) <(sort output/fid_addresses_list_*.txt) > diamond_hands_early_buyers.txt

# 5. Lookup their profiles for engagement analysis
# (modify scrape-protardio-analytics.ts to accept a list)
```

The toolkit is designed to be composable. Each script produces clean output that can feed into the next.
