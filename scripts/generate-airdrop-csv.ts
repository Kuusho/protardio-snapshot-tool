
import * as fs from 'fs';
import * as path from 'path';

const IDS_FILE = path.join(process.cwd(), 'output', 'random_100_ids.txt');
const OUTPUT_FILE = path.join(process.cwd(), 'output', 'airdrop_list.csv');
const RECIPIENT = '0x3f59D3AEe53e61E71cE267ceFeCA710c6aA19B87';

function main() {
    if (!fs.existsSync(IDS_FILE)) {
        console.error(`❌ Input file not found: ${IDS_FILE}`);
        return;
    }

    const content = fs.readFileSync(IDS_FILE, 'utf-8');
    const ids = content.trim().split(/[\n,]+/).map(s => s.trim()).filter(Boolean); // Handle both newlines and commas

    const csvLines = ids.map(id => `${RECIPIENT},${id}`);

    // Add header if needed, but usually airdrop tools just want raw data
    // csvLines.unshift('address,token_id'); 

    fs.writeFileSync(OUTPUT_FILE, csvLines.join('\n'));

    console.log(`✅ Generated Airdrop List with ${csvLines.length} entries`);
    console.log(`📄 Saved to: ${OUTPUT_FILE}`);

    // Print first few lines for verification
    console.log('\nPreview:');
    console.log(csvLines.slice(0, 5).join('\n'));
    console.log('...');
}

main();
