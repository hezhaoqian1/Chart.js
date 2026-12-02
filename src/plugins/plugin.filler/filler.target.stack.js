/**
 * @typedef { import('../../core/core.controller.js').default } Chart
 * @typedef { import('../../core/core.scale.js').default } Scale
 * @typedef { import('../../elements/element.point.js').default } PointElement
 */

import {LineElement} from '../../elements/index.js';
import {
  isArray,
  isFinite,
  _isBetween,
  _bezierInterpolation,
  _pointInLine,
  _steppedInterpolation
} from '../../helpers/index.js';
import {_createBoundaryLine} from './filler.helper.js';

/**
 * @param {{ chart: Chart; scale: Scale; index: number; line: LineElement; axis?: string; }} source
 * @return {LineElement}
 */
export function _buildStackLine(source) {
  const {scale, index, line} = source;
  const property = source.axis || 'x';
  const points = [];
  const segments = line.segments;
  const sourcePoints = line.points;
  const linesBelow = getLinesBelow(scale, index);
  const horizontal = scale.isHorizontal && scale.isHorizontal();
  const boundary = _createBoundaryLine(horizontal ? {x: scale.left, y: null} : {x: null, y: scale.bottom}, line);
  if (boundary) {
    linesBelow.push(boundary);
  }
  const sourceDir = getMonotonicDir(line, property, false);
  const finders = linesBelow.map(l => createFinder(l, property, sourceDir));

  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    for (let j = segment.start; j <= segment.end; j++) {
      addPointsBelow(points, sourcePoints[j], finders);
    }
  }
  return new LineElement({points, options: {}});
}

/**
 * @param {Scale} scale
 * @param {number} index
 * @return {LineElement[]}
 */
function getLinesBelow(scale, index) {
  const below = [];
  const targetMeta = scale.chart.getDatasetMeta(index);
  const targetStack = targetMeta.stack || targetMeta.type;
  const metas = scale.getMatchingVisibleMetas();

  for (const meta of metas) {
    if (meta.index === index) {
      break;
    }
    if (!meta.hidden && meta.dataset && meta.iScale === targetMeta.iScale && (meta.stack || meta.type) === targetStack) {
      below.unshift(meta.dataset);
    }
  }
  return below;
}

function getInterpolationMethod(options) {
  if (options.stepped) {
    return _steppedInterpolation;
  }
  if (options.tension || options.cubicInterpolationMode === 'monotone') {
    return _bezierInterpolation;
  }
  return _pointInLine;
}

function isBadSeg(points, seg) {
  return seg.loop || seg.end < seg.start || points[seg.start].skip || points[seg.end].skip;
}

function nextDir(prev, val, dir) {
  if (!isFinite(val)) {
    return null;
  }
  const step = val > prev ? 1 : val < prev ? -1 : dir;
  return dir && step !== dir ? null : step;
}

function getMonotonicDir(line, property, skipSkipped) {
  if (line._loop) {
    return null;
  }
  const {segments, points} = line;
  let dir = 0;
  let prev = NaN;
  for (const seg of segments) {
    if (isBadSeg(points, seg)) {
      return null;
    }
    for (let j = seg.start; j <= seg.end; j++) {
      const point = points[j];
      if (!skipSkipped || !point.skip) {
        const val = point[property];
        dir = nextDir(prev, val, dir);
        if (dir === null) {
          return null;
        }
        prev = val;
      }
    }
  }
  return dir;
}

function isLastSegment(points, segments, segIdx, property, value) {
  let last = value === points[segments[segIdx].end][property];
  for (let k = segIdx + 1; last && k < segments.length && points[segments[k].start][property] === value; k++) {
    last = points[segments[k].end][property] === value;
  }
  return last;
}

/**
 * @param {LineElement} line
 * @param {string} property
 * @param {number|null} sourceDir
 * @returns {(sourcePoint: PointElement) => {point?: PointElement, first?: boolean, last?: boolean}}
 */
function createFinder(line, property, sourceDir) {
  const lineDir = sourceDir !== null && line.interpolate === LineElement.prototype.interpolate
    ? getMonotonicDir(line, property, true)
    : null;
  if (lineDir === null || sourceDir * lineDir < 0) {
    return (sourcePoint) => findPoint(line, sourcePoint, property);
  }
  const {points, segments, options = {}} = line;
  const dir = lineDir || sourceDir || 1;
  const interp = getInterpolationMethod(options);
  let segIdx = 0;
  let prev = segments.length ? segments[0].start : 0;
  let next = prev;

  function stepTo(end, dv) {
    while (next <= end) {
      const p = points[next];
      if (!p.skip && p[property] !== points[prev][property]) {
        if (p[property] * dir > dv) {
          break;
        }
        prev = next;
      }
      next++;
    }
  }

  return (sourcePoint) => {
    const value = sourcePoint[property];
    const dv = value * dir;
    let seg = segments[segIdx];
    while (seg && points[seg.end][property] * dir < dv) {
      seg = segments[++segIdx];
      if (seg) {
        prev = next = seg.start;
      }
    }
    if (!seg || points[seg.start][property] * dir > dv) {
      return {};
    }
    stepTo(seg.end, dv);
    let point = points[prev];
    if (value !== point[property]) {
      const p2 = points[next];
      point = interp(point, p2, Math.abs((value - point[property]) / (p2[property] - point[property])), options.stepped);
      point[property] = value;
    }
    return {
      first: value === points[seg.start][property],
      last: isLastSegment(points, segments, segIdx, property, value),
      point
    };
  };
}

/**
 * @param {PointElement[]} points
 * @param {PointElement} sourcePoint
 * @param {Array<(p: PointElement) => {point?: PointElement, first?: boolean, last?: boolean}>} finders
 */
function addPointsBelow(points, sourcePoint, finders) {
  const postponed = [];
  for (let j = 0; j < finders.length; j++) {
    const {first, last, point} = finders[j](sourcePoint);

    if (!point || (first && last)) {
      continue;
    }
    if (first) {
      // First point of a segment -> need to add another point before this,
      postponed.unshift(point);
    } else {
      points.push(point);
      if (!last) {
        // In the middle of a segment, no need to add more points.
        break;
      }
    }
  }
  points.push(...postponed);
}

/**
 * @param {LineElement} line
 * @param {PointElement} sourcePoint
 * @param {string} property
 * @returns {{point?: PointElement, first?: boolean, last?: boolean}}
 */
function findPoint(line, sourcePoint, property) {
  const interpolated = line.interpolate(sourcePoint, property);
  const point = isArray(interpolated) ? /** @type {PointElement} */ (interpolated[0]) : interpolated;
  if (!point) {
    return {};
  }

  const pointValue = point[property];
  const segments = line.segments;
  const linePoints = line.points;
  let first;
  let last;
  for (const segment of segments) {
    const firstValue = linePoints[segment.start][property];
    const lastValue = linePoints[segment.end][property];
    if (_isBetween(pointValue, firstValue, lastValue, 0)) {
      first = first !== false && pointValue === firstValue;
      last = last !== false && pointValue === lastValue;
    }
  }
  return {first: !!first, last: !!last, point};
}
