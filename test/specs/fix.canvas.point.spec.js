describe('Fix #91: null-proto text cache, multiline backdrop, clipArea clamp, and pointStyle:false skip', function() {
  it('caches 0-width strings without duplicate gc entries and handles Object.prototype labels in _longestText and Scale', function() {
    const labels = ['', '\u200b', 'toString', 'constructor', '__proto__'];
    const gc = [];
    const data = Object.create(null);
    let calls = 0;
    const mockCtx = {
      font: '12px sans-serif',
      save() {},
      restore() {},
      measureText(str) {
        calls++;
        return {width: str === '' || str === '\u200b' ? 0 : str.length * 10};
      }
    };
    const {_measureText, _longestText} = Chart.helpers;
    expect(_measureText(mockCtx, data, gc, 0, '')).toBe(0);
    expect(_measureText(mockCtx, data, gc, 0, '')).toBe(0);
    expect(_measureText(mockCtx, data, gc, 0, '\u200b')).toBe(0);
    expect(_measureText(mockCtx, data, gc, 0, '\u200b')).toBe(0);
    // RED before patch: calls === 4, gc.length === 4 (0 is falsy)
    expect(calls).toBe(2);
    expect(gc.length).toBe(2);

    const cache = {};
    calls = 0;
    const longest = _longestText(mockCtx, '12px sans-serif', labels, cache);
    // RED before patch: 'toString'/'constructor'/'__proto__' collide with Object.prototype and return 0
    expect(longest).toBe(110);
    expect(Object.getPrototypeOf(cache.data)).toBeNull();
    expect(calls).toBe(5);
    expect(_longestText(mockCtx, '12px sans-serif', labels, cache)).toBe(110);
    expect(calls).toBe(5);

    // Scale._computeLabelSizes handles prototype key labels with null-proto cache (static & scriptable font)
    for (const fontOpt of [{size: 12}, () => ({size: 12})]) {
      const chart = acquireChart({
        type: 'line',
        data: {labels: labels.slice(), datasets: [{data: [1, 2, 3, 4, 5]}]},
        options: {
          animation: false,
          responsive: false,
          scales: {x: {type: 'category', ticks: {autoSkip: false, font: fontOpt}}}
        }
      }, {canvas: {width: 400, height: 180}});
      try {
        const sizes = chart.scales.x._getLabelSizes();
        expect(sizes.widths[2]).toBeGreaterThan(0);
        expect(sizes.widths[3]).toBeGreaterThan(0);
        expect(sizes.widths[4]).toBeGreaterThan(0);
        const fontCaches = Object.values(chart.scales.x._longestTextCache);
        expect(fontCaches.length).toBeGreaterThan(0);
        expect(Object.getPrototypeOf(fontCaches[0].data)).toBeNull();
      } finally {
        releaseChart(chart);
      }
    }
  });

  it('draws multiline renderText backdrop once before all lines and preserves stroke/underline lineWidth', function() {
    const ops = [];
    const lineWidths = [];
    const ctx = {
      font: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      textAlign: 'left',
      textBaseline: 'alphabetic',
      save() {},
      restore() {},
      translate() {},
      rotate(r) {
        ops.push(['rotate', r]);
      },
      fillRect() {
        ops.push(['fillRect']);
      },
      fillText(t) {
        ops.push(['fillText', t]);
      },
      strokeText() {
        lineWidths.push(this.lineWidth);
      },
      measureText(t) {
        return {width: t.length * 8};
      },
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {
        lineWidths.push(this.lineWidth);
      }
    };
    const font = {string: '12px sans-serif', size: 12, lineHeight: 14};
    Chart.helpers.renderText(ctx, ['l1', 'l2', 'l3'], 0, 0, font, {
      backdrop: {left: 0, top: 0, width: 40, height: 42, color: '#fff'},
      strokeColor: '#000',
      strokeWidth: 4,
      underline: true,
      rotation: -0
    });
    const rectCount = ops.filter(o => o[0] === 'fillRect').length;
    // RED before patch: rectCount === 3 (overpaints earlier lines)
    expect(rectCount).toBe(1);
    const firstRect = ops.findIndex(o => o[0] === 'fillRect');
    const firstText = ops.findIndex(o => o[0] === 'fillText');
    expect(firstRect).toBeLessThan(firstText);
    expect(lineWidths[0]).toBe(4);
    expect(lineWidths[2]).toBe(4);
    const rot = ops.find(o => o[0] === 'rotate');
    expect(Object.is(rot[1], -0)).toBe(true);

    // Empty line array emits 0 fillRect
    ops.length = 0;
    Chart.helpers.renderText(ctx, [], 0, 0, font, {
      backdrop: {left: 0, top: 0, width: 40, height: 42, color: '#fff'}
    });
    expect(ops.filter(o => o[0] === 'fillRect').length).toBe(0);
  });

  it('clamps inverted clipArea rects to non-negative dimensions while preserving NaN', function() {
    const rects = [];
    const ctx = {
      save() {},
      beginPath() {},
      rect(x, y, w, h) {
        rects.push([x, y, w, h]);
      },
      clip() {}
    };
    Chart.helpers.clipArea(ctx, {left: 100, right: 60, top: 80, bottom: 20});
    // RED before patch: [100, 80, -40, -60]
    expect(rects[0]).toEqual([100, 80, 0, 0]);

    Chart.helpers.clipArea(ctx, {left: 10, right: NaN, top: 20, bottom: 50});
    expect(Number.isNaN(rects[1][2])).toBe(true);
    expect(rects[1][3]).toBe(30);
  });

  it('skips pointStyle:false in O(1) during PointElement and DatasetController draw while keeping active overrides and drawPoint intact', function() {
    const data = Array.from({length: 50}, (_, i) => ({x: i, y: i % 10}));
    const chart = acquireChart({
      type: 'scatter',
      data: {datasets: [{data, pointStyle: false, pointRadius: 4, pointHoverRadius: 6}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        elements: {point: {hoverPointStyle: 'circle'}}
      }
    }, {canvas: {width: 300, height: 150}});
    try {
      const beginSpy = vi.spyOn(chart.ctx, 'beginPath');
      const arcSpy = vi.spyOn(chart.ctx, 'arc');
      chart.getDatasetMeta(0).controller.draw();
      // RED before patch: 50 beginPath calls for invisible pointStyle:false points
      expect(beginSpy.mock.calls.length).toBe(0);
      expect(arcSpy.mock.calls.length).toBe(0);

      // Single active override tracked in meta._st still draws in O(K)
      chart.setActiveElements([{datasetIndex: 0, index: 5}]);
      beginSpy.mockClear();
      arcSpy.mockClear();
      chart.getDatasetMeta(0).controller.draw();
      expect(arcSpy.mock.calls.length).toBe(1);

      // Direct helpers.drawPoint preserves upstream call sequence for perf.1b.drawpoint.spec.js
      const seq = [];
      const mock = {
        beginPath: () => seq.push('beginPath'),
        closePath: () => seq.push('closePath'),
        fill: () => seq.push('fill'),
        stroke: () => seq.push('stroke')
      };
      Chart.helpers.drawPoint(mock, {pointStyle: false, radius: 4, borderWidth: 1}, 10, 10);
      expect(seq).toEqual(['beginPath', 'closePath', 'fill', 'stroke']);
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });
});
