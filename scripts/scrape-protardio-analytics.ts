
/**
 * Protardio Analytics Scraper
 * 
 * 1. Reconstructs follower growth using cursor timestamps (Retention Growth)
 * 2. Scrapes user casts and calculates engagement metrics
 * 3. Analyzes follower quality based on Neynar Scores
 * 4. Generates CSV reports, JSON metrics, and a Summary Markdown
 * 
 * Usage: npx tsx scripts/scrape-protardio-analytics.ts
 */

import { CONFIG } from '../config.js';
import * as fs from 'fs';
import * as path from 'path';

const USERNAME = 'protardio';
const OUTPUT_DIR = path.join(process.cwd(), 'output', 'analytics');

interface FollowerCheckpoint {
  timestamp: string; // ISO string
  followerCount: number;
}

interface CastMetric {
  hash: string;
  text: string;
  timestamp: string;
  likes: number;
  recasts: number;
  replies: number;
  engagementScore: number;
  link: string;
}

// Ensure output dir exists
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

async function fetchUser(username: string) {
  const url = `https://api.neynar.com/v2/farcaster/user/by_username?username=${username}`;
  const resp = await fetch(url, {
    headers: { 'x-api-key': CONFIG.NEYNAR_API_KEY, 'accept': 'application/json' }
  });
  if (!resp.ok) throw new Error(`Failed to fetch user: ${resp.statusText}`);
  const data = await resp.json();
  return data.user;
}

function decodeCursor(cursor: string): { timestamp?: string } {
  try {
    const jsonStr = Buffer.from(cursor, 'base64').toString('utf-8');
    return JSON.parse(jsonStr);
  } catch (e) {
    return {};
  }
}

async function reconstructGrowth(fid: number, currentFollowerCount: number): Promise<FollowerCheckpoint[]> {
  console.log(`\n📉 Reconstructing follower growth for FID ${fid} (Start: ${currentFollowerCount})...`);
  
  const checkpoints: FollowerCheckpoint[] = [];
  checkpoints.push({
    timestamp: new Date().toISOString(),
    followerCount: currentFollowerCount
  });

  let cursor: string | undefined;
  let runningCount = currentFollowerCount;
  let batchSize = 100;
  let page = 0;

  do {
    const url = `https://api.neynar.com/v2/farcaster/followers?fid=${fid}&limit=${batchSize}${cursor ? `&cursor=${cursor}` : ''}`;
    
    await new Promise(r => setTimeout(r, 200));

    try {
      const resp = await fetch(url, {
        headers: { 'x-api-key': CONFIG.NEYNAR_API_KEY, 'accept': 'application/json' }
      });

      if (!resp.ok) {
        console.error(`Error fetching followers page ${page}: ${await resp.text()}`);
        break;
      }

      const data = await resp.json();
      const users = data.users || [];
      
      runningCount -= users.length;
      
      cursor = data.next?.cursor;
      
      if (cursor) {
        const decoded = decodeCursor(cursor);
        if (decoded.timestamp) {
           checkpoints.push({
             timestamp: decoded.timestamp,
             followerCount: runningCount
           });
        }
      }

      page++;
      
      if (!cursor) break;
      
    } catch (e) {
      console.error('Exception during growth reconstruction:', e);
      break;
    }
  } while (true);

  console.log('\n✅ Growth reconstruction complete.');
  return checkpoints.reverse();
}

async function fetchCasts(fid: number): Promise<CastMetric[]> {
  console.log(`\n📢 Fetching casts for FID ${fid}...`);
  
  const casts: CastMetric[] = [];
  let cursor: string | undefined;
  let page = 0;
  const limit = 150; 

  do {
    const url = `https://api.neynar.com/v2/farcaster/feed/user/casts?fid=${fid}&limit=${limit}${cursor ? `&cursor=${cursor}` : ''}&include_replies=false`;
    
    await new Promise(r => setTimeout(r, 200));

    try {
      const resp = await fetch(url, {
        headers: { 'x-api-key': CONFIG.NEYNAR_API_KEY, 'accept': 'application/json' }
      });
      
      if (!resp.ok) {
        console.error(`Error fetching casts: ${await resp.text()}`);
        break;
      }

      const data = await resp.json();
      const items = data.casts || [];

      for (const item of items) {
        const likes = item.reactions.likes_count;
        const recasts = item.reactions.recasts_count;
        const replies = item.replies.count;
        
        const engagementScore = (likes * 1) + (recasts * 2) + (replies * 1);
        
        casts.push({
          hash: item.hash,
          text: item.text,
          timestamp: item.timestamp,
          likes,
          recasts,
          replies,
          engagementScore,
          link: `https://warpcast.com/${item.author.username}/${item.hash.substring(0, 10)}`
        });
      }

      cursor = data.next?.cursor;
      page++;
      
      if (!cursor) break;
      if (casts.length >= 2000) break; 

    } catch (e) {
      console.error(e);
      break;
    }
  } while (true);

  console.log(`\n✅ Fetched ${casts.length} casts.`);
  return casts;
}

function processGrowthData(checkpoints: FollowerCheckpoint[]) {
  const dailyData: Map<string, number> = new Map();
  checkpoints.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  if (checkpoints.length === 0) return [];

  const startDate = new Date(checkpoints[0].timestamp);
  const endDate = new Date();

  const points = checkpoints.map(c => ({ t: new Date(c.timestamp), count: c.followerCount }));

  let currentPointIdx = 0;
  let lastKnownCount = points[0].count;

  for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
    const dayStr = d.toISOString().split('T')[0];
    
    while (currentPointIdx < points.length - 1 && points[currentPointIdx + 1].t <= d) {
      currentPointIdx++;
      lastKnownCount = points[currentPointIdx].count;
    }
    
    dailyData.set(dayStr, lastKnownCount);
  }
  
  return Array.from(dailyData.entries()).map(([date, count]) => ({ date, count }));
}

async function fetchFollowerQuality(fid: number): Promise<{ distribution: any, avg: number, scores: number[] }> {
  console.log(`\n💎 Analyzing Follower Quality (Neynar Scores) for FID ${fid}...`);
  
  const scores: number[] = [];
  let cursor: string | undefined;
  let page = 0;
  const batchSize = 100;

  do {
    const url = `https://api.neynar.com/v2/farcaster/followers?fid=${fid}&limit=${batchSize}${cursor ? `&cursor=${cursor}` : ''}`;
    
    await new Promise(r => setTimeout(r, 200)); 

    try {
      const resp = await fetch(url, {
        headers: { 'x-api-key': CONFIG.NEYNAR_API_KEY, 'accept': 'application/json' }
      });

      if (!resp.ok) {
        console.error(`Error fetching followers page ${page}: ${await resp.text()}`);
        break;
      }

      const data = await resp.json();
      const users = data.users || [];
      
      for (const u of users) {
          const profile = u.user || u; 
          const score = profile.score || profile.experimental?.neynar_user_score || 0;
          scores.push(score);
      }

      cursor = data.next?.cursor;
      page++;
      process.stdout.write(`\r   Page ${page}: Analyzed ${scores.length} scores...   `);
      
      if (!cursor) break;
      
    } catch (e) {
      console.error('Exception during quality analysis:', e);
      break;
    }
  } while (true);

  console.log(`\n✅ Fetched ${scores.length} scores.`);
  
  if (scores.length === 0) return { distribution: {}, avg: 0, scores: [] };

  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  
  // Categorize
  // High: > 0.7 
  // Medium: 0.3 - 0.7 
  // Low: < 0.3 
  const distribution = {
      high: scores.filter(s => s >= 0.7).length,
      medium: scores.filter(s => s >= 0.3 && s < 0.7).length,
      low: scores.filter(s => s < 0.3).length
  };
  
  return { distribution, avg, scores };
}

async function main() {
  console.log('🚀 Starting Protardio Analytics Scraper...');
  
  // 1. Get User
  let user;
  try {
    user = await fetchUser(USERNAME);
    console.log(`👤 User: @${user.username} (FID: ${user.fid}) | Followers: ${user.follower_count}`);
  } catch (e) {
    console.error(e);
    return;
  }

  // 2. Growth
  const checkpoints = await reconstructGrowth(user.fid, user.follower_count);
  const dailyGrowth = processGrowthData(checkpoints);
  
  const growthCsv = ['date,follower_count', ...dailyGrowth.map(d => `${d.date},${d.count}`)].join('\n');
  fs.writeFileSync(path.join(OUTPUT_DIR, 'growth_history.csv'), growthCsv);
  
  // 3. Engagement
  const allCasts = await fetchCasts(user.fid);
  
  allCasts.sort((a, b) => b.engagementScore - a.engagementScore);
  const topCasts = allCasts.slice(0, 50);

  const castsCsv = [
    'date,text,engagement_score,likes,recasts,replies,link',
    ...allCasts.map(c => {
       const date = c.timestamp.split('T')[0];
       const cleanText = c.text.replace(/"/g, '""').replace(/\n/g, ' ');
       return `${date},"${cleanText}",${c.engagementScore},${c.likes},${c.recasts},${c.replies},${c.link}`;
    })
  ].join('\n');
  fs.writeFileSync(path.join(OUTPUT_DIR, 'all_casts_analytics.csv'), castsCsv);

  const topCastsCsv = castsCsv.split('\n').slice(0, 51).join('\n'); 
  fs.writeFileSync(path.join(OUTPUT_DIR, 'top_casts.csv'), topCastsCsv);

  // 4. Quality Analysis (NEW)
  const quality = await fetchFollowerQuality(user.fid);
  
  fs.writeFileSync(path.join(OUTPUT_DIR, 'quality_metrics.json'), JSON.stringify(quality, null, 2));

  // 5. Generate Markdown Report
  const top3 = topCasts.slice(0, 3);
  const report = `
# 📊 Protardio Analytics Report
**Generated:** ${new Date().toLocaleString()}
**Followers:** ${user.follower_count}
**Avg Follower Score:** ${quality.avg.toFixed(3)}

## 🚀 Growth Summary
- **Current Followers:** ${user.follower_count}
- **Data Points:** ${dailyGrowth.length} days of history reconstructed.

![Growth Curve](./images/growth_chart.svg) 

## 💎 Community Quality
- **Average Neynar Score:** ${quality.avg.toFixed(2)}
- **High Quality (>0.7):** ${quality.distribution.high.toLocaleString()} (${(quality.distribution.high/quality.scores.length*100).toFixed(1)}%)
- **Medium Quality (0.3-0.7):** ${quality.distribution.medium.toLocaleString()}
- **Low Quality (<0.3):** ${quality.distribution.low.toLocaleString()}

![Quality Distribution](./images/quality_chart.svg)

## 🏆 Top 3 Performing Casts
*Ranked by Engagement Score*

${top3.map((c, i) => `
### ${i+1}. ${c.text.substring(0, 50)}...
- **Score:** ${c.engagementScore} 
- **Metrics:** ❤️ ${c.likes} | 🔁 ${c.recasts} | 💬 ${c.replies}
- **Date:** ${c.timestamp.split('T')[0]}
- [View Cast](${c.link})
`).join('\n')}

## 📂 Output Files
- [Growth CSV](growth_history.csv)
- [All Casts Analysis](all_casts_analytics.csv)
- [Top 50 Casts](top_casts.csv)
- [Quality JSON](quality_metrics.json)
  `;

  fs.writeFileSync(path.join(OUTPUT_DIR, 'summary.md'), report);
  
  console.log(`\n🎉 Analysis Complete! Output in ${OUTPUT_DIR}`);
}

main().catch(console.error);
