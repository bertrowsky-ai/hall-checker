(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RAUMFINDER = Object.assign(root.RAUMFINDER || {}, api);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const FACILITIES = [
    { id: '15', name: 'Raum 15', short: '15' },
    { id: '16', name: 'Raum 16', short: '16' },
    { id: '17', name: 'Raum 17', short: '17' },
    { id: '18', name: 'Raum 18', short: '18' },
    { id: '19', name: 'Raum 19', short: '19' },
    { id: '20', name: 'Raum 20', short: '20' },
    { id: '22', name: 'Raum 22', short: '22' }
  ];

  const FACILITY_BY_ID = Object.freeze(
    Object.fromEntries(FACILITIES.map(f => [f.id, f]))
  );

  function facilityName(id) {
    const f = FACILITY_BY_ID[String(id)];
    return f ? f.name : String(id);
  }

  function setFacilityLabels(labels) {
    if (!labels || typeof labels !== 'object') return;
    for (const facility of FACILITIES) {
      const raw = labels[facility.id];
      const label = typeof raw === 'string' ? raw : (raw && raw.name);
      if (!label) continue;
      facility.name = String(label);
      facility.short = (raw && raw.short) ? String(raw.short) : String(label);
    }
  }

  return { FACILITIES, FACILITY_BY_ID, facilityName, setFacilityLabels };
});
