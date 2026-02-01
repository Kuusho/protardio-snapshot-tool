
import { CONFIG } from '../config.js';
import * as fs from 'fs';
import * as path from 'path';

async function main() {
    const username = 'protardio';
    console.log(`Using API Key: ${CONFIG.NEYNAR_API_KEY.slice(0, 8)}...`);

    // 1. Get FID
    const userUrl = `https://api.neynar.com/v2/farcaster/user/by_username?username=${username}`;
    const userResp = await fetch(userUrl, {
        headers: { 'x-api-key': CONFIG.NEYNAR_API_KEY, 'accept': 'application/json' }
    });

    if (!userResp.ok) {
        console.error('Failed to get user', await userResp.text());
        return;
    }

    const userData = await userResp.json();
    const fid = userData.user.fid;
    console.log(`FID for ${username} is ${fid}`);

    // 2. Fetch Followers (V2)
    const followersUrl = `https://api.neynar.com/v2/farcaster/followers?fid=${fid}&limit=5`;
    console.log(`Fetching followers from ${followersUrl}...`);

    const followersResp = await fetch(followersUrl, {
        headers: { 'x-api-key': CONFIG.NEYNAR_API_KEY, 'accept': 'application/json' }
    });

    if (!followersResp.ok) {
        console.error('Failed to get followers', await followersResp.text());
        return;
    }

    const followersData = await followersResp.json();

    const outputPath = path.join(process.cwd(), 'test_follower_dump.json');
    fs.writeFileSync(outputPath, JSON.stringify(followersData, null, 2));
    console.log(`Dumped response to ${outputPath}`);
}

main().catch(console.error);
