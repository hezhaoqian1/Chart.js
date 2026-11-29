describe('Audit Bug 4 (P1): Zoomed ScatterController showLine Bezier stability and out-of-window skip persistence', function() {
  function captureControlPoints(points, start, end) {
    const snapshots = [];
    for (let i = start; i <= end; ++i) {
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

  function expectFiniteControlPoints(snapshots) {
    for (const cp of snapshots) {
      expect(Number.isFinite(cp.cp1x)).toBe(true);
      expect(Number.isFinite(cp.cp1y)).toBe(true);
      expect(Number.isFinite(cp.cp2x)).toBe(true);
      expect(Number.isFinite(cp.cp2y)).toBe(true);
    }
  }

  function captureChartAreaBytes(chart) {
    const dpr = chart.currentDevicePixelRatio || 1;
    const area = chart.chartArea;
    const left = Math.ceil(area.left * dpr);
    const top = Math.ceil(area.top * dpr);
    const right = Math.floor(area.right * dpr);
    const bottom = Math.floor(area.bottom * dpr);
    const width = right - left;
    const height = bottom - top;
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
    return new Uint8ClampedArray(chart.ctx.getImageData(left, top, width, height).data);
  }

  function countDifferingBytes(a, b) {
    expect(a.length).toBe(b.length);
    let diff = 0;
    for (let i = 0; i < a.length; ++i) {
      if (a[i] !== b[i]) {
        diff++;
      }
    }
    return diff;
  }

  function acquireZoomedScatter(data, datasetOpts, scales) {
    return window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [Object.assign({
          label: 'ZoomedScatter',
          data,
          showLine: true,
          borderColor: 'rgb(255, 0, 0)',
          borderWidth: 3
        }, datasetOpts)]
      },
      options: {
        animation: false,
        responsive: false,
        plugins: {
          legend: {display: false},
          title: {display: false},
          tooltip: {enabled: false}
        },
        scales
      }
    }, {canvas: {width: 300, height: 200}});
  }

  const curveModes = [
    {label: 'tension: 0.4', datasetOpts: {tension: 0.4}},
    {label: 'cubicInterpolationMode: "monotone"', datasetOpts: {cubicInterpolationMode: 'monotone'}}
  ];

  for (const mode of curveModes) {
    it(`B4-1: should keep Bezier control points and rendered chartArea pixels identical across no-op update (${mode.label})`, function() {
      const data = [
        {x: -5, y: 0},
        {x: 0, y: 10},
        {x: 2, y: 80},
        {x: 4, y: 10},
        {x: 10, y: 100}
      ];
      const chart = acquireZoomedScatter(data, mode.datasetOpts, {
        x: {type: 'linear', min: 1, max: 3},
        y: {type: 'linear', min: 0, max: 100}
      });
      const meta = chart.getDatasetMeta(0);

      expect(meta.data[0].skip).toBe(false);
      expect(meta.data[4].skip).toBe(false);

      const beforeControlPoints = captureControlPoints(meta.data, 1, 3);
      expectFiniteControlPoints(beforeControlPoints);
      const beforePixels = captureChartAreaBytes(chart);

      chart.update();

      expect(meta.data[0].skip).toBe(false);
      expect(meta.data[4].skip).toBe(false);

      const afterControlPoints = captureControlPoints(meta.data, 1, 3);
      for (let i = 0; i < beforeControlPoints.length; ++i) {
        expect(afterControlPoints[i].cp1x).toBeCloseTo(beforeControlPoints[i].cp1x, 6);
        expect(afterControlPoints[i].cp1y).toBeCloseTo(beforeControlPoints[i].cp1y, 6);
        expect(afterControlPoints[i].cp2x).toBeCloseTo(beforeControlPoints[i].cp2x, 6);
        expect(afterControlPoints[i].cp2y).toBeCloseTo(beforeControlPoints[i].cp2y, 6);
      }

      const afterPixels = captureChartAreaBytes(chart);
      expect(countDifferingBytes(beforePixels, afterPixels)).toBe(0);
    });
  }

  it('B4-2: should keep out-of-window points unskipped and hit-testable with includeInvisible after toggling showLine true -> false', function() {
    const data = [
      {x: -1, y: 10},
      {x: 0, y: 10},
      {x: 1, y: 10},
      {x: 2, y: 10},
      {x: 3, y: 10},
      {x: 4, y: 10},
      {x: 5, y: 10}
    ];
    const chart = acquireZoomedScatter(data, {pointRadius: 5}, {
      x: {type: 'linear', min: 1, max: 4},
      y: {type: 'linear', min: 0, max: 20}
    });
    const meta = chart.getDatasetMeta(0);

    // No-op update while showLine is true must not mark out-of-window endpoints skip=true.
    chart.update();

    // Toggling showLine off while zoomed must not leave out-of-window points permanently stuck with skip=true.
    chart.data.datasets[0].showLine = false;
    chart.update();

    expect(meta.data[0].skip).toBe(false);
    expect(meta.data[6].skip).toBe(false);

    const firstHits = chart.getElementsAtEventForMode(
      {x: meta.data[0].x, y: meta.data[0].y, native: null},
      'point',
      {intersect: true, includeInvisible: true},
      false
    );
    expect(firstHits.length).toBe(1);
    expect(firstHits[0].datasetIndex).toBe(0);
    expect(firstHits[0].index).toBe(0);

    const lastHits = chart.getElementsAtEventForMode(
      {x: meta.data[6].x, y: meta.data[6].y, native: null},
      'point',
      {intersect: true, includeInvisible: true},
      false
    );
    expect(lastHits.length).toBe(1);
    expect(lastHits[0].datasetIndex).toBe(0);
    expect(lastHits[0].index).toBe(6);
  });

  it('B4-3: should keep out-of-window points unskipped on chart.update("reset") when showLine is true', function() {
    const data = [
      {x: -5, y: 0},
      {x: 0, y: 10},
      {x: 2, y: 80},
      {x: 4, y: 10},
      {x: 10, y: 100}
    ];
    const chart = acquireZoomedScatter(data, {tension: 0.4}, {
      x: {type: 'linear', min: 1, max: 3},
      y: {type: 'linear', min: 0, max: 100}
    });
    const meta = chart.getDatasetMeta(0);

    chart.update('reset');

    expect(meta.data[0].skip).toBe(false);
    expect(meta.data[4].skip).toBe(false);
  });
});
