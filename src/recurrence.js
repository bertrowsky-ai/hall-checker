(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RAUMFINDER = Object.assign(root.RAUMFINDER || {}, api);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const dt = (typeof require === 'function')
    ? require('./datetime.js')
    : (root.RAUMFINDER || {});

  function startOfWeek(dateStr) {
    return dt.addDays(dateStr, -dt.weekdayIndex(dateStr));
  }

  function generateIntervals(config) {
    const start = dt.parseIsoDate(config.startDate);
    const end = config.endDate ? dt.parseIsoDate(config.endDate) : null;
    const occurrences = config.occurrences ? Math.max(0, +config.occurrences) : null;
    const interval = Math.max(1, +(config.intervalWeeks || 1));
    const weekdays = (config.weekdays && config.weekdays.length)
      ? config.weekdays.map(Number)
      : [dt.weekdayIndex(start)];
    const excluded = new Set(config.excludedDates || []);
    if (!start) return [];

    const anchor = startOfWeek(start);
    const weeks = new Map();
    let cursor = start;
    const limit = end || dt.addDays(start, 365 * 5);
    let guard = 0;
    while (dt.diffDays(cursor, limit) >= 0 && guard++ < 2000) {
      const idx = dt.weekdayIndex(cursor);
      const weekNo = Math.floor(dt.diffDays(anchor, startOfWeek(cursor)) / 7);
      if (weekdays.includes(idx) && weekNo % interval === 0 && !excluded.has(cursor)) {
        if (!weeks.has(weekNo)) weeks.set(weekNo, []);
        weeks.get(weekNo).push(cursor);
      }
      cursor = dt.addDays(cursor, 1);
    }
    let out = [...weeks.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([week, dates]) => ({ week, dates }));
    if (occurrences !== null) out = out.slice(0, occurrences);
    return out.map((item, index) => Object.assign({ index }, item));
  }

  function generateDates(config) {
    return generateIntervals(config).reduce((all, item) => all.concat(item.dates), []);
  }

  function weekdayLabel(dateStr) {
    return dt.WEEKDAY_SHORT_DE[dt.weekdayIndex(dateStr)];
  }

  return { startOfWeek, generateDates, generateIntervals, weekdayLabel };
});
