import adapters from '../core/core.adapters.js';
import {callback as call, finiteOrDefault, isFinite, isNullOrUndef, isObject, mergeIf, valueOrDefault} from '../helpers/helpers.core.js';
import {toRadians, isNumber, _limitValue} from '../helpers/helpers.math.js';
import DatasetController from '../core/core.datasetController.js';
import Scale from '../core/core.scale.js';
import {_arrayUnique, _filterBetween, _lookup} from '../helpers/helpers.collection.js';

/**
 * @typedef { import('../core/core.adapters.js').TimeUnit } Unit
 * @typedef {{common: boolean, size: number, steps?: number}} Interval
 * @typedef { import('../core/core.adapters.js').DateAdapter } DateAdapter
 */

/**
 * @type {Object<Unit, Interval>}
 */
const INTERVALS = {
  millisecond: {common: true, size: 1, steps: 1000},
  second: {common: true, size: 1000, steps: 60},
  minute: {common: true, size: 60000, steps: 60},
  hour: {common: true, size: 3600000, steps: 24},
  day: {common: true, size: 86400000, steps: 30},
  week: {common: false, size: 604800000, steps: 4},
  month: {common: true, size: 2.628e9, steps: 12},
  quarter: {common: false, size: 7.884e9, steps: 4},
  year: {common: true, size: 3.154e10}
};

/**
 * @type {Unit[]}
 */
const UNITS = /** @type Unit[] */ /* #__PURE__ */ (Object.keys(INTERVALS));

const CANARY_TIMESTAMP = 1752622245789; // 2025-07-15T23:30:45.789Z
const CANARY_WINTER = 1736904645789; // 2025-01-15T01:30:45.789Z
const CANARY_ISO_SUMMER = '2025-07-15T12:00:00';
const CANARY_ISO_WINTER = '2025-01-15T12:00:00';
const DATE_FAST_LIMIT = 8.63e15;
const SNAP_TAG = {};
const SNAP_ERR = {};

/** @type {WeakMap<TimeScale, {adapterCtor: any, formatFn: any, signature: string, optSnap: any, minorMap: Map<number, string>, majorMap: Map<number, string>}>} */
const formatCaches = new WeakMap();
/** @type {WeakMap<TimeScale, any>} */
const parseCaches = new WeakMap();
const origGetAllParsed = DatasetController.prototype.getAllParsedValues;
let origTickFormat;
let origNormalize;

/**
 * @param {*} value
 * @param {number} depth
 * @return {*}
 */
function snapshotValue(value, depth) {
  if (depth <= 0 || !isObject(value)) {
    return value;
  }
  const keys = Object.keys(value);
  const ilen = keys.length;
  const snap = new Array(ilen * 2 + 2);
  snap[0] = SNAP_TAG;
  snap[1] = Object.getPrototypeOf(value);
  for (let i = 0; i < ilen; ++i) {
    const key = keys[i];
    snap[i * 2 + 2] = key;
    snap[i * 2 + 3] = snapshotValue(value[key], depth - 1);
  }
  return snap;
}

/**
 * @param {*} opts
 * @return {*}
 */
function snapshotAdapterOptions(opts) {
  try {
    return snapshotValue(opts, 3);
  } catch (e) {
    return SNAP_ERR;
  }
}

/**
 * @param {*} a
 * @param {*} b
 * @return {boolean}
 */
function sameSnapshot(a, b) {
  if (Object.is(a, b)) {
    return true;
  }
  if (!Array.isArray(a) || !Array.isArray(b) || a[0] !== SNAP_TAG || b[0] !== SNAP_TAG || a.length !== b.length) {
    return false;
  }
  for (let i = 1, ilen = a.length; i < ilen; ++i) {
    if (!sameSnapshot(a[i], b[i])) {
      return false;
    }
  }
  return true;
}

/**
 * @param {*} format
 * @return {string | null}
 */
function serializeFormat(format) {
  if (typeof format === 'string') {
    return 's:' + format;
  }
  if (!format) {
    return 'u:';
  }
  if (!isObject(format)) {
    return null;
  }
  try {
    return 'o:' + JSON.stringify(format);
  } catch (e) {
    return null;
  }
}

/**
 * @param {DateAdapter} adapter
 * @param {*} format
 * @param {string} key
 * @return {string}
 */
function formatCanary(adapter, format, key) {
  return key + '\0' + adapter.format(CANARY_TIMESTAMP, format) + '\0' + adapter.format(CANARY_WINTER, format);
}

/**
 * @param {DateAdapter} adapter
 * @param {*} dtFormat
 * @param {*} minorFormat
 * @param {string} minorKey
 * @param {*} majorFormat
 * @param {string} majorKey
 * @return {string | null}
 */
function buildCacheSignature(adapter, dtFormat, minorFormat, minorKey, majorFormat, majorKey) {
  try {
    let sig = formatCanary(adapter, minorFormat, minorKey);
    if (majorFormat && majorKey !== minorKey) {
      sig += '\x01' + formatCanary(adapter, majorFormat, majorKey);
    }
    if (dtFormat) {
      const dtKey = serializeFormat(dtFormat);
      if (dtKey === null) {
        return null;
      }
      if (dtKey !== minorKey && dtKey !== majorKey) {
        sig += '\x02' + formatCanary(adapter, dtFormat, dtKey);
      }
    }
    return sig;
  } catch (e) {
    return null;
  }
}

/**
 * @param {any} entry
 * @param {DateAdapter} adapter
 * @param {string} signature
 * @param {*} optSnap
 * @param {boolean} distinctMajor
 * @return {boolean}
 */
function isCacheValid(entry, adapter, signature, optSnap, distinctMajor) {
  return !!entry
    && entry.adapterCtor === adapter.constructor
    && entry.formatFn === adapter.format
    && entry.signature === signature
    && (entry.majorMap !== entry.minorMap) === distinctMajor
    && sameSnapshot(entry.optSnap, optSnap);
}

/**
 * @param {TimeScale} scale
 * @param {DateAdapter} adapter
 * @param {*} dtFormat
 * @param {*} minorFormat
 * @param {string | null} minorKey
 * @param {*} majorFormat
 * @param {string | null} majorKey
 * @return {{minorMap: Map<number, string>, majorMap: Map<number, string>} | null}
 */
function getFormatCache(scale, adapter, dtFormat, minorFormat, minorKey, majorFormat, majorKey) {
  if (minorKey === null || majorKey === null) {
    return null;
  }
  const signature = buildCacheSignature(adapter, dtFormat, minorFormat, minorKey, majorFormat, majorKey);
  const optSnap = signature !== null ? snapshotAdapterOptions(adapter.options) : SNAP_ERR;
  if (optSnap === SNAP_ERR) {
    return null;
  }
  const distinctMajor = !!(majorFormat && majorKey !== minorKey);
  let entry = formatCaches.get(scale);
  if (!isCacheValid(entry, adapter, signature, optSnap, distinctMajor)) {
    const minorMap = new Map();
    const majorMap = distinctMajor ? new Map() : minorMap;
    entry = {adapterCtor: adapter.constructor, formatFn: adapter.format, signature, optSnap, minorMap, majorMap};
    formatCaches.set(scale, entry);
  }
  return entry;
}

/**
 * @param {Map<any, any>} cacheMap
 * @param {number} limit
 */
function trimCache(cacheMap, limit) {
  while (cacheMap.size > limit) {
    cacheMap.delete(cacheMap.keys().next().value);
  }
}

/**
 * @param {Map<number, string>} cacheMap
 * @param {DateAdapter} adapter
 * @param {number} time
 * @param {*} format
 * @param {number} maxSize
 * @return {string}
 */
function formatCached(cacheMap, adapter, time, format, maxSize) {
  let label = cacheMap.get(time);
  if (label === undefined && !cacheMap.has(time)) {
    label = adapter.format(time, format);
    trimCache(cacheMap, maxSize - 1);
    cacheMap.set(time, label);
  }
  return label;
}

/**
 * @param {TimeScale} scale
 * @param {object[]} ticks
 * @return {boolean}
 */
function formatTicksCached(scale, ticks) {
  const adapter = scale._adapter;
  const formats = scale.options.time.displayFormats;
  const minorFormat = scale._unit && formats[scale._unit];
  const majorFormat = scale._majorUnit && formats[scale._majorUnit];
  const minorKey = serializeFormat(minorFormat);
  const majorKey = majorFormat ? serializeFormat(majorFormat) : '';
  const cache = getFormatCache(scale, adapter, formats.datetime, minorFormat, minorKey, majorFormat, majorKey);
  if (!cache) {
    return false;
  }
  const {minorMap, majorMap} = cache;
  const ilen = ticks.length;
  const maxSize = Math.max(ilen, scale.ticks ? scale.ticks.length : 0, 128) * 2;
  trimCache(minorMap, maxSize);
  if (majorMap !== minorMap) {
    trimCache(majorMap, maxSize);
  }

  for (let i = 0; i < ilen; ++i) {
    const tick = ticks[i];
    if (majorFormat && tick.major) {
      tick.label = formatCached(majorMap, adapter, tick.value, majorFormat, maxSize);
    } else {
      tick.label = formatCached(minorMap, adapter, tick.value, minorFormat, maxSize);
    }
  }
  return true;
}

/**
 * @param {DateAdapter} adapter
 * @param {number} time
 * @param {number} stepSize
 * @param {Unit} minor
 * @param {number} step
 * @return {boolean}
 */
function matchesStep(adapter, time, stepSize, minor, step) {
  const next = time + step;
  return next > time && +adapter.add(time, stepSize, minor) === next;
}

/**
 * @param {DateAdapter} adapter
 * @param {Unit} minor
 * @param {number} stepSize
 * @param {number} first
 * @param {number} max
 * @return {number}
 */
function resolveFixedStep(adapter, minor, stepSize, first, max) {
  const interval = INTERVALS[minor];
  if (!interval || interval.size > 60000 || !(first < max)) {
    return 0;
  }
  const step = stepSize * interval.size;
  if (!Number.isSafeInteger(step) || step <= 0) {
    return 0;
  }
  const last = first + Math.floor((max - first) / step) * step;
  return matchesStep(adapter, first, stepSize, minor, step)
    && (last === first || matchesStep(adapter, last, stepSize, minor, step))
    ? step : 0;
}

/**
 * @param {number} first
 * @param {number} max
 * @param {number} step
 * @param {string} bounds
 * @return {number[]}
 */
function generateFixedTicks(first, max, step, bounds) {
  const ticks = new Array(Math.floor((max - first) / step) + (bounds === 'ticks' ? 2 : 1));
  let time = first;
  let count = 0;

  for (; time < max; time += step) {
    ticks[count++] = time;
  }
  if (time === max || bounds === 'ticks' || count === 1) {
    ticks[count++] = time;
  }
  ticks.length = count;
  return ticks;
}

/**
 * @param {DateAdapter} adapter
 * @param {Unit} minor
 * @param {number} stepSize
 * @param {number} first
 * @param {number} max
 * @param {string} bounds
 * @param {number[]} [timestamps]
 * @return {number[]}
 */
function pushGeneratedTicks(adapter, minor, stepSize, first, max, bounds, timestamps) {
  const fixedStep = resolveFixedStep(adapter, minor, stepSize, first, max);
  if (fixedStep && !timestamps) {
    return generateFixedTicks(first, max, fixedStep, bounds);
  }
  const ticks = [];
  let time = first;
  let count = 0;

  if (fixedStep) {
    for (; time < max; time += fixedStep, count++) {
      addTick(ticks, time, timestamps);
    }
  } else {
    for (; time < max; time = +adapter.add(time, stepSize, minor), count++) {
      addTick(ticks, time, timestamps);
    }
  }

  if (time === max || bounds === 'ticks' || count === 1) {
    addTick(ticks, time, timestamps);
  }
  return ticks;
}

/**
 * @param {number} a
 * @param {number} b
 */
function sorter(a, b) {
  return a - b;
}

/**
 * Normalizes any -0 entry in a strictly-ascending array to +0.
 * Mutates in place when `inPlace` is true; otherwise copies only if -0 is present.
 * @param {number[]} values
 * @param {boolean} [inPlace]
 * @return {number[]}
 */
function stripNegZero(values, inPlace) {
  if (values[0] > 0 || values[values.length - 1] < 0) {
    return values;
  }
  const {lo, hi} = _lookup(values, 0);
  const idx = Object.is(values[lo], -0) ? lo : Object.is(values[hi], -0) ? hi : -1;
  if (idx < 0) {
    return values;
  }
  const out = inPlace ? values : values.slice();
  out[idx] = 0;
  return out;
}

/**
 * Continues deduplicating values known to be strictly ascending in [0, dupIdx)
 * with values[dupIdx] === values[dupIdx - 1].
 * Returns null if a subsequent element is non-numeric, NaN, or out of order.
 * @param {number[]} values
 * @param {number} dupIdx
 * @return {number[] | null}
 */
function dedupSortedFrom(values, dupIdx) {
  const len = values.length;
  const out = stripNegZero(values.slice(0, dupIdx), true);
  let prev = out[dupIdx - 1];
  for (let i = dupIdx + 1; i < len; ++i) {
    const v = values[i];
    if (typeof v !== 'number' || !(v >= prev)) {
      return null;
    }
    if (v > prev) {
      prev = v + 0;
      out.push(prev);
    }
  }
  return out;
}

/**
 * Fast O(N) deduplication for already-sorted numeric arrays (normalizing -0 to +0).
 * Returns null if values is unsorted or contains NaN / non-numbers.
 * @param {number[]} values
 * @return {number[] | null}
 */
function tryDedupSorted(values) {
  const len = values.length;
  if (len === 0) {
    return values;
  }
  let prev = values[0];
  if (typeof prev !== 'number' || Number.isNaN(prev)) {
    return null;
  }
  let i = 1;
  for (; i < len; ++i) {
    const v = values[i];
    if (typeof v !== 'number' || !(v > prev)) {
      break;
    }
    prev = v;
  }
  if (i === len) {
    return stripNegZero(values);
  }
  return values[i] === prev ? dedupSortedFrom(values, i) : null;
}

/**
 * Merges two strictly-ascending deduplicated numeric arrays into one.
 * @param {number[]} a
 * @param {number[]} b
 * @return {number[]}
 */
function _mergeUniqueSorted(a, b) {
  const alen = a.length;
  const blen = b.length;
  const out = [];
  let i = 0;
  let j = 0;

  while (i < alen && j < blen) {
    const av = a[i];
    const bv = b[j];
    if (av < bv) {
      out.push(av);
      ++i;
    } else if (bv < av) {
      out.push(bv);
      ++j;
    } else {
      out.push(av);
      ++i;
      ++j;
    }
  }
  while (i < alen) {
    out.push(a[i++]);
  }
  while (j < blen) {
    out.push(b[j++]);
  }
  return out;
}

/**
 * Balanced pairwise merge of sorted unique numeric arrays in O(N log K).
 * @param {number[][]} runs
 * @return {number[]}
 */
function mergeAllSorted(runs) {
  let count = runs.length;
  if (count === 0) {
    return [];
  }
  while (count > 1) {
    let next = 0;
    for (let i = 0; i < count; i += 2) {
      runs[next++] = i + 1 < count
        ? _mergeUniqueSorted(runs[i], runs[i + 1])
        : runs[i];
    }
    count = next;
  }
  return runs[0];
}

/**
 * Returns true if every finite parsed[k][axis] is contained in strictly-ascending base
 * (zero-allocation O(N+M) skip for aligned/subset datasets; conservatively returns false if unsorted).
 * @param {object[]} parsed
 * @param {string} axis
 * @param {number[]} base
 * @return {boolean}
 */
function isParsedSubset(parsed, axis, base) {
  const plen = parsed.length;
  const blen = base.length;
  let bi = 0;
  for (let i = 0; i < plen; ++i) {
    const v = parsed[i][axis];
    if (!isFinite(v)) {
      continue;
    }
    while (bi < blen && base[bi] < v) {
      ++bi;
    }
    if (bi >= blen || base[bi] !== v) {
      return false;
    }
  }
  return true;
}

/**
 * @param {any} controller
 * @param {TimeScale} scale
 * @return {number[]}
 */
function getOwnedParsedValues(controller, scale) {
  const values = controller.getAllParsedValues(scale);
  return controller.getAllParsedValues === origGetAllParsed
    ? values
    : values.slice();
}

/**
 * @param {any} controller
 * @param {TimeScale} scale
 * @return {number[] | null}
 */
function extractSortedUnique(controller, scale) {
  const values = getOwnedParsedValues(controller, scale);
  const fast = tryDedupSorted(values);
  if (fast) {
    return fast;
  }
  values.sort(sorter);
  return tryDedupSorted(values);
}

/**
 * @param {any} controller
 * @param {string} axis
 * @param {number[] | null} base
 * @return {boolean}
 */
function canSkipParsed(controller, axis, base) {
  if (!base || controller.getAllParsedValues !== origGetAllParsed) {
    return false;
  }
  const parsed = controller._cachedMeta && controller._cachedMeta._parsed;
  return !!parsed && isParsedSubset(parsed, axis, base);
}

/**
 * @param {TimeScale} scale
 * @param {object[]} metas
 * @return {number[] | null}
 */
function mergeDatasetTimestamps(scale, metas) {
  const axis = scale.axis;
  const runs = [];
  let base = null;

  for (let i = 0, ilen = metas.length; i < ilen; ++i) {
    const controller = /** @type {any} */ (metas[i]).controller;
    if (canSkipParsed(controller, axis, base)) {
      continue;
    }
    const run = extractSortedUnique(controller, scale);
    if (!run) {
      return null;
    }
    if (run.length) {
      runs.push(run);
      if (!base || run.length > base.length) {
        base = run;
      }
    }
  }

  return mergeAllSorted(runs);
}

/**
 * @param {DateAdapter} adapter
 * @param {*} input
 * @param {*} parser
 * @return {number | null}
 */
function parseAdapter(adapter, input, parser) {
  return typeof parser === 'string'
    ? adapter.parse(input, parser)
    : adapter.parse(input);
}

/**
 * @param {DateAdapter} adapter
 * @param {number} value
 * @param {*} round
 * @param {*} isoWeekday
 * @return {number}
 */
function roundTimestamp(adapter, value, round, isoWeekday) {
  return round === 'week' && (isNumber(isoWeekday) || isoWeekday === true)
    ? adapter.startOf(value, 'isoWeek', isoWeekday)
    : adapter.startOf(value, round);
}

/**
 * @param {DateAdapter} adapter
 * @param {*} input
 * @param {any} opts
 * @return {number}
 */
function parseUncached(adapter, input, opts) {
  const {parser, round, isoWeekday} = opts;
  let value = typeof parser === 'function' ? parser(input) : input;
  if (!isFinite(value)) {
    value = parseAdapter(adapter, value, parser);
  }
  if (value === null) {
    return null;
  }
  return +(round ? roundTimestamp(adapter, value, round, isoWeekday) : value);
}

/**
 * @param {DateAdapter} adapter
 * @param {string} parser
 * @return {string}
 */
function parserLocaleCanary(adapter, parser) {
  const dtFmt = adapter.formats().datetime;
  return '\0' + adapter.format(CANARY_TIMESTAMP, parser)
    + '\0' + adapter.format(CANARY_WINTER, parser)
    + (dtFmt ? '\0' + adapter.format(CANARY_TIMESTAMP, dtFmt) : '');
}

/**
 * @param {DateAdapter} adapter
 * @param {any} opts
 * @return {string | null}
 */
function buildParseCanary(adapter, opts) {
  const {parser, round, isoWeekday} = opts;
  try {
    const s = parseAdapter(adapter, CANARY_ISO_SUMMER, parser);
    const w = parseAdapter(adapter, CANARY_ISO_WINTER, parser);
    if (s === null || w === null || !Number.isFinite(+s) || !Number.isFinite(+w) || +s === +w) {
      return null;
    }
    let sig = round
      ? s + '\0' + w + '\0' + roundTimestamp(adapter, s, round, isoWeekday) + '\0' + roundTimestamp(adapter, w, round, isoWeekday)
      : s + '\0' + w;
    if (typeof parser === 'string') {
      sig += parserLocaleCanary(adapter, parser);
    }
    return sig;
  } catch (e) {
    return null;
  }
}

/**
 * @param {DateAdapter} adapter
 * @return {number}
 */
function verifyDateFast(adapter) {
  try {
    return adapter.parse(new Date(CANARY_TIMESTAMP)) === CANARY_TIMESTAMP
      && adapter.parse(new Date(CANARY_WINTER)) === CANARY_WINTER
      && adapter.parse(new Date(NaN)) === null ? 1 : 0;
  } catch (e) {
    return 0;
  }
}

/**
 * @param {TimeScale} scale
 * @param {*} parser
 * @param {number} upId
 */
function openParseCache(scale, parser, upId) {
  if (typeof parser === 'function') {
    parseCaches.delete(scale);
    return;
  }
  let e = parseCaches.get(scale);
  if (!e) {
    e = {map: null, n: 0, peak: 0};
    parseCaches.set(scale, e);
  } else if (e.n > 0) {
    e.peak = e.n;
    e.n = 0;
  }
  e.on = true;
  e.up = upId;
  e.st = -1;
  e.df = -1;
}

/**
 * @param {TimeScale} scale
 */
function closeParseCache(scale) {
  const e = parseCaches.get(scale);
  if (e) {
    e.on = false;
    e.up = 0;
    e.ad = e.da = e.po = null;
    if (e.map && e.n > 0) {
      trimCache(e.map, Math.max(e.n, e.peak, 512) * 2);
    }
  }
}

/**
 * @param {TimeScale} scale
 * @return {any}
 */
function getActiveParseCache(scale) {
  const e = parseCaches.get(scale);
  const chart = /** @type {any} */ (scale.chart);
  return e && e.on && (!e.up || (chart && chart._up === e.up)) ? e : null;
}

/**
 * @param {any} e
 * @param {DateAdapter} adapter
 * @param {any} opts
 * @return {boolean}
 */
function sameParseConfig(e, adapter, opts) {
  return e.pf === adapter.parse
    && e.sf === adapter.startOf
    && e.p === opts.parser
    && e.r === opts.round
    && e.w === opts.isoWeekday;
}

/**
 * @param {any} e
 * @param {DateAdapter} adapter
 * @param {any} opts
 * @return {boolean}
 */
function isStringHot(e, adapter, opts) {
  return e.st >= 0 && e.ad === adapter && e.po === opts && sameParseConfig(e, adapter, opts);
}

/**
 * @param {any} e
 * @param {DateAdapter} adapter
 * @param {any} opts
 * @param {string | null} sig
 * @param {*} snap
 * @return {boolean}
 */
function canReuseStringMap(e, adapter, opts, sig, snap) {
  return snap !== SNAP_ERR
    && !!e.map
    && e.ctor === adapter.constructor
    && sameParseConfig(e, adapter, opts)
    && e.sig === sig
    && sameSnapshot(e.snap, snap);
}

/**
 * @param {any} e
 * @param {DateAdapter} adapter
 * @param {any} opts
 * @return {Map<string, number> | null}
 */
function ensureStringCache(e, adapter, opts) {
  if (isStringHot(e, adapter, opts)) {
    return e.st ? e.map : null;
  }
  const sig = buildParseCanary(adapter, opts);
  const snap = sig !== null ? snapshotAdapterOptions(adapter.options) : SNAP_ERR;
  const reuse = canReuseStringMap(e, adapter, opts, sig, snap);
  e.ad = adapter;
  e.po = opts;
  e.ctor = adapter.constructor;
  e.pf = adapter.parse;
  e.sf = adapter.startOf;
  e.p = opts.parser;
  e.r = opts.round;
  e.w = opts.isoWeekday;
  if (snap === SNAP_ERR) {
    e.st = 0;
    e.map = null;
    return null;
  }
  if (!reuse) {
    e.sig = sig;
    e.snap = snap;
    e.map = new Map();
  }
  e.st = 1;
  return e.map;
}

/**
 * @param {any} e
 * @param {DateAdapter} adapter
 * @param {string} input
 * @param {any} opts
 * @return {number}
 */
function parseStringCached(e, adapter, input, opts) {
  const map = ensureStringCache(e, adapter, opts);
  if (!map) {
    return parseUncached(adapter, input, opts);
  }
  e.n++;
  let value = map.get(input);
  if (value === undefined) {
    value = parseUncached(adapter, input, opts);
    trimCache(map, Math.max(e.n, e.peak, 512) * 2 - 1);
    map.set(input, value);
  }
  return value;
}

/**
 * @param {any} e
 * @param {DateAdapter} adapter
 * @param {Date} input
 * @return {number | null | undefined}
 */
function parseDateFast(e, adapter, input) {
  if (e.df < 0 || e.da !== adapter || e.dp !== adapter.parse) {
    e.da = adapter;
    e.dp = adapter.parse;
    e.df = verifyDateFast(adapter);
  }
  if (e.df !== 1) {
    return undefined;
  }
  const t = input.getTime();
  return Number.isNaN(t) ? null : Math.abs(t) < DATE_FAST_LIMIT ? t : undefined;
}

/**
 * @param {TimeScale} scale
 * @param {DateAdapter} adapter
 * @param {*} input
 * @param {any} opts
 * @return {number | null | undefined}
 */
function tryParseCached(scale, adapter, input, opts) {
  const e = getActiveParseCache(scale);
  if (!e) {
    return undefined;
  }
  if (typeof input === 'string') {
    return parseStringCached(e, adapter, input, opts);
  }
  if (!opts.parser && !opts.round && input instanceof Date) {
    return parseDateFast(e, adapter, input);
  }
  return undefined;
}

/**
 * @param {TimeScale} scale
 * @param {*} input
 * @return {number}
 */
function parse(scale, input) {
  if (isNullOrUndef(input)) {
    return null;
  }
  const opts = scale._parseOpts;
  const {parser, round} = opts;
  if (typeof input === 'number' && !parser && !round && Number.isFinite(input)) {
    return input;
  }
  const adapter = scale._adapter;
  if (typeof parser !== 'function') {
    const cached = tryParseCached(scale, adapter, input, opts);
    if (cached !== undefined) {
      return cached;
    }
  }
  return parseUncached(adapter, input, opts);
}

/**
 * Figures out what unit results in an appropriate number of auto-generated ticks
 * @param {Unit} minUnit
 * @param {number} min
 * @param {number} max
 * @param {number} capacity
 * @return {object}
 */
function determineUnitForAutoTicks(minUnit, min, max, capacity) {
  const ilen = UNITS.length;

  for (let i = UNITS.indexOf(minUnit); i < ilen - 1; ++i) {
    const interval = INTERVALS[UNITS[i]];
    const factor = interval.steps ? interval.steps : Number.MAX_SAFE_INTEGER;

    if (interval.common && Math.ceil((max - min) / (factor * interval.size)) <= capacity) {
      return UNITS[i];
    }
  }

  return UNITS[ilen - 1];
}

/**
 * Figures out what unit to format a set of ticks with
 * @param {TimeScale} scale
 * @param {number} numTicks
 * @param {Unit} minUnit
 * @param {number} min
 * @param {number} max
 * @return {Unit}
 */
function determineUnitForFormatting(scale, numTicks, minUnit, min, max) {
  const minIdx = UNITS.indexOf(minUnit);
  for (let i = UNITS.length - 1; i >= minIdx; i--) {
    const unit = UNITS[i];
    if (INTERVALS[unit].common && scale._adapter.diff(max, min, unit) >= numTicks - 1) {
      return unit;
    }
  }

  return UNITS[minUnit ? minIdx : 0];
}

/**
 * @param {Unit} unit
 * @return {object}
 */
function determineMajorUnit(unit) {
  for (let i = UNITS.indexOf(unit) + 1, ilen = UNITS.length; i < ilen; ++i) {
    if (INTERVALS[UNITS[i]].common) {
      return UNITS[i];
    }
  }
}

/**
 * Adds a time to the ascending list of tick timestamps.
 * @param {number[]} ticks
 * @param {number} time - not less than the times added before
 * @param {number[]} [timestamps] - if defined, snap to these timestamps
 */
function addTick(ticks, time, timestamps) {
  let timestamp = time;
  if (timestamps) {
    if (!timestamps.length) {
      return;
    }
    const {lo, hi} = _lookup(timestamps, time);
    timestamp = timestamps[lo] >= time ? timestamps[lo] : timestamps[hi];
  }
  // The times come in ascending order, so a repeated timestamp is the last one added
  if (ticks[ticks.length - 1] !== timestamp) {
    ticks.push(timestamp);
  }
}

/**
 * @param {number[]} values
 * @return {boolean}
 */
function isStrictlyAscending(values) {
  let prev = values[0];
  if (typeof prev !== 'number' || Number.isNaN(prev)) {
    return false;
  }
  for (let i = 1, ilen = values.length; i < ilen; ++i) {
    const v = values[i];
    if (typeof v !== 'number' || !(v > prev)) {
      return false;
    }
    prev = v;
  }
  return true;
}

/**
 * @param {number[]} values
 * @param {number} target
 * @param {number} lo
 * @param {number} len
 * @return {number}
 */
function findTickIndex(values, target, lo, len) {
  let hi = len;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid] < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * @param {number[]} values
 * @return {Map<number, number>}
 */
function buildTickMap(values) {
  /** @type {Map<number, number>} */
  const map = new Map();
  for (let i = 0, ilen = values.length; i < ilen; ++i) {
    map.set(values[i], i);
  }
  return map;
}

/**
 * @param {TimeScale} scale
 * @param {object[]} ticks
 * @param {number[]} values
 * @param {Unit} majorUnit
 * @return {object[]}
 */
function setMajorTicks(scale, ticks, values, majorUnit) {
  const adapter = scale._adapter;
  const len = values.length;
  const map = isStrictlyAscending(values) ? null : buildTickMap(values);
  const first = +adapter.startOf(values[0], majorUnit);
  const last = values[len - 1];
  let lo = 0;
  let prev = -Infinity;

  for (let major = first; major <= last; major = +adapter.add(major, 1, majorUnit)) {
    if (map) {
      const index = map.get(major);
      if (index >= 0) {
        ticks[index].major = true;
      }
    } else {
      if (major < prev) {
        lo = 0;
      }
      prev = major;
      lo = findTickIndex(values, major, lo, len);
      if (lo < len && values[lo] === major) {
        ticks[lo].major = true;
        lo++;
      }
    }
  }
  return ticks;
}

/**
 * @param {TimeScale} scale
 * @param {number[]} values
 * @param {Unit|undefined} [majorUnit]
 * @return {object[]}
 */
function ticksFromTimestamps(scale, values, majorUnit) {
  const ilen = values.length;
  const ticks = new Array(ilen);
  let i;

  for (i = 0; i < ilen; ++i) {
    ticks[i] = {value: values[i], major: false};
  }
  if (ilen === 0 || !majorUnit) {
    return ticks;
  }

  // We set the major ticks separately from the above loop because calling startOf for every tick
  // is expensive when there is a large number of ticks
  return setMajorTicks(scale, ticks, values, majorUnit);
}

export default class TimeScale extends Scale {

  static id = 'time';

  /**
   * @type {any}
   */
  static defaults = {
    /**
     * Scale boundary strategy (bypassed by min/max time options)
     * - `data`: make sure data are fully visible, ticks outside are removed
     * - `ticks`: make sure ticks are fully visible, data outside are truncated
     * @see https://github.com/chartjs/Chart.js/pull/4556
     * @since 2.7.0
     */
    bounds: 'data',

    adapters: {},
    time: {
      parser: false, // false == a pattern string from or a custom callback that converts its argument to a timestamp
      unit: false, // false == automatic or override with week, month, year, etc.
      round: false, // none, or override with week, month, year, etc.
      isoWeekday: false, // override week start day
      minUnit: 'millisecond',
      displayFormats: {}
    },
    ticks: {
      /**
       * Ticks generation input values:
       * - 'auto': generates "optimal" ticks based on scale size and time options.
       * - 'data': generates ticks from data (including labels from data {t|x|y} objects).
       * - 'labels': generates ticks from user given `data.labels` values ONLY.
       * @see https://github.com/chartjs/Chart.js/pull/4507
       * @since 2.7.0
       */
      source: 'auto',

      callback: false,

      major: {
        enabled: false
      }
    }
  };

  /**
	 * @param {object} props
	 */
  constructor(props) {
    super(props);

    /** @type {{data: number[], labels: number[], all: number[]}} */
    this._cache = {
      data: [],
      labels: [],
      all: []
    };

    /** @type {Unit} */
    this._unit = 'day';
    /** @type {Unit=} */
    this._majorUnit = undefined;
    this._offsets = {};
    this._normalized = false;
    this._parseOpts = undefined;
  }

  init(scaleOpts, opts = {}) {
    const time = scaleOpts.time || (scaleOpts.time = {});
    /** @type {DateAdapter} */
    const adapter = this._adapter = new adapters._date(scaleOpts.adapters.date);

    adapter.init(opts);

    // Backward compatibility: before introducing adapter, `displayFormats` was
    // supposed to contain *all* unit/string pairs but this can't be resolved
    // when loading the scale (adapters are loaded afterward), so let's populate
    // missing formats on update
    mergeIf(time.displayFormats, adapter.formats());

    this._parseOpts = {
      parser: time.parser,
      round: time.round,
      isoWeekday: time.isoWeekday
    };
    const chart = /** @type {any} */ (this.chart);
    const upId = (chart && chart._up) || 0;
    openParseCache(this, time.parser, upId);
    try {
      super.init(scaleOpts);
    } finally {
      if (!upId) {
        closeParseCache(this);
      }
    }

    this._normalized = opts.normalized;
  }

  /**
	 * @param {*} raw
	 * @param {number?} [index]
	 * @return {number}
	 */
  parse(raw, index) { // eslint-disable-line no-unused-vars
    if (raw === undefined) {
      return null;
    }
    return parse(this, raw);
  }

  beforeLayout() {
    super.beforeLayout();
    this._cache = {
      data: [],
      labels: [],
      all: []
    };
  }

  afterUpdate() {
    closeParseCache(this);
    super.afterUpdate();
  }

  determineDataLimits() {
    const options = this.options;
    const adapter = this._adapter;
    const unit = options.time.unit || 'day';
    // eslint-disable-next-line prefer-const
    let {min, max, minDefined, maxDefined} = this.getUserBounds();

    /**
		 * @param {object} bounds
		 */
    function _applyBounds(bounds) {
      if (!minDefined && !isNaN(bounds.min)) {
        min = Math.min(min, bounds.min);
      }
      if (!maxDefined && !isNaN(bounds.max)) {
        max = Math.max(max, bounds.max);
      }
    }

    // If we have user provided `min` and `max` labels / data bounds can be ignored
    if (!minDefined || !maxDefined) {
      // Labels are always considered, when user did not force bounds
      _applyBounds(this._getLabelBounds());

      // If `bounds` is `'ticks'` and `ticks.source` is `'labels'`,
      // data bounds are ignored (and don't need to be determined)
      if (options.bounds !== 'ticks' || options.ticks.source !== 'labels') {
        _applyBounds(this.getMinMax(false));
      }
    }

    min = isFinite(min) && !isNaN(min) ? min : +adapter.startOf(Date.now(), unit);
    max = isFinite(max) && !isNaN(max) ? max : +adapter.endOf(Date.now(), unit) + 1;

    // Make sure that max is strictly higher than min (required by the timeseries lookup table)
    this.min = Math.min(min, max - 1);
    this.max = Math.max(min + 1, max);
  }

  /**
	 * @private
	 */
  _getLabelBounds() {
    const arr = this.getLabelTimestamps();
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;

    if (arr.length) {
      min = arr[0];
      max = arr[arr.length - 1];
    }
    return {min, max};
  }

  /**
	 * @return {object[]}
	 */
  buildTicks() {
    const options = this.options;
    const timeOpts = options.time;
    const tickOpts = options.ticks;
    const timestamps = tickOpts.source === 'labels' ? this.getLabelTimestamps() : this._generate();

    if (options.bounds === 'ticks' && timestamps.length) {
      const tickMin = finiteOrDefault(this._userMin, timestamps[0]);
      const tickMax = finiteOrDefault(this._userMax, timestamps[timestamps.length - 1]);
      if (tickMin < tickMax) {
        this.min = tickMin;
        this.max = tickMax;
      }
    }

    const min = this.min;
    const max = this.max;

    const ticks = _filterBetween(timestamps, min, max);

    // PRIVATE
    // determineUnitForFormatting relies on the number of ticks so we don't use it when
    // autoSkip is enabled because we don't yet know what the final number of ticks will be
    this._unit = timeOpts.unit || (tickOpts.autoSkip
      ? determineUnitForAutoTicks(timeOpts.minUnit, min, max, this._getLabelCapacity(min))
      : determineUnitForFormatting(this, ticks.length, timeOpts.minUnit, min, max));
    this._majorUnit = !tickOpts.major.enabled || this._unit === 'year' ? undefined
      : determineMajorUnit(this._unit);
    this.initOffsets(timestamps);

    // Find the major ticks while the timestamps are in ascending order
    const result = ticksFromTimestamps(this, ticks, this._majorUnit);

    return options.reverse ? result.reverse() : result;
  }

  afterAutoSkip() {
    // Offsets for bar charts need to be handled with the auto skipped
    // ticks. Once ticks have been skipped, we re-compute the offsets.
    if (this.options.offsetAfterAutoskip) {
      const timestamps = this.ticks.map(tick => +tick.value);
      this.initOffsets(this.options.reverse ? timestamps.reverse() : timestamps);
    }
  }

  /**
	 * Returns the start and end offsets from edges in the form of {start, end}
	 * where each value is a relative width to the scale and ranges between 0 and 1.
	 * They add extra margins on the both sides by scaling down the original scale.
	 * Offsets are added when the `offset` option is true.
	 * @param {number[]} timestamps
	 * @protected
	 */
  initOffsets(timestamps = []) {
    let start = 0;
    let end = 0;
    let first, last;

    if (this.options.offset && timestamps.length) {
      first = this.getDecimalForValue(timestamps[0]);
      if (timestamps.length === 1) {
        start = 1 - first;
      } else {
        start = (this.getDecimalForValue(timestamps[1]) - first) / 2;
      }
      last = this.getDecimalForValue(timestamps[timestamps.length - 1]);
      if (timestamps.length === 1) {
        end = last;
      } else {
        end = (last - this.getDecimalForValue(timestamps[timestamps.length - 2])) / 2;
      }
    }
    const limit = timestamps.length < 3 ? 0.5 : 0.25;
    start = _limitValue(start, 0, limit);
    end = _limitValue(end, 0, limit);

    this._offsets = {start, end, factor: 1 / (start + 1 + end)};
  }

  /**
	 * Generates a maximum of `capacity` timestamps between min and max, rounded to the
	 * `minor` unit using the given scale time `options`.
	 * Important: this method can return ticks outside the min and max range, it's the
	 * responsibility of the calling code to clamp values if needed.
	 * @return {number[]} the timestamps in ascending order, without duplicates
	 * @protected
	 */
  _generate() {
    const adapter = this._adapter;
    const min = this.min;
    const max = this.max;
    const options = this.options;
    const timeOpts = options.time;
    // @ts-ignore
    const minor = timeOpts.unit || determineUnitForAutoTicks(timeOpts.minUnit, min, max, this._getLabelCapacity(min));
    const stepSize = valueOrDefault(options.ticks.stepSize, 1);
    const weekday = minor === 'week' ? timeOpts.isoWeekday : false;
    const hasWeekday = isNumber(weekday) || weekday === true;
    let first = min;

    // For 'week' unit, handle the first day of week option
    if (hasWeekday) {
      first = +adapter.startOf(first, 'isoWeek', weekday);
    }

    // Align first ticks on unit
    first = +adapter.startOf(first, hasWeekday ? 'day' : minor);

    // Prevent browser from freezing in case user options request millions of milliseconds
    if (adapter.diff(max, min, minor) > 100000 * stepSize) {
      throw new Error(min + ' and ' + max + ' are too far apart with stepSize of ' + stepSize + ' ' + minor);
    }

    const timestamps = options.ticks.source === 'data' ? this.getDataTimestamps() : undefined;
    return pushGeneratedTicks(adapter, minor, stepSize, first, max, options.bounds, timestamps);
  }

  /**
	 * @param {number} value
	 * @return {string}
	 */
  getLabelForValue(value) {
    const adapter = this._adapter;
    const timeOpts = this.options.time;

    if (timeOpts.tooltipFormat) {
      return adapter.format(value, timeOpts.tooltipFormat);
    }
    return adapter.format(value, timeOpts.displayFormats.datetime);
  }

  /**
	 * @param {number} value
	 * @param {string|undefined} format
	 * @return {string}
	 */
  format(value, format) {
    const options = this.options;
    const formats = options.time.displayFormats;
    const unit = this._unit;
    const fmt = format || formats[unit];
    return this._adapter.format(value, fmt);
  }

  /**
	 * Function to format an individual tick mark
	 * @param {number} time
	 * @param {number} index
	 * @param {object[]} ticks
	 * @param {string|undefined} [format]
	 * @return {string}
	 * @private
	 */
  _tickFormatFunction(time, index, ticks, format) {
    const options = this.options;
    const formatter = options.ticks.callback;

    if (formatter) {
      return call(formatter, [time, index, ticks], this);
    }

    const formats = options.time.displayFormats;
    const unit = this._unit;
    const majorUnit = this._majorUnit;
    const minorFormat = unit && formats[unit];
    const majorFormat = majorUnit && formats[majorUnit];
    const tick = ticks[index];
    const major = majorUnit && majorFormat && tick && tick.major;

    return this._adapter.format(time, format || (major ? majorFormat : minorFormat));
  }

  /**
	 * @param {object[]} ticks
	 */
  generateTickLabels(ticks) {
    // Read the callback once: an options read per tick costs an allocation in the resolver
    const formatter = this.options.ticks.callback;
    const ilen = ticks.length;
    if (!ilen) {
      if (!this.ticks || !this.ticks.length) {
        formatCaches.delete(this);
        parseCaches.delete(this);
      }
      return;
    }
    if (!formatter && this._tickFormatFunction === origTickFormat && formatTicksCached(this, ticks)) {
      return;
    }
    let i, tick;

    for (i = 0; i < ilen; ++i) {
      tick = ticks[i];
      tick.label = formatter
        ? call(formatter, [tick.value, i, ticks], this)
        : this._tickFormatFunction(tick.value, i, ticks);
    }
  }

  /**
	 * @param {number} value - Milliseconds since epoch (1 January 1970 00:00:00 UTC)
	 * @return {number}
	 */
  getDecimalForValue(value) {
    return value === null ? NaN : (value - this.min) / (this.max - this.min);
  }

  /**
	 * @param {number} value - Milliseconds since epoch (1 January 1970 00:00:00 UTC)
	 * @return {number}
	 */
  getPixelForValue(value) {
    const offsets = this._offsets;
    const pos = this.getDecimalForValue(value);
    return this.getPixelForDecimal((offsets.start + pos) * offsets.factor);
  }

  /**
	 * @param {number} pixel
	 * @return {number}
	 */
  getValueForPixel(pixel) {
    const offsets = this._offsets;
    const pos = this.getDecimalForPixel(pixel) / offsets.factor - offsets.start;
    return this.min + pos * (this.max - this.min);
  }

  /**
	 * @param {string} label
	 * @return {{w:number, h:number}}
	 * @private
	 */
  _getLabelSize(label) {
    const ticksOpts = this.options.ticks;
    const tickFont = this._resolveTickFontOptions(0);
    this.ctx.font = tickFont.string;
    const tickLabelWidth = this.ctx.measureText(label).width;
    const angle = toRadians(this.isHorizontal() ? ticksOpts.maxRotation : ticksOpts.minRotation);
    const cosRotation = Math.cos(angle);
    const sinRotation = Math.sin(angle);
    const tickFontSize = tickFont.size;

    return {
      w: (tickLabelWidth * cosRotation) + (tickFontSize * sinRotation),
      h: (tickLabelWidth * sinRotation) + (tickFontSize * cosRotation)
    };
  }

  /**
	 * @param {number} exampleTime
	 * @return {number}
	 * @private
	 */
  _getLabelCapacity(exampleTime) {
    const timeOpts = this.options.time;
    const displayFormats = timeOpts.displayFormats;

    // pick the longest format (milliseconds) for guesstimation
    const format = displayFormats[timeOpts.unit] || displayFormats.millisecond;
    const exampleLabel = this._tickFormatFunction(exampleTime, 0, ticksFromTimestamps(this, [exampleTime], this._majorUnit), format);
    const size = this._getLabelSize(exampleLabel);
    // subtract 1 - if offset then there's one less label than tick
    // if not offset then one half label padding is added to each end leaving room for one less label
    const capacity = Math.floor(this.isHorizontal() ? this.width / size.w : this.height / size.h) - 1;
    return capacity > 0 ? capacity : 1;
  }

  /**
	 * @protected
	 */
  getDataTimestamps() {
    let timestamps = this._cache.data || [];

    if (timestamps.length) {
      return timestamps;
    }

    const metas = this.getMatchingVisibleMetas();
    const ilen = metas.length;

    if (this._normalized && ilen) {
      return (this._cache.data = metas[0].controller.getAllParsedValues(this));
    }

    if (ilen === 1) {
      return (this._cache.data = this.normalize(getOwnedParsedValues(metas[0].controller, this)));
    }

    if (ilen > 1 && this.normalize === origNormalize) {
      const merged = mergeDatasetTimestamps(this, metas);
      if (merged) {
        return (this._cache.data = merged);
      }
    }

    for (let i = 0; i < ilen; ++i) {
      timestamps = timestamps.concat(metas[i].controller.getAllParsedValues(this));
    }

    return (this._cache.data = this.normalize(timestamps));
  }

  /**
	 * @protected
	 */
  getLabelTimestamps() {
    const timestamps = this._cache.labels || [];
    let i, ilen;

    if (timestamps.length) {
      return timestamps;
    }

    const labels = this.getLabels();
    ilen = labels.length;
    if (!ilen) {
      return (this._cache.labels = timestamps);
    }
    const wasActive = !!getActiveParseCache(this);
    if (!wasActive) {
      openParseCache(this, this._parseOpts.parser, 0);
    }
    try {
      for (i = 0; i < ilen; ++i) {
        timestamps.push(parse(this, labels[i]));
      }
    } finally {
      if (!wasActive) {
        closeParseCache(this);
      }
    }

    return (this._cache.labels = this._normalized ? timestamps : this.normalize(timestamps));
  }

  /**
	 * @param {number[]} values
	 * @protected
	 */
  normalize(values) {
    const fast = tryDedupSorted(values);
    if (fast) {
      return fast;
    }
    // It seems to be somewhat faster to do sorting first
    values.sort(sorter);
    return tryDedupSorted(values) || _arrayUnique(values);
  }
}

origTickFormat = /** @type {any} */ (TimeScale.prototype)._tickFormatFunction;
origNormalize = /** @type {any} */ (TimeScale.prototype).normalize;
