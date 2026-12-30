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

function packBinary(compact) {
  const facilityIds = (compact.facilityIds || []).map(String);
  const dates = [...new Set((compact.imports || []).flatMap(imp => imp.dates || []))].sort();
  const months = (compact.imports || []).map(imp => [Number(imp.year), Number(imp.month)]);
  const warnings = (compact.warnings || []).map(String);
  const codeOrder = ['a', 'o', 'p', 'u'];
  const parsedGeneratedAt = Date.parse(compact.generatedAt || '') || Date.now();
  const generatedAtSeconds = Math.floor(parsedGeneratedAt / 1000);
  const generatedAtMillis = parsedGeneratedAt % 1000;
  const warningBytes = warnings.reduce((sum, warning) => sum + 2 + Buffer.byteLength(warning, 'utf8'), 0);
  const headerBytes = 24 + facilityIds.length * 2 + dates.length * 4 + months.length * 3 + warningBytes;
  const rowBytes = Math.ceil(SLOTS_PER_DAY / 2);
  const buffer = Buffer.alloc(headerBytes + facilityIds.length * dates.length * rowBytes);

  buffer.write('HCA1', 0, 'ascii');
  buffer.writeUInt16LE(1, 4);
  buffer.writeUInt32LE(generatedAtSeconds, 6);
  buffer.writeUInt16LE(generatedAtMillis, 10);
  buffer.writeUInt16LE(facilityIds.length, 12);
  buffer.writeUInt16LE(dates.length, 14);
  buffer.writeUInt16LE(months.length, 16);
  buffer.writeUInt16LE(warnings.length, 18);
  buffer.write(codeOrder.join(''), 20, 4, 'ascii');

  let offset = 24;
  for (const id of facilityIds) {
    buffer.writeUInt16LE(Number(id), offset);
    offset += 2;
  }
  for (const date of dates) {
    buffer.writeUInt16LE(Number(date.slice(0, 4)), offset);
    buffer.writeUInt8(Number(date.slice(5, 7)), offset + 2);
    buffer.writeUInt8(Number(date.slice(8, 10)), offset + 3);
    offset += 4;
  }
  for (const [year, month] of months) {
    buffer.writeUInt16LE(year, offset);
    buffer.writeUInt8(month, offset + 2);
    offset += 3;
  }
  for (const warning of warnings) {
    const length = Buffer.byteLength(warning, 'utf8');
    buffer.writeUInt16LE(length, offset);
    buffer.write(warning, offset + 2, length, 'utf8');
    offset += 2 + length;
  }

  const rows = new Map();
  for (const imp of compact.imports || []) {
    const impDates = imp.dates || [];
    for (let fi = 0; fi < facilityIds.length; fi++) {
      for (let di = 0; di < impDates.length; di++) {
        rows.set(`${facilityIds[fi]}|${impDates[di]}`, imp.rows[fi * impDates.length + di] || '');
      }
    }
  }
  const fallbackRow = 'u'.repeat(SLOTS_PER_DAY);
  for (const id of facilityIds) {
    for (const date of dates) {
      const row = rows.get(`${id}|${date}`) || fallbackRow;
      for (let i = 0; i < SLOTS_PER_DAY; i += 2) {
        const first = codeOrder.indexOf(row[i]);
        const second = codeOrder.indexOf(row[i + 1]);
        buffer.writeUInt8(((first < 0 ? 3 : first) | ((second < 0 ? 3 : second) << 4)), offset);
        offset += 1;
      }
    }
  }
  return buffer;
}

async function main() {
  const { opts, out } = parseArgs(process.argv);
  const data = await generateAvailability(opts);
  const compact = toCompactFormat(data);
  fs.writeFileSync(out, JSON.stringify(compact), 'utf8');
  const binOut = out.replace(/\.json$/i, '') + '.bin';
  fs.writeFileSync(binOut, packBinary(compact));
  const slotCount = data.imports.reduce((sum, imp) => sum + (imp.slots || []).length, 0);
  console.log(`Wrote ${out}`);
  console.log(`Wrote ${binOut} (${fs.statSync(binOut).size} bytes)`);
  console.log(`  months: ${data.imports.length}`);
  console.log(`  facilities: ${opts.rooms.join(', ')}`);
  console.log(`  slots: ${slotCount}`);
  console.log(`  warnings: ${data.warnings.length}`);
  for (const warning of data.warnings.slice(0, 10)) console.log(`  - ${warning}`);
}

module.exports = { parseArgs, toCompactFormat, packBinary, main };

if (require.main === module) {
  main().catch(err => {
    console.error('Failed to update availability JSON: ' + err.message);
    process.exitCode = 1;
  });
}