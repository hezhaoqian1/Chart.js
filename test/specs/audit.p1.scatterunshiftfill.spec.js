describe('P1: Zoomed ScatterController showLine out-of-window skip and area fill regression guards', function() {
  function makeData(xs, yVal = 10) {
    return xs.map(x => ({x, y: yVal}));
  }

  function samplePixel(chart, xVal, yVal) {
    const dpr = chart.currentDevicePixelRatio || 1;
    const px = Math.round(chart.scales.x.getPixelForValue(xVal) * dpr);
    const py = Math.round(chart.scales.y.getPixelForValue(yVal) * dpr);
    return chart.ctx.getImageData(px, py, 1, 1).data;
  }

  function isPureRed(rgba) {
    return rgba[0] > 200 && rgba[1] < 50 && rgba[2] < 50 && rgba[3] > 200;
  }

  function expectPureRed(rgba) {
    expect(rgba[0]).toBeGreaterThan(200);
    expect(rgba[1]).toBeLessThan(50);
    expect(rgba[2]).toBeLessThan(50);
    expect(rgba[3]).toBeGreaterThan(200);
  }

  function expectWindowSkips(meta, start, count, skipOutOfWindow) {
    expect(meta.controller._drawStart).toBe(start);
    expect(meta.controller._drawCount).toBe(count);
    const end = start + count;
    for (let i = 0; i < meta.data.length; ++i) {
      const pt = meta.data[i];
      const expected = i < start || i >= end ? skipOutOfWindow : false;
      expect(pt.skip).toBe(expected);
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
      expect(pt.options).toBeDefined();
    }
  }

  function acquireZoomedScatter(data, extraDatasetOpts, extraChartOpts) {
    return window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [Object.assign({
          label: 'ZoomedScatterFill',
          data,
          showLine: true,
          fill: 'origin',
          backgroundColor: 'rgba(255, 0, 0, 1)',
          borderColor: 'rgb(0, 0, 255)',
          pointRadius: 0
        }, extraDatasetOpts)]
      },
      options: Object.assign({
        animation: false,
        responsive: false,
        plugins: {
          legend: {display: false},
          title: {display: false},
          tooltip: {enabled: false}
        },
        scales: {
          x: {type: 'linear', min: 1, max: 4},
          y: {type: 'linear', min: 0, max: 20}
        }
      }, extraChartOpts)
    }, {canvas: {width: 300, height: 200}});
  }

  for (const parsing of [true, false]) {
    it(`should preserve area fill and keep unshifted out-of-window point skip=false (parsing: ${parsing})`, function() {
      const data = makeData([0, 1, 2, 3, 4, 5], 10);
      const chart = acquireZoomedScatter(data, {}, {parsing});
      const meta = chart.getDatasetMeta(0);

      // Baseline: central interior pixel inside the filled area is pure red.
      expectPureRed(samplePixel(chart, 2.5, 5));

      // Unshift an out-of-window point while animation is disabled (resetNewElements === false).
      data.unshift({x: -1, y: 10});
      chart.update();

      // Pixel check first so RED failure directly exposes the vanished area fill before Commit #30.
      expectPureRed(samplePixel(chart, 2.5, 5));
      expectWindowSkips(meta, 1, 5, false);
    });

    it(`should preserve area fill and keep out-of-window endpoints skip=false after splice and push (parsing: ${parsing})`, function() {
      const data = makeData([0, 1, 2, 3, 4, 5], 10);
      const chart = acquireZoomedScatter(data, {}, {parsing});
      const meta = chart.getDatasetMeta(0);

      expectPureRed(samplePixel(chart, 2.5, 5));

      data.splice(0, 0, {x: -2, y: 10});
      chart.update();

      expectPureRed(samplePixel(chart, 2.5, 5));
      expectWindowSkips(meta, 1, 5, false);

      data.push({x: 10, y: 10});
      chart.update();

      expectPureRed(samplePixel(chart, 2.5, 5));
      expectWindowSkips(meta, 1, 5, false);
    });

    it(`should render area fill immediately after unshifting while showLine is false and toggling showLine to true (parsing: ${parsing})`, function() {
      const data = makeData([0, 1, 2, 3, 4, 5], 10);
      const chart = acquireZoomedScatter(data, {showLine: false, fill: false}, {parsing});
      const meta = chart.getDatasetMeta(0);

      expect(meta.dataset).toBeNull();
      expect(isPureRed(samplePixel(chart, 2.5, 5))).toBe(false);

      // Unshift while showLine is false: out-of-window endpoints initialize cleanly and no area fill is drawn.
      data.unshift({x: -1, y: 10});
      chart.update();

      expect(meta.dataset).toBeNull();
      expect(meta.controller._drawStart).toBe(1);
      expect(meta.controller._drawCount).toBe(5);
      expect(meta.data[0].skip).toBe(false);
      expect(meta.data[meta.data.length - 1].skip).toBe(false);
      expect(isPureRed(samplePixel(chart, 2.5, 5))).toBe(false);

      // Toggle showLine and fill on: out-of-window points remain initialized with skip=false and area fill renders immediately.
      chart.data.datasets[0].showLine = true;
      chart.data.datasets[0].fill = 'origin';
      chart.update();

      expect(meta.dataset instanceof Chart.elements.LineElement).toBe(true);
      expectPureRed(samplePixel(chart, 2.5, 5));
      expectWindowSkips(meta, 1, 5, false);
    });

    it(`should NOT run skipRange or clobber out-of-window skip=false when showLine is false (parsing: ${parsing})`, function() {
      // Include x=-1 so index 0 is strictly before _drawStart (1) and index 6 (x=5) is after _drawStart + _drawCount (6).
      const data = makeData([-1, 0, 1, 2, 3, 4, 5], 10);
      const chart = acquireZoomedScatter(data, {showLine: false, fill: false}, {parsing});
      const meta = chart.getDatasetMeta(0);

      // Initial render has _scaleRangesChanged === true, so all points have skip === false.
      for (let i = 0; i < data.length; ++i) {
        expect(meta.data[i].skip).toBe(false);
      }

      // Replace data keeping fixed scale ranges so _scaleRangesChanged === false.
      const replaced = makeData([-1, 0, 1, 2, 3, 4, 5], 14);
      chart.data.datasets[0].data = replaced;
      chart.update('none');

      expectWindowSkips(meta, 1, 5, false);
      expect(meta.data[3].y).toBeCloseTo(chart.scales.y.getPixelForValue(14), 6);

      // Default update() with animation: false (directUpdate === true) must also keep out-of-window skip === false.
      replaced[3].y = 16;
      chart.update();

      expectWindowSkips(meta, 1, 5, false);
      expect(meta.data[3].y).toBeCloseTo(chart.scales.y.getPixelForValue(16), 6);
    });
  }
});
