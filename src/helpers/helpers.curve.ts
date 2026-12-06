import {almostEquals, distanceBetweenPoints, sign} from './helpers.math.js';
import type {ChartArea} from '../types/index.js';
import type {SplinePoint} from '../types/geometric.js';

const EPSILON = Number.EPSILON || 1e-14;

type OptionalSplinePoint = SplinePoint | false
const getPoint = (points: SplinePoint[], i: number): OptionalSplinePoint => i < points.length && !points[i].skip && points[i];

export function splineCurve(
  firstPoint: SplinePoint,
  middlePoint: SplinePoint,
  afterPoint: SplinePoint,
  t: number
): {
    previous: SplinePoint
    next: SplinePoint
  } {
  // Props to Rob Spencer at scaled innovation for his post on splining between points
  // http://scaledinnovation.com/analytics/splines/aboutSplines.html

  // This function must also respect "skipped" points

  const previous = firstPoint.skip ? middlePoint : firstPoint;
  const current = middlePoint;
  const next = afterPoint.skip ? middlePoint : afterPoint;
  const d01 = distanceBetweenPoints(current, previous);
  const d12 = distanceBetweenPoints(next, current);

  let s01 = d01 / (d01 + d12);
  let s12 = d12 / (d01 + d12);

  // If all points are the same, s01 & s02 will be inf
  s01 = isNaN(s01) ? 0 : s01;
  s12 = isNaN(s12) ? 0 : s12;

  const fa = t * s01; // scaling factor for triangle Ta
  const fb = t * s12;

  return {
    previous: {
      x: current.x - fa * (next.x - previous.x),
      y: current.y - fa * (next.y - previous.y)
    },
    next: {
      x: current.x + fb * (next.x - previous.x),
      y: current.y + fb * (next.y - previous.y)
    }
  };
}

function capControlPoint(pt: number, min: number, max: number) {
  return Math.max(Math.min(pt, max), min);
}

function isInArea(pt: SplinePoint, area?: ChartArea) {
  return !!area && pt.x > area.left - 0.5 && pt.x < area.right + 0.5 && pt.y > area.top - 0.5 && pt.y < area.bottom + 0.5;
}

function writeCp1(pt: SplinePoint, x: number, y: number, cap: boolean, area?: ChartArea) {
  pt.cp1x = cap ? capControlPoint(x, area.left, area.right) : x;
  pt.cp1y = cap ? capControlPoint(y, area.top, area.bottom) : y;
}

function writeCp2(pt: SplinePoint, x: number, y: number, cap: boolean, area?: ChartArea) {
  pt.cp2x = cap ? capControlPoint(x, area.left, area.right) : x;
  pt.cp2y = cap ? capControlPoint(y, area.top, area.bottom) : y;
}

function monotoneSlope(di: number, dv: number) {
  return di !== 0 ? dv / di : 0;
}

function initTangent(dPrev: number, dNext: number, hasNext: boolean) {
  if (!hasNext) {
    return dPrev;
  }
  return sign(dPrev) !== sign(dNext) ? 0 : (dPrev + dNext) / 2;
}

function monotoneScale(d: number, m0: number, m1: number) {
  if (almostEquals(d, 0, EPSILON)) {
    return -2;
  }
  const alpha = m0 / d;
  const beta = m1 / d;
  const sq = alpha * alpha + beta * beta;
  return sq <= 9 ? -1 : 3 / Math.sqrt(sq);
}

function emitMonotoneX(
  prev: SplinePoint,
  cur: SplinePoint,
  delta1: number,
  mPrev: number,
  mCur: number,
  prevHasBefore: boolean,
  isEnd: boolean,
  prevEdgeIn: boolean,
  edgeIn: boolean,
  area?: ChartArea
) {
  const delta2 = (cur.x - prev.x) / 3;
  if (prevHasBefore) {
    writeCp1(prev, prev.x - delta1, prev.y - delta1 * mPrev, prevEdgeIn, area);
  }
  writeCp2(prev, prev.x + delta2, prev.y + delta2 * mPrev, edgeIn, area);
  if (isEnd) {
    writeCp1(cur, cur.x - delta2, cur.y - delta2 * mCur, edgeIn, area);
  }
  return delta2;
}

function emitMonotoneY(
  prev: SplinePoint,
  cur: SplinePoint,
  delta1: number,
  mPrev: number,
  mCur: number,
  prevHasBefore: boolean,
  isEnd: boolean,
  prevEdgeIn: boolean,
  edgeIn: boolean,
  area?: ChartArea
) {
  const delta2 = (cur.y - prev.y) / 3;
  if (prevHasBefore) {
    writeCp1(prev, prev.x - delta1 * mPrev, prev.y - delta1, prevEdgeIn, area);
  }
  writeCp2(prev, prev.x + delta2 * mPrev, prev.y + delta2, edgeIn, area);
  if (isEnd) {
    writeCp1(cur, cur.x - delta2 * mCur, cur.y - delta2, edgeIn, area);
  }
  return delta2;
}

function monotoneX(points: SplinePoint[], area?: ChartArea) {
  const len = points.length;
  let prev: OptionalSplinePoint, cur: OptionalSplinePoint, prevHasBefore: boolean, prevIn: boolean, prevEdgeIn: boolean;
  let dPrev: number, mPrev: number, delta1: number;
  let next: OptionalSplinePoint = getPoint(points, 0);

  for (let i = 0; i < len; ++i) {
    prev = cur;
    cur = next;
    next = getPoint(points, i + 1);
    if (!cur) {
      continue;
    }

    const dNext = next ? monotoneSlope(next.x - cur.x, next.y - cur.y) : 0;
    const curIn = isInArea(cur, area);
    if (!prev) {
      mPrev = dPrev = dNext;
      prevHasBefore = false;
      prevIn = curIn;
      continue;
    }

    let mCur = initTangent(dPrev, dNext, !!next);
    const tau = monotoneScale(dPrev, mPrev, mCur);
    if (tau === -2) {
      mPrev = mCur = 0;
    } else if (tau !== -1) {
      mPrev = (mPrev / dPrev) * tau * dPrev;
      mCur = (mCur / dPrev) * tau * dPrev;
    }

    const edgeIn = prevIn && curIn;
    delta1 = emitMonotoneX(prev, cur, delta1, mPrev, mCur, prevHasBefore, !next, prevEdgeIn, edgeIn, area);
    mPrev = mCur;
    dPrev = dNext;
    prevHasBefore = true;
    prevIn = curIn;
    prevEdgeIn = edgeIn;
  }
}

function monotoneY(points: SplinePoint[], area?: ChartArea) {
  const len = points.length;
  let prev: OptionalSplinePoint, cur: OptionalSplinePoint, prevHasBefore: boolean, prevIn: boolean, prevEdgeIn: boolean;
  let dPrev: number, mPrev: number, delta1: number;
  let next: OptionalSplinePoint = getPoint(points, 0);

  for (let i = 0; i < len; ++i) {
    prev = cur;
    cur = next;
    next = getPoint(points, i + 1);
    if (!cur) {
      continue;
    }

    const dNext = next ? monotoneSlope(next.y - cur.y, next.x - cur.x) : 0;
    const curIn = isInArea(cur, area);
    if (!prev) {
      mPrev = dPrev = dNext;
      prevHasBefore = false;
      prevIn = curIn;
      continue;
    }

    let mCur = initTangent(dPrev, dNext, !!next);
    const tau = monotoneScale(dPrev, mPrev, mCur);
    if (tau === -2) {
      mPrev = mCur = 0;
    } else if (tau !== -1) {
      mPrev = (mPrev / dPrev) * tau * dPrev;
      mCur = (mCur / dPrev) * tau * dPrev;
    }

    const edgeIn = prevIn && curIn;
    delta1 = emitMonotoneY(prev, cur, delta1, mPrev, mCur, prevHasBefore, !next, prevEdgeIn, edgeIn, area);
    mPrev = mCur;
    dPrev = dNext;
    prevHasBefore = true;
    prevIn = curIn;
    prevEdgeIn = edgeIn;
  }
}

/**
 * This function calculates Bézier control points in a similar way than |splineCurve|,
 * but preserves monotonicity of the provided data and ensures no local extremums are added
 * between the dataset discrete points due to the interpolation.
 * See : https://en.wikipedia.org/wiki/Monotone_cubic_interpolation
 */
export function splineCurveMonotone(points: SplinePoint[], indexAxis: 'x' | 'y' = 'x') {
  if (indexAxis === 'y') {
    monotoneY(points);
  } else {
    monotoneX(points);
  }
}

function updateTension(points: SplinePoint[], tension: number, loop: boolean, area?: ChartArea) {
  const ilen = points.length;
  let prev = loop ? points[ilen - 1] : points[0];
  let inPrev: boolean, inCur: boolean;
  let inNext = ilen > 0 && isInArea(points[0], area);
  for (let i = 0; i < ilen; ++i) {
    const point = points[i];
    const cp = splineCurve(
      prev,
      point,
      points[Math.min(i + 1, ilen - (loop ? 0 : 1)) % ilen],
      tension
    );
    inPrev = inCur;
    inCur = inNext;
    inNext = i < ilen - 1 && isInArea(points[i + 1], area);
    writeCp1(point, cp.previous.x, cp.previous.y, inCur && inPrev, area);
    writeCp2(point, cp.next.x, cp.next.y, inCur && inNext, area);
    prev = point;
  }
}

/**
 * @private
 */
export function _updateBezierControlPoints(
  points: SplinePoint[],
  options,
  area: ChartArea,
  loop: boolean,
  indexAxis: 'x' | 'y'
) {
  // Only consider points that are drawn in case the spanGaps option is used
  if (options.spanGaps) {
    points = points.filter((pt) => !pt.skip);
  }

  const capArea = options.capBezierPoints ? area : undefined;
  if (options.cubicInterpolationMode === 'monotone') {
    if (indexAxis === 'y') {
      monotoneY(points, capArea);
    } else {
      monotoneX(points, capArea);
    }
  } else {
    updateTension(points, options.tension, loop, capArea);
  }
}
