(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RAUMFINDER = Object.assign(root.RAUMFINDER || {}, api);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const VIENNA = 'Europe/Vienna';
  const DAY_MS = 86400000;

  function pad2(n) { return String(n).padStart(2, '0'); }

  function formatDate(year, month, day) {
    return `${Number(year)}-${pad2(month)}-${pad2(day)}`;
  }

  function parseGermanDate(text) {
    const m = String(text).trim().match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    if (!m) return null;
    return formatDate(m[3], m[2], m[1]);
  }

  function parseIsoDate(text) {
    const m = String(text).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? formatDate(m[1], m[2], m[3]) : null;
  }

  function dateParts(dateStr) {
    const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) throw new Error(`Invalid date: ${dateStr}`);
    return { year: +m[1], month: +m[2], day: +m[3] };
  }

  function addDays(dateStr, n) {
    const p = dateParts(dateStr);
    const d = new Date(Date.UTC(p.year, p.month - 1, p.day + n));
    return formatDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }

  function diffDays(a, b) {
    const pa = dateParts(a), pb = dateParts(b);
    const ua = Date.UTC(pa.year, pa.month - 1, pa.day);
    const ub = Date.UTC(pb.year, pb.month - 1, pb.day);
    return Math.round((ub - ua) / DAY_MS);
  }

  function weekdayIndex(dateStr) {
    const p = dateParts(dateStr);
    return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  }

  const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const WEEKDAY_SHORT_DE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

  function formatMinutes(minutes) {
    const m = ((minutes % 1440) + 1440) % 1440;
    return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
  }

  function parseMinutes(text) {
    const m = String(text).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = +m[1], min = +m[2];
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }

  function viennaOffsetMinutes(dateStr, minutes) {
    const p = dateParts(dateStr);
    const probe = new Date(Date.UTC(p.year, p.month - 1, p.day, 12, 0, 0));
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: VIENNA,
      timeZoneName: 'shortOffset'
    }).formatToParts(probe);
    const tz = parts.find(x => x.type === 'timeZoneName');
    if (!tz) return 60;
    const m = tz.value.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
    if (!m) return 60;
    const sign = m[1] === '-' ? -1 : 1;
    return sign * ((+m[2]) * 60 + (+m[3] || 0));
  }

  function formatOffset(offsetMinutes) {
    const sign = offsetMinutes < 0 ? '-' : '+';
    const abs = Math.abs(offsetMinutes);
    return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
  }

  function toIsoLocal(dateStr, minutes) {
    const p = dateParts(dateStr);
    const local = formatMinutes(minutes);
    const offset = formatOffset(viennaOffsetMinutes(dateStr, minutes));
    return `${dateStr}T${local}:00${offset}`;
  }

  function dayRange(start, end) {
    const out = [];
    const n = diffDays(start, end);
    if (n < 0) return out;
    for (let i = 0; i <= n; i++) out.push(addDays(start, i));
    return out;
  }

  function monthRange(start, end) {
    const a = dateParts(start);
    const b = dateParts(end);
    if (a.year > b.year || (a.year === b.year && a.month > b.month)) return [];
    const out = [];
    let year = a.year;
    let month = a.month;
    while (year < b.year || (year === b.year && month <= b.month)) {
      out.push({ year: year, month: month - 1 });
      month += 1;
      if (month > 12) { month = 1; year += 1; }
    }
    return out;
  }

  return {
    VIENNA, DAY_MS, pad2, formatDate, parseGermanDate, parseIsoDate,
    dateParts, addDays, diffDays, weekdayIndex, WEEKDAY_NAMES,
    WEEKDAY_SHORT_DE, formatMinutes, parseMinutes, viennaOffsetMinutes,
    formatOffset, toIsoLocal, dayRange, monthRange
  };
});
