(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RAUMFINDER = Object.assign(root.RAUMFINDER || {}, api);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const dt = (typeof require === 'function')
    ? require('./datetime.js')
    : (root.RAUMFINDER || {});
  const rec = (typeof require === 'function')
    ? require('./recurrence.js')
    : (root.RAUMFINDER || {});
  const fac = (typeof require === 'function')
    ? require('./facilities.js')
    : (root.RAUMFINDER || {});

  function buildBookingSummary(schedule, config) {
    const lines = [
      'Vorbereitete Reservierungsanfrage (nichts abgesendet)',
      `Dauer: ${config.durationMinutes} Minuten`,
      `Zeitfenster: ${config.earliestStart}–${config.latestStart}`,
      ''
    ];
    for (const a of schedule.appointments) {
      lines.push(`${a.date} (${rec.weekdayLabel(a.date)}): ${fac.facilityName(a.facilityId)}, ${a.startTime}–${a.endTime}`);
    }
    if (schedule.skipped.length) {
      lines.push('', 'Nicht enthalten / ungeprüft:');
      for (const s of schedule.skipped) lines.push(`${s.date}: ${s.reason}`);
    }
    lines.push('', 'Bitte vor dem Buchen manuell prüfen und fortfahren.');
    return lines.join('\n');
  }

  return { buildBookingSummary };
});
