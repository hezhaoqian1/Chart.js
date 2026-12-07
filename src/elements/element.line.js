import animator from '../core/core.animator.js';
import Element from '../core/core.element.js';
import {_fn} from '../core/core.fast.js';
import {_bezierInterpolation, _pointInLine, _steppedInterpolation} from '../helpers/helpers.interpolation.js';
import {_computeSegments, _boundSegments} from '../helpers/helpers.segment.js';
import {_steppedLineTo, _bezierCurveTo} from '../helpers/helpers.canvas.js';
import {_updateBezierControlPoints} from '../helpers/helpers.curve.js';
import {valueOrDefault} from '../helpers/index.js';

/**
 * @typedef { import('./element.point.js').default } PointElement
 */

const UNSET = {};
const styleState = () => [UNSET, UNSET, UNSET, UNSET, UNSET, UNSET];

function setStyle(ctx, options, style = options, prev = styleState()) {
  let v = valueOrDefault(style.borderCapStyle, options.borderCapStyle);
  if (prev[0] !== v) {
    ctx.lineCap = prev[0] = v;
  }
  v = valueOrDefault(style.borderDash, options.borderDash);
  if (prev[1] !== v) {
    ctx.setLineDash(prev[1] = v);
  }
  v = valueOrDefault(style.borderDashOffset, options.borderDashOffset);
  if (prev[2] !== v) {
    ctx.lineDashOffset = prev[2] = v;
  }
  v = valueOrDefault(style.borderJoinStyle, options.borderJoinStyle);
  if (prev[3] !== v) {
    ctx.lineJoin = prev[3] = v;
  }
  v = valueOrDefault(style.borderWidth, options.borderWidth);
  if (prev[4] !== v) {
    ctx.lineWidth = prev[4] = v;
  }
  v = valueOrDefault(style.borderColor, options.borderColor);
  if (prev[5] !== v) {
    ctx.strokeStyle = prev[5] = v;
  }
}

function lineTo(ctx, previous, target) {
  ctx.lineTo(target.x, target.y);
}

/**
 * @returns {any}
 */
function getLineMethod(options) {
  if (options.stepped) {
    return _steppedLineTo;
  }

  if (options.tension || options.cubicInterpolationMode === 'monotone') {
    return _bezierCurveTo;
  }

  return lineTo;
}

function pathVars(points, segment, params = {}) {
  const count = points.length;
  const {start: paramsStart = 0, end: paramsEnd = count - 1} = params;
  const {start: segmentStart, end: segmentEnd} = segment;
  const start = Math.max(paramsStart, segmentStart);
  const end = Math.min(paramsEnd, segmentEnd);
  const outside = paramsStart < segmentStart && paramsEnd < segmentStart || paramsStart > segmentEnd && paramsEnd > segmentEnd;

  return {
    count,
    start,
    loop: segment.loop,
    ilen: end < start && !outside ? count + end - start : end - start
  };
}

/**
 * Create path from points, grouping by truncated x-coordinate
 * Points need to be in order by x-coordinate for this to work efficiently
 * @param {CanvasRenderingContext2D|Path2D} ctx - Context
 * @param {LineElement} line
 * @param {object} segment
 * @param {number} segment.start - start index of the segment, referring the points array
 * @param {number} segment.end - end index of the segment, referring the points array
 * @param {boolean} segment.loop - indicates that the segment is a loop
 * @param {object} params
 * @param {boolean} params.move - move to starting point (vs line to it)
 * @param {boolean} params.reverse - path the segment from end to start
 * @param {number} params.start - limit segment to points starting from `start` index
 * @param {number} params.end - limit segment to points ending at `start` + `count` index
 */
function pathSegment(ctx, line, segment, params) {
  const {points, options} = line;
  const {count, start, loop, ilen} = pathVars(points, segment, params);
  const lineMethod = getLineMethod(options);
  // eslint-disable-next-line prefer-const
  let {move = true, reverse} = params || {};
  let i, point, prev;

  for (i = 0; i <= ilen; ++i) {
    point = points[(start + (reverse ? ilen - i : i)) % count];

    if (point.skip) {
      // If there is a skipped point inside a segment, spanGaps must be true
      continue;
    } else if (move) {
      ctx.moveTo(point.x, point.y);
      move = false;
    } else {
      lineMethod(ctx, prev, point, reverse, options.stepped);
    }

    prev = point;
  }

  if (loop) {
    point = points[(start + (reverse ? ilen : 0)) % count];
    lineMethod(ctx, prev, point, reverse, options.stepped);
  }

  return !!loop;
}

/**
 * Create path from points, grouping by truncated x-coordinate
 * Points need to be in order by x-coordinate for this to work efficiently
 * @param {CanvasRenderingContext2D|Path2D} ctx - Context
 * @param {LineElement} line
 * @param {object} segment
 * @param {number} segment.start - start index of the segment, referring the points array
 * @param {number} segment.end - end index of the segment, referring the points array
 * @param {boolean} segment.loop - indicates that the segment is a loop
 * @param {object} params
 * @param {boolean} params.move - move to starting point (vs line to it)
 * @param {boolean} params.reverse - path the segment from end to start
 * @param {number} params.start - limit segment to points starting from `start` index
 * @param {number} params.end - limit segment to points ending at `start` + `count` index
 */
function fastPathSegment(ctx, line, segment, params) {
  const points = line.points;
  const {count, start, ilen} = pathVars(points, segment, params);
  const {move = true, reverse} = params || {};
  // The x/y accumulators are plain locals, not captured by closures: a double
  // in a closure's context is boxed, which would allocate on every point.
  let i, point, avgX, countX, prevX, minY, maxY, lastY;
  avgX = countX = minY = maxY = lastY = 0;
  prevX = NaN;

  if (move) {
    point = points[(start + (reverse ? ilen : 0)) % count];
    ctx.moveTo(point.x, point.y);
  }

  for (i = 0; i <= ilen; ++i) {
    point = points[(start + (reverse ? ilen - i : i)) % count];

    if (point.skip) {
      // If there is a skipped point inside a segment, spanGaps must be true
      continue;
    }

    const x = point.x;
    const y = point.y;
    const truncX = x | 0; // truncated x-coordinate

    if (truncX === prevX) {
      // Determine `minY` / `maxY` and `avgX` while we stay within same x-position
      if (y < minY) {
        minY = y;
      } else if (y > maxY) {
        maxY = y;
      }
      // For first point in group, countX is `0`, so average will be `x` / 1.
      avgX = (countX * avgX + x) / ++countX;
    } else {
      drawGroup(ctx, avgX, minY, maxY, lastY);
      // Draw line to next x-position, using the first (or only)
      // y-value in that group
      ctx.lineTo(x, y);

      prevX = truncX;
      countX = 0;
      minY = maxY = y;
    }
    // Keep track of the last y-value in group
    lastY = y;
  }
  drawGroup(ctx, avgX, minY, maxY, lastY);
}

/**
 * Draws the vertical extent of a group of points that share a truncated x-coordinate
 */
function drawGroup(ctx, avgX, minY, maxY, lastY) {
  if (minY !== maxY) {
    // Draw line to maxY and minY, using the average x-coordinate
    ctx.lineTo(avgX, maxY);
    ctx.lineTo(avgX, minY);
    // Line to y-value of last point in group. So the line continues
    // from correct position. Not using move, to have solid path.
    ctx.lineTo(avgX, lastY);
  }
}

/**
 * @param {LineElement} line - the line
 * @returns {function}
 * @private
 */
function _getSegmentMethod(line) {
  const opts = line.options;
  const borderDash = opts.borderDash && opts.borderDash.length;
  const useFastPath = !line._decimated && !line._loop && !opts.tension && opts.cubicInterpolationMode !== 'monotone' && !opts.stepped && !borderDash;
  return useFastPath ? fastPathSegment : pathSegment;
}

/**
 * @private
 */
function _getInterpolationMethod(options) {
  if (options.stepped) {
    return _steppedInterpolation;
  }

  if (options.tension || options.cubicInterpolationMode === 'monotone') {
    return _bezierInterpolation;
  }

  return _pointInLine;
}

const lineCache = new WeakMap();

const isCurved = (options) => (options.tension || options.cubicInterpolationMode === 'monotone') && !options.stepped;

function cpFlags(options, loop, indexAxis, cap) {
  return (options.cubicInterpolationMode === 'monotone' ? 1 : 0)
    | (options.spanGaps ? 2 : 0)
    | (loop ? 4 : 0)
    | (indexAxis === 'y' ? 8 : 0)
    | (cap ? 16 : 0);
}

function sameArea(k, area) {
  return k[3] === area.left && k[4] === area.top && k[5] === area.right && k[6] === area.bottom;
}

function sameCpKey(k, len, tension, flags, cap, area) {
  return !!k && k[0] === len && k[1] === tension && k[2] === flags && (!cap || sameArea(k, area));
}

function pathFlags(line, options) {
  return (options.cubicInterpolationMode === 'monotone' ? 1 : 0)
    | (options.borderDash && options.borderDash.length ? 2 : 0)
    | (line._decimated ? 4 : 0)
    | (line._loop ? 8 : 0)
    | (line._fullLoop ? 16 : 0);
}

function samePathKey(k, s, c, len, options, flags) {
  return !!k && k[0] === s && k[1] === c && k[2] === len
    && k[3] === options.spanGaps && k[4] === options.stepped
    && k[5] === options.tension && k[6] === flags;
}

const segInvalid = (k, len, spanGaps, flags) =>
  !!k && (k[2] !== len || k[3] !== spanGaps || !!((k[6] ^ flags) & 24));

function hasCustomDrawPlugin(chart) {
  const plugins = chart._plugins && chart._plugins._cache;
  if (!plugins) {
    return false;
  }
  const filler = _fn[10];
  for (let i = 0; i < plugins.length; ++i) {
    const p = plugins[i].plugin;
    if (p !== filler && (p.beforeDraw || p.beforeDatasetsDraw || p.beforeDatasetDraw)) {
      return true;
    }
  }
  return false;
}

function isLineAnimating(line) {
  if (!line.animated) {
    return false;
  }
  const chart = line._chart;
  if (!chart) {
    return true;
  }
  const anims = animator._charts.get(chart);
  return !!(anims && anims._lg) || hasCustomDrawPlugin(chart);
}

function getCache(line) {
  let entry = lineCache.get(line);
  if (!entry) {
    entry = {cp: undefined, path: undefined};
    lineCache.set(line, entry);
  }
  return entry;
}

function buildPath(line, start, count) {
  const path = new Path2D();
  if (line.path(path, start, count)) {
    path.closePath();
  }
  return path;
}

function strokePathWithCache(ctx, line, start, count) {
  const options = line.options;
  const len = line.points.length;
  const s = start || 0;
  const c = count || (len - s);
  const flags = pathFlags(line, options);
  const cache = getCache(line);
  let path = line._path;
  if (!path || !samePathKey(cache.path, s, c, len, options, flags)) {
    if (segInvalid(cache.path, len, options.spanGaps, flags)) {
      delete line._segments;
    }
    path = line._path = buildPath(line, s, c);
    cache.path = [s, c, len, options.spanGaps, options.stepped, options.tension, flags];
  }
  setStyle(ctx, options);
  ctx.stroke(path);
}

function strokePathDirect(ctx, line, start, count) {
  const {segments, options} = line;
  const segmentMethod = _getSegmentMethod(line);
  const end = start + count - 1;
  const params = {start, end};
  const prev = styleState();

  for (const segment of segments) {
    if (start <= end && !segment.loop && segment.start <= segment.end && (segment.end < start || segment.start > end)) {
      continue;
    }
    setStyle(ctx, options, segment.style, prev);
    ctx.beginPath();
    if (segmentMethod(ctx, line, segment, params)) {
      ctx.closePath();
    }
    ctx.stroke();
  }
}

const usePath2D = typeof Path2D === 'function';

function draw(ctx, line, start, count, animating) {
  if (line.options.segment || !usePath2D) {
    strokePathDirect(ctx, line, start, count);
  } else if (animating) {
    const path = buildPath(line, start, count);
    setStyle(ctx, line.options);
    ctx.stroke(path);
  } else {
    strokePathWithCache(ctx, line, start, count);
  }
}

export default class LineElement extends Element {

  static id = 'line';

  /**
   * @type {any}
   */
  static defaults = {
    borderCapStyle: 'butt',
    borderDash: [],
    borderDashOffset: 0,
    borderJoinStyle: 'miter',
    borderWidth: 3,
    capBezierPoints: true,
    cubicInterpolationMode: 'default',
    fill: false,
    spanGaps: false,
    stepped: false,
    tension: 0,
  };

  /**
   * @type {any}
   */
  static defaultRoutes = {
    backgroundColor: 'backgroundColor',
    borderColor: 'borderColor'
  };


  static descriptors = {
    _scriptable: true,
    _indexable: (name) => name !== 'borderDash' && name !== 'fill',
  };


  constructor(cfg) {
    super();

    this.animated = true;
    this.options = undefined;
    this._chart = undefined;
    this._loop = undefined;
    this._fullLoop = undefined;
    this._path = undefined;
    this._points = undefined;
    this._segments = undefined;
    this._decimated = false;
    this._pointsUpdated = false;
    this._datasetIndex = undefined;

    if (cfg) {
      Object.assign(this, cfg);
    }
  }

  updateControlPoints(chartArea, indexAxis) {
    const options = this.options;
    if (isCurved(options)) {
      const points = this._points;
      const loop = options.spanGaps ? this._loop : this._fullLoop;
      const cap = !!(options.capBezierPoints && chartArea);
      const flags = cpFlags(options, loop, indexAxis, cap);
      const cache = getCache(this);
      if (!this._pointsUpdated || !sameCpKey(cache.cp, points.length, options.tension, flags, cap, chartArea)) {
        _updateBezierControlPoints(points, options, chartArea, loop, indexAxis);
        this._pointsUpdated = true;
        cache.cp = cap
          ? [points.length, options.tension, flags, chartArea.left, chartArea.top, chartArea.right, chartArea.bottom]
          : [points.length, options.tension, flags];
        this._path = undefined;
      }
    }
  }

  set points(points) {
    this._points = points;
    delete this._segments;
    delete this._path;
    this._pointsUpdated = false;
    lineCache.delete(this);
  }

  get points() {
    return this._points;
  }

  get segments() {
    return this._segments || (this._segments = _computeSegments(this, this.options.segment));
  }

  /**
	 * First non-skipped point on this line
	 * @returns {PointElement|undefined}
	 */
  first() {
    const segments = this.segments;
    const points = this.points;
    return segments.length && points[segments[0].start];
  }

  /**
	 * Last non-skipped point on this line
	 * @returns {PointElement|undefined}
	 */
  last() {
    const segments = this.segments;
    const points = this.points;
    const count = segments.length;
    return count && points[segments[count - 1].end];
  }

  /**
	 * Interpolate a point in this line at the same value on `property` as
	 * the reference `point` provided
	 * @param {PointElement} point - the reference point
	 * @param {string} property - the property to match on
	 * @returns {PointElement|undefined}
	 */
  interpolate(point, property) {
    const options = this.options;
    const value = point[property];
    const points = this.points;
    const segments = _boundSegments(this, {property, start: value, end: value});

    if (!segments.length) {
      return;
    }

    const result = [];
    const _interpolate = _getInterpolationMethod(options);
    let i, ilen;
    for (i = 0, ilen = segments.length; i < ilen; ++i) {
      const {start, end} = segments[i];
      const p1 = points[start];
      const p2 = points[end];
      if (p1 === p2) {
        result.push(p1);
        continue;
      }
      const t = Math.abs((value - p1[property]) / (p2[property] - p1[property]));
      const interpolated = _interpolate(p1, p2, t, options.stepped);
      interpolated[property] = point[property];
      result.push(interpolated);
    }
    return result.length === 1 ? result[0] : result;
  }

  /**
	 * Append a segment of this line to current path.
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {object} segment
	 * @param {number} segment.start - start index of the segment, referring the points array
 	 * @param {number} segment.end - end index of the segment, referring the points array
 	 * @param {boolean} segment.loop - indicates that the segment is a loop
	 * @param {object} params
	 * @param {boolean} params.move - move to starting point (vs line to it)
	 * @param {boolean} params.reverse - path the segment from end to start
	 * @param {number} params.start - limit segment to points starting from `start` index
	 * @param {number} params.end - limit segment to points ending at `start` + `count` index
	 * @returns {undefined|boolean} - true if the segment is a full loop (path should be closed)
	 */
  pathSegment(ctx, segment, params) {
    const segmentMethod = _getSegmentMethod(this);
    return segmentMethod(ctx, this, segment, params);
  }

  /**
	 * Append all segments of this line to current path.
	 * @param {CanvasRenderingContext2D|Path2D} ctx
	 * @param {number} [start]
	 * @param {number} [count]
	 * @returns {undefined|boolean} - true if line is a full loop (path should be closed)
	 */
  path(ctx, start, count) {
    const segments = this.segments;
    const segmentMethod = _getSegmentMethod(this);
    let loop = this._loop;

    start = start || 0;
    count = count || (this.points.length - start);

    for (const segment of segments) {
      loop &= segmentMethod(ctx, this, segment, {start, end: start + count - 1});
    }
    return !!loop;
  }

  /**
	 * Draw
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {object} chartArea
	 * @param {number} [start]
	 * @param {number} [count]
	 */
  draw(ctx, chartArea, start, count) {
    const options = this.options || {};
    const points = this.points || [];
    const animating = isLineAnimating(this);

    if (points.length && options.borderWidth) {
      ctx.save();

      draw(ctx, this, start, count, animating);

      ctx.restore();
    }

    if (animating) {
      // When line geometry is animating, control points and path are not cached.
      this._pointsUpdated = false;
      this._path = undefined;
    }
  }
}
