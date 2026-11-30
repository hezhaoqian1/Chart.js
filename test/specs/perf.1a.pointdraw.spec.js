describe('Perf 1A-tight3: batched PointElement drawPoints fast path and parity guards', function() {
  function makePoints(count, yVal) {
    const data = [];
    for (let i = 0; i < count; ++i) {
      const x = 5 + (i * 90) / Math.max(count - 1, 1);
      data.push({x, y: yVal !== undefined ? yVal : 20 + ((i * 19) % 60)});
    }
    return data;
  }

  function acquireScatter(dataset, extraOpts) {
    return window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [Object.assign({
          label: 'BatchedPoints',
          pointRadius: 4,
          pointBorderWidth: 1,
          pointBackgroundColor: 'rgb(0, 0, 220)',
          pointBorderColor: 'rgb(0, 0, 120)'
        }, dataset)]
      },
      options: Object.assign({
        animation: false,
        responsive: false,
        layout: {padding: 0, autoPadding: false},
        plugins: {
          legend: {display: false},
          title: {display: false},
          tooltip: {enabled: false}
        },
        scales: {
          x: {type: 'linear', min: 0, max: 100, display: false},
          y: {type: 'linear', min: 0, max: 100, display: false}
        }
      }, extraOpts || {})
    }, {canvas: {width: 400, height: 200}});
  }

  function pixelAt(chart, x, y) {
    return chart.ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
  }

  function withStyleSetterCounts(ctx, fn) {
    const props = ['strokeStyle', 'lineWidth', 'fillStyle'];
    const proto = Object.getPrototypeOf(ctx);
    const counts = {strokeStyle: 0, lineWidth: 0, fillStyle: 0};
    const installed = [];
    for (let i = 0; i < props.length; ++i) {
      const prop = props[i];
      const desc = Object.getOwnPropertyDescriptor(proto, prop);
      if (desc && desc.get && desc.set) {
        Object.defineProperty(ctx, prop, {
          configurable: true,
          get: function() {
            return desc.get.call(this);
          },
          set: function(value) {
            counts[prop]++;
            desc.set.call(this, value);
          }
        });
        installed.push(prop);
      }
    }
    try {
      fn(counts);
    } finally {
      for (let i = 0; i < installed.length; ++i) {
        delete ctx[installed[i]];
      }
    }
    return counts;
  }

  it('should set strokeStyle, lineWidth, and fillStyle once for 50 shared points', function() {
    const chart = acquireScatter({
      data: makePoints(50, 50),
      pointRadius: 4,
      pointBorderWidth: 1,
      pointBackgroundColor: 'rgb(0, 0, 220)',
      pointBorderColor: 'rgb(20, 40, 120)'
    });
    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;
    const arcSpy = vi.spyOn(chart.ctx, 'arc');
    try {
      chart.clear();
      const counts = withStyleSetterCounts(chart.ctx, function() {
        ctrl.draw();
      });
      expect(counts.strokeStyle).toBe(1);
      expect(counts.lineWidth).toBe(1);
      expect(counts.fillStyle).toBe(1);
      expect(arcSpy.mock.calls.length).toBe(50);

      const mid = meta.data[25];
      const px = pixelAt(chart, mid.x, mid.y);
      expect(px[2]).toBeGreaterThan(180);
      expect(px[0]).toBeLessThan(50);
      expect(px[3]).toBeGreaterThan(200);
    } finally {
      arcSpy.mockRestore();
    }
  });

  it('should perform zero ctx style sets when all points are hidden, skipped, or outside chartArea', function() {
    const chart = acquireScatter({
      data: makePoints(20, 50),
      pointRadius: 4
    });
    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;

    for (let i = 0; i < meta.data.length; ++i) {
      meta.data[i].hidden = true;
    }
    const hiddenCounts = withStyleSetterCounts(chart.ctx, function() {
      ctrl.draw();
    });
    expect(hiddenCounts).toEqual({strokeStyle: 0, lineWidth: 0, fillStyle: 0});

    for (let i = 0; i < meta.data.length; ++i) {
      meta.data[i].hidden = false;
      meta.data[i].skip = true;
    }
    const skipCounts = withStyleSetterCounts(chart.ctx, function() {
      ctrl.draw();
    });
    expect(skipCounts).toEqual({strokeStyle: 0, lineWidth: 0, fillStyle: 0});

    for (let i = 0; i < meta.data.length; ++i) {
      meta.data[i].skip = false;
      meta.data[i].x = -500;
    }
    const offAreaCounts = withStyleSetterCounts(chart.ctx, function() {
      ctrl.draw();
    });
    expect(offAreaCounts).toEqual({strokeStyle: 0, lineWidth: 0, fillStyle: 0});
  });

  it('should invalidate and re-apply shared styles around interleaved custom el.options', function() {
    const chart = acquireScatter({
      data: [
        {x: 15, y: 50},
        {x: 35, y: 50},
        {x: 55, y: 50},
        {x: 75, y: 50},
        {x: 90, y: 50}
      ],
      pointRadius: 8,
      pointBorderWidth: 0,
      pointBackgroundColor: 'rgb(0, 0, 220)'
    });
    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;
    const pts = meta.data;
    pts[2].options = Object.assign({}, ctrl._sharedOptions, {
      backgroundColor: 'rgb(220, 0, 0)',
      radius: 8
    });

    chart.clear();
    const counts = withStyleSetterCounts(chart.ctx, function() {
      ctrl.draw();
    });
    // 1x for pts[0..1], 1x for custom pts[2], 1x re-applied for pts[3..4]
    expect(counts).toEqual({strokeStyle: 3, lineWidth: 3, fillStyle: 3});

    const px0 = pixelAt(chart, pts[0].x, pts[0].y);
    const px2 = pixelAt(chart, pts[2].x, pts[2].y);
    const px3 = pixelAt(chart, pts[3].x, pts[3].y);
    expect(px0[2]).toBeGreaterThan(180);
    expect(px0[0]).toBeLessThan(50);
    expect(px2[0]).toBeGreaterThan(180);
    expect(px2[2]).toBeLessThan(50);
    expect(px3[2]).toBeGreaterThan(180);
    expect(px3[0]).toBeLessThan(50);
  });

  it('should respect drawActiveElementsOnTop true vs false and hidden+active under shared options', function() {
    function renderSharedOverlap(onTop) {
      const chart = acquireScatter({
        data: [{x: 20, y: 50}, {x: 50, y: 50}, {x: 50, y: 50}, {x: 80, y: 50}],
        pointRadius: 12,
        pointHoverRadius: 12,
        pointBorderWidth: 0,
        pointBackgroundColor: 'rgb(0, 0, 220)',
        pointHoverBackgroundColor: 'rgb(220, 0, 0)',
        drawActiveElementsOnTop: onTop
      });
      const meta = chart.getDatasetMeta(0);
      expect(meta.controller._sharedOptions).toBeDefined();
      chart.setActiveElements([{datasetIndex: 0, index: 1}]);
      chart.clear();
      const counts = withStyleSetterCounts(chart.ctx, function() {
        meta.controller.draw();
      });
      const pt = meta.data[1];
      return {px: pixelAt(chart, pt.x, pt.y), counts, chart, meta};
    }

    const topRes = renderSharedOverlap(true);
    // Shared pts[0, 2, 3] batched (1x) + active pt[1] drawn on top (1x) -> red on top
    expect(topRes.counts).toEqual({strokeStyle: 2, lineWidth: 2, fillStyle: 2});
    expect(topRes.px[0]).toBeGreaterThan(180);
    expect(topRes.px[2]).toBeLessThan(50);

    // Hidden active element must not be drawn even when onTop is true
    topRes.meta.data[1].hidden = true;
    topRes.chart.clear();
    topRes.meta.controller.draw();
    const hiddenActivePx = pixelAt(topRes.chart, topRes.meta.data[1].x, topRes.meta.data[1].y);
    expect(hiddenActivePx[2]).toBeGreaterThan(180);
    expect(hiddenActivePx[0]).toBeLessThan(50);

    const inPlaceRes = renderSharedOverlap(false);
    // Shared pt[0] (1x) + active pt[1] in-place (1x) + shared pts[2..3] re-applied (1x) -> blue on top
    expect(inPlaceRes.counts).toEqual({strokeStyle: 3, lineWidth: 3, fillStyle: 3});
    expect(inPlaceRes.px[2]).toBeGreaterThan(180);
    expect(inPlaceRes.px[0]).toBeLessThan(50);
  });

  it('should skip shared pointRadius < 0.1 when meta._st === false while still drawing custom points', function() {
    const chart = acquireScatter({
      data: [{x: 20, y: 50}, {x: 50, y: 50}, {x: 80, y: 50}],
      pointRadius: 0,
      pointBorderWidth: 0,
      pointBackgroundColor: 'rgb(0, 0, 220)'
    });
    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;
    const pts = meta.data;
    meta._st = false;
    pts[1].options = Object.assign({}, ctrl._sharedOptions, {
      radius: 10,
      backgroundColor: 'rgb(220, 0, 0)'
    });

    chart.clear();
    const counts = withStyleSetterCounts(chart.ctx, function() {
      ctrl.draw();
    });
    expect(counts).toEqual({strokeStyle: 1, lineWidth: 1, fillStyle: 1});
    expect(pixelAt(chart, pts[0].x, pts[0].y)[3]).toBe(0);
    expect(pixelAt(chart, pts[1].x, pts[1].y)[0]).toBeGreaterThan(180);
    expect(pixelAt(chart, pts[2].x, pts[2].y)[3]).toBe(0);

    // Canvas pointStyle with radius 0.05 (< 0.1) and meta._st === false must not draw shared points
    const sprite = document.createElement('canvas');
    sprite.width = 12;
    sprite.height = 12;
    const imgChart = acquireScatter({
      data: [{x: 30, y: 50}, {x: 70, y: 50}],
      pointStyle: sprite,
      pointRadius: 0.05
    });
    const imgMeta = imgChart.getDatasetMeta(0);
    imgMeta._st = false;
    const drawImageSpy = vi.spyOn(imgChart.ctx, 'drawImage');
    try {
      imgChart.clear();
      const imgCounts = withStyleSetterCounts(imgChart.ctx, function() {
        imgMeta.controller.draw();
      });
      expect(drawImageSpy.mock.calls.length).toBe(0);
      expect(imgCounts).toEqual({strokeStyle: 0, lineWidth: 0, fillStyle: 0});
    } finally {
      drawImageSpy.mockRestore();
    }
  });

  it('should draw HTMLCanvasElement pointStyle when pointRadius is NaN with batched style setup', function() {
    const sprite = document.createElement('canvas');
    sprite.width = 10;
    sprite.height = 10;
    const sctx = sprite.getContext('2d');
    sctx.fillStyle = 'rgb(0, 200, 0)';
    sctx.fillRect(0, 0, 10, 10);

    const chart = acquireScatter({
      data: makePoints(10, 50),
      pointStyle: sprite,
      pointRadius: NaN
    });
    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;
    expect(Number.isNaN(ctrl._sharedOptions.radius)).toBe(true);

    const drawImageSpy = vi.spyOn(chart.ctx, 'drawImage');
    try {
      chart.clear();
      const counts = withStyleSetterCounts(chart.ctx, function() {
        ctrl.draw();
      });
      expect(drawImageSpy.mock.calls.length).toBe(10);
      expect(counts).toEqual({strokeStyle: 1, lineWidth: 1, fillStyle: 1});
      const px = pixelAt(chart, meta.data[5].x, meta.data[5].y);
      expect(px[1]).toBeGreaterThan(150);
      expect(px[3]).toBeGreaterThan(200);
    } finally {
      drawImageSpy.mockRestore();
    }
  });

  it('should honor per-instance el.draw and el.size overrides and re-apply shared styles afterwards', function() {
    const chart = acquireScatter({
      data: [{x: 20, y: 50}, {x: 50, y: 50}, {x: 80, y: 50}, {x: 95, y: 50}],
      pointRadius: 8,
      pointBorderWidth: 0,
      pointBackgroundColor: 'rgb(0, 0, 220)'
    });
    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;
    const pts = meta.data;
    let customDrawCalls = 0;

    pts[1].draw = function(ctx) {
      customDrawCalls++;
      ctx.fillStyle = 'rgb(0, 200, 0)';
      ctx.beginPath();
      ctx.arc(this.x, this.y, 8, 0, Math.PI * 2);
      ctx.fill();
    };

    // Place pts[3] outside chartArea.right by 15px (default halfSize = 8 rejects it)
    pts[3].x = chart.chartArea.right + 15;
    let customSizeCalls = 0;
    pts[3].size = function() {
      customSizeCalls++;
      return 60;
    };

    const arcSpy = vi.spyOn(chart.ctx, 'arc');
    try {
      chart.clear();
      const counts = withStyleSetterCounts(chart.ctx, function() {
        ctrl.draw();
      });
      expect(customDrawCalls).toBe(1);
      expect(customSizeCalls).toBe(1);
      // pts[0], pts[1] (custom), pts[2] (shared), pts[3] (wide size override) all drew
      expect(arcSpy.mock.calls.length).toBe(4);
      // pts[0] (1) + pts[1] custom fillStyle only + pts[2] re-apply (1) + pts[3] el.draw (1)
      expect(counts.strokeStyle).toBe(3);
      expect(counts.lineWidth).toBe(3);
      expect(counts.fillStyle).toBe(4);

      const px2 = pixelAt(chart, pts[2].x, pts[2].y);
      expect(px2[2]).toBeGreaterThan(180);
      expect(px2[1]).toBeLessThan(50);
    } finally {
      arcSpy.mockRestore();
    }
  });

  it('should fall back when PointElement.prototype.draw or size is spied on and keep skip short-circuiting', function() {
    const chart = acquireScatter({
      data: makePoints(10, 50),
      pointRadius: 4
    });
    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;
    meta.data[2].skip = true;
    meta.data[7].skip = true;

    const drawSpy = vi.spyOn(Chart.elements.PointElement.prototype, 'draw');
    try {
      ctrl.draw();
      expect(drawSpy.mock.calls.length).toBe(10);
    } finally {
      drawSpy.mockRestore();
    }

    const sizeSpy = vi.spyOn(Chart.elements.PointElement.prototype, 'size');
    try {
      ctrl.draw();
      // 8 non-skipped points call size(); 2 skipped points short-circuit; origSize does not trigger spy
      expect(sizeSpy.mock.calls.length).toBe(8);
    } finally {
      sizeSpy.mockRestore();
    }
  });

  it('should prune stale/removed meta._st entries and update shifted indices during batched draw', function() {
    const chart = acquireScatter({
      data: makePoints(6, 50),
      pointRadius: 4,
      pointHoverRadius: 8
    });
    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;

    chart.setActiveElements([
      {datasetIndex: 0, index: 1},
      {datasetIndex: 0, index: 4}
    ]);
    const pt1 = meta.data[1];
    const pt4 = meta.data[4];
    expect(meta._st.get(pt1)).toBe(1);
    expect(meta._st.get(pt4)).toBe(4);

    // Simulate finished unhover on pt4, an orphaned element, and a shifted index for pt1
    pt4.active = false;
    pt4.options = ctrl._sharedOptions;
    const orphan = new Chart.elements.PointElement({x: 10, y: 10, options: ctrl._sharedOptions});
    orphan.active = true;
    meta._st.set(orphan, 99);
    meta.data.shift();
    ctrl._drawCount = meta.data.length;

    ctrl.draw();

    expect(meta._st.has(pt4)).toBe(false);
    expect(meta._st.has(orphan)).toBe(false);
    expect(meta.data[0]).toBe(pt1);
    expect(meta._st.get(pt1)).toBe(0);
  });

  it('should respect _drawStart/_drawCount partial windows, undefined chartArea, and meta.dataset.draw z-order', function() {
    const chart = acquireScatter({
      data: makePoints(20, 50),
      pointRadius: 4,
      pointBorderWidth: 0
    });
    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;
    ctrl._drawStart = 5;
    ctrl._drawCount = 6;

    const arcSpy = vi.spyOn(chart.ctx, 'arc');
    try {
      chart.clear();
      const counts = withStyleSetterCounts(chart.ctx, function() {
        ctrl.draw();
      });
      expect(arcSpy.mock.calls.length).toBe(6);
      expect(counts).toEqual({strokeStyle: 1, lineWidth: 1, fillStyle: 1});
      expect(pixelAt(chart, meta.data[4].x, meta.data[4].y)[3]).toBe(0);
      expect(pixelAt(chart, meta.data[5].x, meta.data[5].y)[2]).toBeGreaterThan(180);
      expect(pixelAt(chart, meta.data[10].x, meta.data[10].y)[2]).toBeGreaterThan(180);
      expect(pixelAt(chart, meta.data[11].x, meta.data[11].y)[3]).toBe(0);
    } finally {
      arcSpy.mockRestore();
    }

    // undefined chartArea still draws all windowed points without throwing
    const savedArea = chart.chartArea;
    const areaArcSpy = vi.spyOn(chart.ctx, 'arc');
    try {
      chart.chartArea = undefined;
      expect(function() {
        ctrl.draw();
      }).not.toThrow();
      expect(areaArcSpy.mock.calls.length).toBe(6);
    } finally {
      chart.chartArea = savedArea;
      areaArcSpy.mockRestore();
    }

    // meta.dataset.draw() runs before batched points so points render on top of the line
    const lineChart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          data: [{x: 20, y: 50}, {x: 50, y: 50}, {x: 80, y: 50}],
          borderColor: 'rgb(0, 0, 220)',
          borderWidth: 8,
          pointRadius: 6,
          pointBackgroundColor: 'rgb(220, 0, 0)',
          pointBorderWidth: 0
        }]
      },
      options: {
        animation: false,
        responsive: false,
        layout: {padding: 0, autoPadding: false},
        plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
        scales: {
          x: {type: 'linear', min: 0, max: 100, display: false},
          y: {type: 'linear', min: 0, max: 100, display: false}
        }
      }
    }, {canvas: {width: 200, height: 100}});
    const lineMeta = lineChart.getDatasetMeta(0);
    lineChart.clear();
    lineMeta.controller.draw();
    const centerPx = pixelAt(lineChart, lineMeta.data[1].x, lineMeta.data[1].y);
    expect(centerPx[0]).toBeGreaterThan(180);
    expect(centerPx[2]).toBeLessThan(50);

    const order = [];
    const lineSpy = vi.spyOn(Chart.elements.LineElement.prototype, 'draw').mockImplementation(function() {
      order.push('line');
    });
    const ptArcSpy = vi.spyOn(lineChart.ctx, 'arc').mockImplementation(function() {
      order.push('point');
    });
    try {
      lineMeta.controller.draw();
      expect(order).toEqual(['line', 'point', 'point', 'point']);
    } finally {
      lineSpy.mockRestore();
      ptArcSpy.mockRestore();
    }
  });
});
