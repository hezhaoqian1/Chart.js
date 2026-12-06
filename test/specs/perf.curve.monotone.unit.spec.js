const {almostEquals, sign, _isPointInArea, splineCurve, splineCurveMonotone, _updateBezierControlPoints} = Chart.helpers;

const EPSILON = Number.EPSILON || 1e-14;
const capVal = (pt, min, max) => Math.max(Math.min(pt, max), min);

function refAdjust(points, dK, mK) {
  for (let i = 0; i < points.length - 1; ++i) {
    if (points[i].skip || points[i + 1].skip) {
      continue;
    }
    const d = dK[i];
    if (almostEquals(d, 0, EPSILON)) {
      mK[i] = mK[i + 1] = 0;
      continue;
    }
    const a = mK[i] / d;
    const b = mK[i + 1] / d;
    const sq = a * a + b * b;
    if (sq <= 9) {
      continue;
    }
    const tau = 3 / Math.sqrt(sq);
    mK[i] = a * tau * d;
    mK[i + 1] = b * tau * d;
  }
}

function refSlopes(points, indexAxis, vAxis, dK, mK) {
  const len = points.length;
  const getPt = (k) => (k < len && !points[k].skip ? points[k] : null);
  let prev, cur;
  let next = getPt(0);
  for (let i = 0; i < len; ++i) {
    prev = cur;
    cur = next;
    next = getPt(i + 1);
    if (!cur) {
      continue;
    }
    if (next) {
      const slope = next[indexAxis] - cur[indexAxis];
      dK[i] = slope !== 0 ? (next[vAxis] - cur[vAxis]) / slope : 0;
    }
    mK[i] = !prev ? dK[i] : !next ? dK[i - 1]
      : (sign(dK[i - 1]) !== sign(dK[i]) ? 0 : (dK[i - 1] + dK[i]) / 2);
  }
}

function refCompute(points, indexAxis, vAxis, mK) {
  const len = points.length;
  const getPt = (k) => (k >= 0 && k < len && !points[k].skip ? points[k] : null);
  for (let i = 0; i < len; ++i) {
    const cur = points[i];
    if (cur.skip) {
      continue;
    }
    const prev = getPt(i - 1);
    const next = getPt(i + 1);
    if (prev) {
      const d1 = (cur[indexAxis] - prev[indexAxis]) / 3;
      cur['cp1' + indexAxis] = cur[indexAxis] - d1;
      cur['cp1' + vAxis] = cur[vAxis] - d1 * mK[i];
    }
    if (next) {
      const d2 = (next[indexAxis] - cur[indexAxis]) / 3;
      cur['cp2' + indexAxis] = cur[indexAxis] + d2;
      cur['cp2' + vAxis] = cur[vAxis] + d2 * mK[i];
    }
  }
}

function refMonotone(points, indexAxis) {
  const vAxis = indexAxis === 'x' ? 'y' : 'x';
  const dK = Array(points.length).fill(0);
  const mK = Array(points.length);
  refSlopes(points, indexAxis, vAxis, dK, mK);
  refAdjust(points, dK, mK);
  refCompute(points, indexAxis, vAxis, mK);
}

function refCap(points, area) {
  const len = points.length;
  for (let i = 0; i < len; ++i) {
    const pt = points[i];
    if (!_isPointInArea(pt, area)) {
      continue;
    }
    if (i > 0 && _isPointInArea(points[i - 1], area)) {
      pt.cp1x = capVal(pt.cp1x, area.left, area.right);
      pt.cp1y = capVal(pt.cp1y, area.top, area.bottom);
    }
    if (i < len - 1 && _isPointInArea(points[i + 1], area)) {
      pt.cp2x = capVal(pt.cp2x, area.left, area.right);
      pt.cp2y = capVal(pt.cp2y, area.top, area.bottom);
    }
  }
}

function refTension(points, options, area, loop) {
  const len = points.length;
  const t = options.tension;
  for (let i = 0; i < len; ++i) {
    const cur = points[i];
    if (cur.skip) {
      continue;
    }
    const prev = i > 0 ? points[i - 1] : (loop ? points[len - 1] : cur);
    const next = i < len - 1 ? points[i + 1] : (loop ? points[0] : cur);
    const cp = splineCurve(prev.skip ? cur : prev, cur, next.skip ? cur : next, t);
    cur.cp1x = cp.previous.x;
    cur.cp1y = cp.previous.y;
    cur.cp2x = cp.next.x;
    cur.cp2y = cp.next.y;
  }
  if (options.capBezierPoints) {
    refCap(points, area);
  }
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function clonePts(pts) {
  return pts.map(p => ({x: p.x, y: p.y, skip: !!p.skip}));
}

function assertDrawnCpParity(actual, expected) {
  for (let i = 0; i < actual.length; ++i) {
    if (actual[i].skip) {
      continue;
    }
    const prevValid = i > 0 && !actual[i - 1].skip;
    const nextValid = i + 1 < actual.length && !actual[i + 1].skip;
    if (prevValid) {
      expect(Object.is(actual[i].cp1x, expected[i].cp1x)).toBe(true);
      expect(Object.is(actual[i].cp1y, expected[i].cp1y)).toBe(true);
    }
    if (nextValid) {
      expect(Object.is(actual[i].cp2x, expected[i].cp2x)).toBe(true);
      expect(Object.is(actual[i].cp2y, expected[i].cp2y)).toBe(true);
    }
  }
}

describe('Perf #81: single-pass monotone and zero-alloc tension 0-ULP parity', function() {
  const area = {left: 10, right: 300, top: 20, bottom: 200};

  it('matches multi-pass Fritsch-Carlson monotone bit-for-bit across x/y axes, gaps, duplicates, and cascading sq > 9', function() {
    const cases = [
      [],
      [{x: 10, y: 20}],
      [{x: 10, y: 20}, {x: 50, y: 80}],
      [{x: 0, y: 0}, {x: 0, y: 50}, {x: 10, y: 50}, {x: 10, y: 120}, {x: 40, y: 10}],
      [{x: 0, y: 0}, {x: 1, y: 1000}, {x: 2, y: 1001}, {x: 3, y: 2000}, {x: 4, y: 2001}, {x: 5, y: 0}],
      [{x: 0, y: 0}, {x: 1, y: 1}, {x: 2, y: 100}, {x: 3, y: 10000}, {x: 4, y: 1e6}, {x: 5, y: 1e8}],
      [{x: 10, y: 10, skip: true}, {x: 20, y: 40}, {x: 30, y: 10, skip: true}, {x: 40, y: 90}, {x: 50, y: 20}, {x: 60, y: 150}],
      [{x: -0, y: 0}, {x: 0, y: -0}, {x: 1e-7, y: 1e-7}, {x: 20, y: 250}, {x: 350, y: -30}]
    ];
    const rng = makeRng(81001);
    for (let c = 0; c < 40; ++c) {
      const len = 3 + (c % 25);
      const pts = [];
      let pos = 0;
      for (let i = 0; i < len; ++i) {
        pos += rng() < 0.15 ? 0 : rng() * 30;
        pts.push({x: pos, y: (rng() - 0.2) * 260, skip: rng() < 0.18});
      }
      cases.push(pts);
    }

    for (const axis of ['x', 'y']) {
      for (const base of cases) {
        const mapped = axis === 'x' ? base : base.map(p => ({x: p.y, y: p.x, skip: p.skip}));
        const a = clonePts(mapped);
        const b = clonePts(mapped);
        splineCurveMonotone(a, axis);
        refMonotone(b, axis);
        assertDrawnCpParity(a, b);

        const c = clonePts(mapped);
        const d = clonePts(mapped);
        _updateBezierControlPoints(c, {cubicInterpolationMode: 'monotone', capBezierPoints: true, spanGaps: false}, area, false, axis);
        refMonotone(d, axis);
        refCap(d, area);
        assertDrawnCpParity(c, d);
      }
    }
  });

  it('matches splineCurve tension bit-for-bit across loop, spanGaps, skip transitions, and capBezierPoints', function() {
    const rng = makeRng(81002);
    for (let c = 0; c < 40; ++c) {
      const len = 1 + (c % 20);
      const base = [];
      for (let i = 0; i < len; ++i) {
        base.push({x: i * 18 + (rng() - 0.5) * 6, y: (rng() - 0.2) * 260, skip: rng() < 0.2});
      }
      for (const loop of [false, true]) {
        for (const cap of [false, true]) {
          const opts = {tension: 0.4, cubicInterpolationMode: 'default', capBezierPoints: cap, spanGaps: false};
          const a = clonePts(base);
          const b = clonePts(base);
          _updateBezierControlPoints(a, opts, area, loop, 'x');
          refTension(b, opts, area, loop);
          for (let i = 0; i < len; ++i) {
            if (!a[i].skip) {
              expect(Object.is(a[i].cp1x, b[i].cp1x)).toBe(true);
              expect(Object.is(a[i].cp1y, b[i].cp1y)).toBe(true);
              expect(Object.is(a[i].cp2x, b[i].cp2x)).toBe(true);
              expect(Object.is(a[i].cp2y, b[i].cp2y)).toBe(true);
            }
          }
        }
      }
    }
  });

  it('matches upstream bit-for-bit on spanGaps: true and extreme 1e308 coordinates', function() {
    const pts = [
      {x: 10, y: 40, skip: false},
      {x: 30, y: NaN, skip: true},
      {x: 60, y: 120, skip: false},
      {x: 90, y: 80, skip: false},
      {x: 140, y: 240, skip: false}
    ];
    const mAct = clonePts(pts);
    const mRef = clonePts(pts).filter(p => !p.skip);
    _updateBezierControlPoints(mAct, {cubicInterpolationMode: 'monotone', capBezierPoints: true, spanGaps: true}, area, false, 'x');
    refMonotone(mRef, 'x');
    refCap(mRef, area);
    assertDrawnCpParity(mAct.filter(p => !p.skip), mRef);

    const tAct = clonePts(pts);
    const tRef = clonePts(pts).filter(p => !p.skip);
    const tOpts = {tension: 0.35, cubicInterpolationMode: 'default', capBezierPoints: true, spanGaps: true};
    _updateBezierControlPoints(tAct, tOpts, area, false, 'x');
    refTension(tRef, tOpts, area, false);
    assertDrawnCpParity(tAct.filter(p => !p.skip), tRef);

    const big = [{x: 0, y: 0}, {x: 1, y: 1e308}, {x: 2, y: -1e308}, {x: 3, y: 0}];
    const bAct = clonePts(big);
    const bRef = clonePts(big);
    splineCurveMonotone(bAct, 'x');
    refMonotone(bRef, 'x');
    assertDrawnCpParity(bAct, bRef);
  });
});
