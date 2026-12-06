describe('Perf #80: Scale static tick font hoist and autoSkip measureText cache retention', function() {
  it('should retain measureText cache across autoSkip shrink and avoid redundant per-frame re-measurement', function() {
    const labels = [];
    const data = [];
    for (let i = 0; i < 200; i++) {
      labels.push('Label-' + String(i).padStart(4, '0'));
      data.push((i * 17) % 100);
    }

    const chart = acquireChart({
      type: 'line',
      data: {labels, datasets: [{data, pointRadius: 0}]},
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'category', ticks: {autoSkip: true, maxRotation: 0}},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    const xScale = chart.scales.x;
    expect(xScale.ticks.length).toBeLessThan(40);

    // On steady-state update('none') with identical labels, garbageCollect must NOT evict the 200 cached widths
    const origMeasure = xScale.ctx.measureText.bind(xScale.ctx);
    let labelMeasures = 0;
    const spy = vi.spyOn(xScale.ctx, 'measureText').mockImplementation(function(text) {
      if (typeof text === 'string' && text.startsWith('Label-')) {
        labelMeasures++;
      }
      return origMeasure(text);
    });
    try {
      chart.update('none');
      // RED before patch: garbageCollect(caches, ~15) evicted ~100 labels on frame 1 -> >= 90 re-measures on frame 2
      expect(labelMeasures).toBe(0);
    } finally {
      spy.mockRestore();
      releaseChart(chart);
    }
  });

  it('should avoid allocating tick contexts for auto-skipped ticks while preserving exact pre-autoSkip ctx.index', function() {
    const labels = [];
    const data = [];
    for (let i = 0; i < 120; i++) {
      labels.push('T' + i);
      data.push(i % 50);
    }

    const seenTickIndices = [];
    const seenGridIndices = [];
    const chart = acquireChart({
      type: 'line',
      data: {labels, datasets: [{data, pointRadius: 0}]},
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {
            type: 'category',
            ticks: {
              autoSkip: true,
              color(ctx) {
                if (ctx.tick) {
                  seenTickIndices.push({label: ctx.tick.label, index: ctx.index});
                }
                return ctx.index % 2 === 0 ? '#2563eb' : '#ef4444';
              }
            },
            grid: {
              color(ctx) {
                if (ctx.tick) {
                  seenGridIndices.push({label: ctx.tick.label, index: ctx.index});
                }
                return ctx.index % 4 === 0 ? '#000000' : '#cccccc';
              }
            }
          },
          y: {type: 'linear', min: 0, max: 50}
        }
      }
    }, {canvas: {width: 360, height: 180}});

    // Capture steady-state fast frame (call update('none') first to eliminate initial acquireChart frame diff)
    chart.update('none');
    const fastPixels = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);
    const fastTickMap = new Map(seenTickIndices.map(e => [e.label, e.index]));
    const fastGridMap = new Map(seenGridIndices.map(e => [e.label, e.index]));

    // Every surviving tick must retain its original pre-autoSkip index matching 'T<index>'
    expect(chart.scales.x.ticks.length).toBeLessThan(30);
    for (const tick of chart.scales.x.ticks) {
      const expectedIdx = Number(tick.label.slice(1));
      expect(fastTickMap.get(tick.label)).toBe(expectedIdx);
      expect(fastGridMap.get(tick.label)).toBe(expectedIdx);
    }

    // Compare bit-for-bit against dynamic-font slow path oracle (calls _resolveTickFontOptions per tick)
    const resolveSpy = vi.spyOn(chart.scales.x, '_resolveTickFontOptions');
    try {
      seenTickIndices.length = 0;
      seenGridIndices.length = 0;
      chart.update('none');
      const slowCalls = resolveSpy.mock.calls.length;
      // Replacing own _resolveTickFontOptions forces slow path (> 120 calls)
      expect(slowCalls).toBeGreaterThanOrEqual(120);
      const slowPixels = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);
      let diff = 0;
      for (let i = 0; i < fastPixels.length; i++) {
        if (fastPixels[i] !== slowPixels[i]) {
          diff++;
        }
      }
      expect(diff).toBe(0);
    } finally {
      resolveSpy.mockRestore();
      releaseChart(chart);
    }

    // Verify fast path does NOT call Scale.prototype._resolveTickFontOptions on static font
    const protoResolveSpy = vi.spyOn(Chart.Scale.prototype, '_resolveTickFontOptions');
    const cFast = acquireChart({
      type: 'line',
      data: {labels, datasets: [{data, pointRadius: 0}]},
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'category', ticks: {autoSkip: true}}}
      }
    }, {canvas: {width: 360, height: 180}});
    try {
      const xCalls = protoResolveSpy.mock.calls.length;
      protoResolveSpy.mockClear();
      cFast.update('none');
      // Only surviving ticks (~10-25) during draw/labelItems resolve font; NOT all 120 in _computeLabelSizes
      expect(xCalls).toBeGreaterThan(0);
      expect(protoResolveSpy.mock.calls.length).toBeLessThan(60);
    } finally {
      protoResolveSpy.mockRestore();
      releaseChart(cFast);
    }
  });

  it('should preserve pre-autoSkip ctx.index with sampleSize and null-filtered callback, and isolate dynamic fonts & nested chart.update()', function() {
    // 1. sampleSize + callback returning null (triggers splice shrink in _convertTicksToLabels)
    const labels = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'];
    const sampledIndices = [];
    const sampleChart = acquireChart({
      type: 'line',
      data: {labels, datasets: [{data: [1, 2, 3, 4, 5, 6, 7, 8], pointRadius: 0}]},
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {
            type: 'category',
            ticks: {
              autoSkip: false,
              sampleSize: 6,
              callback(val, idx) {
                return idx % 2 === 1 ? null : labels[val];
              },
              color(ctx) {
                if (ctx.tick) {
                  sampledIndices.push({label: ctx.tick.label, index: ctx.index});
                }
                return '#111111';
              }
            }
          }
        }
      }
    }, {canvas: {width: 400, height: 150}});
    const sampleMap = new Map(sampledIndices.map(e => [e.label, e.index]));
    expect(sampleMap.get('L0')).toBe(0);
    expect(sampleMap.get('L2')).toBe(2);
    expect(sampleMap.get('L4')).toBe(4);
    expect(sampleMap.get('L6')).toBe(6);
    releaseChart(sampleChart);

    // 2. Dynamic ticks.font.size AND inherited global chart.options.font.size fall back to slow path (0 pixel diff)
    function assertDynamicFontParity(fontCfg) {
      let firstPassResolveCalls = 0;
      const protoResolve = Chart.Scale.prototype._resolveTickFontOptions;
      const dynChart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B', 'C', 'D'], datasets: [{data: [1, 2, 3, 4], pointRadius: 0}]},
        options: Object.assign({animation: false, responsive: false}, fontCfg)
      }, {canvas: {width: 300, height: 180}});
      Chart.Scale.prototype._resolveTickFontOptions = function(i) {
        if (this === dynChart.scales.x) {
          firstPassResolveCalls++;
        }
        return protoResolve.call(this, i);
      };
      try {
        dynChart.update('none');
      } finally {
        Chart.Scale.prototype._resolveTickFontOptions = protoResolve;
      }
      expect(firstPassResolveCalls).toBeGreaterThanOrEqual(4);
      const dynFastPx = new Uint8ClampedArray(dynChart.ctx.getImageData(0, 0, dynChart.canvas.width, dynChart.canvas.height).data);
      expect(dynChart.scales.x.height).toBeGreaterThan(30);
      const origResolve = dynChart.scales.x._resolveTickFontOptions;
      let slowFontCalls = 0;
      dynChart.scales.x._resolveTickFontOptions = function(i) {
        slowFontCalls++;
        return origResolve.call(this, i);
      };
      dynChart.update('none');
      expect(slowFontCalls).toBeGreaterThanOrEqual(4);
      const dynSlowPx = new Uint8ClampedArray(dynChart.ctx.getImageData(0, 0, dynChart.canvas.width, dynChart.canvas.height).data);
      let dynDiff = 0;
      for (let i = 0; i < dynFastPx.length; i++) {
        if (dynFastPx[i] !== dynSlowPx[i]) {
          dynDiff++;
        }
      }
      expect(dynDiff).toBe(0);
      releaseChart(dynChart);
    }
    assertDynamicFontParity({scales: {x: {ticks: {font: {size: (ctx) => ctx.index === 2 ? 28 : 10}}}}});
    assertDynamicFontParity({font: {size: (ctx) => ctx.index === 2 ? 28 : 10}, scales: {x: {ticks: {font: {}}}}});

    // 3. Nested chartB.update('none') inside chartA's afterFit preserves chartA's maxLength & recovers on throw
    const manyLabels = [];
    const manyData = [];
    for (let i = 0; i < 150; i++) {
      manyLabels.push('Nest-' + i);
      manyData.push(i % 20);
    }
    const chartB = acquireChart({
      type: 'line',
      data: {labels: ['X', 'Y'], datasets: [{data: [1, 2], pointRadius: 0}]},
      options: {animation: false, responsive: false}
    }, {canvas: {width: 200, height: 120}});
    let triggerNested = true;
    let shouldThrow = false;
    const chartA = acquireChart({
      type: 'line',
      data: {labels: manyLabels, datasets: [{data: manyData, pointRadius: 0}]},
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {
            type: 'category',
            ticks: {autoSkip: true, maxRotation: 0},
            afterFit() {
              if (triggerNested) {
                triggerNested = false;
                chartB.update('none');
              }
              if (shouldThrow) {
                shouldThrow = false;
                throw new Error('afterFit boom');
              }
            }
          }
        }
      }
    }, {canvas: {width: 320, height: 160}});

    const origMeasureA = chartA.scales.x.ctx.measureText.bind(chartA.scales.x.ctx);
    let nestMeasures = 0;
    const nestSpy = vi.spyOn(chartA.scales.x.ctx, 'measureText').mockImplementation(function(text) {
      if (typeof text === 'string' && text.startsWith('Nest-')) {
        nestMeasures++;
      }
      return origMeasureA(text);
    });
    try {
      triggerNested = true;
      chartA.update('none');
      expect(nestMeasures).toBe(0);

      shouldThrow = true;
      expect(() => chartA.update('none')).toThrow('afterFit boom');
      nestMeasures = 0;
      chartA.update('none');
      expect(nestMeasures).toBe(0);
    } finally {
      nestSpy.mockRestore();
      releaseChart(chartA);
      releaseChart(chartB);
    }
  });
});
