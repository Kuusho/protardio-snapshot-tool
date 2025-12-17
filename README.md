# Protardio Whitelist Tools

Tools for generating Phase 1 whitelist for Protardio - 10,000 wartime Farcaster PFPs.

## Quick Start

```bash
npm install

# 1. Lookup FIDs for existing NFT holders (Lil Gents, HB, Farcats, etc.)
npm run nft-to-fid

# 2. Snapshot $HIGHER holders with tiered whitelist (444d/111d)
npm run higher-snapshot

# 3. Merge all whitelists into final list
npm run merge-lists
```

## Tier Structure

| Tier | Requirement | Mints |
|------|-------------|-------|
| 💎 Diamond | 444+ days $HIGHER | 3 |
| 🥇 Gold | 111+ days $HIGHER | 2 |
| 🎫 Base | < 111 days | 1 |

## Directory Structure

```
protardio-whitelist-tools/
├── config.ts              # API keys & configuration
├── scripts/
│   ├── nft-to-farcaster.ts    # NFT holder → FID lookup
│   ├── higher-snapshot.ts      # $HIGHER holder snapshot
│   └── merge-whitelists.ts     # Combine all lists
├── data/
│   └── snapshots/             # Put your NFT snapshot CSVs here
└── output/                    # Generated whitelists appear here
```

## Adding Snapshot Files

Put any `address,amount` CSV/TXT files in `data/snapshots/`:

```
data/snapshots/
├── lil-gents.csv
├── higher-beings-1.csv
├── higher-beings-2.csv
├── farcats.csv
└── etc.
```

## API Keys (Pre-configured)

- **Neynar**: For Farcaster FID lookups
- **Basescan**: For $HIGHER transfer history

## Output Files

Each script generates:
- `*_full_*.csv` - All data
- `*_simple_*.csv` - Just address + mints
- `*_fc_only_*.csv` - Only addresses with Farcaster
- `*.json` - Structured data

## Workflow

1. **Gather existing community** → `npm run nft-to-fid`
2. **Snapshot $HIGHER diamond hands** → `npm run higher-snapshot`  
3. **Add manual/curated lists** → Drop CSVs in `output/`
4. **Merge everything** → `npm run merge-lists`
5. **Final whitelist** → `merged_whitelist_*.csv`
