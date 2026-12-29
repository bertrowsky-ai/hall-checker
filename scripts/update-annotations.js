'use strict';

const fs = require('fs');
const path = require('path');
const { fetchRoomLabels, DEFAULT_URL } = require('../functions/importer.js');

const DEFAULT_OUT = path.join(__dirname, '..', 'annotations.json');
const PREFERRED_LABELS = {
  '15': 'Sporthalle gesamt',
  '19': 'Kletterhalle'
};

function parseArgs(argv) {
  let url = DEFAULT_URL;
  let out = DEFAULT_OUT;
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--url') url = argv[++i];
    else if (arg === '--out') out = argv[++i];
    else if (arg === '--help') {
      console.log('Usage: node scripts/update-annotations.js [--url URL] [--out annotations.json]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { url, out };
}

async function main() {
  const { url, out } = parseArgs(process.argv);
  const labels = await fetchRoomLabels(url);
  const entries = [...new Set([...Object.keys(PREFERRED_LABELS), ...Object.keys(labels)])]
    .sort((a, b) => Number(a) - Number(b));
  if (entries.length <= Object.keys(PREFERRED_LABELS).length) {
    throw new Error('No room labels were found.');
  }
  const data = { version: 1, facilities: {} };
  for (const id of entries) {
    data.facilities[id] = PREFERRED_LABELS[id] || labels[id];
  }
  fs.writeFileSync(out, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${out}`);
  console.log(`  facilities: ${entries.length}`);
  for (const id of entries) console.log(`  ${id}: ${data.facilities[id]}`);
}

module.exports = { parseArgs, main };

if (require.main === module) {
  main().catch(err => {
    console.error('Failed to update annotations JSON: ' + err.message);
    process.exitCode = 1;
  });
}
