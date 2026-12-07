import TimeScale from './scale.time.js';
import {_lookup, _lookupByKey} from '../helpers/helpers.collection.js';

/**
 * @param {any} table
 * @param {number} idx
 * @param {number} val
 * @return {boolean}
 */
function matchTime(table, idx, val) {
  return table[idx].time < val && val <= table[idx + 1].time;
}

/**
 * @param {any} table
 * @param {number} val
 * @param {number} last
 * @param {any} cursor
 * @return {number}
 */
function hintTime(table, val, last, cursor) {
  const h = cursor.hint || 0;
  if (h < last && matchTime(table, h, val)) {
    return h;
  }
  if (h + 1 < last && matchTime(table, h + 1, val)) {
    return (cursor.hint = h + 1);
  }
  if (h > 0 && h <= last && matchTime(table, h - 1, val)) {
    return (cursor.hint = h - 1);
  }
  return -1;
}

/**
 * Finds the interval index lo matching _lookupByKey(table, 'time', val)
 * for table[0].time <= val <= table[last].time (length > 2).
 * @param {any} table
 * @param {number} val
 * @param {number} last
 * @param {any} [cursor]
 * @return {number}
 */
function lookupTime(table, val, last, cursor) {
  if (cursor) {
    const hit = hintTime(table, val, last, cursor);
    if (hit >= 0) {
      return hit;
    }
  }

  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (table[mid].time < val) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  if (cursor) {
    cursor.hint = lo;
  }
  return lo;
}

/**
 * Linearly interpolates the given source `val` using the table. If value is out of bounds, values
 * at edges are used for the interpolation.
 * @param {object} table
 * @param {number} val
 * @param {boolean} [reverse] lookup time based on position instead of vice versa
 * @param {any} [cursor]
 * @return {object}
 */
function interpolate(table, val, reverse, cursor) {
  let lo = 0;
  let hi = table.length - 1;
  let prevSource, nextSource, prevTarget, nextTarget;
  if (reverse) {
    if (hi > 1 && val >= table[lo].pos && val <= table[hi].pos) {
      ({lo, hi} = _lookupByKey(table, 'pos', val));
    }
    ({pos: prevSource, time: prevTarget} = table[lo]);
    ({pos: nextSource, time: nextTarget} = table[hi]);
  } else {
    if (hi > 1 && val >= table[lo].time && val <= table[hi].time) {
      lo = lookupTime(table, val, hi, cursor);
      hi = lo + 1;
    }
    ({time: prevSource, pos: prevTarget} = table[lo]);
    ({time: nextSource, pos: nextTarget} = table[hi]);
  }

  const span = nextSource - prevSource;
  return span ? prevTarget + (nextTarget - prevTarget) * (val - prevSource) / span : prevTarget;
}

/**
 * Finds the slice [start, end) of sorted timestamps within [min, max].
 * @param {number[]} timestamps
 * @param {number} min
 * @param {number} max
 * @return {{start: number, end: number}}
 */
function findRange(timestamps, min, max) {
  const len = timestamps.length;
  if (!len || !(min <= timestamps[len - 1]) || !(max >= timestamps[0])) {
    return {start: 0, end: 0};
  }
  const start = timestamps[0] >= min ? 0 : _lookup(timestamps, min).hi;
  const end = timestamps[len - 1] <= max ? len : _lookup(timestamps, max, (i) => timestamps[i] <= max).hi;
  return {start, end};
}

/**
 * Returns timestamps with value inserted in sorted order (copy-on-write) if absent.
 * @param {any} timestamps
 * @param {number} value
 * @return {any}
 */
function insertTimestamp(timestamps, value) {
  const len = timestamps.length;
  if (len === 0) {
    return [value];
  }
  if (value < timestamps[0]) {
    return [value].concat(timestamps);
  }
  if (value > timestamps[len - 1]) {
    return timestamps.concat(value);
  }
  if (value === timestamps[0] || value === timestamps[len - 1]) {
    return timestamps;
  }
  const {hi} = _lookup(timestamps, value);
  if (timestamps[hi] === value) {
    return timestamps;
  }
  const out = timestamps.slice();
  out.splice(hi, 0, value);
  return out;
}

class TimeSeriesScale extends TimeScale {

  static id = 'timeseries';

  /**
   * @type {any}
   */
  static defaults = TimeScale.defaults;

  /**
	 * @param {object} props
	 */
  constructor(props) {
    super(props);

    /** @type {object[]} */
    this._table = [];
    /** @type {number} */
    this._minPos = undefined;
    /** @type {number} */
    this._tableRange = undefined;
  }

  /**
	 * @protected
	 */
  initOffsets() {
    const timestamps = this._getTimestampsForTable();
    const table = this._table = this.buildLookupTable(timestamps);
    this._minPos = interpolate(table, this.min);
    this._tableRange = interpolate(table, this.max) - this._minPos;
    super.initOffsets(timestamps);
  }

  afterAutoSkip() {
    if (this.options.offsetAfterAutoskip) {
      const timestamps = this.ticks.map(tick => +tick.value);
      super.initOffsets(this.options.reverse ? timestamps.reverse() : timestamps);
    }
  }

  /**
	 * Returns an array of {time, pos} objects used to interpolate a specific `time` or position
	 * (`pos`) on the scale, by searching entries before and after the requested value. `pos` is
	 * a decimal between 0 and 1: 0 being the start of the scale (left or top) and 1 the other
	 * extremity (left + width or top + height). Note that it would be more optimized to directly
	 * store pre-computed pixels, but the scale dimensions are not guaranteed at the time we need
	 * to create the lookup table. The table ALWAYS contains at least two items: min and max.
	 * @param {number[]} timestamps
	 * @return {object[]}
	 * @protected
	 */
  buildLookupTable(timestamps) {
    const {min, max} = this;
    const {start, end} = findRange(timestamps, min, max);
    const count = end - start;

    if (count < 2) {
      // In case there is less that 2 timestamps between min and max, the scale is defined by min and max
      return [
        {time: min, pos: 0},
        {time: max, pos: 1}
      ];
    }

    const last = end - 1;
    const denom = count - 1;
    const table = [{time: timestamps[start], pos: 0}];
    let prev = timestamps[start];
    let curr = timestamps[start + 1];

    for (let i = start + 1; i < last; ++i) {
      const next = timestamps[i + 1];
      // only add points that breaks the scale linearity
      if (Math.round((next + prev) / 2) !== curr) {
        table.push({time: curr, pos: (i - start) / denom});
      }
      prev = curr;
      curr = next;
    }

    table.push({time: timestamps[last], pos: 1});
    return table;
  }

  /**
    * Generates all timestamps defined in the data.
    * Important: this method can return ticks outside the min and max range, it's the
    * responsibility of the calling code to clamp values if needed.
    * @protected
    */
  _generate() {
    const min = this.min;
    const max = this.max;
    const orig = super.getDataTimestamps();
    let timestamps = insertTimestamp(orig, min);
    if (timestamps.length === 1) {
      const first = timestamps[0];
      timestamps = max < first ? [max, first] : [first, max];
    } else {
      timestamps = insertTimestamp(timestamps, max);
    }
    if (timestamps !== orig) {
      this._cache.data = timestamps;
    }
    return timestamps;
  }

  /**
	 * Returns all timestamps
	 * @return {number[]}
	 * @private
	 */
  _getTimestampsForTable() {
    let timestamps = this._cache.all || [];

    if (timestamps.length) {
      return timestamps;
    }

    const data = this.getDataTimestamps();
    const label = this.getLabelTimestamps();
    if (data.length && label.length) {
      // If combining labels and data (data might not contain all labels),
      // we need to recheck uniqueness and sort
      timestamps = this.normalize(data.concat(label));
    } else {
      timestamps = data.length ? data : label;
    }
    timestamps = this._cache.all = timestamps;

    return timestamps;
  }

  /**
	 * @param {number} value - Milliseconds since epoch (1 January 1970 00:00:00 UTC)
	 * @return {number}
	 */
  getDecimalForValue(value) {
    return value === null ? NaN : (interpolate(this._table, value, false, this._offsets) - this._minPos) / this._tableRange;
  }

  /**
	 * @param {number} pixel
	 * @return {number}
	 */
  getValueForPixel(pixel) {
    const offsets = this._offsets;
    const decimal = this.getDecimalForPixel(pixel) / offsets.factor - offsets.start;
    return interpolate(this._table, decimal * this._tableRange + this._minPos, true);
  }
}

export default TimeSeriesScale;
