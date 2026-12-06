describe('Perf #82: monomorphic updatePointsLinearXY and getMinMaxX/Y 0-ULP parity', function() {
  function assertPointParity(fastPts, slowPts) {
    expect(fastPts.length).toBe(slowPts.length);
    for (let i = 0; i < fastPts.length; ++i) {
      expect(Object.is(fastPts[i].x, slowPts[i].x)).toBe(true);
      expect(Object.is(fastPts[i].y, slowPts[i].y)).toBe(true);
      expect(fastPts[i].skip).toBe(slowPts[i].skip);
      expect(fastPts[i].stop).toBe(slowPts[i].stop);
    }
  }

  function snapshotPoints(chart) {
    return chart.getDatasetMeta(0).data.map(p => ({x: p.x, y: p.y, skip: p.skip, stop: p.stop}));
  }

  it('matches general updatePoints 0-ULP across normal/reversed linear axes, nulls, NaNs, -0, and extreme values', function() {
    const raw = [
      {x: -10, y: 0},
      {x: 0, y: -0},
      {x: 12.3456789, y: 98.7654321},
      {x: null, y: 25},
      {x: 30, y: null},
      {x: 40, y: undefined},
      {x: NaN, y: 50},
      {x: 50, y: NaN},
      {x: 60, y: 1e-12},
      {x: 1e8, y: -1e8},
      {x: Infinity, y: 10},
      {x: 70, y: -Infinity}
    ];

    for (const revX of [false, true]) {
      for (const revY of [false, true]) {
        const chart = acquireChart({
          type: 'scatter',
          data: {datasets: [{data: raw.map(p => Object.assign({}, p)), pointRadius: 2}]},
          options: {
            animation: false,
            responsive: false,
            parsing: false,
            scales: {
              x: {type: 'linear', min: 0, max: 100, reverse: revX},
              y: {type: 'linear', min: 0, max: 100, reverse: revY}
            }
          }
        }, {canvas: {width: 400, height: 240}});
        chart.update('none');
        const fast = snapshotPoints(chart);
        const fastPx = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, 400, 240).data);

        // Force general fallback by wrapping getPixelForValue on x scale
        const origGetPx = chart.scales.x.getPixelForValue;
        chart.scales.x.getPixelForValue = function(v, idx) {
          return origGetPx.call(this, v, idx);
        };
        chart.update('none');
        const slow = snapshotPoints(chart);
        const slowPx = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, 400, 240).data);

        assertPointParity(fast, slow);
        let diff = 0;
        for (let i = 0; i < fastPx.length; ++i) {
          if (fastPx[i] !== slowPx[i]) {
            diff++;
          }
        }
        expect(diff).toBe(0);
        releaseChart(chart);
      }
    }
  });

  it('caches NaN getBasePixel once and falls back properly for numeric spanGaps, segment, indexAxis:y, and non-shared options', function() {
    const nullChart = acquireChart({
      type: 'scatter',
      data: {datasets: [{data: [{x: 0, y: null}, {x: 1, y: undefined}, {x: 2, y: null}, {x: 3, y: 10}]}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {x: {type: 'linear', min: 0, max: 5}, y: {type: 'linear', min: 0, max: 20}}
      }
    }, {canvas: {width: 200, height: 120}});
    const baseSpy = vi.spyOn(nullChart.scales.y, 'getBasePixel').mockReturnValue(NaN);
    nullChart.update('none');
    expect(baseSpy).toHaveBeenCalledTimes(1);
    const nullPts = nullChart.getDatasetMeta(0).data;
    expect(Number.isNaN(nullPts[0].y)).toBe(true);
    expect(nullPts[0].skip).toBe(true);
    expect(nullPts[1].skip).toBe(true);
    expect(nullPts[2].skip).toBe(true);
    expect(nullPts[3].skip).toBe(false);
    releaseChart(nullChart);

    const gapChart = acquireChart({
      type: 'line',
      data: {datasets: [{spanGaps: 5, data: [{x: 0, y: 10}, {x: 2, y: 20}, {x: 20, y: 30}]}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {x: {type: 'linear'}, y: {type: 'linear'}}
      }
    }, {canvas: {width: 200, height: 120}});
    gapChart.update('none');
    expect(gapChart.getDatasetMeta(0).data[2].stop).toBe(true);
    releaseChart(gapChart);

    const segChart = acquireChart({
      type: 'line',
      data: {
        datasets: [{
          data: [{x: 0, y: 10}, {x: 10, y: 30}],
          segment: {borderColor: (ctx) => ctx.p1.parsed.y > 20 ? '#ff0000' : '#0000ff'}
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {x: {type: 'linear'}, y: {type: 'linear'}}
      }
    }, {canvas: {width: 200, height: 120}});
    segChart.update('none');
    expect(segChart.getDatasetMeta(0).data[1].parsed.y).toBe(30);
    releaseChart(segChart);

    const horizChart = acquireChart({
      type: 'scatter',
      data: {datasets: [{data: [{x: 10, y: 1}, {x: 20, y: 2}], pointRadius: [2, 5]}]},
      options: {
        animation: false,
        responsive: false,
        indexAxis: 'y',
        parsing: false,
        scales: {x: {type: 'linear'}, y: {type: 'linear'}}
      }
    }, {canvas: {width: 200, height: 120}});
    horizChart.update('none');
    expect(horizChart.getDatasetMeta(0).data[0].options.radius).toBe(2);
    expect(horizChart.getDatasetMeta(0).data[1].options.radius).toBe(5);
    releaseChart(horizChart);
  });

  it('computes exact getMinMaxX/Y limits for mixed primitive/non-finite values and bounded other-axis ranges', function() {
    const weird = [
      {x: NaN, y: Infinity},
      {x: -Infinity, y: -Infinity},
      {x: null, y: undefined},
      {x: '12.5', y: '-3.5'},
      {x: 25, y: -3.5},
      {x: '', y: true},
      {x: {}, y: false},
      // eslint-disable-next-line no-new-wrappers
      {x: new Number(7.5), y: new Number(12.25)},
      {x: -0, y: 42.25},
      {x: 100.5, y: NaN}
    ];
    const chart = acquireChart({
      type: 'scatter',
      data: {datasets: [{data: weird}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {x: {type: 'linear'}, y: {type: 'linear'}}
      }
    }, {canvas: {width: 200, height: 120}});
    const meta = chart.getDatasetMeta(0);
    // parsing: false marks meta._sorted = true; clear it so getMinMaxX (unsorted fast path) executes.
    meta._sorted = false;
    const ctrl = meta.controller;
    const xRange = ctrl.getMinMax(chart.scales.x, false);
    const yRange = ctrl.getMinMax(chart.scales.y, false);
    expect(Object.is(xRange.min, -0)).toBe(true);
    expect(xRange.max).toBe(100.5);
    expect(yRange).toEqual({min: -3.5, max: 42.25});

    // Bounded other-axis path matches getMinMaxX/Y identically when bounds cover all finite values
    chart.options.scales.x.min = -1e9;
    chart.options.scales.x.max = 1e9;
    chart.options.scales.y.min = -1e9;
    chart.options.scales.y.max = 1e9;
    chart.update('none');
    meta._sorted = false;
    const boundedX = ctrl.getMinMax(chart.scales.x, false);
    expect(Object.is(boundedX.min, -0)).toBe(true);
    expect(boundedX.max).toBe(100.5);
    expect(ctrl.getMinMax(chart.scales.y, false)).toEqual(yRange);

    // Narrow bounded other-axis path filters to x in [10, 50]
    chart.options.scales.x.min = 10;
    chart.options.scales.x.max = 50;
    delete chart.options.scales.y.min;
    delete chart.options.scales.y.max;
    chart.update('none');
    meta._sorted = false;
    expect(ctrl.getMinMax(chart.scales.y, false)).toEqual({min: -3.5, max: -3.5});
    releaseChart(chart);
  });
});
