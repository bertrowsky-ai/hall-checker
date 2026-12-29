'use strict';

// Safety: this module only reads the occupancy calendar. It performs calendar
// navigation postbacks (ddlYearSelection / ddlMonthSelection) and never touches
// reservation submit controls or the "Nächster Schritt >>" link.

const https = require('https');
const av = require('./availability.js');

const DEFAULT_URL = 'https://reservierung.hagenberg.at/Reservation.aspx?RoomID=15&CategoryID=2';
const DEFAULT_ROOMS = ['16', '17', '18', '19', '20', '22'];
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const YEAR_TARGET = 'ctl00$ContentPlaceholder$ReservationRequestEditor$ddlYearSelection';
const MONTH_TARGET = 'ctl00$ContentPlaceholder$ReservationRequestEditor$ddlMonthSelection';
const YEAR_FIELD = YEAR_TARGET;
const MONTH_FIELD = MONTH_TARGET;

function decodeEntities(text) {
  return String(text)
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
  return m ? decodeEntities(m[1]) : null;
}

function hiddenFields(html) {
  const out = {};
  const re = /<input\b[^>]*type=["']hidden["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const name = attr(m[0], 'name');
    if (!name) continue;
    out[name] = attr(m[0], 'value') || '';
  }
  return out;
}

function roomFields(html) {
  const out = {};
  const re = /<input\b[^>]*RoomSelectionList[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const name = attr(m[0], 'name');
    const value = attr(m[0], 'value');
    if (name && value) out[value] = name;
  }
  return out;
}

function selectedOptionValue(html, fieldName) {
  const re = new RegExp(
    `<select\\b[^>]*name=["']${fieldName.replace(/\$/g, '\\$')}["'][^>]*>([\\s\\S]*?)<\\/select>`,
    'i'
  );
  const sel = html.match(re);
  if (!sel) return null;
  const options = sel[1].match(/<option\b[^>]*>/gi) || [];
  for (const tag of options) {
    if (/\bselected\b/i.test(tag)) return attr(tag, 'value');
  }
  return null;
}

function asMonth(value) {
  const m = /^(\d{4})-(\d{1,2})$/.exec(String(value || '').trim());
  if (!m) throw new Error(`Invalid month "${value}". Use YYYY-MM.`);
  const month = +m[2];
  if (month < 1 || month > 12) throw new Error(`Invalid month "${value}".`);
  return { year: +m[1], month };
}

function normalizeOptions(input) {
  const opts = {
    months: [],
    rooms: input.rooms && input.rooms.length ? input.rooms.map(String) : DEFAULT_ROOMS.slice(),
    url: input.url || DEFAULT_URL
  };
  if (input.months) {
    const list = Array.isArray(input.months) ? input.months : String(input.months).split(',');
    opts.months = list.map(s => asMonth(s)).filter(Boolean);
  } else if (input.from && input.to) {
    const start = asMonth(input.from);
    const end = asMonth(input.to);
    if (end.year < start.year || (end.year === start.year && end.month < start.month)) {
      throw new Error('--to must not be before --from.');
    }
    for (let year = start.year; year <= end.year; year++) {
      const first = year === start.year ? start.month : 1;
      const last = year === end.year ? end.month : 12;
      for (let month = first; month <= last; month++) opts.months.push({ year, month });
    }
  } else {
    throw new Error('Provide months or from/to.');
  }
  return opts;
}

function httpRequest(url, method, body, cookies, redirects) {
  const depth = redirects || 0;
  if (depth > 5) return Promise.reject(new Error('Too many redirects.'));
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const headers = {
      'User-Agent': USER_AGENT,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'de-AT,de;q=0.9,en;q=0.8'
    };
    if (method === 'POST') {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      headers['Content-Length'] = Buffer.byteLength(body || '');
    }
    if (cookies.size) {
      headers['Cookie'] = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    }
    const req = https.request(
      { hostname: target.hostname, path: target.pathname + target.search, method, headers },
      res => {
        for (const cookie of res.headers['set-cookie'] || []) {
          const m = /^([^=]+)=([^;]*)/.exec(cookie);
          if (m) cookies.set(m[1], m[2]);
        }
        const chunks = [];
        res.on('data', d => chunks.push(d));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            const next = new URL(res.headers.location, target).href;
            resolve(httpRequest(next, 'GET', null, cookies, depth + 1));
            return;
          }
          resolve({ status: res.statusCode, text });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function parseRoomLabels(html) {
  const table = html.match(
    /<table\b[^>]*id=["']RoomSelectionList["'][^>]*>([\s\S]*?)<\/table>/i
  );
  const scope = table ? table[1] : html;
  const labels = {};
  const inputs = scope.match(/<input\b[^>]*>/gi) || [];
  for (const input of inputs) {
    const id = attr(input, 'id');
    const value = attr(input, 'value');
    if (!id || !value) continue;
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const labelTag = scope.match(
      new RegExp(`<label\\b[^>]*for=["']${escaped}["'][^>]*>([\\s\\S]*?)<\\/label>`, 'i')
    );
    if (!labelTag) continue;
    const name = decodeEntities(labelTag[1].replace(/<[^>]*>/g, '')).trim();
    if (name) labels[value] = name;
  }
  return labels;
}

async function fetchRoomLabels(url) {
  const cookies = new Map();
  const response = await httpRequest(url || DEFAULT_URL, 'GET', null, cookies);
  if (response.status !== 200) throw new Error(`Initial GET failed with HTTP ${response.status}.`);
  return parseRoomLabels(response.text);
}

function postbackBody(html, eventTarget, year, month0, roomIds) {
  const rooms = roomFields(html);
  const body = Object.assign({}, hiddenFields(html));
  body[YEAR_FIELD] = String(year);
  body[MONTH_FIELD] = String(month0 || 0);
  for (const id of roomIds) {
    const field = rooms[String(id)];
    // ASP.NET checkboxes post their value attribute, not the word "on".
    if (field) body[field] = String(id);
  }
  body.__EVENTTARGET = eventTarget;
  body.__EVENTARGUMENT = '';
  body.__LASTFOCUS = '';
  return new URLSearchParams(body).toString();
}

async function generateAvailability(opts) {
  const cookies = new Map();
  let response = await httpRequest(opts.url, 'GET', null, cookies);
  if (response.status !== 200) throw new Error(`Initial GET failed with HTTP ${response.status}.`);
  let html = response.text;

  const imports = [];
  const allWarnings = [];

  // The original calendar tooltip collapses halls with the same status into a
  // single representative name. Reading all halls at once therefore cannot tell
  // whether an unlisted hall is free or merely equally occupied. Fetch each hall
  // separately so every slot is based on that hall's own tooltip.
  async function navigateToMonth(currentHtml, requested, roomIds, source) {
    let page = currentHtml;
    let currentYear = Number(selectedOptionValue(page, YEAR_FIELD));
    let currentMonth0 = Number(selectedOptionValue(page, MONTH_FIELD));
    const targetMonth0 = requested.month - 1;

    if (currentYear !== requested.year && Number.isFinite(currentYear)) {
      const yearBody = postbackBody(page, YEAR_TARGET, requested.year, currentMonth0, roomIds);
      response = await httpRequest(opts.url, 'POST', yearBody, cookies);
      if (response.status !== 200) throw new Error(`Year postback failed with HTTP ${response.status}.`);
      page = response.text;
      currentYear = Number(selectedOptionValue(page, YEAR_FIELD));
    }

    const monthBody = postbackBody(page, MONTH_TARGET, currentYear, targetMonth0, roomIds);
    response = await httpRequest(opts.url, 'POST', monthBody, cookies);
    if (response.status !== 200) throw new Error(`Month postback failed with HTTP ${response.status}.`);
    page = response.text;

    const actualYear = Number(selectedOptionValue(page, YEAR_FIELD));
    const actualMonth0 = Number(selectedOptionValue(page, MONTH_FIELD));
    if (actualYear !== requested.year || actualMonth0 !== targetMonth0) {
      allWarnings.push(
        `${source}: calendar returned ${actualYear}-${actualMonth0 + 1} instead of ${requested.year}-${requested.month}.`
      );
    }
    return page;
  }

  for (const requested of opts.months) {
    const monthKey = `${requested.year}-${String(requested.month).padStart(2, '0')}`;
    const monthSource = `Kalender ${monthKey}`;
    const monthSlots = [];
    let monthMeta = null;

    for (const roomId of opts.rooms) {
      const roomSource = `${monthSource}/room-${roomId}`;
      html = await navigateToMonth(html, requested, [roomId], roomSource);
      const parsed = av.parseReservationHtml(html, roomSource, new Date().toISOString());
      const actualRooms = (parsed.selectedRooms || []).slice().sort();
      if (actualRooms.length !== 1 || actualRooms[0] !== roomId) {
        allWarnings.push(`${roomSource}: requested room ${roomId} but parsed ${actualRooms.join(',') || 'none'}.`);
      }
      for (const warning of parsed.warnings || []) allWarnings.push(`${roomSource}: ${warning}`);
      if (!parsed.slots || !parsed.slots.length) {
        allWarnings.push(`${roomSource}: no slots were parsed.`);
      }

      if (!monthMeta) {
        monthMeta = {
          source: monthSource,
          retrievedAt: parsed.retrievedAt,
          year: parsed.year,
          month: parsed.month,
          fromDate: parsed.fromDate,
          toDate: parsed.toDate,
          rooms: (parsed.rooms || []).map(r => ({
            id: r.id,
            checked: opts.rooms.includes(r.id)
          })),
          selectedRooms: opts.rooms.slice()
        };
      }
      for (const slot of parsed.slots || []) {
        monthSlots.push({
          facilityId: slot.facilityId,
          date: slot.date,
          slotIndex: slot.slotIndex,
          status: slot.status
        });
      }
    }

    monthSlots.sort((a, b) =>
      a.date.localeCompare(b.date) ||
      a.facilityId.localeCompare(b.facilityId, undefined, { numeric: true }) ||
      a.slotIndex - b.slotIndex
    );
    imports.push(Object.assign({}, monthMeta, { slots: monthSlots }));
  }

  return {
    format: 'availability/v1',
    generatedAt: new Date().toISOString(),
    requestedMonths: opts.months,
    facilityIds: opts.rooms,
    imports,
    warnings: allWarnings
  };
}

module.exports = {
  DEFAULT_URL,
  DEFAULT_ROOMS,
  normalizeOptions,
  generateAvailability,
  parseRoomLabels,
  fetchRoomLabels
};
