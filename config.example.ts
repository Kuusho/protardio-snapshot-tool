// Copy this file to config.ts and fill in your API keys
export const CONFIG = {
  // Neynar API (Farcaster data) - Get yours at https://neynar.com
  NEYNAR_API_KEY: 'your-neynar-api-key',

  // Base RPC URL (Alchemy, Infura, etc.)
  BASE_RPC_URL: process.env.BASE_RPC_URL || 'https://base-mainnet.g.alchemy.com/v2/your-key',

  // Basescan API (Base chain data) - Get yours at https://basescan.org/apis
  BASESCAN_API_KEY: 'your-basescan-api-key',

  // $HIGHER token on Base
  HIGHER_TOKEN: '0x0578d8a44db98b23bf096a382e016e29a5ce0ffe',
  HIGHER_DECIMALS: 18,
  HIGHER_MIN_BALANCE: 444437, // Minimum $HIGHER to qualify

  // Tier configuration (holding duration in days)
  TIERS: {
    DIAMOND: { minDays: 444, mints: 3, label: '💎 Diamond (444+ days)' },
    GOLD: { minDays: 111, mints: 2, label: '🥇 Gold (111+ days)' },
    BASE: { minDays: 0, mints: 1, label: '🎫 Base' },
  },

  // Neynar batch size (max 350 per request)
  NEYNAR_BATCH_SIZE: 350,
};
