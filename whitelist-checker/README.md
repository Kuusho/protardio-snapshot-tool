# Protardio Phase 1 - Whitelist Checker

A simple web-based tool for users to check if their wallet address is on the Protardio Phase 1 Tier 2 whitelist.

## Features

- **Address Validation** - Validates Ethereum address format before checking
- **Instant Lookup** - Client-side checking against 1,400+ whitelisted addresses
- **User Info Display** - Shows Farcaster username and FID for whitelisted addresses
- **Primary Address Warning** - Reminds users to use their primary Farcaster address if not found

## Usage

### Local Development

```bash
cd whitelist-checker
python3 -m http.server 8000
```

Then open http://localhost:8000

### Deployment

This is a static site - deploy to any static hosting:

- **Vercel**: `vercel deploy`
- **Netlify**: Drag & drop the folder
- **GitHub Pages**: Push to a gh-pages branch

## Files

```
whitelist-checker/
├── index.html      # Main checker page
├── tier2_data.json # Whitelist data (address, fid, username)
└── README.md       # This file
```

## Data Format

The `tier2_data.json` file contains an array of whitelisted entries:

```json
[
  {
    "address": "0x...",
    "fid": 12345,
    "username": "example"
  }
]
```

All addresses are stored in lowercase for case-insensitive matching.

## Updating the Whitelist

To regenerate `tier2_data.json` from the validated CSV:

```bash
tail -n +2 output/Tier2/tier2_primary.csv | \
  awk -F',' '{print "{\"address\":\"" tolower($1) "\",\"fid\":" $2 ",\"username\":\"" $3 "\"}"}' | \
  paste -sd',' | sed 's/^/[/' | sed 's/$/]/' > whitelist-checker/tier2_data.json
```

## Important Notes

- **Primary Addresses Only**: This whitelist uses users' PRIMARY Farcaster addresses, not custody addresses or secondary verified addresses
- **Case Insensitive**: Address matching is case-insensitive
- **No Server Required**: All checking happens client-side in the browser

## Related Tools

This checker is part of the Protardio Snapshot Tools:

- `npm run validate-addresses` - Validate addresses against Farcaster primary addresses
- `npm run username-lookup` - Look up primary addresses from usernames
- `npm run addresses-to-fid` - Look up FIDs from addresses

## License

MIT
