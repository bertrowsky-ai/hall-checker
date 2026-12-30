'use strict';

const fs = require('fs');
const path = require('path');
const { normalizeOptions, generateAvailability, DEFAULT_URL } = require('../functions/importer.js');
const { SLOTS_PER_DAY } = require('../functions/availability.js');

const DEFAULT_OUT = path.join(__dirname, '..', 'availability.json');
const STATUS_CODES = {
  a: 'available',
  o: 'occupied',
  p: 'partially_occupied',
  u: 'unknown'
};
const CODE_BY_STATUS = Object.fromEntries(
  Object.entries(STATUS_CODES).map(([code, status]) => [status, code])
);

function parseArgs(argv) {
  const input = { rooms: ['16', '17', '18', '19', '20', '22'], url: DEFAULT_URL };
  let monthArg = null;
  let from = null;
  let to = null;
  let out = DEFAULT_OUT;

  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--months') monthArg = argv[++i];
    else if (arg === '--from') from = argv[++i];
    else if (arg === '--to') to = argv[++i];
    else if (arg === '--rooms') input.rooms = String(argv[++i]).split(',').map(s => s.trim()).filter(Boolean);
    else if (arg === '--out') out = argv[++i];
    else if (arg === '--url') input.url = argv[++i];
    else if (arg === '--help') {
      console.log('Usage: node scripts/update-availability.js --from 2026-10 --to 2027-01 --rooms 16,17,18,20 [--out availability.json]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  input.months = monthArg;
  input.from = from;
  input.to = to;
  return { opts: normalizeOptions(input), out };
}

function toCompactFormat(data) {
  const facilityIds = (data.facilityIds || []).map(String);
  const imports = (data.imports || []).map(imp => {
    const dates = [...new Set((imp.slots || []).map(slot => slot.date))].sort();
    const rows = [];
    for (const facilityId of facilityIds) {
      const byDate = new Map();
      for (const slot of imp.slots || []) {
        if (String(slot.facilityId) !== facilityId) continue;
        if (!byDate.has(slot.date)) byDate.set(slot.date, new Array(SLOTS_PER_DAY).fill('u'));
        byDate.get(slot.date)[slot.slotIndex] = CODE_BY_STATUS[slot.status] || 'u';
      }
      for (const date of dates) {
        rows.push((byDate.get(date) || new Array(SLOTS_PER_DAY).fill('u')).join(''));
      }
    }
    return {
      year: imp.year,
      month: imp.month,
      fromDate: imp.fromDate || dates[0] || null,
      toDate: imp.toDate || dates[dates.length - 1] || null,
      dates,
      rows
    };
  });

  return {
    format: 'availability/v2',
    generatedAt: data.generatedAt,
    requestedMonths: data.requestedMonths || [],
    facilityIds,
    codes: STATUS_CODES,
    imports,
    warnings: data.warnings || []
  };
}

async function main() {
  const { opts, out } = parseArgs(process.argv);
  const data = await generateAvailability(opts);
  const compact = toCompactFormat(data);
  fs.writeFileSync(out, JSON.stringify(compact), 'utf8');
  const slotCount = data.imports.reduce((sum, imp) => sum + (imp.slots || []).length, 0);
  console.log(`Wrote ${out}`);
  console.log(`  months: ${data.imports.length}`);
  console.log(`  facilities: ${opts.rooms.join(', ')}`);
  console.log(`  slots: ${slotCount}`);
  console.log(`  warnings: ${data.warnings.length}`);
  for (const warning of data.warnings.slice(0, 10)) console.log(`  - ${warning}`);
}

module.exports = { parseArgs, toCompactFormat, main };

if (require.main === module) {
  main().catch(err => {
    console.error('Failed to update availability JSON: ' + err.message);
    process.exitCode = 1;
  });
}