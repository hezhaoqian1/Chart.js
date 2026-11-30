describe('Audit R1 + NB #5 (P1): meta._fs zoomed LineController Bezier stability, subclass super.updateElements, and animation:false insertion parity', function() {
  function captureControlPoints(points, start, end) {
    const snapshots = [];
    for (let i = start; i < end; ++i) {
      const pt = points[i];
      snapshots.push({
        cp1x: pt.cp1x,
        cp1y: pt.cp1y,
        cp2x: pt.cp2x,
        cp2y: pt.cp2y
      });
    }
    return snapshots;
  }

  function makeZoomedLineData() {
    return [
      {x: 0, y: 100},
      {x: 1, y: 0},
      {x: 2, y: 20},
      {x: 3, y: 80},
      {x: 4, y: 20},
      {x: 5, y: 80},
      {x: 6, y: 0},
      {x: 7, y: 100},
      {x: 8, y: 0},
      {x: 9, y: 100}
    ];
  }

  const curveModes = [
    {label: 'tension: 0.4', datasetOpts: {tension: 0.4}},
    {label: 'cubicInterpolationMode: "monotone"', datasetOpts: {cubicInterpolationMode: 'monotone'}}
  ];

  for (const curve of curveModes) {
    it(`R1-1: should keep out-of-window skip=true and 0 Bezier drift while updating all options on zoomed LineController non-shared -> shared switch (${curve.label})`, function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [Object.assign({
            label: 'ZoomedLineFs',
            data: makeZoomedLineData(),
            borderColor: 'rgb(255, 0, 0)',
            borderWidth: 3,
            pointRadius: (ctx) => (ctx.dataIndex === 3 ? 5 : 3)
          }, curve.datasetOpts)]
        },
        options: {
          animation: false,
          responsive: false,
          plugins: {
            legend: {display: false},
            title: {display: false},
            tooltip: {enabled: false}
          },
          scales: {
            x: {type: 'linear', min: 3, max: 4},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const meta = chart.getDatasetMeta(0);
      const ctrl = meta.controller;

      // Second update keeps zoom ranges unchanged so out-of-window points are marked skip=true.
      chart.update();

      const winStart = ctrl._drawStart;
      const winEnd = winStart + ctrl._drawCount;
      expect(winStart).toBeGreaterThan(0);
      expect(winEnd).toBeLessThan(meta.data.length);
      expect(ctrl._sharedOptions).toBeUndefined();

      for (let i = 0; i < meta.data.length; ++i) {
        expect(meta.data[i].skip).toBe(i < winStart || i >= winEnd);
      }

      const beforeSegments = meta.dataset.segments.map((s) => ({start: s.start, end: s.end}));
      const beforeControlPoints = captureControlPoints(meta.data, winStart, winEnd);

      // Switch from scriptable to static pointRadius: triggers meta._fs = true (non-shared -> shared).
      chart.data.datasets[0].pointRadius = 3;
      chart.update();

      const shared = ctrl._sharedOptions;
      expect(shared).toBeDefined();
      expect(shared.$shared).toBe(true);

      // Every point (including out-of-window points) must adopt sharedOptions,
      // while out-of-window points remain skip=true so LineElement.segments and Bezier control points do not shift.
      for (let i = 0; i < meta.data.length; ++i) {
        expect(meta.data[i].options).toBe(shared);
        expect(meta.data[i].skip).toBe(i < winStart || i >= winEnd);
      }

      const afterSegments = meta.dataset.segments.map((s) => ({start: s.start, end: s.end}));
      expect(afterSegments).toEqual(beforeSegments);

      const afterControlPoints = captureControlPoints(meta.data, winStart, winEnd);
      for (let i = 0; i < beforeControlPoints.length; ++i) {
        expect(afterControlPoints[i].cp1x).toBeCloseTo(beforeControlPoints[i].cp1x, 6);
        expect(afterControlPoints[i].cp1y).toBeCloseTo(beforeControlPoints[i].cp1y, 6);
        expect(afterControlPoints[i].cp2x).toBeCloseTo(beforeControlPoints[i].cp2x, 6);
        expect(afterControlPoints[i].cp2y).toBeCloseTo(beforeControlPoints[i].cp2y, 6);
      }
    });
  }

  it('R1-2: should mark points outside [start, start + count) skip=true when a LineController subclass calls super.updateElements directly', function() {
    class WindowedLineController extends Chart.LineController {
      update(mode) {
        const meta = this._cachedMeta;
        const points = meta.data || [];
        meta.dataset.points = points;
        meta.dataset.options = this.resolveDatasetElementOptions(mode);
        super.updateElements(points, 2, 3, 'none');
      }
    }
    WindowedLineController.id = 'auditR1WindowedLine';

    Chart.register(WindowedLineController);
    try {
      const data = [];
      for (let i = 0; i < 7; ++i) {
        data.push({x: i, y: (i + 1) * 10});
      }
      const chart = window.acquireChart({
        type: 'auditR1WindowedLine',
        data: {
          datasets: [{
            label: 'WindowedSubclass',
            data
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 6},
            y: {type: 'linear', min: 0, max: 80}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const points = chart.getDatasetMeta(0).data;
      expect(points.length).toBe(7);
      for (const idx of [0, 1, 5, 6]) {
        expect(points[idx].skip).toBe(true);
      }
      for (const idx of [2, 3, 4]) {
        expect(points[idx].skip).toBe(false);
        expect(Number.isFinite(points[idx].x)).toBe(true);
        expect(Number.isFinite(points[idx].y)).toBe(true);
        expect(points[idx].options).toBeDefined();
      }
    } finally {
      Chart.unregister(WindowedLineController);
    }
  });

  it('R1-3: should initialize pushed points via reset under parsing:false + animation:false without marking existing points skip=true', function() {
    for (const type of ['line', 'scatter']) {
      const data = [
        {x: 0, y: 80},
        {x: 3, y: 40},
        {x: 5, y: 60},
        {x: 8, y: 90}
      ];
      const chart = window.acquireChart({
        type,
        data: {
          datasets: [{
            label: `InsertReset-${type}`,
            data,
            showLine: true,
            pointRadius: 4
          }]
        },
        options: {
          parsing: false,
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 2, max: 6},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const meta = chart.getDatasetMeta(0);
      const xScale = chart.scales.x;
      const yScale = chart.scales.y;
      const baseY = yScale.getBasePixel();

      data.push({x: 10, y: 75});

      // Existing visible points must not be marked skip=true by insertion,
      // and the inserted point is reset at its x pixel and y basePixel (upstream parity).
      expect(meta.data[1].skip).toBe(false);
      expect(meta.data[2].skip).toBe(false);
      expect(meta.data[4].x).toBeCloseTo(xScale.getPixelForValue(10), 6);
      expect(meta.data[4].y).toBeCloseTo(baseY, 6);

      chart.update();
      expect(meta.data[1].skip).toBe(false);
      expect(meta.data[2].skip).toBe(false);
      if (type === 'scatter') {
        expect(meta.data[4].skip).toBe(false);
      } else {
        expect(meta.data[4].skip).toBe(true);
      }
    }
  });

  it('R1-4: should keep out-of-window points shared and skipped when non-shared -> shared switch coincides with data.push under parsing:true + animation:false', function() {
    const data = makeZoomedLineData();
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'PushAndShare',
          data,
          tension: 0.4,
          pointRadius: (ctx) => (ctx.dataIndex === 3 ? 6 : 3)
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 3, max: 4},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;
    chart.update();

    data.push({x: 10, y: 50});
    chart.data.datasets[0].pointRadius = 3;
    chart.update();

    const shared = ctrl._sharedOptions;
    const winStart = ctrl._drawStart;
    const winEnd = winStart + ctrl._drawCount;
    expect(shared).toBeDefined();
    expect(meta.data.length).toBe(11);
    for (let i = 0; i < meta.data.length; ++i) {
      expect(meta.data[i].options).toBe(shared);
      expect(meta.data[i].skip).toBe(i < winStart || i >= winEnd);
    }
  });

  for (const type of ['line', 'scatter']) {
    it(`R1-5 (updateOutside anim leak): should directly attach sharedOptions to off-screen points without spawning leaked animations on zoomed animated switch (${type})`, function() {
      const chart = window.acquireChart({
        type,
        data: {
          datasets: [{
            label: `ZoomedAnimFs-${type}`,
            data: makeZoomedLineData(),
            pointRadius: (ctx) => (ctx.dataIndex === 3 ? 6 : 3)
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 3, max: 4},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const meta = chart.getDatasetMeta(0);
        const ctrl = meta.controller;
        chart.update();

        const winStart = ctrl._drawStart;
        const winEnd = winStart + ctrl._drawCount;
        expect(winStart).toBeGreaterThan(0);
        expect(winEnd).toBeLessThan(meta.data.length);
        const oldPt0Opts = meta.data[0].options;
        const oldLastOpts = meta.data[meta.data.length - 1].options;

        chart.options.animation = {duration: 400};
        chart.data.datasets[0].pointRadius = 10;
        chart.update();

        const shared = ctrl._sharedOptions;
        expect(shared).toBeDefined();
        expect(meta.data[0].options).toBe(shared);
        expect(meta.data[meta.data.length - 1].options).toBe(shared);
        expect(oldPt0Opts.$animations).toBeUndefined();
        expect(oldLastOpts.$animations).toBeUndefined();

        // Interrupt mid-flight and zoom out: off-screen points must NOT remain detached at stale radius.
        chart.stop();
        chart.options.scales.x.min = 0;
        chart.options.scales.x.max = 9;
        chart.update();
        expect(meta.data[0].options).toBe(shared);
        expect(meta.data[meta.data.length - 1].options).toBe(shared);

        // Immediately switch to radius=15 via update('none') and verify off-screen points reflect 15 cleanly.
        chart.data.datasets[0].pointRadius = 15;
        chart.update('none');

        expect(meta.data[0].options).toBe(shared);
        expect(meta.data[0].options.radius).toBe(15);
        expect(meta.data[meta.data.length - 1].options).toBe(shared);
        expect(meta.data[meta.data.length - 1].options.radius).toBe(15);
      } finally {
        chart.stop();
      }
    });
  }
});
