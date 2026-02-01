# Alchemy RPC Patterns

Patterns for blockchain data fetching via Alchemy RPC endpoints.

## Why Alchemy?

We evaluated multiple options:
- **Basescan API** — Brutal rate limits, won't scale past a few thousand holders
- **Direct Node** — Expensive, requires infrastructure
- **Alchemy** — Sweet spot: Asset Transfers API is efficient for history, reasonable limits

---

## Asset Transfers API

The primary method for fetching token transfer history efficiently.

### Endpoint

POST to your Alchemy RPC URL with JSON-RPC body.

### Request Format

```typescript
const body = {
  id: 1,
  jsonrpc: '2.0',
  method: 'alchemy_getAssetTransfers',
  params: [{
    fromBlock: '0x213cde',           // Hex block number (use token deploy block!)
    toBlock: 'latest',
    contractAddresses: [TOKEN_ADDRESS],
    category: ['erc20'],             // or ['erc721'] for NFTs
    withMetadata: true,              // IMPORTANT: Include timestamps
    maxCount: '0x3e8',               // 1000 per page (hex)
    order: 'asc',                    // Chronological for balance tracking
    pageKey: pageKey || undefined    // For pagination
  }]
};
```

### Response Format

```typescript
interface AlchemyResponse {
  result: {
    transfers: Array<{
      blockNum: string;              // Hex block number
      from: string;
      to: string;
      value: number;
      rawContract: { value: string }; // Wei value as hex
      metadata: { blockTimestamp: string }; // ISO timestamp
    }>;
    pageKey?: string;                // Present if more pages exist
  };
}
```

### Pagination Pattern (Full Implementation)

```typescript
async function fetchAllTransfers(tokenAddress: string): Promise<Transfer[]> {
  const allTransfers: Transfer[] = [];
  let pageKey: string | undefined;
  let pageCount = 0;

  console.log('Fetching token transfers...');

  while (true) {
    const body = {
      id: 1,
      jsonrpc: '2.0',
      method: 'alchemy_getAssetTransfers',
      params: [{
        fromBlock: '0x0',
        toBlock: 'latest',
        contractAddresses: [tokenAddress],
        category: ['erc20'],
        withMetadata: true,
        maxCount: '0x3e8',  // 1000
        order: 'asc',
        ...(pageKey ? { pageKey } : {})
      }]
    };

    const response = await fetch(RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    const data = await response.json();

    if (data.error) {
      throw new Error(`Alchemy error: ${data.error.message}`);
    }

    for (const tx of data.result.transfers) {
      allTransfers.push({
        blockNumber: BigInt(tx.blockNum),
        timestamp: Math.floor(new Date(tx.metadata.blockTimestamp).getTime() / 1000),
        from: tx.from.toLowerCase(),
        to: (tx.to || '0x0000000000000000000000000000000000000000').toLowerCase(),
        value: BigInt(tx.rawContract.value)
      });
    }

    pageCount++;
    process.stdout.write(`\rFetched ${allTransfers.length.toLocaleString()} transfers (page ${pageCount})...`);

    if (!data.result.pageKey) break;
    pageKey = data.result.pageKey;

    await new Promise(r => setTimeout(r, 100)); // Rate limit
  }

  console.log(`\nTotal: ${allTransfers.length.toLocaleString()} transfers`);
  return allTransfers;
}
```

### Performance Note

Large tokens have MASSIVE transfer histories:
- **$HIGHER:** 750,000+ transfers → 12-15 minute runtime
- **Small tokens:** < 10,000 transfers → < 1 minute

**Always estimate before running!** Check the token on a block explorer first.

---

## Using viem for Event Logs

Alternative method for NFT Transfer events (ERC-721).

### Setup

```typescript
import { createPublicClient, http, parseAbiItem } from 'viem';
import { base } from 'viem/chains';

const client = createPublicClient({
  chain: base,
  transport: http(RPC_URL)
});

const transferEvent = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'
);
```

### Fetching NFT Mints

Mints = transfers FROM the zero address:

```typescript
async function fetchMinters(contractAddress: string): Promise<Map<string, Minter>> {
  const minters = new Map();
  const ZERO = '0x0000000000000000000000000000000000000000';

  try {
    // Try single query first (works for newer/smaller contracts)
    const logs = await client.getLogs({
      address: contractAddress,
      event: transferEvent,
      fromBlock: 'earliest',
      toBlock: 'latest'
    });

    for (const log of logs) {
      const from = log.args.from?.toLowerCase();
      const to = log.args.to?.toLowerCase();
      const tokenId = log.args.tokenId?.toString();

      // Mint = transfer from zero address
      if (from === ZERO && to && tokenId) {
        const existing = minters.get(to) || { address: to, tokenIds: [] };
        existing.tokenIds.push(tokenId);
        minters.set(to, existing);
      }
    }
  } catch (error) {
    // Fall back to paginated query for large datasets
    await fetchWithPagination(contractAddress, minters);
  }

  return minters;
}
```

### Block Range Pagination (for large datasets)

When single query fails due to response size limits:

```typescript
async function fetchWithPagination(contractAddress: string, minters: Map<string, Minter>) {
  const currentBlock = await client.getBlockNumber();
  const startBlock = currentBlock > 1000000n ? currentBlock - 1000000n : 0n;
  const chunkSize = 100000n;

  let fromBlock = startBlock;

  while (fromBlock <= currentBlock) {
    const toBlock = fromBlock + chunkSize > currentBlock
      ? currentBlock
      : fromBlock + chunkSize;

    const logs = await client.getLogs({
      address: contractAddress,
      event: transferEvent,
      fromBlock,
      toBlock
    });

    // Process logs...
    processLogs(logs, minters);

    process.stdout.write(`\rBlocks ${fromBlock} - ${toBlock}...`);
    fromBlock = toBlock + 1n;
  }
}
```

---

## Building Balance History

Track current balances AND first-received timestamps for tiered allowlists:

```typescript
const balances: Record<string, bigint> = {};
const firstReceived: Record<string, number> = {};
const ZERO = '0x0000000000000000000000000000000000000000';

// Process transfers in chronological order
for (const tx of transfers) {
  const { from, to, value, timestamp } = tx;

  // Subtract from sender (skip mints)
  if (from !== ZERO) {
    balances[from] = (balances[from] || 0n) - value;

    // If balance goes to zero, reset holding timer
    if (balances[from] <= 0n) {
      delete firstReceived[from];
      balances[from] = 0n;
    }
  }

  // Add to receiver (skip burns)
  if (to !== ZERO) {
    const prevBalance = balances[to] || 0n;
    balances[to] = prevBalance + value;

    // Track first receipt only when balance was previously zero
    if (prevBalance === 0n && !firstReceived[to]) {
      firstReceived[to] = timestamp;
    }
  }
}

// Calculate holding days for each address
const currentTimestamp = Math.floor(Date.now() / 1000);

for (const [address, balance] of Object.entries(balances)) {
  if (balance > 0n && firstReceived[address]) {
    const holdingDays = Math.floor((currentTimestamp - firstReceived[address]) / 86400);
    console.log(`${address}: ${balance} tokens, held ${holdingDays} days`);
  }
}
```

**Critical insight:** First-received timestamp RESETS if balance ever goes to zero. This prevents "stake, unstake, restake" gaming of duration tiers.

---

## Retry Logic

Always implement retries for RPC calls—networks are unreliable:

```typescript
async function fetchWithRetry(body: any, maxRetries = 3): Promise<any> {
  let delay = 1000;

  for (let i = 0; i < maxRetries; i++) {
    try {
      const response = await fetch(RPC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      const text = await response.text();

      // Check for empty/invalid response
      if (!text || text === 'undefined') {
        throw new Error('Empty response from RPC');
      }

      const data = JSON.parse(text);

      // Check for RPC-level errors
      if (data.error) {
        throw new Error(`RPC error: ${data.error.message}`);
      }

      return data;

    } catch (e) {
      if (i === maxRetries - 1) throw e;

      console.log(`Retry ${i + 1}/${maxRetries}, waiting ${delay}ms...`);
      await new Promise(r => setTimeout(r, delay));
      delay *= 2;  // Exponential backoff
    }
  }
}
```

---

## Checkpoint/Resume Pattern (Recommended for Large Jobs)

For snapshots that take 10+ minutes, implement checkpointing:

```typescript
const CACHE_FILE = 'transfer_cache.json';

function saveCheckpoint(pageKey: string, transfers: Transfer[]) {
  fs.writeFileSync(CACHE_FILE, JSON.stringify({
    pageKey,
    transfers,
    savedAt: new Date().toISOString()
  }));
}

function loadCheckpoint(): { pageKey?: string; transfers: Transfer[] } | null {
  if (fs.existsSync(CACHE_FILE)) {
    const data = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8'));
    console.log(`Resuming from checkpoint (${data.transfers.length} transfers, saved ${data.savedAt})`);
    return data;
  }
  return null;
}

function clearCheckpoint() {
  if (fs.existsSync(CACHE_FILE)) {
    fs.unlinkSync(CACHE_FILE);
  }
}
```
