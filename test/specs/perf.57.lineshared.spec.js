describe('Perf #57 (V4c_All): line/scatter update, LineElement fast-mode, and parseArrayData', function() {
  it('should perform zero property writes on unchanged PointElements during update(none) and still write on null/gap transitions', function() {
    const data = [{x: 0, y: 10}, {x: 5, y: 20}, {x: 20, y: 30}];
    const chart = window.acquireChart({
      type: 'scatter',
      data: {datasets: [{data, spanGaps: 10}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        scales: {
          x: {type: 'linear', min: 0, max: 30},
          y: {type: 'linear', min: 0, max: 40}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const pts = chart.getDatasetMeta(0).data;
    const pt = pts[1];
    const writes = [];
    ['x', 'y', 'skip', 'stop', 'options'].forEach(function(key) {
      let current = pt[key];
      Object.defineProperty(pt, key, {
        configurable: true,
        get: function() {
          return current;
        },
        set: function(v) {
          writes.push(key);
          current = v;
        }
      });
    });

    chart.update('none');
    expect(writes).toEqual([]);

    data[1].y = null;
    chart.update('none');
    expect(pt.skip).toBe(true);
    expect(writes).toContain('skip');

    writes.length = 0;
    chart.update('none');
    expect(writes).toEqual([]);

    data[1].y = 20;
    chart.data.datasets[0].spanGaps = 2;
    chart.update('none');
    expect(pt.skip).toBe(false);
    expect(pt.stop).toBe(true);
    expect(writes).toContain('skip');
    expect(writes).toContain('stop');
  });

  it('should always populate own boolean skip and stop on fresh properties object when direct === false', function() {
    const received = [];
    class DirectFalseSpyController extends Chart.LineController {
      updateElement(element, index, properties, mode) {
        if (index !== undefined) {
          received.push({
            hasSkip: Object.prototype.hasOwnProperty.call(properties, 'skip'),
            hasStop: Object.prototype.hasOwnProperty.call(properties, 'stop'),
            skip: properties.skip,
            stop: properties.stop
          });
        }
        super.updateElement(element, index, properties, mode);
      }
    }
    DirectFalseSpyController.id = 'directFalseSkipStopGuard';
    Chart.register(DirectFalseSpyController);
    let chart;
    try {
      chart = window.acquireChart({
        type: 'directFalseSkipStopGuard',
        data: {
          datasets: [{
            data: [{x: 0, y: 10}, {x: 5, y: null}, {x: 25, y: 30}],
            spanGaps: 10
          }]
        },
        options: {
          animation: {duration: 120},
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 30},
            y: {type: 'linear', min: 0, max: 40}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      expect(received.length).toBeGreaterThanOrEqual(3);
      const last3 = received.slice(-3);
      last3.forEach(function(entry) {
        expect(entry.hasSkip).toBe(true);
        expect(entry.hasStop).toBe(true);
      });
      expect(last3.map(function(e) {
        return e.skip;
      })).toEqual([false, true, false]);
      expect(last3.map(function(e) {
        return e.stop;
      })).toEqual([false, false, true]);
    } finally {
      if (chart) {
        chart.stop();
      }
      Chart.unregister(DirectFalseSpyController);
    }
  });

  it('should fall back safely when linear scale _valueRange is 0, -0, NaN, +/-Infinity, or subnormal 1e-310', function() {
    const vals = [null, undefined, NaN, Infinity, -Infinity, 0, 10, 50];
    const degenerateRanges = [0, -0, NaN, Infinity, -Infinity, 1e-310];

    degenerateRanges.forEach(function(vr) {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            data: vals.map(function(v, i) {
              return {x: i, y: v};
            })
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: false,
          scales: {
            x: {type: 'linear', min: 0, max: 10},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const ys = chart.scales.y;
      const meta = chart.getDatasetMeta(0);
      ys._startValue = 10;
      ys._valueRange = vr;
      const spy = vi.spyOn(ys, 'getPixelForValue');
      try {
        meta.controller.updateElements(meta.data, 0, meta.data.length, 'none');
        expect(spy.mock.calls.length).toBeGreaterThanOrEqual(6);
        for (let i = 0; i < vals.length; ++i) {
          const expectedY = vals[i] === null || vals[i] === undefined
            ? ys.getBasePixel()
            : Chart.LinearScale.prototype.getPixelForValue.call(ys, vals[i]);
          if (Number.isNaN(expectedY)) {
            expect(Number.isNaN(meta.data[i].y)).toBe(true);
          } else {
            expect(meta.data[i].y).toBeCloseTo(expectedY, 6);
          }
        }
      } finally {
        spy.mockRestore();
      }
    });
  });

  it('should reject degenerate _valueRange without breaking _fn identity and match LinearScale parity on reversed/offset scales', function() {
    const vals = [null, undefined, NaN, Infinity, -Infinity, 0, 10, 50];
    const degenerateRanges = [0, -0, NaN, Infinity, -Infinity, 1e-310];

    degenerateRanges.forEach(function(vr) {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            data: vals.map(function(v, i) {
              return {x: i, y: v};
            })
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: false,
          scales: {
            x: {type: 'linear', min: 0, max: 10},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const ys = chart.scales.y;
      const meta = chart.getDatasetMeta(0);
      ys._startValue = 10;
      ys._valueRange = vr;
      // Do NOT spy on ys.getPixelForValue so fastInvRange's _fn[0] identity check stays true
      meta.controller.updateElements(meta.data, 0, meta.data.length, 'none');
      for (let i = 0; i < vals.length; ++i) {
        const expectedY = vals[i] === null || vals[i] === undefined
          ? ys.getBasePixel()
          : Chart.LinearScale.prototype.getPixelForValue.call(ys, vals[i]);
        if (Number.isNaN(expectedY)) {
          expect(Number.isNaN(meta.data[i].y)).toBe(true);
        } else {
          expect(meta.data[i].y).toBeCloseTo(expectedY, 6);
        }
      }
    });

    const revChart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: [
            {x: -50, y: 1e9},
            {x: '10', y: 1e9 + 125},
            {x: 150, y: 1e9 + 500},
            {x: null, y: 1e9 + 250},
            {x: undefined, y: 1e9 + 250},
            {x: 50, y: NaN},
            {x: Infinity, y: -Infinity}
          ]
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {type: 'linear', position: 'top', reverse: true, min: -50, max: 150},
          y: {type: 'linear', position: 'right', reverse: true, min: 1e9, max: 1e9 + 500}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const xs = revChart.scales.x;
    const ys = revChart.scales.y;
    const pts = revChart.getDatasetMeta(0).data;
    const raw = revChart.data.datasets[0].data;
    for (let i = 0; i < raw.length; ++i) {
      const expX = Chart.LinearScale.prototype.getPixelForValue.call(xs, raw[i].x);
      const expY = raw[i].y === null || raw[i].y === undefined
        ? ys.getBasePixel()
        : Chart.LinearScale.prototype.getPixelForValue.call(ys, raw[i].y);
      if (Number.isNaN(expX)) {
        expect(Number.isNaN(pts[i].x)).toBe(true);
      } else {
        expect(pts[i].x).toBeCloseTo(expX, 9);
      }
      if (Number.isNaN(expY)) {
        expect(Number.isNaN(pts[i].y)).toBe(true);
      } else {
        expect(pts[i].y).toBeCloseTo(expY, 9);
      }
      expect(pts[i].skip).toBe(Number.isNaN(expX) || Number.isNaN(expY));
    }
  });

  it('should preserve parseArrayData parity on linear scales including null, undefined, NaN, infinities, and strings', function() {
    const raw = [[0, 10], [1, null], [2, undefined], [3, NaN], [4, Infinity], [5, -Infinity], ['6', '25']];
    const chart = window.acquireChart({
      type: 'scatter',
      data: {datasets: [{data: raw}]},
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'linear'}, y: {type: 'linear'}}
      }
    }, {canvas: {width: 300, height: 200}});

    const parsed = chart.getDatasetMeta(0)._parsed;
    expect(parsed).toEqual([
      {x: 0, y: 10},
      {x: 1, y: null},
      {x: 2, y: null},
      {x: 3, y: null},
      {x: 4, y: null},
      {x: 5, y: null},
      {x: 6, y: 25}
    ]);
  });

  it('should preserve parseArrayData parity for booleans, empty/bad strings, Date, boxed Number, sparse tuples, indexAxis y, and parse overrides', function() {
    const sparse = new Array(2);
    sparse[1] = 5;
    const raw = [
      [0, ''],
      [1, ' '],
      [2, 'abc'],
      [3, true],
      [4, false],
      [5, new Date(1000)],
      [6, {valueOf: function() {
        return 7;
      }}],
      [7, Object(5)],
      [8, Object(NaN)],
      [9, Object(Infinity)],
      sparse
    ];
    const chart = window.acquireChart({
      type: 'scatter',
      data: {datasets: [{data: raw}]},
      options: {
        animation: false,
        responsive: false,
        indexAxis: 'y',
        scales: {x: {type: 'linear'}, y: {type: 'linear'}}
      }
    }, {canvas: {width: 300, height: 200}});

    const parsed = chart.getDatasetMeta(0)._parsed;
    expect(parsed[0]).toEqual({x: 0, y: 0});
    expect(parsed[1]).toEqual({x: 1, y: 0});
    expect(parsed[2].x).toBe(2);
    expect(Number.isNaN(parsed[2].y)).toBe(true);
    expect(parsed[3]).toEqual({x: 3, y: 1});
    expect(parsed[4]).toEqual({x: 4, y: 0});
    expect(parsed[5]).toEqual({x: 5, y: 1000});
    expect(parsed[6]).toEqual({x: 6, y: 7});
    expect(parsed[7]).toEqual({x: 7, y: 5});
    expect(parsed[8]).toEqual({x: 8, y: null});
    expect(parsed[9]).toEqual({x: 9, y: null});
    expect(parsed[10]).toEqual({x: null, y: 5});

    const customArgs = [];
    const xs = chart.scales.x;
    const origParse = xs.parse;
    xs.parse = function(v, i) {
      if (i !== undefined) {
        customArgs.push([v, i]);
      }
      return origParse.call(this, v, i);
    };
    chart.data.datasets[0].data = [[1, 2], [3, 4]];
    chart.update('none');
    expect(customArgs).toEqual([[1, 0], [3, 1]]);
  });

  it('should keep LineElement _segments and _path as own undefined properties on points assignment instead of deleting', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c'],
        datasets: [{data: [1, 2, 3]}]
      },
      options: {
        animation: false,
        responsive: false
      }
    }, {canvas: {width: 200, height: 100}});

    const line = chart.getDatasetMeta(0).dataset;
    expect(line.segments.length).toBe(1);
    expect(line._segments).toBeDefined();

    const pts = line.points;
    line.points = pts;
    expect(Object.prototype.hasOwnProperty.call(line, '_segments')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(line, '_path')).toBe(true);
    expect(line._segments).toBeUndefined();
    expect(line._path).toBeUndefined();
    expect(line._pointsUpdated).toBe(false);
    expect(line.segments.length).toBe(1);
  });

  it('should preserve fastPathSegment vertical bin drawing coordinates with sumX / countX', function() {
    const pts = [];
    for (let i = 0; i < 40; ++i) {
      pts.push({x: Math.floor(i / 4) + (i % 4) * 0.05, y: (i % 4) * 25});
    }
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          data: pts,
          borderColor: 'rgb(0, 120, 220)',
          borderWidth: 2,
          pointRadius: 0
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        scales: {
          x: {type: 'linear', min: 0, max: 10},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 100, height: 100}});

    const meta = chart.getDatasetMeta(0);
    const line = meta.dataset;
    const ops = [];
    const mockCtx = {
      moveTo: function(x, y) {
        ops.push(['M', x, y]);
      },
      lineTo: function(x, y) {
        ops.push(['L', x, y]);
      }
    };
    line.pathSegment(mockCtx, {start: 0, end: pts.length - 1, loop: false}, {move: true});
    expect(ops.length).toBeGreaterThan(10);
    ops.forEach(function(op) {
      expect(Number.isFinite(op[1])).toBe(true);
      expect(Number.isFinite(op[2])).toBe(true);
    });
  });

  it('should preserve fastPathSegment parity for single-point bins, negative x, reverse, and large bin counts', function() {
    function record(line, segment, params) {
      const ops = [];
      const ctx = {
        moveTo: function(x, y) {
          ops.push(['M', x, y]);
        },
        lineTo: function(x, y) {
          ops.push(['L', x, y]);
        }
      };
      line.pathSegment(ctx, segment, params);
      return ops;
    }

    const opts = {borderDash: [], cubicInterpolationMode: 'default', spanGaps: false, stepped: false, tension: 0};
    const negLine = new Chart.elements.LineElement({
      points: [
        {x: -10.2, y: 10},
        {x: -10.4, y: 30},
        {x: -10.6, y: 20},
        {x: 5, y: 15},
        {x: 12, y: 25}
      ],
      options: opts
    });
    expect(record(negLine, {start: 0, end: 4, loop: false}, {move: true})).toEqual([
      ['M', -10.2, 10],
      ['L', -10.2, 10],
      ['L', -10.5, 30],
      ['L', -10.5, 10],
      ['L', -10.5, 20],
      ['L', 5, 15],
      ['L', 12, 25]
    ]);

    const densePts = [];
    let expectedSum = 0;
    for (let i = 0; i < 2000; ++i) {
      const x = 42 + i / 2000;
      if (i > 0) {
        expectedSum += x;
      }
      densePts.push({x, y: (i % 5) * 10});
    }
    densePts.push({x: 50, y: 5});
    const denseLine = new Chart.elements.LineElement({points: densePts, options: opts});
    const denseOps = record(denseLine, {start: 0, end: densePts.length - 1, loop: false}, {move: true});
    const expectedAvg = expectedSum / 1999;
    expect(denseOps.length).toBe(6);
    expect(denseOps[2][1]).toBeCloseTo(expectedAvg, 12);
    expect(denseOps[2][2]).toBe(40);
    expect(denseOps[3][2]).toBe(0);
    expect(denseOps[4][2]).toBe(40);
    expect(denseOps[5]).toEqual(['L', 50, 5]);
  });
});
