(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RAUMFINDER = Object.assign(root.RAUMFINDER || {}, api);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const dt = (typeof require === 'function')
    ? require('./datetime.js')
    : (root.RAUMFINDER || {});
  const fac = (typeof require === 'function')
    ? require('./facilities.js')
    : (root.RAUMFINDER || {});

  const SLOT_MINUTES = 30;
  const FIRST_SLOT_MINUTES = 7 * 60;
  const SLOTS_PER_DAY = 33;

  const STATUS_BY_CLASS = Object.freeze({
    status_Free: 'available',
    status_PreReservedPreparation: 'partially_occupied',
    status_PreReservedMainEvent: 'partially_occupied',
    status_OccupiedPreparation: 'occupied',
    status_OccupiedMainEvent: 'occupied'
  });

  const STATUS_LABELS = Object.freeze({
    available: 'frei',
    occupied: 'belegt',
    partially_occupied: 'teilweise',
    unknown: 'ungeprüft'
  });

  function decodeEntities(text) {
    const names = {
      amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
      uuml: 'ü', ouml: 'ö', auml: 'ä', Uuml: 'Ü', Ouml: 'Ö', Auml: 'Ä',
      szlig: 'ß'
    };
    return String(text)
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
      .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
      .replace(/&([a-zA-Z]+);/g, (s, name) => (name in names ? names[name] : s));
  }

  function attr(tag, name) {
    const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
    return m ? decodeEntities(m[1]) : null;
  }

  function selectedOption(html, selectId) {
    const re = new RegExp(
      `<select\\b[^>]*id=["']${selectId}["'][^>]*>([\\s\\S]*?)<\\/select>`,
      'i'
    );
    const sel = html.match(re);
    if (!sel) return null;
    const opt = sel[1].match(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi) || [];
    for (const o of opt) {
      if (/\bselected\s*=\s*["']?selected["']?/i.test(o)) {
        return {
          value: attr(o, 'value'),
          text: decodeEntities(o.replace(/^<option\b[^>]*>/i, '').replace(/<\/option>$/i, '').trim())
        };
      }
    }
    return null;
  }

  function spanText(html, spanId) {
    const m = html.match(new RegExp(
      `<span\\b[^>]*id=["']${spanId}["'][^>]*>([\\s\\S]*?)<\\/span>`,
      'i'
    ));
    return m ? decodeEntities(m[1].replace(/<[^>]+>/g, '').trim()) : null;
  }

  function parseRoomSelection(html) {
    const table = html.match(/<table\b[^>]*id=["'][^"']*RoomSelectionList["'][^>]*>([\s\S]*?)<\/table>/i);
    if (!table) return [];
    const inputs = table[1].match(/<input\b[^>]*\/>/gi) || [];
    const rooms = [];
    for (const tag of inputs) {
      const id = attr(tag, 'id');
      const value = attr(tag, 'value');
      if (!id || !value) continue;
      const labelRe = new RegExp(`<label\\b[^>]*for=["']${id}["'][^>]*>([\\s\\S]*?)<\\/label>`, 'i');
      const label = html.match(labelRe);
      rooms.push({
        id: value,
        name: label ? decodeEntities(label[1].replace(/<[^>]+>/g, '').trim()) : fac.facilityName(value),
        checked: /\bchecked\s*=\s*["']?checked["']?/i.test(tag)
      });
    }
    return rooms;
  }

  function displayStatus(value) {
    if (value === 'partially_occupied' || value === 'partial') return 'partial';
    if (value === 'available' || value === 'occupied') return value;
    return 'unknown';
  }

  function expandCompactImport(entry, data) {
    const dates = Array.isArray(entry.dates) ? entry.dates.map(String) : [];
    const ids = (Array.isArray(entry.facilityIds) ? entry.facilityIds
      : Array.isArray(data.facilityIds) ? data.facilityIds : []).map(String);
    const codes = (data && data.codes) || {
      a: 'available', o: 'occupied', p: 'partially_occupied', u: 'unknown'
    };
    const rows = Array.isArray(entry.rows) ? entry.rows : [];
    const source = (entry && entry.source) || 'Kalenderimport';
    const warnings = Array.isArray(entry.warnings) ? entry.warnings.map(String) : [];
    const slots = [];
    const expected = ids.length * dates.length;

    if (rows.length !== expected) {
      warnings.push(`${source}: erwartete ${expected} Statuszeilen, gefunden ${rows.length}.`);
    }

    ids.forEach((facilityId, fi) => {
      dates.forEach((date, di) => {
        const row = rows[fi * dates.length + di];
        if (typeof row !== 'string' || row.length !== SLOTS_PER_DAY) {
          warnings.push(`${source}: ${facilityId} am ${date} hat keine vollständige Statuszeile.`);
        }
        for (let slotIndex = 0; slotIndex < SLOTS_PER_DAY; slotIndex++) {
          const code = typeof row === 'string' ? row[slotIndex] : 'u';
          const status = Object.prototype.hasOwnProperty.call(codes, code) ? codes[code] : 'unknown';
          slots.push({ facilityId, date, slotIndex, status });
        }
      });
    });

    return Object.assign({}, entry, { slots, warnings });
  }

  function statusFromGerman(text) {
    const s = decodeEntities(text || '').toLowerCase();
    if (!s || s === 'frei') return 'available';
    if (s.includes('teilweise') || s.includes('reserv')) return 'partially_occupied';
    if (s.includes('belegt')) return 'occupied';
    return 'unknown';
  }

  function parseTitleEntries(title) {
    const parts = String(title || '').split(';');
    const entries = [];
    for (const raw of parts) {
      const m = raw.trim().match(/^(.+?)\s*\((.*)\)\s*$/);
      if (!m) continue;
      entries.push({ roomName: m[1].trim(), status: statusFromGerman(m[2]) });
    }
    return entries;
  }

  function overallStatusFromClass(className) {
    return STATUS_BY_CLASS[className] || 'unknown';
  }

  function statusForRoom(cellClass, title, roomName) {
    const entries = parseTitleEntries(title);
    if (entries.length) {
      const hit = entries.find(e => e.roomName.toLowerCase() === roomName.toLowerCase());
      // The original tooltip can collapse equal statuses into one representative
      // room, so an unlisted room is not confirmed free.
      return hit ? hit.status : 'unknown';
    }
    const overall = overallStatusFromClass(cellClass);
    if (overall === 'available') return 'available';
    // No room-level detail: never assume free.
    return 'unknown';
  }

  function parseReservationHtml(html, sourceName, retrievedAt) {
    const source = sourceName || 'imported.html';
    const fetched = retrievedAt || new Date().toISOString();
    const rooms = parseRoomSelection(html);
    const checked = rooms.filter(r => r.checked);
    const yearOpt = selectedOption(html, 'ContentPlaceholder_ReservationRequestEditor_ddlYearSelection');
    const monthOpt = selectedOption(html, 'ContentPlaceholder_ReservationRequestEditor_ddlMonthSelection');
    const year = yearOpt && /^\d{4}$/.test(yearOpt.value || '') ? +yearOpt.value : null;
    const month = monthOpt && monthOpt.value !== null && monthOpt.value !== ''
      ? (+monthOpt.value + 1)
      : null;
    const fromDate = dt.parseGermanDate(spanText(html, 'ContentPlaceholder_ReservationRequestEditor_lblFromDate') || '');
    const toDate = dt.parseGermanDate(spanText(html, 'ContentPlaceholder_ReservationRequestEditor_lblToDate') || '');
    const warnings = [];
    if (!checked.length) warnings.push('No checked rooms found; no availability was parsed.');
    if (year === null || month === null) warnings.push('Selected year/month could not be read.');
    if (!fromDate || !toDate) warnings.push('Displayed date range could not be read.');

    const slots = [];
    const rows = html.split(/<tr\b/i);
    for (const row of rows) {
      const dateCell = row.match(
        /<td\b[^>]*id=["']date_(\d{4})_(\d{1,2})_(\d{1,2})["'][^>]*>/i
      );
      if (!dateCell) continue;
      const date = dt.formatDate(dateCell[1], dateCell[2], dateCell[3]);
      const cells = [];
      const tdRe = /<td\b[^>]*?\/>|<td\b[^>]*>[\s\S]*?<\/td>/gi;
      let td;
      while ((td = tdRe.exec(row)) !== null) {
        const tag = td[0].match(/^<td\b[^>]*>/i);
        if (!tag) continue;
        const cls = attr(tag[0], 'class') || '';
        if (!cls.split(/\s+/).some(c => c.indexOf('status_') === 0)) continue;
        cells.push({
          className: cls.split(/\s+/).find(c => c.indexOf('status_') === 0),
          title: attr(tag[0], 'title') || ''
        });
      }
      if (cells.length !== SLOTS_PER_DAY) {
        warnings.push(`${date}: expected ${SLOTS_PER_DAY} status cells, found ${cells.length}.`);
      }
      cells.slice(0, SLOTS_PER_DAY).forEach((cell, index) => {
        const startMinutes = FIRST_SLOT_MINUTES + index * SLOT_MINUTES;
        const endMinutes = startMinutes + SLOT_MINUTES;
        for (const room of checked) {
          slots.push({
            facilityId: room.id,
            facilityName: room.name,
            date,
            slotIndex: index,
            start: dt.toIsoLocal(date, startMinutes),
            end: dt.toIsoLocal(date, endMinutes),
            startMinutes,
            endMinutes,
            status: statusForRoom(cell.className, cell.title, room.name),
            rawStatus: cell.className,
            rawTitle: cell.title,
            source,
            retrievedAt: fetched
          });
        }
      });
    }

    return {
      source,
      retrievedAt: fetched,
      year,
      month,
      fromDate,
      toDate,
      rooms,
      selectedRooms: checked.map(r => r.id),
      slots,
      warnings
    };
  }

  function mergeImports(imports) {
    const byKey = new Map();
    const sources = [];
    for (const imp of imports) {
      sources.push({ source: imp.source, retrievedAt: imp.retrievedAt, warnings: imp.warnings || [] });
      for (const slot of imp.slots || []) {
        const key = `${slot.facilityId}|${slot.date}|${slot.slotIndex}`;
        const prev = byKey.get(key);
        if (!prev || String(slot.retrievedAt) >= String(prev.retrievedAt)) byKey.set(key, slot);
      }
    }
    const slots = [...byKey.values()].sort((a, b) => {
      if (a.facilityId !== b.facilityId) return a.facilityId.localeCompare(b.facilityId);
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.slotIndex - b.slotIndex;
    });
    return {
      slots,
      sources,
      facilities: [...new Set(slots.map(s => s.facilityId))].sort(),
      dates: [...new Set(slots.map(s => s.date))].sort(),
      retrievedAt: sources.reduce((max, s) => (s.retrievedAt > max ? s.retrievedAt : max), '')
    };
  }

  function buildAvailabilityIndex(slots, facilityIds, dates) {
    const index = {};
    const facilities = facilityIds || [...new Set(slots.map(s => s.facilityId))];
    const wantedDates = dates || [...new Set(slots.map(s => s.date))];
    for (const fid of facilities) {
      index[fid] = {};
      for (const date of wantedDates) {
        index[fid][date] = new Array(SLOTS_PER_DAY).fill('unknown');
      }
    }
    for (const slot of slots) {
      if (!index[slot.facilityId] || !index[slot.facilityId][slot.date]) continue;
      if (slot.slotIndex < 0 || slot.slotIndex >= SLOTS_PER_DAY) continue;
      index[slot.facilityId][slot.date][slot.slotIndex] = slot.status;
    }
    return index;
  }

  function evaluateInterval(index, facilityId, date, startMinutes, durationMinutes, prepMinutes, cleanupMinutes, allowPartial) {
    const prep = Math.max(0, prepMinutes || 0);
    const cleanup = Math.max(0, cleanupMinutes || 0);
    const requiredStart = startMinutes - prep;
    const requiredEnd = startMinutes + durationMinutes + cleanup;
    const first = Math.floor((requiredStart - FIRST_SLOT_MINUTES) / SLOT_MINUTES);
    const last = Math.ceil((requiredEnd - FIRST_SLOT_MINUTES) / SLOT_MINUTES) - 1;
    const row = index && index[facilityId] && index[facilityId][date];
    const statuses = [];
    let unknown = false;
    let conflict = false;
    let partial = false;
    for (let i = first; i <= last; i++) {
      let status = 'unknown';
      if (i >= 0 && i < SLOTS_PER_DAY && row) status = row[i] || 'unknown';
      statuses.push({ index: i, status });
      if (status === 'unknown') unknown = true;
      else if (status === 'partially_occupied') {
        if (allowPartial) partial = true;
        else conflict = true;
      } else if (status !== 'available') conflict = true;
    }
    let state = 'available';
    if (unknown) state = 'unknown';
    else if (conflict) state = 'conflict';
    return {
      state,
      firstIndex: first,
      lastIndex: last,
      statuses,
      partial,
      requiredStart: dt.formatMinutes(requiredStart),
      requiredEnd: dt.formatMinutes(requiredEnd)
    };
  }

  function statusLabel(status) {
    return STATUS_LABELS[status] || STATUS_LABELS.unknown;
  }

  function neighborAvailability(index, facilityId, date, startMinutes, durationMinutes, radiusSlots) {
    const radius = Number.isFinite(radiusSlots) ? Math.max(0, Math.floor(radiusSlots)) : 4;
    const first = Math.round((startMinutes - FIRST_SLOT_MINUTES) / SLOT_MINUTES);
    const last = Math.max(first, Math.ceil((startMinutes + durationMinutes - FIRST_SLOT_MINUTES) / SLOT_MINUTES) - 1);
    const row = index && index[facilityId] && index[facilityId][date];
    const statusAt = i => (i >= 0 && i < SLOTS_PER_DAY && row && row[i]) ? row[i] : 'unknown';

    const from = Math.max(0, first - radius);
    const to = Math.min(SLOTS_PER_DAY - 1, last + radius);
    const slots = [];
    for (let i = from; i <= to; i++) {
      slots.push({
        index: i,
        startMinutes: FIRST_SLOT_MINUTES + i * SLOT_MINUTES,
        endMinutes: FIRST_SLOT_MINUTES + (i + 1) * SLOT_MINUTES,
        status: statusAt(i),
        selected: i >= first && i <= last
      });
    }

    let before = null;
    if (first - 1 >= 0) {
      const status = statusAt(first - 1);
      let start = first - 1;
      while (start > 0 && statusAt(start - 1) === status) start -= 1;
      before = {
        status,
        startIndex: start,
        endIndex: first - 1,
        startMinutes: FIRST_SLOT_MINUTES + start * SLOT_MINUTES,
        endMinutes: FIRST_SLOT_MINUTES + first * SLOT_MINUTES
      };
    }

    let after = null;
    if (last + 1 < SLOTS_PER_DAY) {
      const status = statusAt(last + 1);
      let end = last + 1;
      while (end < SLOTS_PER_DAY - 1 && statusAt(end + 1) === status) end += 1;
      after = {
        status,
        startIndex: last + 1,
        endIndex: end,
        startMinutes: FIRST_SLOT_MINUTES + (last + 1) * SLOT_MINUTES,
        endMinutes: FIRST_SLOT_MINUTES + (end + 1) * SLOT_MINUTES
      };
    }

    return {
      firstIndex: first,
      lastIndex: last,
      slots,
      before,
      after,
      beforeLabel: before ? `${statusLabel(before.status)} bis ${dt.formatMinutes(before.endMinutes)}` : 'Tagesanfang',
      afterLabel: after ? `${statusLabel(after.status)} ab ${dt.formatMinutes(after.startMinutes)}` : 'Tagesende'
    };
  }

  const NORMALIZED_STATUSES = new Set(['available', 'partially_occupied', 'occupied', 'unknown']);

  function normalizeJsonSlot(raw, fallback) {
    if (!raw || typeof raw !== 'object') return null;
    const facilityId = String(raw.facilityId == null ? '' : raw.facilityId);
    const date = String(raw.date == null ? '' : raw.date);
    const slotIndex = Number(raw.slotIndex);
    if (!facilityId || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= SLOTS_PER_DAY) {
      return null;
    }
    const originalStatus = String(raw.status || '').toLowerCase();
    let status = originalStatus;
    if (!NORMALIZED_STATUSES.has(status)) status = 'unknown';
    const startMinutes = FIRST_SLOT_MINUTES + slotIndex * SLOT_MINUTES;
    const endMinutes = startMinutes + SLOT_MINUTES;
    return {
      facilityId,
      facilityName: fac.facilityName(facilityId),
      date,
      slotIndex,
      start: raw.start || dt.toIsoLocal(date, startMinutes),
      end: raw.end || dt.toIsoLocal(date, endMinutes),
      startMinutes,
      endMinutes,
      status,
      rawStatus: raw.rawStatus || originalStatus || status,
      rawTitle: raw.rawTitle || '',
      source: raw.source || fallback.source,
      retrievedAt: raw.retrievedAt || fallback.retrievedAt
    };
  }

  function parseAvailabilityJson(input) {
    let data = input;
    if (typeof input === 'string') {
      try {
        data = JSON.parse(input);
      } catch (err) {
        throw new Error('JSON konnte nicht gelesen werden: ' + err.message);
      }
    }
    let entries;
    if (Array.isArray(data)) entries = data;
    else if (data && Array.isArray(data.imports)) entries = data.imports;
    else if (data && Array.isArray(data.slots)) entries = [data];
    else throw new Error('JSON enthält keine imports- oder slots-Liste.');

    if (data && data.format === 'availability/v2') {
      entries = (Array.isArray(data.imports) ? data.imports : [])
        .map(entry => expandCompactImport(entry, data));
    }

    const imports = [];
    const warnings = [];
    if (data && !Array.isArray(data) && Array.isArray(data.warnings)) {
      warnings.push(...data.warnings.map(w => String(w)));
    }

    entries.forEach((entry, idx) => {
      const fallback = {
        source: (entry && entry.source) || `Kalenderimport #${idx + 1}`,
        retrievedAt: (entry && entry.retrievedAt) || (data && data.generatedAt) || new Date().toISOString()
      };
      if (!entry || !Array.isArray(entry.slots)) {
        warnings.push(`${fallback.source}: keine slots-Liste.`);
        return;
      }
      const slots = [];
      const localWarnings = [];
      for (const raw of entry.slots) {
        const slot = normalizeJsonSlot(raw, fallback);
        if (slot) slots.push(slot);
        else localWarnings.push(`${fallback.source}: Slot mit ungültigen Feldern wurde verworfen.`);
      }
      for (const w of entry.warnings || []) localWarnings.push(String(w));
      imports.push({
        source: fallback.source,
        retrievedAt: fallback.retrievedAt,
        year: entry.year == null ? null : entry.year,
        month: entry.month == null ? null : entry.month,
        fromDate: entry.fromDate || null,
        toDate: entry.toDate || null,
        rooms: Array.isArray(entry.rooms) ? entry.rooms : [],
        selectedRooms: Array.isArray(entry.selectedRooms)
          ? entry.selectedRooms.map(String)
          : [...new Set(slots.map(s => s.facilityId))].sort(),
        slots,
        warnings: localWarnings
      });
      warnings.push(...localWarnings);
    });

    return { imports, warnings };
  }

  function parseAvailabilityBinary(input) {
    let buffer;
    if (input instanceof ArrayBuffer) buffer = input;
    else if (ArrayBuffer.isView(input)) buffer = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
    else throw new Error('Binäre Verfügbarkeitsdatei fehlt.');
    const view = new DataView(buffer);
    if (buffer.byteLength < 24) throw new Error('Binäre Verfügbarkeitsdatei ist unvollständig.');

    let magic = '';
    for (let i = 0; i < 4; i++) magic += String.fromCharCode(view.getUint8(i));
    if (magic !== 'HCA1') throw new Error('Unbekanntes Binärformat: ' + magic);
    const version = view.getUint16(4, true);
    if (version !== 1) throw new Error('Nicht unterstützte Binärversion: ' + version);

    const generatedAtSeconds = view.getUint32(6, true);
    const generatedAtMillis = view.getUint16(10, true);
    const facilityCount = view.getUint16(12, true);
    const dateCount = view.getUint16(14, true);
    const monthCount = view.getUint16(16, true);
    const warningCount = view.getUint16(18, true);
    let codeChars = '';
    for (let i = 0; i < 4; i++) codeChars += String.fromCharCode(view.getUint8(20 + i));
    const statusByCode = {
      a: 'available', o: 'occupied', p: 'partially_occupied', u: 'unknown'
    };
    const codes = codeChars.split('').map(ch => statusByCode[ch] || 'unknown');

    let offset = 24;
    const facilityIds = [];
    for (let i = 0; i < facilityCount; i++) {
      facilityIds.push(String(view.getUint16(offset, true)));
      offset += 2;
    }
    const dates = [];
    const pad = value => String(value).padStart(2, '0');
    for (let i = 0; i < dateCount; i++) {
      dates.push(`${view.getUint16(offset, true)}-${pad(view.getUint8(offset + 2))}-${pad(view.getUint8(offset + 3))}`);
      offset += 4;
    }
    const requestedMonths = [];
    for (let i = 0; i < monthCount; i++) {
      requestedMonths.push({ year: view.getUint16(offset, true), month: view.getUint8(offset + 2) });
      offset += 3;
    }
    const warnings = [];
    const decoder = new TextDecoder('utf-8');
    for (let i = 0; i < warningCount; i++) {
      const length = view.getUint16(offset, true);
      warnings.push(decoder.decode(new Uint8Array(buffer, offset + 2, length)));
      offset += 2 + length;
    }

    const rowBytes = Math.ceil(SLOTS_PER_DAY / 2);
    const expectedBytes = facilityCount * dateCount * rowBytes;
    if (buffer.byteLength - offset < expectedBytes) {
      throw new Error('Binäre Verfügbarkeitsdatei enthält nicht genug Statuszeilen.');
    }

    const index = {};
    for (const fid of facilityIds) {
      index[fid] = {};
      for (const date of dates) index[fid][date] = new Array(SLOTS_PER_DAY).fill('unknown');
    }
    for (let fi = 0; fi < facilityCount; fi++) {
      for (let di = 0; di < dateCount; di++) {
        const base = offset + (fi * dateCount + di) * rowBytes;
        const row = index[facilityIds[fi]][dates[di]];
        for (let slot = 0; slot < SLOTS_PER_DAY; slot++) {
          const byte = view.getUint8(base + Math.floor(slot / 2));
          const nibble = slot % 2 === 0 ? byte & 0x0f : byte >> 4;
          row[slot] = codes[nibble] || 'unknown';
        }
      }
    }

    return {
      format: 'availability/v3-binary',
      generatedAt: new Date(generatedAtSeconds * 1000 + generatedAtMillis).toISOString(),
      facilities: facilityIds,
      dates,
      requestedMonths,
      warnings,
      index
    };
  }

  return {
    SLOT_MINUTES, FIRST_SLOT_MINUTES, SLOTS_PER_DAY, STATUS_BY_CLASS,
    parseReservationHtml, parseAvailabilityJson, parseAvailabilityBinary, mergeImports, buildAvailabilityIndex,
    evaluateInterval, neighborAvailability, statusLabel, statusFromGerman, parseTitleEntries,
    expandCompactImport, displayStatus
  };
});
