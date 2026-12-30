'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dt = require('../src/datetime.js');
const rec = require('../src/recurrence.js');
const av = require('../src/availability.js');
const opt = require('../src/optimizer.js');
const cacheLib = require('../src/cache.js');
const booking = require('../src/booking.js');
const fac = require('../src/facilities.js');
const updater = require('../scripts/update-availability.js');
const importer = require('../functions/importer.js');

function makeIndex(facilities, dates, fn) {
  const idx = {};
  for (const fid of facilities) {
    idx[fid] = {};
    for (const date of dates) {
      idx[fid][date] = Array.from({ length: av.SLOTS_PER_DAY }, (_, i) => fn(fid, date, i));
    }
  }
  return idx;
}

function baseConfig(overrides) {
  return Object.assign({
    facilityIds: ['16', '17'],
    weekdays: [2],
    startDate: '2026-01-06',
    endDate: '2026-03-31',
    intervalWeeks: 1,
    excludedDates: [],
    durationMinutes: 90,
    earliestStart: '17:00',
    latestStart: '20:00',
    preferredStart: '18:00',
    latestFinish: '22:00',
    incrementMinutes: 30,
    prepMinutes: 0,
    cleanupMinutes: 0,
    allowMissing: 0,
    requireFullCoverage: true,
    sameFacility: false,
    sameWeekday: false,
    sameStart: false,
    preferredFacilityIds: ['16', '17'],
    resultLimit: 20
  }, overrides || {});
}

test('parses real saved reservation HTML into per-facility slots', () => {
  const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'reservation-room15.html'), 'utf8');
  const parsed = av.parseReservationHtml(html, 'fixture.html', '2026-12-29T10:00:00Z');
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.month, 12);
  assert.equal(parsed.fromDate, '2026-11-28');
  assert.equal(parsed.toDate, '2027-01-03');
  assert.deepEqual(parsed.selectedRooms, ['16', '17', '18', '20']);
  assert.equal(parsed.slots.length, 36 * 33 * 4);
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.slots[0].start, '2026-11-28T07:00:00+01:00');
});

test('room-level titles never assume unlisted checked rooms are free', () => {
  const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'reservation-room15.html'), 'utf8');
  const parsed = av.parseReservationHtml(html, 'fixture.html', '2026-12-29T10:00:00Z');
  const cell = parsed.slots.filter(s =>
    s.date === '2026-12-21' && s.slotIndex === 24 && s.rawTitle.includes(';')
  );
  assert.equal(cell.length, 4);
  const byRoom = Object.fromEntries(cell.map(s => [s.facilityId, s.status]));
  assert.equal(byRoom['16'], 'unknown');
  assert.equal(byRoom['17'], 'occupied');
  assert.equal(byRoom['18'], 'occupied');
  assert.equal(byRoom['20'], 'unknown');
});

test('mixed room titles are resolved per hall at 30-minute resolution', () => {
  const cells = [];
  for (let i = 0; i < 33; i++) {
    let cls = 'status_Free';
    let title = 'frei';
    if (i >= 8 && i <= 16) { cls = 'status_PreReservedMainEvent'; title = 'Halle A (Vorreservierung)'; }
    else if (i === 18 || i === 19 || i === 22) { cls = 'status_OccupiedMainEvent'; title = 'Halle B (Belegt)'; }
    else if (i === 20 || i === 21) { cls = 'status_OccupiedMainEvent'; title = 'Halle A (Belegt)'; }
    cells.push(`<td class="${cls}" title="${title}"></td>`);
  }
  const html =
    '<table id="RoomSelectionList">' +
    '<input id="r0" value="16" checked="checked" /><label for="r0">Halle A</label>' +
    '<input id="r1" value="17" checked="checked" /><label for="r1">Halle B</label>' +
    '</table>' +
    '<span id="ContentPlaceholder_ReservationRequestEditor_lblFromDate">01.02.2027</span>' +
    '<span id="ContentPlaceholder_ReservationRequestEditor_lblToDate">28.02.2027</span>' +
    '<td id="date_2027_2_2" class="hbgrr_reservationcalendar_date">Di.</td>' + cells.join('');
  const parsed = av.parseReservationHtml(html, 'mixed.html', '2026-12-29T10:00:00Z');
  const status = (fid, index) => parsed.slots.find(s => s.facilityId === fid && s.slotIndex === index).status;
  assert.equal(status('16', 8), 'partially_occupied');
  assert.equal(status('16', 16), 'partially_occupied');
  assert.equal(status('17', 8), 'unknown');
  assert.equal(status('17', 18), 'occupied');
  assert.equal(status('17', 19), 'occupied');
  assert.equal(status('16', 20), 'occupied');
  assert.equal(status('16', 21), 'occupied');
  assert.equal(status('17', 22), 'occupied');
  assert.equal(status('17', 23), 'available');
});

test('collapsed aggregate tooltips do not mark other halls as free', () => {
  const buildHtml = (ids, labels, titleLabel) => {
    const rooms = ids.map((id, i) =>
      `<input id="r${i}" value="${id}" checked="checked" /><label for="r${i}">${labels[i]}</label>`
    ).join('');
    const cells = [];
    for (let i = 0; i < 33; i++) {
      let cls = 'status_Free';
      let title = 'frei';
      if (i >= 8 && i <= 16) { cls = 'status_PreReservedMainEvent'; title = `${titleLabel} (Vorreservierung)`; }
      else if (i >= 18 && i <= 27) { cls = 'status_OccupiedMainEvent'; title = `${titleLabel} (Belegt)`; }
      cells.push(`<td class="${cls}" title="${title}"></td>`);
    }
    return '<table id="RoomSelectionList">' + rooms + '</table>' +
      '<span id="ContentPlaceholder_ReservationRequestEditor_lblFromDate">01.02.2027</span>' +
      '<span id="ContentPlaceholder_ReservationRequestEditor_lblToDate">28.02.2027</span>' +
      '<td id="date_2027_2_1" class="hbgrr_reservationcalendar_date">Mo.</td>' + cells.join('');
  };
  const aggregate = av.parseReservationHtml(
    buildHtml(['16', '17', '18'], ['Halle A', 'Halle B', 'Halle C'], 'Halle A'),
    'a.html', '2026-12-29T10:00:00Z'
  );
  const status = (parsed, fid, index) =>
    parsed.slots.find(s => s.facilityId === fid && s.slotIndex === index).status;
  assert.equal(status(aggregate, '16', 8), 'partially_occupied');
  assert.equal(status(aggregate, '17', 8), 'unknown');
  assert.equal(status(aggregate, '18', 18), 'unknown');

  const singleB = av.parseReservationHtml(
    buildHtml(['17'], ['Halle B'], 'Halle B'), 'b.html', '2026-12-29T10:00:00Z'
  );
  assert.equal(status(singleB, '17', 8), 'partially_occupied');
  assert.equal(status(singleB, '17', 18), 'occupied');
  assert.equal(status(singleB, '17', 27), 'occupied');
});

test('displayStatus maps partially_occupied for the UI', () => {
  assert.equal(av.displayStatus('partially_occupied'), 'partial');
  assert.equal(av.displayStatus('partial'), 'partial');
  assert.equal(av.displayStatus('available'), 'available');
  assert.equal(av.displayStatus('occupied'), 'occupied');
  assert.equal(av.displayStatus('anything else'), 'unknown');
});

test('partial occupancy is never confirmed available', () => {
  const parsed = av.parseReservationHtml(
    '<table id="RoomSelectionList"><input id="r0" value="16" checked="checked" /><label for="r0">Halle A</label></table>' +
    '<span id="ContentPlaceholder_ReservationRequestEditor_lblFromDate">01.01.2026</span>' +
    '<td id="date_2026_1_1" class="hbgrr_reservationcalendar_date">Mo.</td>' +
    '<td class="status_PreReservedMainEvent" title="Halle A (Vorreservierung)"></td>',
    'partial.html', '2026-01-01T00:00:00Z'
  );
  assert.equal(parsed.slots[0].status, 'partially_occupied');
  const idx = av.buildAvailabilityIndex(parsed.slots, ['16'], ['2026-01-01']);
  assert.equal(av.evaluateInterval(idx, '16', '2026-01-01', 420, 30, 0, 0).state, 'conflict');
  assert.equal(av.evaluateInterval(idx, '16', '2026-01-01', 420, 30, 0, 0, false).state, 'conflict');
  assert.equal(av.evaluateInterval(idx, '16', '2026-01-01', 420, 30, 0, 0, true).state, 'available');
});

test('missing status cells remain unknown and produce a parser warning', () => {
  const parsed = av.parseReservationHtml(
    '<table id="RoomSelectionList"><input id="r0" value="16" checked="checked" /><label for="r0">Halle A</label></table>' +
    '<td id="date_2026_1_1" class="hbgrr_reservationcalendar_date">Mo.</td>' +
    '<td class="status_Free" title="frei"></td>',
    'short.html', '2026-01-01T00:00:00Z'
  );
  assert.match(parsed.warnings.join(' '), /expected 33 status cells/);
  const idx = av.buildAvailabilityIndex(parsed.slots, ['16'], ['2026-01-01']);
  const result = av.evaluateInterval(idx, '16', '2026-01-01', 450, 30, 0, 0);
  assert.equal(result.state, 'unknown');
});

test('DST offsets are correct for Vienna', () => {
  assert.match(dt.toIsoLocal('2026-03-29', 420), /\+02:00$/);
  assert.match(dt.toIsoLocal('2026-10-25', 420), /\+01:00$/);
});

test('fully available recurring slot is found with zero changes', () => {
  const dates = rec.generateDates(baseConfig());
  assert.equal(dates.length, 13);
  const index = makeIndex(['16', '17'], dates, () => 'available');
  const result = opt.optimize(baseConfig(), index);
  assert.ok(result.schedules.length);
  const best = result.schedules[0];
  assert.equal(best.metrics.confirmed, 13);
  assert.equal(best.metrics.facilityChanges, 0);
  assert.equal(best.metrics.startChanges, 0);
  assert.equal(best.metrics.score, 100);
});

test('one conflicting occurrence is reported and can be skipped when allowed', () => {
  const cfg = baseConfig({ allowMissing: 1, requireFullCoverage: false });
  const dates = rec.generateDates(cfg);
  const index = makeIndex(['16', '17'], dates, (fid, date, i) => {
    if (date === dates[4]) return i >= 20 && i <= 28 ? 'occupied' : 'unknown';
    return fid === '16' ? 'available' : 'unknown';
  });
  const result = opt.optimize(cfg, index);
  assert.equal(result.schedules[0].metrics.confirmed, 12);
  assert.equal(result.schedules[0].metrics.conflicts, 1);
  assert.equal(result.schedules[0].skipped[0].date, dates[4]);
});

test('multiple conflicts in different weeks are counted separately', () => {
  const cfg = baseConfig({ allowMissing: 2, requireFullCoverage: false });
  const dates = rec.generateDates(cfg);
  const index = makeIndex(['16'], dates, (fid, date, i) =>
    (date === dates[2] || date === dates[7]) && i >= 20 && i <= 28 ? 'occupied' : 'available'
  );
  const result = opt.optimize(cfg, index);
  assert.equal(result.schedules[0].metrics.confirmed, 11);
  assert.equal(result.schedules[0].metrics.conflicts, 2);
});

test('complete solution requiring hall changes is found', () => {
  const cfg = baseConfig();
  const dates = rec.generateDates(cfg);
  const index = makeIndex(['16', '17'], dates, (fid, date, i) => {
    const firstHalf = dates.indexOf(date) < 6;
    if (i < 22 || i > 25) return 'unknown';
    return (fid === '16' && firstHalf) || (fid === '17' && !firstHalf) ? 'available' : 'occupied';
  });
  const result = opt.optimize(cfg, index);
  assert.equal(result.schedules[0].metrics.confirmed, dates.length);
  assert.ok(result.schedules[0].metrics.facilityChanges > 0);
});

test('small time shift resolves conflicts', () => {
  const cfg = baseConfig({ preferredStart: '18:00' });
  const dates = rec.generateDates(cfg);
  const index = makeIndex(['16'], dates, (fid, date, i) => {
    if (i === 22) return 'occupied'; // 18:00 blocked
    if (i === 23 || i === 24 || i === 25) return 'available'; // 18:30 free for 90 minutes
    if (i >= 20 && i <= 28) return 'unknown';
    return 'available';
  });
  const result = opt.optimize(cfg, index);
  assert.equal(result.schedules[0].metrics.confirmed, dates.length);
  assert.ok(result.schedules[0].appointments.every(a => a.startMinutes === 1110));
});

test('multiple acceptable weekdays produce alternatives within each interval', () => {
  const cfg = baseConfig({ weekdays: [2, 4], occurrences: 6 });
  const intervals = rec.generateIntervals(cfg);
  assert.equal(intervals.length, 6);
  for (const interval of intervals) {
    assert.deepEqual(interval.dates.map(dt.weekdayIndex), [2, 4]);
  }
  assert.deepEqual(rec.generateDates(cfg).map(dt.weekdayIndex), [2, 4, 2, 4, 2, 4, 2, 4, 2, 4, 2, 4]);
});

test('optimizer recommends one appointment per interval when several weekdays are acceptable', () => {
  const cfg = baseConfig({ weekdays: [2, 4], occurrences: 6, preferredStart: '18:00' });
  const intervals = rec.generateIntervals(cfg);
  const dates = rec.generateDates(cfg);
  const index = makeIndex(['16'], dates, () => 'available');
  const result = opt.optimize(cfg, index);
  assert.ok(result.schedules.length);
  const best = result.schedules[0];
  assert.equal(best.appointments.length, intervals.length);
  assert.deepEqual(best.appointments.map(a => a.intervalIndex), intervals.map(i => i.index));
  for (const appointment of best.appointments) {
    assert.ok(intervals[appointment.intervalIndex].dates.includes(appointment.date));
  }
});

test('sameWeekday restricts a candidate to one of the selected weekdays', () => {
  const cfg = baseConfig({ weekdays: [2, 4], sameWeekday: true, endDate: '2026-01-31' });
  const dates = rec.generateDates(cfg);
  assert.ok(dates.some(d => dt.weekdayIndex(d) === 2));
  assert.ok(dates.some(d => dt.weekdayIndex(d) === 4));
  const index = makeIndex(['16'], dates, () => 'available');
  const result = opt.optimize(cfg, index);
  assert.ok(result.schedules.length);
  for (const schedule of result.schedules) {
    const weekdays = new Set(schedule.appointments.map(a => dt.weekdayIndex(a.date)));
    assert.equal(weekdays.size, 1);
  }
});

test('overnight intervals are never treated as available', () => {
  const idx = makeIndex(['16'], ['2026-01-06'], () => 'available');
  const result = av.evaluateInterval(idx, '16', '2026-01-06', 23 * 60, 120, 0, 0);
  assert.notEqual(result.state, 'available');
});

test('unknown availability is distinct from conflict', () => {
  const idx = makeIndex(['16'], ['2026-01-06'], () => 'unknown');
  assert.equal(av.evaluateInterval(idx, '16', '2026-01-06', 1080, 90, 0, 0).state, 'unknown');
});

test('incomplete retrieval never confirms an interval', () => {
  const cfg = baseConfig({ allowMissing: 2, requireFullCoverage: false });
  const dates = rec.generateDates(cfg);
  const index = makeIndex(['16'], dates, (fid, date, i) => {
    if (date === dates[1]) return 'unknown';
    return i >= 22 && i <= 25 ? 'available' : 'unknown';
  });
  const result = opt.optimize(cfg, index);
  const best = result.schedules[0];
  assert.equal(best.metrics.unknown, 1);
  assert.ok(best.metrics.confirmed < dates.length);
  assert.ok(best.explanation.some(x => x.includes('unverified')));
});

test('identical coverage ranks the more consistent schedule first', () => {
  const cfg = baseConfig();
  const dates = rec.generateDates(cfg);
  const index = makeIndex(['16'], dates, (fid, date, i) => {
    if (i < 22 || i > 25) return 'unknown';
    return 'available';
  });
  const a = { metrics: { confirmed: 10, missing: 0, facilityChanges: 2, weekdayChanges: 0, startChanges: 2, startDeviation: 0, facilityPreference: 0, distinctCombos: 3 } };
  const b = { metrics: { confirmed: 10, missing: 0, facilityChanges: 0, weekdayChanges: 0, startChanges: 0, startDeviation: 0, facilityPreference: 0, distinctCombos: 1 } };
  assert.ok(opt.compareMetrics(b.metrics, a.metrics, cfg) < 0);
  const result = opt.optimize(cfg, index);
  assert.equal(result.schedules[0].metrics.facilityChanges, 0);
});

test('excluded dates and holidays are removed', () => {
  const cfg = baseConfig({ excludedDates: [rec.generateDates(baseConfig())[1]] });
  const dates = rec.generateDates(cfg);
  assert.equal(dates.length, 12);
  assert.ok(!dates.includes(cfg.excludedDates[0]));
});

test('recurrence crosses month and year boundaries', () => {
  const cfg = baseConfig({ startDate: '2026-12-29', weekdays: [2], occurrences: 4, endDate: null });
  const dates = rec.generateDates(cfg);
  assert.deepEqual(dates, ['2026-12-29', '2027-01-05', '2027-01-12', '2027-01-19']);
});

test('preparation and cleanup intervals are required', () => {
  const idx = makeIndex(['16'], ['2026-01-06'], (fid, date, i) => i === 21 ? 'occupied' : 'available');
  const withoutPrep = av.evaluateInterval(idx, '16', '2026-01-06', 1080, 90, 0, 0);
  const withPrep = av.evaluateInterval(idx, '16', '2026-01-06', 1080, 90, 30, 0);
  assert.equal(withoutPrep.state, 'available');
  assert.equal(withPrep.state, 'conflict');
});

test('cache stores and prunes imported availability', () => {
  const store = cacheLib.memoryStorage();
  const cache = cacheLib.createCache(store);
  for (let i = 0; i < 5; i++) {
    cache.saveImport({ source: `f${i}.html`, retrievedAt: `2026-01-0${i + 1}T00:00:00Z`, slots: [{ facilityId: '16', date: '2026-01-06', slotIndex: 22, status: 'available' }] });
  }
  assert.equal(cache.loadImports().length, 5);
  assert.equal(cache.prune(2), 3);
  assert.equal(cache.loadImports().length, 2);
  cache.savePreferences({ durationMinutes: 90 });
  assert.equal(cache.loadPreferences().durationMinutes, 90);
});

test('booking handoff only prepares a copyable summary', () => {
  const schedule = {
    appointments: [{ date: '2026-01-06', facilityId: '16', startTime: '18:00', endTime: '19:30' }],
    skipped: []
  };
  const summary = booking.buildBookingSummary(schedule, baseConfig());
  assert.match(summary, /nichts abgesendet/);
  assert.match(summary, /2026-01-06/);
  assert.doesNotMatch(summary, /https?:\/\//i);
});

test('monthRange spans year boundaries with zero-based month values', () => {
  assert.deepEqual(dt.monthRange('2026-11-28', '2027-01-02'), [
    { year: 2026, month: 10 },
    { year: 2026, month: 11 },
    { year: 2027, month: 0 }
  ]);
  assert.deepEqual(dt.monthRange('2026-05-20', '2026-04-01'), []);
});

test('parseAvailabilityJson imports legacy v1 slots', () => {
  const payload = {
    format: 'availability/v1',
    generatedAt: '2026-12-29T10:00:00Z',
    imports: [{
      source: 'calendar#2026-10',
      year: 2026,
      month: 9,
      fromDate: '2026-09-27',
      toDate: '2026-10-31',
      slots: [
        { facilityId: '16', date: '2026-10-06', slotIndex: 22, status: 'available' },
        { facilityId: '16', date: '2026-10-06', slotIndex: 23, status: 'occupied' }
      ]
    }]
  };
  const annotations = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'annotations.json'), 'utf8'));
  fac.setFacilityLabels(annotations.facilities);
  const parsed = av.parseAvailabilityJson(JSON.stringify(payload));
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.imports.length, 1);
  assert.deepEqual(parsed.imports[0].selectedRooms, ['16']);
  assert.equal(parsed.imports[0].slots.length, 2);
  assert.equal(parsed.imports[0].slots[0].status, 'available');
  assert.equal(parsed.imports[0].slots[0].facilityName, 'Halle A');
  assert.equal(parsed.imports[0].slots[1].status, 'occupied');
  assert.equal(parsed.imports[0].slots[0].startMinutes, 18 * 60);
  assert.equal(parsed.imports[0].slots[0].endMinutes, 18 * 60 + 30);
  assert.match(parsed.imports[0].slots[0].start, /2026-10-06T18:00/);
  assert.equal(parsed.imports[0].slots[0].source, 'calendar#2026-10');
});

test('compact v2 round-trip keeps slot statuses without verbose slot objects', () => {
  const v1 = {
    format: 'availability/v1',
    generatedAt: '2026-12-29T10:00:00Z',
    requestedMonths: [{ year: 2026, month: 9 }],
    facilityIds: ['16'],
    warnings: [],
    imports: [{
      year: 2026,
      month: 9,
      slots: [
        { facilityId: '16', date: '2026-10-06', slotIndex: 22, status: 'available' },
        { facilityId: '16', date: '2026-10-06', slotIndex: 23, status: 'occupied' }
      ]
    }]
  };
  const compact = updater.toCompactFormat(v1);
  assert.equal(compact.format, 'availability/v2');
  assert.equal(compact.imports[0].rows.length, 1);
  assert.equal(compact.imports[0].rows[0].length, 33);
  assert.ok(!JSON.stringify(compact).includes('slotIndex'));

  const annotations = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'annotations.json'), 'utf8'));
  fac.setFacilityLabels(annotations.facilities);
  const parsed = av.parseAvailabilityJson(compact);
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.imports[0].slots.length, 33);
  assert.deepEqual(parsed.imports[0].selectedRooms, ['16']);
  assert.equal(parsed.imports[0].slots[0].status, 'unknown');
  assert.equal(parsed.imports[0].slots[22].status, 'available');
  assert.equal(parsed.imports[0].slots[23].status, 'occupied');
  assert.equal(parsed.imports[0].slots[22].facilityName, 'Halle A');
  assert.equal(parsed.imports[0].slots[22].startMinutes, 18 * 60);
});

test('parseAvailabilityJson never treats invalid status as available', () => {
  const payload = {
    imports: [{
      source: 'calendar#bad',
      slots: [
        { facilityId: '16', date: '2026-01-06', slotIndex: 22, status: 'brand_new_status' },
        { facilityId: '16', date: 'not-a-date', slotIndex: 23, status: 'available' }
      ]
    }]
  };
  const parsed = av.parseAvailabilityJson(payload);
  assert.equal(parsed.imports[0].slots.length, 1);
  assert.equal(parsed.imports[0].slots[0].status, 'unknown');
  assert.equal(parsed.imports[0].slots[0].rawStatus, 'brand_new_status');
  assert.ok(parsed.warnings.some(w => /ungültigen Feldern/.test(w)));

  const merged = av.mergeImports(parsed.imports);
  const index = av.buildAvailabilityIndex(merged.slots, ['16'], ['2026-01-06']);
  const result = av.evaluateInterval(index, '16', '2026-01-06', 18 * 60, 30, 0, 0);
  assert.equal(result.state, 'unknown');
});

test('generated availability.json is compact, importable and contains only known statuses', () => {
  const file = path.join(__dirname, '..', 'availability.json');
  if (!fs.existsSync(file)) return;
  const raw = fs.readFileSync(file, 'utf8');
  const payload = JSON.parse(raw);
  assert.equal(payload.format, 'availability/v2');
  assert.doesNotMatch(raw, /hagenberg|reservierung\.hagenberg|Sporthalle|Halle [A-F]/i);
  assert.ok(fs.statSync(file).size < 1024 * 1024);
  assert.ok(payload.imports.every(imp => imp.dates.length > 0 && imp.rows.length > 0));
  assert.ok(payload.imports.every(imp => imp.rows.every(row => row.length === av.SLOTS_PER_DAY)));
  const parsed = av.parseAvailabilityJson(payload);
  assert.ok(parsed.imports.length > 0);
  assert.ok(parsed.imports.every(imp => imp.slots.length > 0));
  assert.ok(parsed.imports.every(imp => imp.slots.every(s =>
    ['available', 'partially_occupied', 'occupied', 'unknown'].includes(s.status))));
});

test('packed binary availability matches the JSON index while being smaller', () => {
  const jsonPath = path.join(__dirname, '..', 'availability.json');
  const binPath = path.join(__dirname, '..', 'availability.bin');
  if (!fs.existsSync(jsonPath) || !fs.existsSync(binPath)) return;
  const payload = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const binary = fs.readFileSync(binPath);
  const parsed = av.parseAvailabilityBinary(binary);
  assert.equal(parsed.format, 'availability/v3-binary');
  assert.ok(binary.length < fs.statSync(jsonPath).size);
  assert.equal(parsed.generatedAt, payload.generatedAt);
  assert.deepEqual(parsed.facilities, payload.facilityIds.map(String));
  const legacy = av.parseAvailabilityJson(payload);
  const legacyIndex = av.buildAvailabilityIndex(
    legacy.imports.flatMap(imp => imp.slots),
    parsed.facilities,
    parsed.dates
  );
  assert.deepEqual(parsed.index, legacyIndex);
});

test('room labels can be parsed from a saved calendar page', () => {
  const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'reservation-room15.html'), 'utf8');
  const labels = importer.parseRoomLabels(html);
  assert.equal(labels['16'], 'Halle A');
  assert.equal(labels['19'], 'Kletterwand');
  assert.ok(Object.keys(labels).length >= 6);
});

test('neighbor availability describes slots directly before and after an appointment', () => {
  const date = '2026-01-06';
  const idx = makeIndex(['16'], [date], (_fid, _date, i) => {
    if (i >= 20 && i <= 23) return 'available';
    return 'occupied';
  });
  const ctx = av.neighborAvailability(idx, '16', date, 17 * 60, 90, 4);
  assert.equal(ctx.firstIndex, 20);
  assert.equal(ctx.lastIndex, 22);
  assert.equal(ctx.beforeLabel, 'belegt bis 17:00');
  assert.equal(ctx.afterLabel, 'frei ab 18:30');
  assert.deepEqual(ctx.slots.filter(s => s.selected).map(s => s.index), [20, 21, 22]);
  assert.equal(ctx.slots.find(s => s.index === 19).status, 'occupied');
  assert.equal(ctx.slots.find(s => s.index === 23).status, 'available');

  idx['16'][date][23] = 'unknown';
  assert.equal(av.neighborAvailability(idx, '16', date, 17 * 60, 90, 4).afterLabel, 'ungeprüft ab 18:30');
});

test('neighbor availability handles the start of the day', () => {
  const date = '2026-01-06';
  const idx = makeIndex(['16'], [date], () => 'occupied');
  const ctx = av.neighborAvailability(idx, '16', date, 7 * 60, 60, 2);
  assert.equal(ctx.beforeLabel, 'Tagesanfang');
  assert.equal(ctx.firstIndex, 0);
  assert.ok(ctx.slots.every(s => s.index >= 0 && s.index < av.SLOTS_PER_DAY));
});

test('time selectors are half-hour dropdowns', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'template.html'), 'utf8');
  const timeInputs = html.match(/<input\b[^>]*type="time"[^>]*>/g) || [];
  assert.equal(timeInputs.length, 0);
  for (const id of ['earliestStart', 'latestStart', 'preferredStart', 'latestFinish']) {
    assert.match(html, new RegExp(`<select id="${id}"></select>`));
  }
  assert.match(html, /<form id="searchForm" novalidate>/);
  assert.match(html, /Zeiten sind in 30-Minuten-Schritten wählbar\./);
  for (const id of ['prep', 'cleanup']) {
    const match = html.match(new RegExp(`<input\\b[^>]*id="${id}"[^>]*>`));
    assert.ok(match, `${id} input fehlt`);
    assert.match(match[0], /step="30"/);
  }
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.match(app, /function populateTimeSelects/);
  assert.match(app, /for \(let minutes = group\.from; minutes <= group\.to; minutes \+= 30\)/);
  assert.match(app, /populateTimeSelects\(\);/);
  assert.match(app, /function snapTimeInput/);
  assert.match(app, /addEventListener\('change', \(\) => snapTimeInput/);
  assert.match(app, /function normalizeNumberInput/);
  assert.match(app, /addEventListener\('change', \(\) => normalizeNumberInput/);
});

test('first page highlights the hosted dataset instead of listing individual imports', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'template.html'), 'utf8');
  for (const id of ['dataSummary', 'dataRange', 'dataUpdated', 'dataOrigin']) {
    assert.ok(html.includes(`id="${id}"`), `${id} fehlt`);
  }
  assert.match(html, /<details class="optional-import">/);
  assert.doesNotMatch(html, /id="sourceList"/);
  assert.match(html, /Verarbeitung im Browser, ohne Reservierungsversand und ohne Automatisierung\./);
  assert.match(html, /Es wird nie eine Reservierung abgesendet\./);

  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.doesNotMatch(app, /JSON-Import\(e\) geladen/);
  assert.match(app, /origin: 'hosted'/);
  assert.match(app, /latestRetrievedAt/);
});

test('data files are preloaded and annotations do not block first render', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'template.html'), 'utf8');
  assert.match(html, /<link rel="preload" href="annotations\.json" as="fetch" crossorigin="anonymous">/);
  assert.match(html, /<link rel="preload" href="availability\.bin" as="fetch" crossorigin="anonymous">/);
  assert.match(html, /id="facilityHint"/);
  assert.match(html, /id="annotationsInput"/);

  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.doesNotMatch(app, /cache: 'no-store'/);
  assert.match(app, /facilityLabelsReady/);
  assert.match(app, /function applyFacilityLabels/);
  assert.match(app, /input\.disabled = false/);
  assert.match(app, /data-facility-name=/);
  assert.match(app, /function applyBinaryData/);
  assert.match(app, /hour-grid-scroll/);
  assert.match(app, /hour-tick/);
  assert.doesNotMatch(app, /await loadAnnotations\(\)/);
  assert.match(app, /void loadAnnotations\(\)/);
  assert.match(app, /void autoLoadHostedData\(\)/);
});

test('stylesheet defines the rendered calendar and detail classes without a BOM', () => {
  const cssPath = path.join(__dirname, '..', 'src', 'styles.css');
  const bytes = fs.readFileSync(cssPath);
  assert.notEqual(bytes[0], 0xef, 'styles.css darf keine BOM enthalten');
  const css = bytes.toString('utf8');
  for (const selector of [':root', '.cal-cell', '.cal-weekdays', '.day-bar', '.hour-grid', '.hour-head', '.row-label', '.hour-cell', '.range-summary', '.range-row', '.chip', '.data-summary', '.optional-import', '.hour-grid-scroll', '.hour-tick', '.facility-chips .check.pending', '.dots', '.dot.excluded']) {
    assert.ok(css.includes(selector), `CSS-Selektor ${selector} fehlt`);
  }
});

test('appointment dots render as numbered chips in a single scrollable row', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.match(app, /'<div class="timeline"><div class="dots">' \+ intervals\.map/);
  assert.match(app, /title="Termin \$\{interval\.index \+ 1\}/);

  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
  assert.match(css, /\.dots \{ display: flex; gap: 5px; overflow-x: auto;/);
  assert.match(css, /width: 26px;[\s\S]*?height: 26px;[\s\S]*?display: inline-flex;/);
  const neighborRule = css.match(/\.neighbor-bar i \{([^}]*)\}/);
  assert.ok(neighborRule, 'Regel für .neighbor-bar i fehlt');
  assert.doesNotMatch(neighborRule[1], /background/);
});

test('visible wording uses Termin instead of Intervall', () => {
  const template = fs.readFileSync(path.join(__dirname, '..', 'template.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.doesNotMatch(template, /Intervall/);
  assert.doesNotMatch(app, /Intervall/);
  assert.doesNotMatch(readme, /Intervall/);
});

test('daily workflow commits the generated binary availability file', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'update-pages.yml'), 'utf8');
  assert.match(workflow, /node scripts\/update-annotations\.js/);
  assert.match(workflow, /git add annotations\.json availability\.json availability\.bin index\.html docs\//);
});
