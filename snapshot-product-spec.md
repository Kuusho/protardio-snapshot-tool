# SolSociety Analytics Web App - Product Plan

## Overview

Transform existing snapshot CLI tools into a full-featured **SvelteKit + Supabase** web application for blockchain/Farcaster analytics. Multi-persona product for degen traders, NFT/token projects, and VCs/researchers.

---

## Product Modules

### Core Modules
| Module | Description | Source Pattern |
|--------|-------------|----------------|
| **Identity Resolver** | Address↔FID↔Username bidirectional lookup | `nft-to-farcaster.ts`, `fid-to-addresses.ts` |
| **Token Snapshot Builder** | Duration/quantity filters, tier assignment | `higher-snapshot.ts` |
| **Holder Analytics** | FC detection, Neynar scores, follower insights | `nft-to-farcaster.ts` aggregation |
| **Profile Deep Dive** | Engagement history, growth reconstruction, quality | `scrape-protardio-analytics.ts` |

### Alpha Modules (Clanker-focused)
| Module | Description | New Development |
|--------|-------------|-----------------|
| **Early Buyer Tracker** | First 10min/1h/24h buyers on new tokens | Monitor Clanker launches |
| **Deployer Intelligence** | Track deployers, success rates, patterns | Aggregate launch history |
| **Copy-Trade Watchlist** | Monitor wallets, alert on buys | User-defined watchlists |
| **Alpha Leaderboard** | Rank addresses by early alpha success rate | Win rate, avg PNL |

### Project Modules
| Module | Description | Source Pattern |
|--------|-------------|----------------|
| **Allowlist Builder** | Multi-source merge with tier logic | `merge-whitelists.ts` |
| **Enemy List** | Track low-price sellers, flippers | `protardio-enemy-list.ts` |

---

## Key Formulas (from existing codebase)

**Engagement Score** (from `scrape-protardio-analytics.ts:151`):
```
engagement = (likes × 1) + (recasts × 2) + (replies × 1)
```

**Tier Assignment** (from `higher-snapshot.ts`):
```
Diamond: 444+ days → 3 mints
Gold: 111+ days → 2 mints
Base: <111 days → 1 mint
```

**Follower Quality Buckets** (from `scrape-protardio-analytics.ts:263-267`):
```
High: Neynar score >= 0.7
Medium: 0.3 <= score < 0.7
Low: score < 0.3
```

---

## Tech Stack

- **Frontend**: SvelteKit (SSR + client)
- **Database**: Supabase (PostgreSQL + realtime)
- **Auth**: Supabase Auth (optional for watchlists/projects)
- **Styling**: Tailwind CSS + shadcn-svelte
- **Charts**: Chart.js or Recharts-svelte
- **Background Jobs**: Supabase Edge Functions or cron-triggered API routes

---

## Database Schema (Key Tables)

### Identity & Lookup
```sql
identities (address, fid, username, display_name, neynar_score, follower_count)
verified_addresses (fid, address, is_primary)
```

### Token/NFT Snapshots
```sql
tokens (chain, address, name, symbol, decimals)
token_snapshots (token_id, snapshot_at, status)
token_holdings (snapshot_id, address, balance, holding_days, tier, fid)

nft_collections (chain, address, name)
nft_holdings (snapshot_id, address, token_count, is_whale, fid)
```

### Clanker/Alpha Tracking
```sql
token_launches (chain, token_address, deployer_address, launch_timestamp, peak_mcap)
early_buyers (launch_id, address, buy_timestamp, time_bucket, pnl_multiple, fid)
deployer_stats (address, total_launches, successful_launches, reputation_score)
alpha_leaderboard (address, win_rate, avg_pnl_multiple, total_early_buys, rank)
watchlist_addresses (watchlist_id, address, label, alert_on_buy)
```

### Project Management
```sql
allowlist_projects (user_id, name, tier_config)
allowlist_entries (project_id, address, tier, mints, fid, source)
enemy_entries (project_id, address, reason, evidence)
```

---

## File Structure

```
/solsociety-web/
├── src/
│   ├── lib/
│   │   ├── supabase.ts
│   │   ├── api/
│   │   │   ├── neynar.ts       # Port from existing scripts
│   │   │   ├── alchemy.ts
│   │   │   └── reservoir.ts
│   │   ├── jobs/
│   │   │   └── workers/
│   │   │       ├── token-snapshot.ts
│   │   │       ├── nft-snapshot.ts
│   │   │       ├── early-buyer-scan.ts
│   │   │       └── allowlist-merge.ts
│   │   ├── utils/
│   │   │   ├── tiers.ts        # Port getTier() logic
│   │   │   └── engagement.ts   # Port engagement formula
│   │   └── components/
│   │       ├── identity/
│   │       ├── tokens/
│   │       ├── profiles/
│   │       ├── alpha/
│   │       └── projects/
│   └── routes/
│       ├── api/                # Server endpoints
│       ├── identity/           # Lookup UI
│       ├── tokens/             # Snapshot UI
│       ├── profiles/           # Deep dive UI
│       ├── alpha/              # Clanker modules
│       └── projects/           # Allowlist builder
└── supabase/
    └── migrations/             # SQL schema
```

---

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/identity` | GET | Lookup by address/fid/username |
| `/api/identity/bulk` | POST | Batch lookup (up to 350) |
| `/api/tokens/[address]/snapshot` | POST | Trigger token snapshot |
| `/api/tokens/[address]/holders` | GET | Paginated holder list |
| `/api/alpha/launches` | GET | Recent Clanker launches |
| `/api/alpha/early-buyers` | GET | Early buyers for a launch |
| `/api/alpha/leaderboard` | GET | Alpha hunter rankings |
| `/api/profiles/[id]/engagement` | GET | Cast engagement metrics |
| `/api/profiles/[id]/growth` | GET | Follower growth data |
| `/api/projects/[id]/allowlist` | GET | Final merged allowlist |
| `/api/projects/[id]/export` | GET | CSV/JSON download |

---

## Critical Files to Port

| Existing File | Port To | Key Logic |
|---------------|---------|-----------|
| `config.ts` | `src/lib/config.ts` | API keys → env vars, tier config |
| `nft-to-farcaster.ts:73-128` | `src/lib/api/neynar.ts` | Bulk address→FID lookup (350 batch) |
| `higher-snapshot.ts:75-156` | `src/lib/jobs/workers/token-snapshot.ts` | Alchemy Asset Transfers |
| `higher-snapshot.ts:203-207` | `src/lib/utils/tiers.ts` | Tier calculation |
| `scrape-protardio-analytics.ts:60-118` | `src/lib/api/neynar.ts` | Growth reconstruction |
| `scrape-protardio-analytics.ts:120-179` | `src/lib/api/neynar.ts` | Cast engagement fetch |
| `scrape-protardio-analytics.ts:209-270` | `src/lib/api/neynar.ts` | Follower quality analysis |
| `merge-whitelists.ts` | `src/lib/jobs/workers/allowlist-merge.ts` | Highest-tier-wins logic |
| `protardio-enemy-list.ts` | `src/lib/jobs/workers/enemy-detection.ts` | Low-price seller detection |

---

## Implementation Phases

### Phase 1: Foundation
1. Initialize SvelteKit + Supabase project
2. Create database migrations (identity, tokens, nfts)
3. Port `neynar.ts` API wrapper with batch lookup
4. Build Identity Resolver UI (search bar + result card)

### Phase 2: Snapshots
1. Port token snapshot worker (Alchemy Asset Transfers)
2. Port NFT snapshot worker (viem Transfer events)
3. Build Token Snapshot UI (config form, holder table, tier chart)
4. Implement background job queue with Supabase

### Phase 3: Profiles
1. Port engagement metrics from analytics script
2. Port follower growth reconstruction
3. Port quality score analysis
4. Build Profile Deep Dive UI (charts, top casts)

### Phase 4: Alpha Modules
1. Design Clanker launch detection (subscribe to new tokens)
2. Build Early Buyer Tracker (time bucket analysis)
3. Build Deployer Intelligence (aggregate success rates)
4. Build Alpha Leaderboard (rank by win rate)
5. Implement Watchlist + alert system

### Phase 5: Project Tools
1. Port allowlist merge logic
2. Port enemy detection from Reservoir API
3. Build Allowlist Builder UI (source selector, merge preview)
4. Implement CSV/JSON export

---

## Verification Plan

1. **Identity Resolver**: Input known address → verify FID/username match
2. **Token Snapshot**: Run on $HIGHER → compare output to existing CLI script
3. **Profile Analytics**: Compare engagement scores with existing script output
4. **Allowlist Merge**: Test tier precedence with overlapping sources
5. **Export**: Verify CSV format matches existing output structure

---

## Feature Extensions (Future)

- **Clanker Token Alerts**: Real-time notifications for new launches
- **Smart Money Signals**: ML-based copy-trade recommendations
- **Portfolio Tracker**: Aggregate holdings across tokens/NFTs
- **Social Graph**: Visualize follower relationships
- **API Access**: Public API for third-party integrations
- **Mobile App**: React Native companion
