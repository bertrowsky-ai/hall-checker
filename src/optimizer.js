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
  const av = (typeof require === 'function')
    ? require('./availability.js')
    : (root.RAUMFINDER || {});
  const fac = (typeof require === 'function')
    ? require('./facilities.js')
    : (root.RAUMFINDER || {});

  const DEFAULT_WEIGHTS = Object.freeze({
    coverage: 10,
    missing: 8,
    facilityChanges: 6,
    weekdayChanges: 5,
    startChanges: 4,
    startDeviation: 0.15,
    facilityPreference: 0.5,
    consistency: 2
  });

  function startSteps(config) {
    const earliest = Math.max(dt.parseMinutes(config.earliestStart) || 420, av.FIRST_SLOT_MINUTES);
    const latestConstraint = dt.parseMinutes(config.latestFinish) || 1380;
    const latestStart = Math.min(dt.parseMinutes(config.latestStart) || latestConstraint, latestConstraint - config.durationMinutes);
    const step = Math.max(av.SLOT_MINUTES, config.incrementMinutes || av.SLOT_MINUTES);
    const out = [];
    for (let m = earliest; m <= latestStart; m += step) out.push(m);
    return out;
  }

  function buildOptions(index, dates, config) {
    const facilities = config.facilityIds && config.facilityIds.length
      ? config.facilityIds
      : config.preferredFacilityIds || [];
    const starts = startSteps(config);
    const byDate = new Map();
    const allByDate = new Map();
    for (const date of dates) {
      const available = [];
      const problems = [];
      for (const fid of facilities) {
        for (const start of starts) {
          const evalResult = av.evaluateInterval(
            index, fid, date, start,
            config.durationMinutes, config.prepMinutes, config.cleanupMinutes,
            !!config.allowPartial
          );
          const option = {
            date,
            weekday: dt.weekdayIndex(date),
            facilityId: fid,
            facilityName: fac.facilityName(fid),
            startMinutes: start,
            startTime: dt.formatMinutes(start),
            endTime: dt.formatMinutes(start + config.durationMinutes),
            evaluation: evalResult,
            state: evalResult.state
          };
          if (evalResult.state === 'available') available.push(option);
          else problems.push(option);
        }
      }
      available.sort((a, b) => {
        const pa = Math.abs(a.startMinutes - (dt.parseMinutes(config.preferredStart) || a.startMinutes));
        const pb = Math.abs(b.startMinutes - (dt.parseMinutes(config.preferredStart) || b.startMinutes));
        return pa - pb || a.facilityId.localeCompare(b.facilityId);
      });
      byDate.set(date, available);
      allByDate.set(date, { available, problems });
    }
    return { byDate, allByDate, facilities, starts };
  }

  function emptyMetrics() {
    return {
      confirmed: 0, missing: 0, conflicts: 0, unknown: 0,
      facilityChanges: 0, weekdayChanges: 0, startChanges: 0,
      startDeviation: 0, facilityPreference: 0, distinctCombos: 0
    };
  }

  function facilityPenalty(fid, config) {
    const preferred = config.preferredFacilityIds || [];
    const i = preferred.indexOf(String(fid));
    return i < 0 ? 100 + preferred.length : i;
  }

  function compareMetrics(a, b, config) {
    if (a.confirmed !== b.confirmed) return b.confirmed - a.confirmed;
    if (a.missing !== b.missing) return a.missing - b.missing;
    if (a.facilityChanges !== b.facilityChanges) return a.facilityChanges - b.facilityChanges;
    if (a.weekdayChanges !== b.weekdayChanges) return a.weekdayChanges - b.weekdayChanges;
    if (a.startChanges !== b.startChanges) return a.startChanges - b.startChanges;
    if (a.startDeviation !== b.startDeviation) return a.startDeviation - b.startDeviation;
    if (a.facilityPreference !== b.facilityPreference) return a.facilityPreference - b.facilityPreference;
    if (a.distinctCombos !== b.distinctCombos) return a.distinctCombos - b.distinctCombos;
    return 0;
  }

  function scoreFor(metrics, config) {
    const w = Object.assign({}, DEFAULT_WEIGHTS, config.weights || {});
    const total = Math.max(1, metrics.confirmed + metrics.missing);
    let score = 100;
    score -= (metrics.missing / total) * w.missing * 5;
    score -= (metrics.facilityChanges / total) * w.facilityChanges * 3;
    score -= (metrics.weekdayChanges / total) * w.weekdayChanges * 3;
    score -= (metrics.startChanges / total) * w.startChanges * 2;
    score -= (metrics.startDeviation / total / 60) * w.startDeviation * 10;
    score -= (metrics.facilityPreference / total) * w.facilityPreference;
    score -= (Math.max(0, metrics.distinctCombos - 1) / total) * w.consistency * 5;
    return Math.max(0, Math.round(score * 10) / 10);
  }

  function applyOption(path, option, date, config) {
    const m = Object.assign({}, path.metrics);
    const appointments = path.appointments.slice();
    const skipped = path.skipped.slice();
    if (option.skip) {
      m.missing++;
      if (option.reason === 'unknown') m.unknown++;
      else m.conflicts++;
      skipped.push({ date, reason: option.reason, intervalIndex: option.intervalIndex });
    } else {
      m.confirmed++;
      if (path.lastFacility && path.lastFacility !== option.facilityId) m.facilityChanges++;
      if (path.lastWeekday !== null && path.lastWeekday !== option.weekday) m.weekdayChanges++;
      if (path.lastStart !== null && path.lastStart !== option.startMinutes) m.startChanges++;
      m.startDeviation += Math.abs(option.startMinutes - (dt.parseMinutes(config.preferredStart) || option.startMinutes));
      m.facilityPreference += facilityPenalty(option.facilityId, config);
      appointments.push(option);
    }
    const combos = new Set(appointments.map(a => `${a.facilityId}@${a.startMinutes}`));
    m.distinctCombos = combos.size;
    return {
      metrics: m,
      appointments,
      skipped,
      lastFacility: option.skip ? path.lastFacility : option.facilityId,
      lastWeekday: option.skip ? path.lastWeekday : option.weekday,
      lastStart: option.skip ? path.lastStart : option.startMinutes
    };
  }

  function violations(path, option, config) {
    if (option.skip) return false;
    if (config.sameFacility && path.lastFacility && path.lastFacility !== option.facilityId) return true;
    if (config.sameWeekday && path.lastWeekday !== null && path.lastWeekday !== option.weekday) return true;
    if (config.sameStart && path.lastStart !== null && path.lastStart !== option.startMinutes) return true;
    return false;
  }

  function skipOptionForInterval(interval, options, config) {
    const allowMissing = config.requireFullCoverage ? 0 : Math.max(0, +(config.allowMissing || 0));
    if (allowMissing <= 0 || !interval.dates.length) return [];
    let hasConflict = false;
    for (const date of interval.dates) {
      const all = options.allByDate.get(date);
      if (all && all.problems.some(p => p.state === 'conflict')) hasConflict = true;
    }
    return [{
      skip: true,
      reason: hasConflict ? 'conflict' : 'unknown',
      date: interval.dates[0],
      intervalDates: interval.dates.slice(),
      intervalIndex: interval.index
    }];
  }

  function optimizeSingle(config, index) {
    const intervals = rec.generateIntervals(config);
    const dates = intervals.reduce((all, item) => all.concat(item.dates), []);
    if (!intervals.length) {
      return { dates: [], intervals: [], schedules: [], options: { byDate: new Map(), allByDate: new Map() } };
    }
    const options = buildOptions(index, dates, config);
    let paths = [{
      metrics: emptyMetrics(), appointments: [], skipped: [],
      lastFacility: null, lastWeekday: null, lastStart: null
    }];

    for (const interval of intervals) {
      const choices = [];
      for (const date of interval.dates) {
        for (const option of options.byDate.get(date) || []) {
          choices.push(Object.assign({}, option, { intervalIndex: interval.index }));
        }
      }
      choices.push(...skipOptionForInterval(interval, options, config));
      if (!choices.length) {
        paths = [];
        break;
      }
      const nextMap = new Map();
      for (const path of paths) {
        for (const option of choices) {
          if (option.skip && path.skipped.length >= (config.allowMissing || 0)) continue;
          if (violations(path, option, config)) continue;
          const next = applyOption(path, option, option.date, config);
          const key = `${next.lastFacility}|${next.lastWeekday}|${next.lastStart}|${next.skipped.length}`;
          const existing = nextMap.get(key);
          if (!existing || compareMetrics(next.metrics, existing.metrics, config) < 0) {
            nextMap.set(key, next);
          }
        }
      }
      paths = [...nextMap.values()];
      if (paths.length > 400) {
        paths.sort((a, b) => compareMetrics(a.metrics, b.metrics, config));
        paths = paths.slice(0, 400);
      }
    }

    const limit = Math.max(1, +(config.resultLimit || 12));
    const sorted = paths.sort((a, b) => compareMetrics(a.metrics, b.metrics, config));
    const schedules = sorted.slice(0, limit).map((p, i) => {
      const metrics = Object.assign({}, p.metrics);
      metrics.score = scoreFor(metrics, config);
      return {
        id: `candidate-${i + 1}`,
        appointments: p.appointments,
        skipped: p.skipped,
        metrics,
        explanation: explanationFor(p, config)
      };
    });
    return { dates, intervals, schedules, options };
  }

  function optimize(config, index) {
    const intervals = rec.generateIntervals(config);
    const allDates = intervals.reduce((all, item) => all.concat(item.dates), []);
    if (!config.sameWeekday || !config.weekdays || config.weekdays.length <= 1) {
      return optimizeSingle(config, index);
    }
    const merged = [];
    for (const weekday of config.weekdays) {
      const scoped = Object.assign({}, config, { weekdays: [weekday] });
      merged.push(...optimizeSingle(scoped, index).schedules);
    }
    merged.sort((a, b) => compareMetrics(a.metrics, b.metrics, config));
    const limit = Math.max(1, +(config.resultLimit || 12));
    return {
      dates: allDates,
      intervals,
      schedules: merged.slice(0, limit),
      options: buildOptions(index, allDates, config)
    };
  }

  function explanationFor(path, config) {
    const m = path.metrics;
    const lines = [`${m.confirmed} of ${m.confirmed + m.missing} appointments confirmed available.`];
    if (m.facilityChanges === 0) lines.push('Same hall for every appointment.');
    else lines.push(`${m.facilityChanges} hall change${m.facilityChanges === 1 ? '' : 's'}.`);
    if (m.weekdayChanges === 0) lines.push('Same weekday throughout.');
    if (m.startChanges === 0) lines.push('Identical start time throughout.');
    else lines.push(`${m.startChanges} start-time change${m.startChanges === 1 ? '' : 's'}.`);
    if (m.unknown) lines.push(`${m.unknown} occurrence${m.unknown === 1 ? '' : 's'} have unverified availability.`);
    return lines;
  }

  function analyzeSchedule(schedule, options, config) {
    const allDates = options.allByDate;
    return schedule.skipped.map(skip => {
      const all = allDates.get(skip.date) || { available: [], problems: [] };
      const preferred = dt.parseMinutes(config.preferredStart) || 1080;
      const sameFacility = all.available.filter(o => o.facilityId === schedule.appointments[0]?.facilityId);
      const sameStart = all.available.filter(o => o.startMinutes === preferred);
      const suggestions = [];
      if (sameFacility.length) suggestions.push({
        type: 'time-shift',
        text: `Shift to ${sameFacility[0].startTime} in ${sameFacility[0].facilityName}`
      });
      if (sameStart.length) suggestions.push({
        type: 'facility-change',
        text: `Use ${sameStart[0].facilityName} at ${sameStart[0].startTime}`
      });
      const otherWeekdays = [];
      for (const [date, data] of allDates) {
        if (dt.weekdayIndex(date) === dt.weekdayIndex(skip.date)) continue;
        if (data.available.length) otherWeekdays.push({ date, option: data.available[0] });
      }
      if (otherWeekdays.length) {
        suggestions.push({
          type: 'weekday-change',
          text: `Another weekday works, e.g. ${rec.weekdayLabel(otherWeekdays[0].date)} ${otherWeekdays[0].date}`
        });
      }
      return {
        date: skip.date,
        reason: skip.reason,
        alternatives: all.available.slice(0, 8),
        conflicts: all.problems.slice(0, 8),
        suggestions
      };
    });
  }

  return {
    DEFAULT_WEIGHTS, startSteps, buildOptions, optimize,
    compareMetrics, scoreFor, analyzeSchedule
  };
});
