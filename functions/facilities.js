(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RAUMFINDER = Object.assign(root.RAUMFINDER || {}, api);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const FACILITIES = Object.freeze([
    { id: '15', name: 'Alle Räume', short: 'Alle' },
    { id: '16', name: 'Raum 1', short: '1' },
    { id: '17', name: 'Raum 2', short: '2' },
    { id: '18', name: 'Raum 3', short: '3' },
    { id: '19', name: 'Raum 4', short: '4' },
    { id: '20', name: 'Raum 5', short: '5' },
    { id: '22', name: 'Raum 6', short: '6' }
  ]);

  const FACILITY_BY_NAME = Object.freeze(
    Object.fromEntries(FACILITIES.map(f => [f.name.toLowerCase(), f]))
  );
  const FACILITY_BY_ID = Object.freeze(
    Object.fromEntries(FACILITIES.map(f => [f.id, f]))
  );

  function facilityName(id) {
    const f = FACILITY_BY_ID[String(id)];
    return f ? f.name : String(id);
  }

  return { FACILITIES, FACILITY_BY_NAME, FACILITY_BY_ID, facilityName };
});
