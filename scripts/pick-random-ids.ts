
import * as fs from 'fs';
import * as path from 'path';

const INPUT_FILE = path.join(process.cwd(), 'output', 'treasury_ids.txt');
const OUTPUT_FILE = path.join(process.cwd(), 'output', 'random_100_ids.txt');

function main() {
    if (!fs.existsSync(INPUT_FILE)) {
        console.error(`❌ Input file not found: ${INPUT_FILE}`);
        return;
    }

    const content = fs.readFileSync(INPUT_FILE, 'utf-8');
    const ids = content.trim().split('\n').filter(Boolean);

    console.log(`📊 Total IDs available: ${ids.length}`);

    if (ids.length < 100) {
        console.warn(`⚠️ Only ${ids.length} IDs available. Selecting all of them.`);
    }

    // Fisher-Yates Shuffle
    for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
    }

    const selected = ids.slice(0, 100);

    console.log(`✅ Selected ${selected.length} random IDs`);
    console.log('----------------------------------------');
    console.log(selected.join(', '));
    console.log('----------------------------------------');

    fs.writeFileSync(OUTPUT_FILE, selected.join('\n'));
    console.log(`\n📄 Saved to: ${OUTPUT_FILE}`);
}

main();
