(function () {
  'use strict';

  const H = window.RAUMFINDER;
  const $ = id => document.getElementById(id);
  const cache = H.createCache();

  const state = {
    imports: [],
    merged: null,
    index: null,
    demo: false,
    dataOrigin: null,
    dataUpdated: null,
    config: null,
    result: null,
    selected: null,
    edited: null,
    compare: new Set(),
    calMonth: null,
    calFacility: 'all',
    calDate: null,
    facilityLabelsReady: false
  };

  const clone = obj => JSON.parse(JSON.stringify(obj));

  const TIME_FIELDS = {
    earliestStart: '17:00',
    latestStart: '20:00',
    preferredStart: '18:00',
    latestFinish: '22:00'
  };

  const NUMBER_FIELDS = {
    duration: { fallback: 90, min: 30, max: 1440, step: 30 },
    intervalWeeks: { fallback: 1, min: 1, max: 8, step: 1 },
    occurrences: { fallback: 0, min: 0, max: 104, step: 1 },
    increment: { fallback: 30, min: 30, max: 480, step: 30 },
    prep: { fallback: 0, min: 0, max: 480, step: 30 },
    cleanup: { fallback: 0, min: 0, max: 480, step: 30 },
    allowMissing: { fallback: 0, min: 0, max: 52, step: 1 }
  };

  const TIME_GROUPS = [
    { label: 'Nacht', from: 0, to: 330 },
    { label: 'Morgen', from: 360, to: 690 },
    { label: 'Mittag', from: 720, to: 840 },
    { label: 'Nachmittag', from: 870, to: 1080 },
    { label: 'Abend', from: 1110, to: 1425 }
  ];

  function populateTimeSelects() {
    for (const id of Object.keys(TIME_FIELDS)) {
      const select = $(id);
      if (!select || select.options.length) continue;
      for (const group of TIME_GROUPS) {
        const optgroup = document.createElement('optgroup');
        optgroup.label = group.label;
        for (let minutes = group.from; minutes <= group.to; minutes += 30) {
          const value = H.formatMinutes(minutes);
          optgroup.appendChild(new Option(value, value));
        }
        select.appendChild(optgroup);
      }
    }
  }

  function snapTimeInput(id, fallback) {
    const minutes = H.parseMinutes($(id).value);
    if (minutes === null) {
      $(id).value = fallback;
      return fallback;
    }
    const rounded = Math.round(minutes / 30) * 30;
    const snapped = H.formatMinutes(Math.min(23 * 60 + 30, Math.max(0, rounded)));
    $(id).value = snapped;
    return snapped;
  }

  function normalizeNumberInput(id) {
    const rule = NUMBER_FIELDS[id];
    const raw = String($(id).value).trim();
    if (!raw) return rule.fallback;
    const parsed = Number(raw);
    const bounded = Number.isFinite(parsed) ? Math.min(rule.max, Math.max(rule.min, parsed)) : rule.fallback;
    const snapped = Math.min(rule.max, Math.max(rule.min, Math.round((bounded - rule.min) / rule.step) * rule.step + rule.min));
    $(id).value = String(snapped);
    return snapped;
  }

  function setStatus(message, kind) {
    const el = $('status');
    el.textContent = message;
    el.className = 'notice ' + (kind || 'ok');
  }

  function showTab(name) {
    for (const tab of document.querySelectorAll('nav.tabs button')) {
      tab.classList.toggle('active', tab.dataset.tab === name);
    }
    for (const id of ['search', 'calendar', 'results', 'editor', 'reservation']) {
      $('tab-' + id).classList.toggle('hidden', id !== name);
    }
  }

  function defaultForm() {
    const today = new Date();
    const iso = d => d.toISOString().slice(0, 10);
    const start = new Date(today.getTime() + 7 * 86400000);
    const end = new Date(today.getTime() + 91 * 86400000);
    $('startDate').value = iso(start);
    $('endDate').value = iso(end);
    $('occurrences').value = '';
    $('intervalWeeks').value = 1;
    $('duration').value = 90;
    $('earliestStart').value = '17:00';
    $('latestStart').value = '20:00';
    $('latestFinish').value = '22:00';
    $('preferredStart').value = '18:00';
    $('increment').value = 30;
    $('prep').value = 0;
    $('cleanup').value = 0;
    $('sameFacility').checked = false;
    $('sameWeekday').checked = false;
    $('sameStart').checked = false;
    $('requireFull').checked = true;
    $('allowMissing').value = 2;
    $('allowPartial').checked = false;
    $('excludedDates').value = '';
    setCheckedValues('facility', ['16', '17', '18']);
    setCheckedValues('weekday', ['1', '2', '3', '4']);
  }

  function setCheckedValues(name, values) {
    const wanted = new Set(values.map(String));
    for (const input of document.querySelectorAll(`input[name="${name}"]`)) {
      input.checked = wanted.has(String(input.value));
    }
  }

  function initControls() {
    const facilities = $('facilityChecks');
    for (const f of H.FACILITIES) {
      const label = document.createElement('label');
      label.className = 'check' + (state.facilityLabelsReady ? '' : ' pending');
      label.innerHTML = `<input type="checkbox" name="facility" value="${f.id}"${state.facilityLabelsReady ? '' : ' disabled'}> <span data-facility-name="${f.id}"></span>`;
      facilities.appendChild(label);
    }
    const weekdays = $('weekdayChecks');
    for (const w of [{ v: 1, n: 'Mo' }, { v: 2, n: 'Di' }, { v: 3, n: 'Mi' }, { v: 4, n: 'Do' }, { v: 5, n: 'Fr' }, { v: 6, n: 'Sa' }, { v: 0, n: 'So' }]) {
      const label = document.createElement('label');
      label.className = 'check';
      label.innerHTML = `<input type="checkbox" name="weekday" value="${w.v}"> ${w.n}`;
      weekdays.appendChild(label);
    }
    populateTimeSelects();
    defaultForm();

    const prefs = cache.loadPreferences();
    if (prefs.form) {
      for (const [id, value] of Object.entries(prefs.form)) {
        if (!$ (id)) continue;
        if (typeof value === 'boolean') $(id).checked = value;
        else $(id).value = value;
      }
    }

    for (const [id, fallback] of Object.entries(TIME_FIELDS)) {
      snapTimeInput(id, fallback);
      $(id).addEventListener('change', () => snapTimeInput(id, fallback));
    }
    for (const id of Object.keys(NUMBER_FIELDS)) {
      normalizeNumberInput(id);
      $(id).addEventListener('change', () => normalizeNumberInput(id));
    }

    for (const tab of document.querySelectorAll('nav.tabs button')) {
      tab.addEventListener('click', () => showTab(tab.dataset.tab));
    }
    $('searchForm').addEventListener('submit', ev => { ev.preventDefault(); runSearch(); });
    $('resetForm').addEventListener('click', () => { defaultForm(); setStatus('Formular zurückgesetzt.', 'ok'); });
    $('jsonInput').addEventListener('change', ev => importJsonFile(ev.target.files));
    $('annotationsInput').addEventListener('change', ev => importAnnotationsFile(ev.target.files));
    $('demoButton').addEventListener('click', loadDemo);
    $('clearImports').addEventListener('click', async () => {
      if (/^https?:$/.test(location.protocol)) {
        await autoLoadHostedData();
        return;
      }
      state.imports = [];
      state.merged = null;
      state.index = null;
      state.demo = false;
      state.dataOrigin = null;
      state.dataUpdated = null;
      state.calMonth = null;
      state.calDate = null;
      renderDataSummary();
      renderCalendar();
      setStatus('Geladene Verfügbarkeiten entfernt. Optional eine Datei auswählen.', 'ok');
    });
    $('calPrev').addEventListener('click', () => shiftCalendarMonth(-1));
    $('calNext').addEventListener('click', () => shiftCalendarMonth(1));
    $('calToday').addEventListener('click', () => jumpCalendarToToday());
    $('calFacility').addEventListener('change', ev => { state.calFacility = ev.target.value; renderCalendar(); });
    $('filterFull').addEventListener('change', renderResults);
    $('filterNoHallChange').addEventListener('change', renderResults);
    $('filterConflicts').addEventListener('change', renderResults);
    $('sortBy').addEventListener('change', renderResults);
    $('rerunButton').addEventListener('click', () => { showTab('search'); $('searchForm').requestSubmit(); });
    $('backToResults').addEventListener('click', () => showTab('results'));
    $('copySummary').addEventListener('click', copySummary);
  }

  function applyFacilityLabels() {
    state.facilityLabelsReady = true;
    document.querySelectorAll('[data-facility-name]').forEach(el => {
      el.textContent = H.facilityName(el.dataset.facilityName);
    });
    document.querySelectorAll('input[name="facility"]').forEach(input => { input.disabled = false; });
    document.querySelectorAll('.facility-chips .check.pending').forEach(el => el.classList.remove('pending'));
    const hint = $('facilityHint');
    if (hint) hint.hidden = true;
    if (state.result) {
      renderResults();
      renderEditor();
      renderReservation();
    }
  }

  function readConfig() {
    const checked = name => [...document.querySelectorAll(`input[name="${name}"]:checked`)].map(i => i.value);
    return {
      facilityIds: checked('facility'),
      weekdays: checked('weekday').map(Number),
      preferredFacilityIds: checked('facility'),
      startDate: $('startDate').value,
      endDate: $('endDate').value,
      occurrences: normalizeNumberInput('occurrences'),
      intervalWeeks: normalizeNumberInput('intervalWeeks'),
      durationMinutes: normalizeNumberInput('duration'),
      earliestStart: snapTimeInput('earliestStart', TIME_FIELDS.earliestStart),
      latestStart: snapTimeInput('latestStart', TIME_FIELDS.latestStart),
      latestFinish: snapTimeInput('latestFinish', TIME_FIELDS.latestFinish),
      preferredStart: snapTimeInput('preferredStart', TIME_FIELDS.preferredStart),
      incrementMinutes: normalizeNumberInput('increment'),
      prepMinutes: normalizeNumberInput('prep'),
      cleanupMinutes: normalizeNumberInput('cleanup'),
      sameFacility: $('sameFacility').checked,
      sameWeekday: $('sameWeekday').checked,
      sameStart: $('sameStart').checked,
      requireFullCoverage: $('requireFull').checked,
      allowMissing: normalizeNumberInput('allowMissing'),
      allowPartial: $('allowPartial').checked,
      excludedDates: $('excludedDates').value.split(/[,;\s]+/).map(s => H.parseIsoDate(s)).filter(Boolean),
      resultLimit: 12
    };
  }

  function saveForm(config) {
    const form = {};
    for (const id of ['startDate', 'endDate', 'occurrences', 'intervalWeeks', 'duration', 'earliestStart', 'latestStart', 'latestFinish', 'preferredStart', 'increment', 'prep', 'cleanup', 'sameFacility', 'sameWeekday', 'sameStart', 'requireFull', 'allowMissing', 'allowPartial', 'excludedDates']) {
      form[id] = typeof $(id).checked === 'boolean' ? $(id).checked : $(id).value;
    }
    cache.savePreferences({ form });
  }

  function formatDateRange(bounds) {
    if (!bounds) return '–';
    const fmt = new Intl.DateTimeFormat('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric' });
    return `${fmt.format(new Date(bounds.start + 'T00:00:00'))} – ${fmt.format(new Date(bounds.end + 'T00:00:00'))}`;
  }

  function formatTimestamp(iso) {
    if (!iso) return '–';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '–';
    return new Intl.DateTimeFormat('de-AT', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(date);
  }

  function latestRetrievedAt(imported) {
    const times = imported.map(imp => imp.retrievedAt).filter(Boolean).sort();
    return times[times.length - 1] || null;
  }

  function renderDataSummary() {
    const bounds = dataBounds();
    $('dataRange').textContent = formatDateRange(bounds);
    $('dataUpdated').textContent = formatTimestamp(state.dataUpdated);
    const badge = $('modeBadge');
    if (state.demo) {
      badge.textContent = 'Demo-Daten';
      badge.className = 'badge demo';
      $('dataOrigin').textContent = 'Demo (synthetisch)';
      return;
    }
    if (!state.merged || !state.merged.dates || !state.merged.dates.length) {
      badge.textContent = 'Keine Daten';
      badge.className = 'badge';
      $('dataOrigin').textContent = '–';
      return;
    }
    const hosted = state.dataOrigin === 'hosted';
    badge.textContent = hosted ? 'Automatisch geladen' : 'Manuell geladen';
    badge.className = 'badge';
    $('dataOrigin').textContent = hosted ? 'Automatisch von dieser Site' : 'Manuell ausgewählte Datei';
  }

  function isoLocalDate(date) {
    const p = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
  }

  function dataBounds() {
    if (!state.merged || !state.merged.dates || !state.merged.dates.length) return null;
    const dates = state.merged.dates.slice().sort();
    return { start: dates[0], end: dates[dates.length - 1] };
  }

  function alignFormToData() {
    const bounds = dataBounds();
    if (!bounds) return { bounds: null, changed: false };
    const today = isoLocalDate(new Date());
    const clamp = value => value < bounds.start ? bounds.start : value > bounds.end ? bounds.end : value;
    const previousStart = $('startDate').value;
    const previousEnd = $('endDate').value;
    let start = previousStart ? clamp(previousStart) : (today >= bounds.start && today <= bounds.end ? today : bounds.start);
    let end = previousEnd ? clamp(previousEnd) : bounds.end;
    if (end < start) end = bounds.end;
    $('startDate').value = start;
    $('endDate').value = end;
    return { bounds, changed: start !== previousStart || end !== previousEnd };
  }

  function resetCalendarForData() {
    const bounds = dataBounds();
    if (!bounds) {
      state.calMonth = null;
      state.calDate = null;
      return;
    }
    const todayMonth = isoLocalDate(new Date()).slice(0, 7);
    const month = todayMonth >= bounds.start.slice(0, 7) && todayMonth <= bounds.end.slice(0, 7)
      ? todayMonth
      : bounds.start.slice(0, 7);
    state.calMonth = { year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) };
    state.calDate = null;
  }

  function applyImports(imported, warnings, options) {
    const opts = options || {};
    state.demo = false;
    state.imports = imported;
    state.dataOrigin = opts.origin || 'manual';
    state.dataUpdated = opts.updatedAt || latestRetrievedAt(imported);
    if (imported.length) {
      state.merged = H.mergeImports(imported);
      state.index = H.buildAvailabilityIndex(state.merged.slots, state.merged.facilities, state.merged.dates);
      const aligned = alignFormToData();
      resetCalendarForData();
      const bounds = dataBounds();
      const parts = [
        state.dataOrigin === 'hosted' ? 'Automatisch geladene Verfügbarkeiten bereit.' : 'Manuell geladene Verfügbarkeiten bereit.'
      ];
      if (bounds) parts.push(`Zeitraum ${formatDateRange(bounds)}.`);
      if (state.dataUpdated) parts.push(`Stand ${formatTimestamp(state.dataUpdated)}.`);
      if (aligned.changed) parts.push('Suchzeitraum auf verfügbare Daten begrenzt.');
      if (warnings.length) parts.push('Hinweise: ' + warnings.slice(0, 3).join(' | '));
      setStatus(parts.join(' '), warnings.length ? 'warn' : 'ok');
    } else {
      state.merged = null;
      state.index = null;
      state.calMonth = null;
      state.calDate = null;
      setStatus('Keine Daten konnten gelesen werden. ' + warnings.join(' | '), 'danger');
    }
    renderDataSummary();
    renderCalendar();
  }

  function applyBinaryData(data) {
    state.demo = false;
    state.imports = [];
    state.dataOrigin = 'hosted';
    state.dataUpdated = data.generatedAt;
    state.merged = {
      sources: [{ source: 'Kalenderimport' }],
      facilities: data.facilities,
      dates: data.dates,
      slots: []
    };
    state.index = data.index;
    alignFormToData();
    resetCalendarForData();
    const bounds = dataBounds();
    const parts = ['Automatisch geladene Verfügbarkeiten bereit.'];
    if (bounds) parts.push(`Zeitraum ${formatDateRange(bounds)}.`);
    if (state.dataUpdated) parts.push(`Stand ${formatTimestamp(state.dataUpdated)}.`);
    if (data.warnings && data.warnings.length) parts.push('Hinweise: ' + data.warnings.slice(0, 3).join(' | '));
    setStatus(parts.join(' '), data.warnings && data.warnings.length ? 'warn' : 'ok');
    renderDataSummary();
    renderCalendar();
  }

  function calendarFacilityIds() {
    if (!state.merged) return [];
    if (state.calFacility === 'all') return state.merged.facilities.slice();
    return state.merged.facilities.includes(state.calFacility) ? [state.calFacility] : [];
  }

  function refreshCalendarFacilities() {
    const select = $('calFacility');
    select.textContent = '';
    const all = document.createElement('option');
    all.value = 'all';
    all.textContent = 'Alle Räume';
    select.appendChild(all);
    if (state.merged) {
      for (const fid of state.merged.facilities) {
        const option = document.createElement('option');
        option.value = fid;
        option.dataset.facilityName = fid;
        const facility = H.FACILITIES.find(f => f.id === fid);
        option.textContent = facility ? facility.name : fid;
        select.appendChild(option);
      }
    }
    const valid = state.calFacility === 'all' || (state.merged && state.merged.facilities.includes(state.calFacility));
    select.value = valid ? state.calFacility : 'all';
    state.calFacility = select.value;
  }

  function calendarCount(date) {
    const counts = { available: 0, occupied: 0, partial: 0, unknown: 0, hasData: false };
    for (const fid of calendarFacilityIds()) {
      const row = state.index && state.index[fid] && state.index[fid][date];
      if (!row) continue;
      counts.hasData = true;
      for (const value of row) {
        if (value === 'available') counts.available++;
        else if (value === 'occupied') counts.occupied++;
        else if (value === 'partially_occupied') counts.partial++;
        else counts.unknown++;
      }
    }
    return counts;
  }

  function inSearchRange(date) {
    return !!state.config && date >= state.config.startDate && date <= state.config.endDate;
  }

  function sourceForDate(date) {
    if (!state.merged) return '';
    const sources = new Set();
    for (const slot of state.merged.slots) {
      if (slot.date === date && slot.source) sources.add(slot.source);
    }
    return [...sources].join(' | ');
  }

  function shiftCalendarMonth(delta) {
    if (!state.calMonth) return;
    let year = state.calMonth.year;
    let month = state.calMonth.month + delta;
    while (month < 1) { month += 12; year -= 1; }
    while (month > 12) { month -= 12; year += 1; }
    state.calMonth = { year, month };
    state.calDate = null;
    renderCalendar();
  }

  function jumpCalendarToToday() {
    const bounds = dataBounds();
    if (!bounds) return;
    const today = isoLocalDate(new Date());
    const month = today.slice(0, 7) >= bounds.start.slice(0, 7) && today.slice(0, 7) <= bounds.end.slice(0, 7)
      ? today.slice(0, 7)
      : bounds.start.slice(0, 7);
    state.calMonth = { year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) };
    state.calDate = today >= bounds.start && today <= bounds.end ? today : null;
    renderCalendar();
  }

  function worstStatus(values) {
    const list = values.filter(Boolean).map(H.displayStatus);
    if (!list.length) return 'unknown';
    if (list.includes('occupied')) return 'occupied';
    if (list.includes('partial')) return 'partial';
    if (list.every(v => v === 'available')) return 'available';
    return 'unknown';
  }

  function segmentsFor(row) {
    if (!row) return [{ start: 0, end: 33, status: 'no-data' }];
    const out = [];
    for (let i = 0; i < 33; i++) {
      const status = H.displayStatus(row[i]);
      const last = out[out.length - 1];
      if (last && last.status === status) last.end = i + 1;
      else out.push({ start: i, end: i + 1, status });
    }
    return out;
  }

  function aggregateRow(date) {
    const ids = state.merged ? state.merged.facilities : [];
    const row = new Array(33).fill('unknown');
    for (let i = 0; i < 33; i++) {
      row[i] = worstStatus(ids.map(fid => state.index[fid] && state.index[fid][date] && state.index[fid][date][i]));
    }
    return row;
  }

  function slotLabel(index) {
    const minutes = 7 * 60 + index * 30;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }

  function renderCalendarDetail() {
    const host = $('calDetail');
    host.textContent = '';
    if (!state.calDate || !state.index || !calendarFacilityIds().length) {
      const p = document.createElement('p');
      p.className = 'empty';
      p.textContent = 'Tag auswählen, um Zeitfenster zu prüfen.';
      host.appendChild(p);
      return;
    }
    const date = state.calDate;
    const counts = calendarCount(date);
    const heading = document.createElement('h3');
    heading.textContent = `${date} (${H.weekdayLabel(date)})`;
    host.appendChild(heading);
    const summary = document.createElement('div');
    summary.className = 'detail-summary';
    const parts = [`${counts.available} bestätigt frei`, `${counts.occupied} belegt`, `${counts.partial} teilweise`, `${counts.unknown} ungeprüft`];
    if (!counts.hasData) parts.push('keine importierten Daten für diesen Tag');
    const source = sourceForDate(date);
    if (source) parts.push(`Quelle: ${source}`);
    summary.textContent = parts.join(' · ');
    host.appendChild(summary);

    const note = document.createElement('p');
    note.className = 'hint';
    note.textContent = 'Gleiche 30-Minuten-Status sind zu Balken zusammengefasst. Ungeprüft heißt: keine verlässlichen Daten im Import – nie als frei verwenden.';
    host.appendChild(note);

    const gridScroll = document.createElement('div');
    gridScroll.className = 'hour-grid-scroll';
    const grid = document.createElement('div');
    grid.className = 'hour-grid';
    const corner = document.createElement('div');
    corner.style.gridColumn = '1';
    corner.style.gridRow = '1';
    grid.appendChild(corner);
    for (let i = 0; i < 33; i++) {
      const head = document.createElement('div');
      head.className = 'hour-head';
      head.style.gridColumn = String(i + 2);
      head.style.gridRow = '1';
      head.textContent = i % 2 === 0 ? slotLabel(i) : '';
      grid.appendChild(head);
    }
    const rows = [];
    if (state.calFacility === 'all') {
      rows.push({ name: 'Sammelansicht', fid: null, row: aggregateRow(date) });
    }
    for (const fid of calendarFacilityIds()) {
      const facility = H.FACILITIES.find(f => f.id === fid);
      rows.push({
        name: facility ? facility.name : fid,
        fid,
        row: state.index[fid] && state.index[fid][date]
      });
    }
    const meaning = {
      available: 'bestätigt frei',
      occupied: 'belegt',
      partial: 'teilweise belegt',
      unknown: 'ungeprüft – keine bestätigten Daten',
      'no-data': 'keine importierten Daten'
    };
    const short = { available: 'frei', occupied: 'belegt', partial: 'teilweise', unknown: 'ungeprüft', 'no-data': 'keine Daten' };
    const rangeList = document.createElement('div');
    rangeList.className = 'range-summary';

    rows.forEach((item, rowIndex) => {
      const gridRow = String(rowIndex + 2);
      const label = document.createElement('div');
      label.className = 'row-label';
      label.style.gridColumn = '1';
      label.style.gridRow = gridRow;
      if (item.fid) label.dataset.facilityName = item.fid;
      label.textContent = item.name;
      grid.appendChild(label);

      const segments = segmentsFor(item.row);
      segments.forEach(seg => {
        const cell = document.createElement('div');
        cell.className = `hour-cell segment ${seg.status}`;
        cell.style.gridColumn = `${seg.start + 2} / span ${seg.end - seg.start}`;
        cell.style.gridRow = gridRow;
        cell.title = `${item.name} · ${date} · ${slotLabel(seg.start)}–${slotLabel(seg.end)}: ${meaning[seg.status]}`;
        if (seg.end - seg.start >= 3) cell.textContent = short[seg.status];
        grid.appendChild(cell);
      });

      const line = document.createElement('div');
      line.className = 'range-row';
      const lineLabel = document.createElement('span');
      lineLabel.className = 'range-label';
      if (item.fid) lineLabel.dataset.facilityName = item.fid;
      lineLabel.textContent = item.name;
      const chips = document.createElement('span');
      chips.className = 'chips';
      segments.forEach(seg => {
        const chip = document.createElement('span');
        chip.className = `chip ${seg.status}`;
        chip.textContent = `${slotLabel(seg.start)}–${slotLabel(seg.end)} ${short[seg.status]}`;
        chips.appendChild(chip);
      });
      line.appendChild(lineLabel);
      line.appendChild(chips);
      rangeList.appendChild(line);
    });

    gridScroll.appendChild(grid);
    for (let i = 0; i < 33; i += 2) {
      const tick = document.createElement('div');
      tick.className = 'hour-tick';
      tick.style.gridColumn = String(i + 2);
      tick.style.gridRow = '2 / -1';
      grid.appendChild(tick);
    }

    host.appendChild(gridScroll);
    host.appendChild(rangeList);
  }

  function renderCalendar() {
    refreshCalendarFacilities();
    const host = $('calMonth');
    const label = $('calMonthLabel');
    host.textContent = '';
    if (!state.merged || !state.calMonth) {
      label.textContent = '–';
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = 'Keine Verfügbarkeiten geladen.';
      host.appendChild(empty);
      renderCalendarDetail();
      return;
    }

    const { year, month } = state.calMonth;
    label.textContent = new Intl.DateTimeFormat('de-AT', { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
    const weekdays = document.createElement('div');
    weekdays.className = 'cal-weekdays';
    for (const name of ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']) {
      const el = document.createElement('div');
      el.textContent = name;
      weekdays.appendChild(el);
    }
    host.appendChild(weekdays);

    const firstWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7;
    const dayCount = new Date(year, month, 0).getDate();
    let week = document.createElement('div');
    week.className = 'cal-week';
    for (let i = 0; i < firstWeekday; i++) {
      const blank = document.createElement('div');
      blank.className = 'cal-cell empty-day';
      week.appendChild(blank);
    }
    for (let day = 1; day <= dayCount; day++) {
      const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const counts = calendarCount(date);
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cal-cell';
      if (!counts.hasData) cell.classList.add('no-data');
      if (inSearchRange(date)) cell.classList.add('in-range');
      if (state.calDate === date) cell.classList.add('selected');
      cell.title = `${date}: ${counts.available} frei, ${counts.occupied} belegt, ${counts.partial} teilweise, ${counts.unknown} ungeprüft`;

      const number = document.createElement('span');
      number.className = 'day-num';
      number.textContent = String(day);
      cell.appendChild(number);
      const count = document.createElement('span');
      count.className = 'day-count';
      count.textContent = counts.hasData ? `${counts.available} frei` : 'keine Daten';
      cell.appendChild(count);
      const bar = document.createElement('div');
      bar.className = 'day-bar';
      const total = counts.available + counts.occupied + counts.partial + counts.unknown;
      if (total) {
        for (const key of ['available', 'occupied', 'partial', 'unknown']) {
          if (!counts[key]) continue;
          const segment = document.createElement('i');
          segment.className = key;
          segment.style.width = `${counts[key] / total * 100}%`;
          bar.appendChild(segment);
        }
      }
      cell.appendChild(bar);
      cell.addEventListener('click', () => { state.calDate = date; renderCalendar(); });
      week.appendChild(cell);
      if ((firstWeekday + day) % 7 === 0) {
        host.appendChild(week);
        week = document.createElement('div');
        week.className = 'cal-week';
      }
    }
    if (week.children.length) host.appendChild(week);
    renderCalendarDetail();
  }

  async function importJsonFile(fileList) {
    const file = fileList && fileList[0];
    if (!file) return;
    setStatus(`Lese ${file.name} …`, 'ok');
    try {
      const text = await file.text();
      const parsed = H.parseAvailabilityJson(text);
      applyImports(parsed.imports, parsed.warnings, { origin: 'manual' });
    } catch (err) {
      setStatus('JSON-Import fehlgeschlagen: ' + err.message, 'danger');
    }
    $('jsonInput').value = '';
  }

  function applyAnnotationData(data) {
    H.setFacilityLabels(data.facilities || data.rooms || data);
    applyFacilityLabels();
  }

  async function importAnnotationsFile(files) {
    const file = files && files[0];
    if (!file) return;
    try {
      applyAnnotationData(JSON.parse(await file.text()));
      setStatus('Raumbezeichnungen aus Datei geladen.', 'ok');
    } catch (err) {
      setStatus('Raumbezeichnungen konnten nicht gelesen werden: ' + err.message, 'danger');
    }
    $('annotationsInput').value = '';
  }

  async function loadAnnotations() {
    if (!/^https?:$/.test(location.protocol)) {
      const hint = $('facilityHint');
      if (hint) hint.textContent = 'Lokale Datei: annotations.json im optionalen Bereich auswählen, um die Räume freizuschalten.';
      return;
    }
    try {
      const response = await fetch('annotations.json');
      if (!response.ok) return;
      applyAnnotationData(await response.json());
    } catch (err) {
      const hint = $('facilityHint');
      if (hint) hint.textContent = 'Raumbezeichnungen konnten nicht geladen werden.';
      setStatus('Raumbezeichnungen konnten nicht geladen werden: ' + err.message, 'warn');
    }
  }

  async function autoLoadHostedData() {
    if (!/^https?:$/.test(location.protocol)) {
      setStatus('Lokale Datei: Verfügbarkeiten im optionalen Bereich auswählen.', 'ok');
      return;
    }
    setStatus('Lade Verfügbarkeiten von dieser Site …', 'ok');
    try {
      const response = await fetch('availability.bin');
      if (response.ok) {
        applyBinaryData(H.parseAvailabilityBinary(await response.arrayBuffer()));
        return;
      }
    } catch (_) {}
    try {
      const response = await fetch('availability.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const parsed = H.parseAvailabilityJson(await response.text());
      applyImports(parsed.imports, parsed.warnings, { origin: 'hosted' });
    } catch (err) {
      setStatus('Automatisches Laden nicht möglich: ' + err.message + '. Optional eine Datei auswählen.', 'warn');
    }
  }

  function loadDemo() {
    const config = readConfig();
    const demo = H.buildDemo(config);
    state.demo = true;
    state.imports = [demo.imported];
    state.merged = { sources: [{ source: H.DEMO_SOURCE }], facilities: demo.facilities, dates: demo.dates, slots: demo.slots };
    state.index = demo.index;
    state.dataOrigin = 'demo';
    state.dataUpdated = null;
    state.result = null;
    state.selected = null;
    state.edited = null;
    resetCalendarForData();
    renderDataSummary();
    renderCalendar();
    setStatus('Demo-Modus aktiv: synthetische Daten. Keine echten Verfügbarkeiten!', 'warn');
  }

  function runSearch() {
    const config = readConfig();
    state.config = config;
    saveForm(config);
    if (!config.facilityIds.length) {
      setStatus('Bitte mindestens einen Raum auswählen.', 'danger');
      return;
    }
    if (!config.startDate || !config.endDate) {
      setStatus('Bitte Start- und Enddatum angeben.', 'danger');
      return;
    }
    let index = state.index;
    if (state.demo) {
      const demo = H.buildDemo(config);
      state.index = demo.index;
      state.merged = { sources: [{ source: H.DEMO_SOURCE }], facilities: demo.facilities, dates: demo.dates, slots: demo.slots };
      index = demo.index;
    } else if (!index) {
      setStatus('Keine Verfügbarkeiten geladen. Bitte zuerst availability.json auswählen oder Demo-Modus starten.', 'danger');
      showTab('search');
      return;
    }
    state.result = H.optimize(config, index);
    state.selected = null;
    state.edited = null;
    state.compare.clear();
    if (!state.result.dates.length) {
      setStatus('Für die gewählten Regeln wurden keine Termine erzeugt.', 'danger');
    } else if (!state.result.schedules.length) {
      setStatus('Keine zulässigen Vorschläge gefunden. Harte Vorgaben prüfen.', 'warn');
    } else {
      setStatus(`${state.result.schedules.length} Vorschläge gefunden.`, 'ok');
    }
    const bounds = dataBounds();
    if (!state.demo && bounds && (config.startDate < bounds.start || config.endDate > bounds.end)) {
      setStatus($('status').textContent + ` Achtung: Der Suchzeitraum liegt teilweise außerhalb der importierten Daten (${bounds.start} – ${bounds.end}).`, 'warn');
    }
    renderCalendar();
    renderResults();
    showTab('results');
  }

  function intervalTimelineHtml(intervals, schedule, excluded) {
    if (!intervals || !intervals.length) return '';
    return '<div class="timeline"><div class="dots">' + intervals.map(interval => {
      const appointment = schedule.appointments.find(a => a.intervalIndex === interval.index);
      const skipped = schedule.skipped.find(s => s.intervalIndex === interval.index);
      let state = 'unknown';
      let date = interval.dates[0];
      let detail = 'Kein bestätigter Termin';
      if (appointment) {
        date = appointment.date;
        state = appointment.state === 'available' ? 'available' : appointment.state === 'conflict' ? 'conflict' : 'unknown';
        detail = `${appointment.facilityName}, ${appointment.startTime}–${appointment.endTime}`;
      } else if (skipped) {
        date = skipped.date;
        state = skipped.reason === 'unknown' ? 'unknown' : 'conflict';
        detail = `Nicht enthalten: ${skipped.reason}`;
      } else if (excluded.includes(date)) state = 'excluded';
      const label = `${interval.index + 1}`;
      return `<button type="button" class="dot ${state}" data-date="${date}" title="Termin ${interval.index + 1} · ${date}\n${detail}" aria-label="Termin ${interval.index + 1}: ${detail}">${label}</button>`;
    }).join('') + '</div></div>';
  }

  function countSummary(items, getKey, getLabel, options) {
    const opts = options || {};
    const counts = new Map();
    for (const item of items) {
      const key = getKey(item);
      if (key === undefined || key === null || key === '') continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const keys = [...counts.keys()];
    if (opts.order) keys.sort((a, b) => opts.order.indexOf(a) - opts.order.indexOf(b));
    const rawLabels = keys.map(key => getLabel(key));
    if (!rawLabels.length) return '–';
    if (rawLabels.length === 1) return rawLabels[0];
    const labels = rawLabels.map((label, i) => {
      const n = counts.get(keys[i]);
      return n > 1 ? `${label} (${n}x)` : label;
    });
    if (labels.length === 2) return `${labels[0]} und ${labels[1]}`;
    return `${labels.slice(0, -1).join(', ')} und ${labels[labels.length - 1]}`;
  }

  function scheduleSummaryHtml(schedule) {
    const appointments = (schedule.appointments || []).filter(Boolean);
    const halls = countSummary(
      appointments,
      a => a.facilityId,
      id => (H.FACILITY_BY_ID[String(id)] || {}).short || H.facilityName(id)
    );
    const days = countSummary(
      appointments,
      a => H.weekdayLabel(a.date),
      label => label,
      { order: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] }
    );
    const times = countSummary(appointments, a => a.startTime, time => time);
    const duration = state.config ? state.config.durationMinutes : null;
    const durationText = duration ? ` · ${duration} Min` : '';
    return `<div class="result-summary">
      <span><b>Raum:</b> ${escapeHtml(halls)}</span>
      <span><b>Tage:</b> ${escapeHtml(days)}</span>
      <span><b>Zeit:</b> ${escapeHtml(times)}${durationText}</span>
    </div>`;
  }

  function visibleSchedules() {
    if (!state.result) return [];
    let list = state.result.schedules.slice();
    if ($('filterFull').checked) list = list.filter(s => s.metrics.missing === 0 && s.metrics.conflicts === 0 && s.metrics.unknown === 0);
    if ($('filterNoHallChange').checked) list = list.filter(s => s.metrics.facilityChanges === 0);
    const maxConflicts = parseInt($('filterConflicts').value, 10);
    if (isFinite(maxConflicts)) list = list.filter(s => s.metrics.conflicts <= maxConflicts);
    const sort = $('sortBy').value;
    list.sort((a, b) => {
      if (sort === 'consistency') return (a.metrics.facilityChanges + a.metrics.weekdayChanges + a.metrics.startChanges) - (b.metrics.facilityChanges + b.metrics.weekdayChanges + b.metrics.startChanges) || b.metrics.score - a.metrics.score;
      if (sort === 'coverage') return b.metrics.confirmed - a.metrics.confirmed || b.metrics.score - a.metrics.score;
      if (sort === 'time') {
        const pa = H.parseMinutes(a.appointments[0]?.startTime || '23:59');
        const pb = H.parseMinutes(b.appointments[0]?.startTime || '23:59');
        return Math.abs(pa - H.parseMinutes(state.config.preferredStart)) - Math.abs(pb - H.parseMinutes(state.config.preferredStart)) || b.metrics.score - a.metrics.score;
      }
      return b.metrics.score - a.metrics.score;
    });
    return list;
  }

  function renderResults() {
    const host = $('resultsList');
    host.textContent = '';
    const schedules = visibleSchedules();
    if (!schedules.length) {
      host.innerHTML = '<p class="empty">Keine passenden Vorschläge. Filter anpassen oder Suche erneut starten.</p>';
    }
    for (const s of schedules) {
      const card = document.createElement('article');
      card.className = 'result-card' + (state.selected === s.id ? ' selected' : '');
      const m = s.metrics;
      card.innerHTML = `
        <div class="result-head">
          <div><strong>Vorschlag ${s.id.replace('candidate-', '')}</strong> · ${m.confirmed}/${m.confirmed + m.missing} bestätigt</div>
          <div class="score">${m.score}</div>
        </div>
        ${scheduleSummaryHtml(s)}
        <div class="metrics">
          <span class="metric">Konflikte: ${m.conflicts}</span>
          <span class="metric">Ungeprüft: ${m.unknown}</span>
          <span class="metric">Raumwechsel: ${m.facilityChanges}</span>
          <span class="metric">Zeitwechsel: ${m.startChanges}</span>
          <span class="metric">Wochentagwechsel: ${m.weekdayChanges}</span>
        </div>
        <div class="explain">${s.explanation.map(e => escapeHtml(e)).join(' · ')}</div>
        ${intervalTimelineHtml(state.result.intervals, s, state.config?.excludedDates || [])}
        <div class="actions">
          <button type="button" class="secondary" data-select="${s.id}">Auswählen & bearbeiten</button>
          <label class="check"><input type="checkbox" data-compare="${s.id}" ${state.compare.has(s.id) ? 'checked' : ''}> Vergleichen</label>
        </div>`;
      card.querySelectorAll('.dot').forEach(dot => dot.addEventListener('click', () => {
        const date = dot.dataset.date;
        const a = s.appointments.find(x => x.date === date);
        const skip = s.skipped.find(x => x.date === date);
        window.alert(`${date}\n` + (a ? `${a.facilityName}, ${a.startTime}–${a.endTime}` : skip ? `Nicht enthalten: ${skip.reason}` : 'Kein Termin'));
      }));
      card.querySelector('[data-select]').addEventListener('click', () => selectSchedule(s.id));
      card.querySelector('[data-compare]').addEventListener('change', ev => {
        if (ev.target.checked) {
          if (state.compare.size >= 3) { ev.target.checked = false; window.alert('Maximal 3 Vorschläge vergleichen.'); return; }
          state.compare.add(s.id);
        } else state.compare.delete(s.id);
        renderCompare();
      });
      host.appendChild(card);
    }
    renderCompare();
  }

  function renderCompare() {
    const host = $('compareView');
    host.textContent = '';
    const list = state.result ? state.result.schedules.filter(s => state.compare.has(s.id)) : [];
    if (!list.length) {
      host.innerHTML = '<p class="empty">Keine Vorschläge zum Vergleich markiert.</p>';
      return;
    }
    for (const s of list) {
      const div = document.createElement('div');
      div.className = 'result-card';
      div.innerHTML = `<strong>${s.id.replace('candidate-', '')}</strong><div class="score">${s.metrics.score}</div>
        <div class="explain">${s.explanation.map(escapeHtml).join('<br>')}</div>
        ${scheduleSummaryHtml(s)}
        <div class="metrics"><span class="metric">bestätigt ${s.metrics.confirmed}</span><span class="metric">Konflikte ${s.metrics.conflicts}</span><span class="metric">Raumwechsel ${s.metrics.facilityChanges}</span></div>
        ${intervalTimelineHtml(state.result.intervals, s, state.config?.excludedDates || [])}`;
      host.appendChild(div);
    }
  }

  function selectSchedule(id) {
    state.selected = id;
    const found = state.result.schedules.find(s => s.id === id);
    state.edited = clone(found);
    recomputeEditedMetrics();
    renderEditor();
    renderResults();
    renderReservation();
    showTab('editor');
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function startOptions() {
    return H.startSteps(state.config);
  }

  function facilityOptions(selected) {
    return state.config.facilityIds.map(fid => `<option value="${fid}" ${fid === selected ? 'selected' : ''}>${H.facilityName(fid)}</option>`).join('');
  }

  function startSelectOptions(selected) {
    return startOptions().map(m => {
      const t = H.formatMinutes(m);
      return `<option value="${m}" ${m === selected ? 'selected' : ''}>${t}</option>`;
    }).join('');
  }

  function validateAppointment(a) {
    const ev = H.evaluateInterval(state.index, a.facilityId, a.date, a.startMinutes, state.config.durationMinutes, state.config.prepMinutes, state.config.cleanupMinutes, !!state.config.allowPartial);
    a.state = ev.state;
    a.facilityName = H.facilityName(a.facilityId);
    a.startTime = H.formatMinutes(a.startMinutes);
    a.endTime = H.formatMinutes(a.startMinutes + state.config.durationMinutes);
    return ev;
  }

  function recomputeEditedMetrics() {
    if (!state.edited || !state.config) return;
    const s = state.edited;
    const m = { confirmed: 0, missing: 0, conflicts: 0, unknown: 0, facilityChanges: 0, weekdayChanges: 0, startChanges: 0, startDeviation: 0, facilityPreference: 0, distinctCombos: 0 };
    let lastFacility = null, lastWeekday = null, lastStart = null;
    const combos = new Set();
    const pref = H.parseMinutes(state.config.preferredStart) || 1080;
    for (const a of s.appointments) {
      validateAppointment(a);
      if (a.state === 'available') m.confirmed++;
      else if (a.state === 'conflict') m.conflicts++;
      else m.unknown++;
      if (lastFacility && lastFacility !== a.facilityId) m.facilityChanges++;
      if (lastWeekday !== null && lastWeekday !== a.weekday) m.weekdayChanges++;
      if (lastStart !== null && lastStart !== a.startMinutes) m.startChanges++;
      m.startDeviation += Math.abs(a.startMinutes - pref);
      lastFacility = a.facilityId; lastWeekday = a.weekday; lastStart = a.startMinutes;
      combos.add(`${a.facilityId}@${a.startMinutes}`);
    }
    for (const skip of s.skipped) {
      m.missing++;
      if (skip.reason === 'unknown') m.unknown++; else m.conflicts++;
    }
    m.distinctCombos = combos.size;
    m.score = H.scoreFor(m, state.config);
    s.metrics = m;
  }

  function intervalOptions(intervalIndex) {
    const interval = (state.result.intervals || []).find(i => i.index === intervalIndex);
    if (!interval) return [];
    const seen = new Map();
    for (const date of interval.dates) {
      const data = state.result.options.allByDate.get(date);
      for (const option of (data && data.available) || []) {
        const key = `${date}|${option.facilityId}|${option.startMinutes}`;
        if (!seen.has(key)) seen.set(key, option);
      }
    }
    return [...seen.values()];
  }

  function alternativeSelectValue(option) {
    return `${option.date}|${option.facilityId}|${option.startMinutes}`;
  }

  function alternativeLabel(option) {
    return `${option.facilityName} ${option.startTime}`;
  }

  function alternativeOptionsHtml(options, selectedValue) {
    const groups = new Map();
    for (const option of options) {
      if (!groups.has(option.date)) groups.set(option.date, []);
      groups.get(option.date).push(option);
    }
    return [...groups.entries()].map(([date, list]) => {
      const items = list.map(o => {
        const value = alternativeSelectValue(o);
        const selected = value === selectedValue ? ' selected' : '';
        return `<option value="${value}"${selected}>${escapeHtml(alternativeLabel(o))}</option>`;
      }).join('');
      return `<optgroup label="${date} (${H.weekdayLabel(date)})">${items}</optgroup>`;
    }).join('');
  }

  function neighborAvailabilityHtml(appointment) {
    const ctx = H.neighborAvailability(
      state.index,
      appointment.facilityId,
      appointment.date,
      appointment.startMinutes,
      state.config.durationMinutes,
      4
    );
    const cells = ctx.slots.map(slot => {
      const cls = H.displayStatus(slot.status);
      const title = `${H.formatMinutes(slot.startMinutes)}–${H.formatMinutes(slot.endMinutes)}: ${H.statusLabel(slot.status)}${slot.selected ? ' · gewählter Termin' : ''}`;
      return `<i class="${cls}${slot.selected ? ' selected' : ''}" title="${escapeHtml(title)}"></i>`;
    }).join('');
    return `<div class="neighbor-view">
      <small>${escapeHtml(H.facilityName(appointment.facilityId))}</small>
      <div class="neighbor-bar">${cells}</div>
      <div class="neighbor-labels">
        <span>davor: <b>${escapeHtml(ctx.beforeLabel)}</b></span>
        <span>danach: <b>${escapeHtml(ctx.afterLabel)}</b></span>
      </div>
    </div>`;
  }

  function applyAlternative(appointment, option) {
    appointment.date = option.date;
    appointment.weekday = H.weekdayIndex(option.date);
    appointment.facilityId = option.facilityId;
    appointment.facilityName = H.facilityName(option.facilityId);
    appointment.startMinutes = option.startMinutes;
    appointment.startTime = H.formatMinutes(option.startMinutes);
    appointment.endTime = H.formatMinutes(option.startMinutes + state.config.durationMinutes);
  }

  function renderEditor() {
    const host = $('editorContent');
    if (!state.edited || !state.result) {
      host.innerHTML = '<p class="empty">Bitte zuerst einen Vorschlag auswählen.</p>';
      return;
    }
    const s = state.edited;
    const original = state.result.schedules.find(x => x.id === s.id) || { appointments: [] };
    let html = `<p class="hint">Vorschlag ${s.id.replace('candidate-', '')} · Eignung ${s.metrics.score} · ${s.metrics.confirmed} bestätigt · ${s.metrics.conflicts} Konflikte · ${s.metrics.unknown} ungeprüft<br>Ein Termin pro Woche. Die Auswahl zeigt bestätigt freie Alternativen für diese Woche.</p>`;
    html += '<table><thead><tr><th>Termin</th><th>Datum</th><th>Termin / Alternative</th><th>Umgebung</th><th>Status</th><th>Aktion</th></tr></thead><tbody>';
    for (let i = 0; i < s.appointments.length; i++) {
      const a = s.appointments[i];
      const originalAppt = original.appointments.find(o => o.intervalIndex === a.intervalIndex || o.date === a.date);
      const edited = !originalAppt || originalAppt.date !== a.date || originalAppt.facilityId !== a.facilityId || originalAppt.startMinutes !== a.startMinutes;
      const options = intervalOptions(a.intervalIndex).slice();
      const current = { date: a.date, facilityId: a.facilityId, startMinutes: a.startMinutes, facilityName: a.facilityName, startTime: a.startTime };
      const values = new Set(options.map(alternativeSelectValue));
      if (!values.has(alternativeSelectValue(current))) options.unshift(current);
      html += `<tr class="${edited ? 'row-edited' : ''}">
        <td data-label="Termin">${(a.intervalIndex ?? i) + 1}${edited ? '<br><small>geändert</small>' : ''}</td>
        <td data-label="Datum"><strong>${escapeHtml(a.date)}</strong><br><small>${H.weekdayLabel(a.date)}</small></td>
        <td data-label="Termin"><select data-alternative="${i}">${alternativeOptionsHtml(options, alternativeSelectValue(current))}</select></td>
        <td data-label="Umgebung">${neighborAvailabilityHtml(a)}</td>
        <td data-label="Status">${a.state === 'available' ? 'bestätigt frei' : a.state === 'conflict' ? 'Konflikt' : 'ungeprüft'}</td>
        <td data-label="Aktion"><button type="button" class="ghost" data-remove="${i}">Entfernen</button></td>
      </tr>`;
    }
    for (let i = 0; i < s.skipped.length; i++) {
      const skip = s.skipped[i];
      const opts = intervalOptions(skip.intervalIndex);
      html += `<tr><td data-label="Termin">${(skip.intervalIndex ?? i) + 1}</td>
        <td data-label="Datum"><strong>${escapeHtml(skip.date)}</strong><br><small>${H.weekdayLabel(skip.date)}</small></td>
        <td data-label="Termin"><select data-skip="${i}"><option value="">Keine Alternative</option>${alternativeOptionsHtml(opts, '')}</select></td>
        <td data-label="Umgebung"></td>
        <td data-label="Status">Nicht enthalten: ${skip.reason}</td><td data-label="Aktion"><button type="button" class="secondary" data-add="${i}">Hinzufügen</button></td></tr>`;
    }
    html += '</tbody></table>';
    html += '<p class="compact-hint">Umgebung: 2 Std. vorher und nachher in 30-Minuten-Schritten. Grün = frei, Rot = belegt, Gelb = teilweise belegt, Grau = ungeprüft. Der dunkel umrandete Abschnitt ist der gewählte Termin.</p>';
    if (s.metrics.conflicts || s.metrics.unknown) {
      html += '<div class="notice danger" style="margin-top:12px">Einige Termine sind nicht bestätigt verfügbar. Sie werden in der Zusammenfassung als Konflikt bzw. ungeprüft gekennzeichnet.</div>';
    }
    const analysis = H.analyzeSchedule(s, state.result.options, state.config);
    if (analysis.length) {
      html += '<h3>Hinweise zu fehlenden Terminen</h3><ul>';
      for (const item of analysis) {
        html += `<li>${item.date}: ${item.reason}${item.suggestions.length ? ' – ' + item.suggestions.map(x => escapeHtml(x.text)).join('; ') : ''}</li>`;
      }
      html += '</ul>';
    }
    host.innerHTML = html;

    host.querySelectorAll('[data-alternative]').forEach(sel => sel.addEventListener('change', () => {
      if (!sel.value) return;
      const [date, facilityId, start] = sel.value.split('|');
      applyAlternative(s.appointments[+sel.dataset.alternative], { date, facilityId, startMinutes: +start, facilityName: H.facilityName(facilityId), startTime: H.formatMinutes(+start) });
      recomputeEditedMetrics();
      renderEditor();
      renderReservation();
    }));
    host.querySelectorAll('[data-remove]').forEach(btn => btn.addEventListener('click', () => {
      const removed = s.appointments.splice(+btn.dataset.remove, 1)[0];
      s.skipped.push({ date: removed.date, reason: 'manuell entfernt', intervalIndex: removed.intervalIndex });
      recomputeEditedMetrics();
      renderEditor();
      renderReservation();
    }));
    host.querySelectorAll('[data-add]').forEach(btn => btn.addEventListener('click', () => {
      const sel = host.querySelector(`[data-skip="${btn.dataset.add}"]`);
      if (!sel.value) { window.alert('Bitte eine Alternative auswählen.'); return; }
      const skip = s.skipped[+btn.dataset.add];
      const [date, facilityId, start] = sel.value.split('|');
      const option = { date, facilityId, startMinutes: +start, facilityName: H.facilityName(facilityId), startTime: H.formatMinutes(+start) };
      const appointment = {};
      applyAlternative(appointment, option);
      appointment.intervalIndex = skip.intervalIndex;
      s.appointments.push(appointment);
      s.skipped.splice(+btn.dataset.add, 1);
      recomputeEditedMetrics();
      renderEditor();
      renderReservation();
    }));
  }

  function renderReservation() {
    const summary = $('bookingSummary');
    if (!state.edited || !state.config) {
      summary.value = 'Bitte zuerst einen Vorschlag auswählen.';
      $('bookingWarning').textContent = '';
      return;
    }
    summary.value = H.buildBookingSummary(state.edited, state.config);
    const bad = state.edited.metrics.conflicts + state.edited.metrics.unknown;
    $('bookingWarning').textContent = bad
      ? `Achtung: ${bad} Termin(e) sind nicht bestätigt verfügbar. Bitte vor dem Buchen erneut prüfen.`
      : 'Alle aufgeführten Termine sind in den geladenen Daten bestätigt frei. Dennoch vor dem Buchen erneut prüfen.';
  }

  async function copySummary() {
    const text = $('bookingSummary').value;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
      else {
        $('bookingSummary').select();
        document.execCommand('copy');
      }
      setStatus('Zusammenfassung kopiert.', 'ok');
    } catch (e) {
      setStatus('Kopieren nicht möglich. Bitte Text manuell markieren.', 'warn');
    }
  }

  function bootstrap() {
    initControls();
    renderDataSummary();
    renderCalendar();
    void loadAnnotations();
    void autoLoadHostedData();
  }

  bootstrap();
})();
