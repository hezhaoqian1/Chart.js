describe('Plugin.filler O(D*N) monotonic stack cursor, multi-stack, horizontal axis, and beforeDraw fixes', function() {
  it('should isolate distinct stack groups and index scales in fill: "stack"', function() {
    const chart = acquireChart({
      type: 'line',
      data: {
        labels: ['A', 'B', 'C'],
        datasets: [
          {label: 'A0', data: [10, 20, 15], stack: 'A', fill: 'stack'},
          {label: 'A1', data: [5, 10, 8], stack: 'A', fill: 'stack'},
          {label: 'B0', data: [12, 18, 14], stack: 'B', fill: 'stack'},
          {label: 'B1', data: [6, 8, 7], stack: 'B', fill: 'stack'},
        ]
      },
      options: {
        animation: false,
        scales: {
          y: {stacked: true, min: 0, max: 50}
        }
      }
    });

    const yScale = chart.scales.y;
    const filler = Chart.registry.plugins.get('filler');
    expect(filler).toBeDefined();

    // B0 (index 2) is first in stack 'B', so its stack fill target must be the baseline (yScale.bottom), NOT A1!
    const metaA0 = chart.getDatasetMeta(0);
    const metaA1 = chart.getDatasetMeta(1);
    const metaB0 = chart.getDatasetMeta(2);
    const metaB1 = chart.getDatasetMeta(3);

    // Inspect target built during fill by spying on ctx.lineTo for B0
    const lineToY = [];
    const origLineTo = chart.ctx.lineTo.bind(chart.ctx);
    const spy = vi.spyOn(chart.ctx, 'lineTo').mockImplementation(function(x, y) {
      lineToY.push(y);
      return origLineTo(x, y);
    });
    try {
      // Trigger beforeDatasetDraw for B0 only
      lineToY.length = 0;
      filler.beforeDatasetDraw(chart, {meta: metaB0}, {drawTime: 'beforeDatasetDraw'});
      expect(lineToY.some(y => Math.abs(y - yScale.bottom) < 0.5)).toBe(true);
      // Must NOT trace A1's top y values (15, 30, 23)
      const a1MidY = metaA1.data[1].y;
      expect(lineToY.some(y => Math.abs(y - a1MidY) < 0.5)).toBe(false);

      // B1 (index 3) must trace B0's points, not A0/A1
      lineToY.length = 0;
      filler.beforeDatasetDraw(chart, {meta: metaB1}, {drawTime: 'beforeDatasetDraw'});
      const b0MidY = metaB0.data[1].y;
      expect(lineToY.some(y => Math.abs(y - b0MidY) < 0.5)).toBe(true);
      expect(metaA0.data.length).toBe(3);
    } finally {
      spy.mockRestore();
    }
    releaseChart(chart);

    // Distinct index scales (xAxisID: 'x' vs 'x2') sharing the same yAxisID must also be isolated
    const dualChart = acquireChart({
      type: 'line',
      data: {
        labels: ['A', 'B', 'C'],
        datasets: [
          {label: 'X1', data: [10, 20, 15], xAxisID: 'x', fill: 'stack'},
          {label: 'X2', data: [12, 18, 14], xAxisID: 'x2', fill: 'stack'},
        ]
      },
      options: {
        animation: false,
        scales: {
          x: {type: 'category'},
          x2: {type: 'category', position: 'top'},
          y: {stacked: true, min: 0, max: 50}
        }
      }
    });
    const dualLineToY = [];
    const origDualLineTo = dualChart.ctx.lineTo.bind(dualChart.ctx);
    const dualSpy = vi.spyOn(dualChart.ctx, 'lineTo').mockImplementation(function(x, y) {
      dualLineToY.push(y);
      return origDualLineTo(x, y);
    });
    try {
      filler.beforeDatasetDraw(dualChart, {meta: dualChart.getDatasetMeta(1)}, {drawTime: 'beforeDatasetDraw'});
      expect(dualLineToY.some(y => Math.abs(y - dualChart.scales.y.bottom) < 0.5)).toBe(true);
      const x1MidY = dualChart.getDatasetMeta(0).data[1].y;
      expect(dualLineToY.some(y => Math.abs(y - x1MidY) < 0.5)).toBe(false);
    } finally {
      dualSpy.mockRestore();
    }
  });

  it('should support horizontal indexAxis: "y" for fill: "stack", "start", "end", and descending clip bounds', function() {
    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [
          {label: 'H0', data: [{x: 10, y: 0}, {x: 20, y: 50}, {x: 15, y: 100}], fill: 'start'},
          {label: 'H1', data: [{x: 5, y: 0}, {x: 10, y: 50}, {x: 8, y: 100}], fill: 'stack'},
          {label: 'H2', data: [{x: 4, y: 0}, {x: 6, y: 50}, {x: 5, y: 100}], fill: 'end'},
        ]
      },
      options: {
        animation: false,
        indexAxis: 'y',
        parsing: false,
        scales: {
          x: {type: 'linear', stacked: true, min: 0, max: 60},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    });

    const xScale = chart.scales.x;
    const filler = Chart.registry.plugins.get('filler');
    const lineToPts = [];
    const rectCalls = [];
    const origLineTo = chart.ctx.lineTo.bind(chart.ctx);
    const origRect = chart.ctx.rect.bind(chart.ctx);
    const lineSpy = vi.spyOn(chart.ctx, 'lineTo').mockImplementation(function(x, y) {
      lineToPts.push({x, y});
      return origLineTo(x, y);
    });
    const rectSpy = vi.spyOn(chart.ctx, 'rect').mockImplementation(function(x, y, w, h) {
      rectCalls.push({x, y, w, h});
      return origRect(x, y, w, h);
    });
    try {
      // H0 fill: 'start' -> target pixel must be xScale.left (not xScale.bottom!)
      lineToPts.length = 0;
      rectCalls.length = 0;
      filler.beforeDatasetDraw(chart, {meta: chart.getDatasetMeta(0)}, {drawTime: 'beforeDatasetDraw'});
      expect(lineToPts.some(p => Math.abs(p.x - xScale.left) < 0.5)).toBe(true);
      // Descending linear y-axis pixels (start > end) must produce positive clip rect height!
      expect(rectCalls.length).toBeGreaterThan(0);
      expect(rectCalls.every(r => r.h > 0 && r.w > 0)).toBe(true);

      // H1 fill: 'stack' -> must trace H0 points along y-axis (not crash or collapse on x-axis)
      lineToPts.length = 0;
      const h0Mid = chart.getDatasetMeta(0).data[1];
      filler.beforeDatasetDraw(chart, {meta: chart.getDatasetMeta(1)}, {drawTime: 'beforeDatasetDraw'});
      expect(lineToPts.some(p => Math.abs(p.x - h0Mid.x) < 0.5 && Math.abs(p.y - h0Mid.y) < 0.5)).toBe(true);

      // H2 fill: 'end' -> target pixel must be xScale.right
      lineToPts.length = 0;
      filler.beforeDatasetDraw(chart, {meta: chart.getDatasetMeta(2)}, {drawTime: 'beforeDatasetDraw'});
      expect(lineToPts.some(p => Math.abs(p.x - xScale.right) < 0.5)).toBe(true);
    } finally {
      lineSpy.mockRestore();
      rectSpy.mockRestore();
    }
  });

  it('should draw fill: 0 and update all Bezier control points before filling when drawTime is "beforeDraw"', function() {
    let targetControlPointsReady = false;
    let fillDrawnForTargetZero = false;
    const chart = acquireChart({
      type: 'line',
      data: {
        labels: ['A', 'B', 'C', 'D'],
        datasets: [
          {label: 'Base', data: [10, 30, 15, 25], tension: 0.4, fill: false, pointRadius: 0},
          {label: 'Top', data: [20, 45, 35, 40], tension: 0.4, fill: 0, backgroundColor: 'rgba(37, 99, 235, 0.3)', pointRadius: 0},
        ]
      },
      options: {
        animation: false,
        plugins: {
          legend: {display: false},
          filler: {drawTime: 'beforeDraw'}
        }
      }
    });

    const filler = Chart.registry.plugins.get('filler');
    const ds0Line = chart.getDatasetMeta(0).dataset;
    const origFill = chart.ctx.fill.bind(chart.ctx);
    const fillSpy = vi.spyOn(chart.ctx, 'fill').mockImplementation(function(...args) {
      fillDrawnForTargetZero = true;
      // When dataset 1 fills to dataset 0 in beforeDraw, dataset 0's Bezier control points must already be updated!
      targetControlPointsReady = Boolean(ds0Line._pointsUpdated);
      return origFill(...args);
    });
    try {
      ds0Line._pointsUpdated = false;
      chart.getDatasetMeta(1).dataset._pointsUpdated = false;
      filler.beforeDraw(chart, {}, {drawTime: 'beforeDraw'});
      expect(fillDrawnForTargetZero).toBe(true);
      expect(targetControlPointsReady).toBe(true);
    } finally {
      fillSpy.mockRestore();
    }
  });

  it('should avoid O(D*N^2) LineElement.interpolate calls on monotonic stacked area charts while matching oracle exactly', function() {
    const N = 400;
    const makeSeries = (offset, freq) => {
      const arr = new Array(N);
      for (let i = 0; i < N; i++) {
        arr[i] = {x: i, y: 10 + offset + Math.sin(i * freq) * 5};
      }
      return arr;
    };

    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [
          {label: 'S0', data: makeSeries(0, 0.05), fill: 'stack', pointRadius: 0},
          {label: 'S1', data: makeSeries(2, 0.07), fill: 'stack', pointRadius: 0},
          {label: 'S2', data: makeSeries(4, 0.09), fill: 'stack', pointRadius: 0},
          {label: 'S3', data: makeSeries(6, 0.11), fill: 'stack', pointRadius: 0},
        ]
      },
      options: {
        animation: false,
        parsing: false,
        normalized: true,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', stacked: true}
        }
      }
    });

    // Capture exact canvas output with monotonic cursor fast path vs slow fallback (forced via custom interpolate wrapper)
    const interpSpy = vi.spyOn(Chart.LineElement.prototype, 'interpolate');
    let fastCalls;
    let fastPixels;
    try {
      chart.draw();
      fastCalls = interpSpy.mock.calls.length;
      fastPixels = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);
    } finally {
      interpSpy.mockRestore();
    }

    // Fast path should NOT call LineElement.prototype.interpolate per point in _buildStackLine
    // (only filler.drawing.js interpolatedLineTo calls it at segment endpoints: at most ~2 per dataset = <= 12)
    expect(fastCalls).toBeLessThan(30);

    // Force slow-path oracle via own-property wrapper on each dataset line so
    // line.interpolate !== LineElement.prototype.interpolate actually triggers findPoint()
    const origInterp = Chart.LineElement.prototype.interpolate;
    const lines = [0, 1, 2, 3].map(i => chart.getDatasetMeta(i).dataset);
    let slowCalls = 0;
    const slowInterp = function(pt, prop) {
      slowCalls++;
      return origInterp.call(this, pt, prop);
    };
    for (const ln of lines) {
      ln.interpolate = slowInterp;
    }
    let slowPixels;
    try {
      chart.draw();
      slowPixels = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);
    } finally {
      for (const ln of lines) {
        delete ln.interpolate;
      }
    }

    expect(slowCalls).toBeGreaterThan(1000);
    let diffPixels = 0;
    for (let i = 0; i < fastPixels.length; i++) {
      if (fastPixels[i] !== slowPixels[i]) {
        diffPixels++;
      }
    }
    expect(diffPixels).toBe(0);
  });

  it('should match slow-path oracle bit-for-bit across gaps, duplicate x, stepped, Bezier, reverse x, and segment styling', function() {
    const configs = [
      {
        name: 'gaps + duplicate x + spanGaps:false',
        ds0: [{x: 0, y: 10}, {x: 1, y: 15}, {x: 1, y: 25}, {x: 2, y: null}, {x: 3, y: 20}, {x: 4, y: 12}],
        ds1: [{x: 0, y: 8}, {x: 1, y: 12}, {x: 2, y: 14}, {x: 3, y: 9}, {x: 4, y: 11}],
        opts: {}
      },
      {
        name: 'bezier + reverse x',
        ds0: [{x: 0, y: 12}, {x: 2, y: 22}, {x: 5, y: 14}, {x: 8, y: 26}, {x: 10, y: 18}],
        ds1: [{x: 0, y: 6}, {x: 1, y: 9}, {x: 4, y: 15}, {x: 7, y: 10}, {x: 10, y: 8}],
        dsOpts: {tension: 0.4},
        opts: {scales: {x: {type: 'linear', reverse: true}, y: {type: 'linear', stacked: true}}}
      },
      {
        name: 'stepped: before + dynamic segment styling',
        ds0: [{x: 0, y: 10}, {x: 2, y: 20}, {x: 4, y: 15}, {x: 6, y: 25}, {x: 8, y: 18}],
        ds1: [{x: 0, y: 7}, {x: 2, y: 11}, {x: 4, y: 13}, {x: 6, y: 9}, {x: 8, y: 12}],
        dsOpts: {
          stepped: 'before',
          segment: {borderColor: ctx => ctx.p0DataIndex % 2 ? '#ef4444' : '#2563eb'}
        },
        opts: {}
      }
    ];

    for (const tc of configs) {
      const chart = acquireChart({
        type: 'line',
        data: {
          datasets: [
            Object.assign({label: 'D0', data: tc.ds0, fill: 'stack', backgroundColor: 'rgba(37,99,235,0.3)', pointRadius: 0}, tc.dsOpts),
            Object.assign({label: 'D1', data: tc.ds1, fill: 'stack', backgroundColor: 'rgba(22,163,74,0.3)', pointRadius: 0}, tc.dsOpts),
          ]
        },
        options: Object.assign({
          animation: false,
          parsing: false,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', stacked: true}
          }
        }, tc.opts)
      });

      chart.draw();
      const fastPixels = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);

      const origInterp = Chart.LineElement.prototype.interpolate;
      const lines = [chart.getDatasetMeta(0).dataset, chart.getDatasetMeta(1).dataset];
      let slowCalls = 0;
      const slowInterp = function(pt, prop) {
        slowCalls++;
        return origInterp.call(this, pt, prop);
      };
      for (const ln of lines) {
        ln.interpolate = slowInterp;
      }
      let slowPixels;
      try {
        chart.draw();
        slowPixels = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);
      } finally {
        for (const ln of lines) {
          delete ln.interpolate;
        }
      }

      expect(slowCalls, tc.name).toBeGreaterThanOrEqual(tc.ds1.length);
      let diff = 0;
      for (let i = 0; i < fastPixels.length; i++) {
        if (fastPixels[i] !== slowPixels[i]) {
          diff++;
        }
      }
      expect(diff, tc.name).toBe(0);
      releaseChart(chart);
    }
  });
});
