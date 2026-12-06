import {vi} from 'vitest';

describe('Perf #85: per-point array option fast path, staticSize overflow, and clip/autoPadding skips', function() {
  it('matches slow-path resolved options and pixels for array-styled scatter, mixed datasets, and object arrays', function() {
    const N = 40;
    const bgColors = ['#e11d48', '#2563eb', '#16a34a', '#d97706'];
    const borderColors = ['#881337', '#1e3a8a'];
    const radii = new Float32Array([2, 4, 6]);
    const data = Array.from({length: N}, (_, i) => ({x: (i * 17) % 100, y: (i * 29) % 100}));

    function makeConfig(extra) {
      return {
        type: 'scatter',
        data: {
          datasets: [{
            data,
            backgroundColor: bgColors,
            borderColor: borderColors,
            pointRadius: radii,
            pointStyle: ['circle', false, 'triangle'],
            pointBorderWidth: [1, 2],
            ...extra
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: false,
          scales: {x: {type: 'linear'}, y: {type: 'linear'}}
        }
      };
    }

    const fast = acquireChart(makeConfig({}), {canvas: {width: 240, height: 180}});
    const slow = acquireChart(makeConfig({}), {canvas: {width: 240, height: 180}});
    const slowCtrl = slow.getDatasetMeta(0).controller;
    // Wrapping getContext bypasses isIdx() so slow always runs upstream resolveNamedOptions
    const origGetCtx = slowCtrl.getContext;
    slowCtrl.getContext = function(index, active, mode) {
      return origGetCtx.call(this, index, active, mode);
    };

    const resolveSpy = vi.spyOn(fast.config, 'resolveNamedOptions');
    fast.update('none');
    slow.update('none');
    // Fast path resolves point options once (builds plan), not N times
    expect(resolveSpy.mock.calls.length).toBeLessThanOrEqual(4);
    resolveSpy.mockRestore();

    const fastPts = fast.getDatasetMeta(0).data;
    const slowPts = slow.getDatasetMeta(0).data;
    expect(fastPts[0].options).not.toBe(fastPts[1].options);
    expect(fastPts[0].options.$shared).toBe(false);
    for (let i = 0; i < N; ++i) {
      expect(fastPts[i].options).toEqual(slowPts[i].options);
      expect(fastPts[i].x).toBe(slowPts[i].x);
      expect(fastPts[i].y).toBe(slowPts[i].y);
    }
    const fastImg = fast.ctx.getImageData(0, 0, 240, 180).data;
    const slowImg = slow.ctx.getImageData(0, 0, 240, 180).data;
    expect(fastImg).toEqual(slowImg);

    releaseChart(fast);
    releaseChart(slow);

    // Sparse array, empty array, mixed bar borderWidth object array, and out-of-range getStyle
    const barChart = acquireChart({
      type: 'bar',
      data: {
        labels: ['a', 'b', 'c'],
        datasets: [{
          data: [10, 20, 30],
          // eslint-disable-next-line no-sparse-arrays
          backgroundColor: [, '#16a34a'],
          borderWidth: [1, {top: 4, bottom: 1, left: 2, right: 2}, 3]
        }]
      },
      options: {animation: false, responsive: false}
    }, {canvas: {width: 200, height: 140}});
    const bars = barChart.getDatasetMeta(0).data;
    expect(bars[1].options.backgroundColor).toBe('#16a34a');
    expect(bars[1].options.borderWidth).toEqual({top: 4, bottom: 1, left: 2, right: 2});
    expect(barChart.getDatasetMeta(0).controller.getStyle(99)).toBeDefined();
    releaseChart(barChart);
  });

  it('refreshes cached plans before autoPadding/getMaxOverflow and bubble parse on chart.update()', function() {
    // BUG-1a: Scatter autoPadding / chartArea must reflect mutated pointRadius on the very first update
    const chart = acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: [{x: 0, y: 0}, {x: 10, y: 10}],
          backgroundColor: ['#e11d48', '#2563eb'],
          pointRadius: 2,
          pointHoverRadius: 2,
          borderWidth: 1
        }]
      },
      options: {
        animation: false,
        responsive: false,
        layout: {autoPadding: true},
        scales: {x: {display: false}, y: {display: false}}
      }
    }, {canvas: {width: 200, height: 200}});

    const initialMinPad = chart._minPadding;
    chart.data.datasets[0].pointRadius = 20;
    chart.data.datasets[0].pointHoverRadius = 20;
    chart.update('none');
    expect(chart._minPadding).toBeGreaterThan(initialMinPad);
    expect(chart._minPadding).toBeGreaterThanOrEqual(20);

    // Mutate to array radius
    chart.data.datasets[0].pointRadius = [2, 28];
    chart.data.datasets[0].pointHoverRadius = [2, 28];
    chart.update('none');
    expect(chart._minPadding).toBeGreaterThanOrEqual(28);
    releaseChart(chart);

    // BUG-1b: Bubble default radius must update immediately when dataset.radius changes
    const bubble = acquireChart({
      type: 'bubble',
      data: {
        datasets: [{
          data: [{x: 1, y: 1}, {x: 5, y: 5}],
          backgroundColor: ['#e11d48', '#2563eb'],
          radius: 5
        }]
      },
      options: {animation: false, responsive: false}
    }, {canvas: {width: 200, height: 200}});
    expect(bubble.getDatasetMeta(0).data[0].options.radius).toBe(5);
    bubble.data.datasets[0].radius = 15;
    bubble.data.datasets[0].data = [{x: 2, y: 2}, {x: 6, y: 6}];
    bubble.update('none');
    expect(bubble.getDatasetMeta(0).data[0].options.radius).toBe(15);
    releaseChart(bubble);
  });

  it('preserves scriptable context, hover/active styling, custom NUL-prefixed modes, and avoids per-point createResolver', function() {
    const seen = [];
    const chart = acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: Array.from({length: 40}, (_, i) => ({x: i, y: i * 2, tag: 't' + i})),
          backgroundColor: (ctx) => {
            if (ctx.type === 'data') {
              seen.push({i: ctx.dataIndex, mode: ctx.mode, active: ctx.active, tag: ctx.raw && ctx.raw.tag});
            }
            return ctx.active ? '#facc15' : (ctx.dataIndex % 2 ? '#2563eb' : '#e11d48');
          },
          pointRadius: 3,
          pointHoverRadius: 5,
          borderWidth: 1
        }]
      },
      options: {animation: false, responsive: false}
    }, {canvas: {width: 240, height: 160}});

    const createSpy = vi.spyOn(chart.config, 'createResolver');
    seen.length = 0;
    chart.update('none');
    expect(seen.length).toBeGreaterThanOrEqual(40);
    expect(seen.some((e) => e.i === 39 && e.tag === 't39' && e.mode === 'none' && e.active === false)).toBe(true);
    // PERF-1: createResolver must not run per-point (40+ times) on scriptable miss
    expect(createSpy.mock.calls.length).toBeLessThanOrEqual(14);
    createSpy.mockRestore();

    // Custom modes matching internal cache key prefixes must not collide
    const ctrl = chart.getDatasetMeta(0).controller;
    const m1 = ctrl.resolveDataElementOptions(0, '\0rpoint-default');
    const m2 = ctrl.resolveDataElementOptions(0, '\0$point-default');
    expect(m1.backgroundColor).toBe('#e11d48');
    expect(m2.backgroundColor).toBe('#e11d48');

    // Active mode uses scriptable active branch (default hoverBackgroundColor runs getHoverColor on it)
    const activeOpts = ctrl.resolveDataElementOptions(3, 'active');
    expect(activeOpts.backgroundColor).toBe(Chart.helpers.getHoverColor('#facc15'));
    releaseChart(chart);
  });

  it('short-circuits staticSize getMaxOverflow in O(1) and skips getMaxOverflow when autoPadding/clip disabled', function() {
    const N = 50;
    const chart = acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: Array.from({length: N}, (_, i) => ({x: i, y: i})),
          backgroundColor: ['#e11d48', '#2563eb', '#16a34a'],
          pointRadius: 3,
          pointHoverRadius: 5,
          borderWidth: 1
        }]
      },
      options: {
        animation: false,
        responsive: false,
        layout: {autoPadding: true}
      }
    }, {canvas: {width: 240, height: 160}});

    const ctrl = chart.getDatasetMeta(0).controller;
    const pts = chart.getDatasetMeta(0).data;
    const sizeSpy = vi.spyOn(pts[1], 'size');
    expect(ctrl.getMaxOverflow()).toBeGreaterThan(0);
    // Static radius/hoverRadius/borderWidth must break at i = 0 without calling pts[1].size()
    expect(sizeSpy.mock.calls.length).toBe(0);
    sizeSpy.mockRestore();

    // Dynamic pointRadius must scan all points and return true max
    chart.data.datasets[0].pointRadius = Array.from({length: N}, (_, i) => i === N - 1 ? 14 : 2);
    chart.update('none');
    expect(ctrl.getMaxOverflow()).toBeGreaterThanOrEqual(14);

    // layout.autoPadding: false and explicit clip: false skip controller.getMaxOverflow()
    chart.options.layout.autoPadding = false;
    chart.data.datasets[0].clip = false;
    const overflowSpy = vi.spyOn(ctrl, 'getMaxOverflow');
    chart.update('none');
    expect(overflowSpy.mock.calls.length).toBe(0);
    overflowSpy.mockRestore();

    // Empty data [] and destroy lifecycle stay clean
    chart.data.datasets[0].data = [];
    chart.update('none');
    releaseChart(chart);
  });
});
