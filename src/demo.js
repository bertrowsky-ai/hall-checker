(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RAUMFINDER = Object.assign(root.RAUMFINDER || {}, api);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const dt = (typeof require === 'function') ? require('./datetime.js') : (root.RAUMFINDER || {});
  const av = (typeof require === 'function') ? require('./availability.js') : (root.RAUMFINDER || {});
  const rec = (typeof require === 'function') ? require('./recurrence.js') : (root.RAUMFINDER || {});
  const fac = (typeof require === 'function') ? require('./facilities.js') : (root.RAUMFINDER || {});

  const DEMO_SOURCE = 'DEMO – synthetische Daten (keine echten Verfügbarkeiten)';

  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0);
  }

  function buildDemo(config) {
    const dates = rec.generateDates(config);
    const facilities = config.facilityIds && config.facilityIds.length
      ? config.facilityIds.slice()
      : fac.FACILITIES.map(f => f.id);
    const preferred = dt.parseMinutes(config.preferredStart) || 1080;
    const preferredIndex = Math.round((preferred - av.FIRST_SLOT_MINUTES) / av.SLOT_MINUTES);
    const retrievedAt = new Date().toISOString();
    const slots = [];

    for (const date of dates) {
      for (const fid of facilities) {
        const fIndex = facilities.indexOf(fid);
        for (let i = 0; i < av.SLOTS_PER_DAY; i++) {
          const h = hash(`${fid}|${date}|${i}`);
          const nearPreferred = i >= preferredIndex - 1 && i <= preferredIndex + 2;
          let status = 'available';
          if (nearPreferred) {
            if ((date.charCodeAt(9) + fIndex + i) % 9 === 0) status = 'occupied';
            else if ((date.charCodeAt(8) + fIndex * 3 + i) % 13 === 0) status = 'partially_occupied';
          } else if (h % 11 === 0) status = 'occupied';
          else if (h % 17 === 0) status = 'partially_occupied';
          slots.push({
            facilityId: String(fid),
            date,
            slotIndex: i,
            start: dt.toIsoLocal(date, av.FIRST_SLOT_MINUTES + i * av.SLOT_MINUTES),
            end: dt.toIsoLocal(date, av.FIRST_SLOT_MINUTES + (i + 1) * av.SLOT_MINUTES),
            status,
            source: DEMO_SOURCE,
            retrievedAt
          });
        }
      }
    }

    const imported = {
      source: DEMO_SOURCE,
      retrievedAt,
      slots,
      warnings: []
    };
    return {
      slots,
      imported,
      index: av.buildAvailabilityIndex(slots, facilities, dates),
      dates,
      facilities
    };
  }

  return { DEMO_SOURCE, buildDemo };
});
