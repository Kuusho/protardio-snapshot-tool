# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Snapshot tools for scraping blockchain addresses and looking up associated Farcaster FIDs. Used to build allowlists by cross-referencing on-chain holders (NFTs, tokens) with Farcaster identities via the Neynar API.

## Commands

```bash
npm install                    # Install dependencies

# Lookup scripts
npm run addresses-to-fid       # Addresses → FIDs (reads from data/snapshots/)
npm run fid-to-addresses       # FIDs → Addresses (reads from data/fids.txt)
npm run username-lookup        # Usernames → FIDs + Addresses (reads from data/usernames.txt)

# Token snapshot
npm run higher-snapshot        # Snapshot $HIGHER holders with duration-based tiers

# Smart Money Analysis
npm run smart-money            # Clanker early buyer profiler with hit rate scoring

# Utilities
npm run merge-lists            # Combine all CSVs from output/
```

All scripts are run via `tsx` (TypeScript execution without compilation).

## Architecture

**Lookup Scripts**
- `scripts/nft-to-farcaster.ts` - Reads address CSVs from `data/snapshots/`, returns FIDs via Neynar
- `scripts/fid-to-addresses.ts` - Reads FIDs from `data/fids.txt`, returns custody + verified addresses
- `scripts/username-lookup.ts` - Reads usernames from `data/usernames.txt`, returns FIDs + addresses

**Token Snapshot**
- `scripts/higher-snapshot.ts` - Fetches $HIGHER transfers from Basescan, calculates holding duration, assigns tiers

**Smart Money Analysis**
- `scripts/smart-money-profiler.ts` - Analyzes Clanker tokens, finds early buyers (first 6 hours), calculates hit rates (% reaching $500K+ mcap), assigns tiers by consistency

**Utilities**
- `scripts/merge-whitelists.ts` - Merges all CSV files from `output/`, highest tier wins for duplicates

**Configuration**
- `config.ts` - API keys (Neynar, Basescan, Clanker), token addresses, tier thresholds, batch sizes, smart money settings

**Data Flow**
1. Input: CSV files in `data/snapshots/` with `address,amount` format
2. Processing: Scripts call Neynar API for Farcaster lookups, Basescan API for token history
3. Output: Multiple CSV formats in `output/` (full, simple, fc_only) plus JSON

**Tier System (Token Holding)**
- Diamond (444+ days): 3 mints
- Gold (111+ days): 2 mints
- Base (<111 days): 1 mint

**Tier System (Smart Money Hit Rate)**
- Alpha (50%+ hit rate): 3 mints
- Sharp (33%+ hit rate): 2 mints
- Edge (20%+ hit rate): 1 mint

## Key Dependencies

- `viem` - Ethereum utilities (formatUnits for token amounts)
- `tsx` - TypeScript execution
