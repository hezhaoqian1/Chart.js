describe('W2a dynamic segment styling fast path and differential LineElement.draw', function() {
  it('should avoid per-edge setContext allocations and deduplicate ctx.setLineDash on dynamic segment lines while matching slow-path oracle', function() {
    const N = 400;
    const data = new Array(N);
    for (let i = 0; i < N; i++) {
      data[i] = {x: i, y: Math.sin(i * 0.25) * 40 + 50};
    }

    const seenCtxs = new Set();
    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'Trend',
          data,
          borderColor: '#2563eb',
          borderWidth: 1.5,
          pointRadius: 0,
          fill: false,
          tension: 0,
          segment: {
            borderColor: (ctx) => {
              seenCtxs.add(ctx);
              return ctx.p0.parsed.y > ctx.p1.parsed.y ? '#ef4444' : '#2563eb';
            },
            borderDash: (ctx) => ctx.p1.parsed.y > 75 ? [6, 4] : undefined,
          }
        }]
      },
      options: {
        animation: false,
        parsing: false,
        normalized: true,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    });

    const line = chart.getDatasetMeta(0).dataset;
    const setDashSpy = vi.spyOn(chart.ctx, 'setLineDash');
    let fastSegments;
    let fastPixels;
    try {
      seenCtxs.clear();
      delete line._segments;
      chart.draw();
      fastSegments = line.segments.map(s => ({
        start: s.start,
        end: s.end,
        loop: s.loop,
        style: s.style ? Object.assign({}, s.style) : undefined
      }));
      fastPixels = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);
      // Fast path reuses a single segment context instead of allocating ~399 contexts + Proxies
      expect(seenCtxs.size).toBe(1);
      // Measure LineElement.draw directly (excluding Scale.drawGrid setLineDash calls)
      setDashSpy.mockClear();
      line.draw(chart.ctx, chart.chartArea, 0, N);
      // Differential setStyle must skip redundant setLineDash calls across consecutive solid segments
      expect(setDashSpy.mock.calls.length).toBeLessThan(fastSegments.length);
    } finally {
      setDashSpy.mockRestore();
    }

    // Compare against genuine slow path forced via 2-arg callback (raw.length > 1)
    const seenSlowCtxs = new Set();
    chart.data.datasets[0].segment = {
      borderColor: (ctx, opts) => {
        seenSlowCtxs.add(ctx);
        return opts && ctx.p0.parsed.y > ctx.p1.parsed.y ? '#ef4444' : '#2563eb';
      },
      borderDash: (ctx, opts) => opts && ctx.p1.parsed.y > 75 ? [6, 4] : undefined,
    };
    chart.update('none');
    expect(seenSlowCtxs.size).toBe(N - 1);
    const slowLine = chart.getDatasetMeta(0).dataset;
    const slowSegments = slowLine.segments.map(s => ({
      start: s.start,
      end: s.end,
      loop: s.loop,
      style: s.style ? Object.assign({}, s.style) : undefined
    }));
    const slowPixels = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);

    expect(fastSegments).toEqual(slowSegments);
    let diff = 0;
    for (let i = 0; i < fastPixels.length; i++) {
      if (fastPixels[i] !== slowPixels[i]) {
        diff++;
      }
    }
    expect(diff).toBe(0);
  });

  it('should skip completely off-screen segments when zoomed in strokePathDirect', function() {
    const N = 200;
    const data = new Array(N);
    for (let i = 0; i < N; i++) {
      data[i] = {x: i, y: i % 2 ? 60 : 40};
    }

    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'Zoomed',
          data,
          borderWidth: 2,
          pointRadius: 0,
          segment: {
            borderColor: (ctx) => ctx.p0DataIndex % 2 ? '#ef4444' : '#2563eb'
          }
        }]
      },
      options: {
        animation: false,
        parsing: false,
        normalized: true,
        scales: {
          x: {type: 'linear', min: 95, max: 105},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    });

    const strokeSpy = vi.spyOn(chart.ctx, 'stroke');
    try {
      chart.getDatasetMeta(0).controller.draw();
      // Line has 199 alternating segments, but zoomed window [95..105] only overlaps ~12 segments
      expect(strokeSpy.mock.calls.length).toBeGreaterThan(5);
      expect(strokeSpy.mock.calls.length).toBeLessThan(25);
    } finally {
      strokeSpy.mockRestore();
    }
  });

  it('should fall back cleanly for 2-arg callbacks, preserve fill above/below & fill stack integration, and handle numeric spanGaps and static segments', function() {
    // 1. 2-arg callback receiving resolved options as 2nd parameter
    const chart2Arg = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c', 'd'],
        datasets: [{
          data: [10, 20, 15, 25],
          pointRadius: 0,
          segment: {
            borderWidth: () => 6,
            borderColor: (_ctx, opts) => opts.borderWidth > 4 ? '#16a34a' : '#dc2626'
          }
        }]
      },
      options: {animation: false}
    });
    const segs2Arg = chart2Arg.getDatasetMeta(0).dataset.segments;
    expect(segs2Arg.length).toBe(1);
    expect(segs2Arg[0].style.borderColor).toBe('#16a34a');
    releaseChart(chart2Arg);

    // 2. fill: {above, below} + segment: {borderColor} must NOT overwrite style.backgroundColor
    const chartFillAbove = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c', 'd'],
        datasets: [{
          data: [10, 30, 5, 25],
          backgroundColor: '#000000',
          fill: {target: {value: 15}, above: '#22c55e', below: '#ef4444'},
          pointRadius: 0,
          segment: {
            borderColor: (ctx) => ctx.p0DataIndex % 2 ? '#2563eb' : '#9333ea'
          }
        }]
      },
      options: {animation: false}
    });
    const segsFill = chartFillAbove.getDatasetMeta(0).dataset.segments;
    expect(segsFill.length).toBe(3);
    expect(segsFill.every(s => s.style.backgroundColor === undefined)).toBe(true);
    releaseChart(chartFillAbove);

    // 3. Pure static segment + numeric spanGaps preserves gap splits and static style
    const chartStatic = acquireChart({
      type: 'line',
      data: {
        datasets: [{
          data: [{x: 0, y: 10}, {x: 5, y: null}, {x: 10, y: 20}, {x: 50, y: null}, {x: 100, y: 30}, {x: 105, y: 35}],
          spanGaps: 20,
          pointRadius: 0,
          segment: {
            borderColor: '#f59e0b',
            borderDash: [4, 2]
          }
        }]
      },
      options: {
        animation: false,
        parsing: false,
        scales: {x: {type: 'linear'}}
      }
    });
    const staticLine = chartStatic.getDatasetMeta(0).dataset;
    const segs = staticLine.segments.map(s => ({
      start: s.start,
      end: s.end,
      loop: s.loop,
      style: Object.assign({}, s.style)
    }));
    // Compare against 2-arg slow-path oracle on identical numeric spanGaps data
    chartStatic.data.datasets[0].segment = {
      borderColor: (ctx, opts) => (ctx && opts ? '#f59e0b' : '#f59e0b'),
      borderDash: (ctx, opts) => (ctx && opts ? [4, 2] : [4, 2])
    };
    chartStatic.update('none');
    const oracleSegs = chartStatic.getDatasetMeta(0).dataset.segments.map(s => ({
      start: s.start,
      end: s.end,
      loop: s.loop,
      style: Object.assign({}, s.style)
    }));
    expect(segs).toEqual(oracleSegs);
    expect(segs[0].style.borderColor).toBe('#f59e0b');
    expect(segs[0].style.borderDash).toEqual([4, 2]);
    releaseChart(chartStatic);

    // 4. Stacked area with dynamic segment styling matches slow-path oracle bit-for-bit
    const stackChart = acquireChart({
      type: 'line',
      data: {
        datasets: [
          {
            label: 'S0',
            data: [{x: 0, y: 10}, {x: 1, y: 18}, {x: 2, y: 12}, {x: 3, y: 24}, {x: 4, y: 15}],
            fill: 'stack',
            backgroundColor: 'rgba(37,99,235,0.25)',
            pointRadius: 0,
            segment: {borderColor: (ctx) => ctx.p0.parsed.y > ctx.p1.parsed.y ? '#ef4444' : '#2563eb'}
          },
          {
            label: 'S1',
            data: [{x: 0, y: 8}, {x: 1, y: 10}, {x: 2, y: 14}, {x: 3, y: 9}, {x: 4, y: 12}],
            fill: 'stack',
            backgroundColor: 'rgba(22,163,74,0.25)',
            pointRadius: 0,
            segment: {borderColor: (ctx) => ctx.p0DataIndex % 2 ? '#16a34a' : '#0891b2'}
          }
        ]
      },
      options: {
        animation: false,
        parsing: false,
        scales: {x: {type: 'linear'}, y: {type: 'linear', stacked: true}}
      }
    });
    stackChart.draw();
    const stackFast = new Uint8ClampedArray(stackChart.ctx.getImageData(0, 0, stackChart.canvas.width, stackChart.canvas.height).data);
    stackChart.data.datasets[0].segment = {borderColor: (ctx, opts) => opts && ctx.p0.parsed.y > ctx.p1.parsed.y ? '#ef4444' : '#2563eb'};
    stackChart.data.datasets[1].segment = {borderColor: (ctx, opts) => opts && ctx.p0DataIndex % 2 ? '#16a34a' : '#0891b2'};
    stackChart.update('none');
    const stackSlow = new Uint8ClampedArray(stackChart.ctx.getImageData(0, 0, stackChart.canvas.width, stackChart.canvas.height).data);
    let stackDiff = 0;
    for (let i = 0; i < stackFast.length; i++) {
      if (stackFast[i] !== stackSlow[i]) {
        stackDiff++;
      }
    }
    expect(stackDiff).toBe(0);
  });

  it('should provide resolved options to default-param, destructured-default, and rest-param segment callbacks (fn.length <= 1)', function() {
    // 1. Destructured default param (fn.length === 1) reading sibling dynamic option without double-invoking it
    const bwSpy = vi.fn(() => 6);
    const chartDestruct = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c', 'd', 'e'],
        datasets: [{
          data: [10, 20, 15, 25, 18],
          pointRadius: 0,
          segment: {
            borderWidth: bwSpy,
            borderColor: (_ctx, {borderWidth} = {}) => borderWidth > 4 ? '#16a34a' : '#dc2626'
          }
        }]
      },
      options: {animation: false}
    });
    const segsDestruct = chartDestruct.getDatasetMeta(0).dataset.segments;
    expect(segsDestruct.length).toBe(1);
    expect(segsDestruct[0].style.borderColor).toBe('#16a34a');
    expect(segsDestruct[0].style.borderWidth).toBe(6);
    expect(bwSpy).toHaveBeenCalledTimes(4);
    releaseChart(chartDestruct);

    // 2. Rest-parameter / wrapper callback (fn.length === 0) must receive options as args[1] without throwing
    const restChart = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c', 'd'],
        datasets: [{
          data: [10, 20, 15, 25],
          pointRadius: 0,
          segment: {
            borderWidth: () => 6,
            borderColor: (...args) => args.length === 2 && args[1].borderWidth > 4 ? '#16a34a' : '#dc2626'
          }
        }]
      },
      options: {animation: false}
    });
    const segsRest = restChart.getDatasetMeta(0).dataset.segments;
    expect(segsRest.length).toBe(1);
    expect(segsRest[0].style.borderColor).toBe('#16a34a');
    releaseChart(restChart);

    // 3. Conditional mid-series options access (fn.length === 1) switches cleanly and matches 2-arg oracle bit-for-bit
    const condChart = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c', 'd', 'e', 'f'],
        datasets: [{
          data: [10, 20, 15, 30, 12, 28],
          pointRadius: 0,
          segment: {
            borderWidth: (ctx) => ctx.p1DataIndex >= 3 ? 6 : 2,
            borderColor: (ctx, opts = {}) => ctx.p1DataIndex >= 3
              ? (opts.borderWidth > 4 ? '#16a34a' : '#dc2626')
              : '#2563eb'
          }
        }]
      },
      options: {animation: false}
    });
    condChart.draw();
    const condFastSegs = condChart.getDatasetMeta(0).dataset.segments.map(s => ({
      start: s.start,
      end: s.end,
      loop: s.loop,
      style: Object.assign({}, s.style)
    }));
    const condFastPx = new Uint8ClampedArray(condChart.ctx.getImageData(0, 0, condChart.canvas.width, condChart.canvas.height).data);

    condChart.data.datasets[0].segment = {
      borderWidth: (ctx, opts) => opts && ctx.p1DataIndex >= 3 ? 6 : 2,
      borderColor: (ctx, opts) => ctx.p1DataIndex >= 3
        ? (opts.borderWidth > 4 ? '#16a34a' : '#dc2626')
        : '#2563eb'
    };
    condChart.update('none');
    const condSlowSegs = condChart.getDatasetMeta(0).dataset.segments.map(s => ({
      start: s.start,
      end: s.end,
      loop: s.loop,
      style: Object.assign({}, s.style)
    }));
    const condSlowPx = new Uint8ClampedArray(condChart.ctx.getImageData(0, 0, condChart.canvas.width, condChart.canvas.height).data);
    expect(condFastSegs).toEqual(condSlowSegs);
    expect(condFastSegs[0].style.borderColor).toBe('#2563eb');
    expect(condFastSegs[1].style.borderColor).toBe('#16a34a');
    let condDiff = 0;
    for (let i = 0; i < condFastPx.length; i++) {
      if (condFastPx[i] !== condSlowPx[i]) {
        condDiff++;
      }
    }
    expect(condDiff).toBe(0);
    releaseChart(condChart);

    // 4. Forward cross-key dependency (earlier STYLE_KEY reading later dynamic STYLE_KEY) evaluates each callback once
    const bcSpy = vi.fn(() => '#16a34a');
    const fwdChart = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c'],
        datasets: [{
          data: [10, 20, 15],
          pointRadius: 0,
          segment: {
            backgroundColor: (_ctx, opts = {}) => opts.borderColor,
            borderColor: bcSpy
          }
        }]
      },
      options: {animation: false}
    });
    const segsFwd = fwdChart.getDatasetMeta(0).dataset.segments;
    expect(segsFwd[0].style.backgroundColor).toBe('#16a34a');
    expect(segsFwd[0].style.borderColor).toBe('#16a34a');
    expect(bcSpy).toHaveBeenCalledTimes(2);
    releaseChart(fwdChart);

    // 5. Self-recursion via default-param options preserves Recursion detected error
    expect(() => acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b'],
        datasets: [{
          data: [10, 20],
          pointRadius: 0,
          segment: {
            borderColor: (_ctx, opts = {}) => opts.borderColor
          }
        }]
      },
      options: {animation: false}
    })).toThrow(/Recursion detected/);
  });

  it('should synchronize transition-edge cache, cross-key dependencies, mutual recursion, and frozen segment proxies', function() {
    // 6. 3-chain transitive dependency (cap -> width -> color) invokes each callback once per edge
    const cap3 = vi.fn((_ctx, opts = {}) => opts.borderWidth > 4 ? 'round' : 'butt');
    const width3 = vi.fn((_ctx, opts = {}) => opts.borderColor === '#16a34a' ? 6 : 2);
    const color3 = vi.fn(() => '#16a34a');
    const chart3Chain = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c'],
        datasets: [{
          data: [10, 20, 15],
          pointRadius: 0,
          segment: {borderCapStyle: cap3, borderWidth: width3, borderColor: color3}
        }]
      },
      options: {animation: false}
    });
    const segs3 = chart3Chain.getDatasetMeta(0).dataset.segments;
    expect(segs3[0].style.borderCapStyle).toBe('round');
    expect(segs3[0].style.borderWidth).toBe(6);
    expect(segs3[0].style.borderColor).toBe('#16a34a');
    expect(cap3).toHaveBeenCalledTimes(2);
    expect(width3).toHaveBeenCalledTimes(2);
    expect(color3).toHaveBeenCalledTimes(2);
    // Post-call inspection of captured opts proxy must return cached value, not spurious Recursion detected
    expect(() => cap3.mock.calls[0][1].borderCapStyle).not.toThrow();
    expect(cap3.mock.calls[0][1].borderCapStyle).toBe('round');
    releaseChart(chart3Chain);

    // 7. Pre-key + post-key cross-read (bg independent; bw -> bc -> bg) and custom helper property -> no re-eval
    let bgCalls = 0;
    const crossChart = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c'],
        datasets: [{
          data: [10, 20, 15],
          pointRadius: 0,
          segment: {
            backgroundColor: () => (++bgCalls === 1 ? 'first' : 'second'),
            borderWidth: (_ctx, opts = {}) => opts.borderColor === 'first-color' ? 6 : 2,
            borderColor: (_ctx, opts = {}) => opts.backgroundColor + '-color'
          }
        }]
      },
      options: {animation: false}
    });
    const crossSegs = crossChart.getDatasetMeta(0).dataset.segments;
    expect(crossSegs[0].style.backgroundColor).toBe('first');
    expect(crossSegs[0].style.borderWidth).toBe(6);
    expect(crossSegs[0].style.borderColor).toBe('first-color');
    expect(bgCalls).toBe(2);
    releaseChart(crossChart);

    const helperBwSpy = vi.fn(() => 6);
    const customChart = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c'],
        datasets: [{
          data: [10, 20, 15],
          pointRadius: 0,
          segment: {
            helper: (_ctx, opts = {}) => opts.borderWidth,
            borderWidth: helperBwSpy,
            borderColor: (_ctx, opts = {}) => opts.helper > 4 ? '#16a34a' : '#dc2626'
          }
        }]
      },
      options: {animation: false}
    });
    expect(customChart.getDatasetMeta(0).dataset.segments[0].style.borderColor).toBe('#16a34a');
    expect(helperBwSpy).toHaveBeenCalledTimes(2);
    releaseChart(customChart);

    // 8. Conditional mutual recursion (bg <-> bc) must throw on 1st call instead of escaping via re-entry
    let mutCalls = 0;
    expect(() => acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b'],
        datasets: [{
          data: [10, 20],
          pointRadius: 0,
          segment: {
            backgroundColor: (_ctx, opts = {}) => (++mutCalls === 1 ? opts.borderColor : 'escaped'),
            borderColor: (_ctx, opts = {}) => opts.backgroundColor
          }
        }]
      },
      options: {animation: false}
    })).toThrow(/Recursion detected: backgroundColor->borderColor->backgroundColor/);
    expect(mutCalls).toBe(1);

    // 9. Frozen segment ('in' + property read) and normal segment Object.keys / destructuring rest work cleanly
    const frozenSeg = Object.freeze({
      borderWidth: () => 6,
      borderColor: (_ctx, opts = {}) => ('borderWidth' in opts && opts.borderWidth > 4) ? '#16a34a' : '#dc2626'
    });
    const frozenChart = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c'],
        datasets: [{data: [10, 20, 15], pointRadius: 0, segment: frozenSeg}]
      },
      options: {animation: false}
    });
    expect(frozenChart.getDatasetMeta(0).dataset.segments[0].style.borderColor).toBe('#16a34a');
    releaseChart(frozenChart);

    // 10. Forward (bg -> bc -> bw) and backward (dash <- bc <- bw) transitive dependencies invoke each callback once per edge
    const bw3a = vi.fn(() => 6);
    const chart3a = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c'],
        datasets: [{
          data: [10, 20, 15],
          pointRadius: 0,
          segment: {
            backgroundColor: (_ctx, opts = {}) => Object.keys(opts).includes('borderColor') ? opts.borderColor : 'none',
            borderWidth: bw3a,
            borderColor: (_ctx, opts = {}) => opts.borderWidth > 4 ? '#16a34a' : '#dc2626'
          }
        }]
      },
      options: {animation: false}
    });
    const seg3a = chart3a.getDatasetMeta(0).dataset.segments[0].style;
    expect(seg3a.backgroundColor).toBe('#16a34a');
    expect(seg3a.borderColor).toBe('#16a34a');
    expect(bw3a).toHaveBeenCalledTimes(2);
    releaseChart(chart3a);

    const dash3b = vi.fn(() => [4, 2]);
    const chart3b = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c'],
        datasets: [{
          data: [10, 20, 15],
          pointRadius: 0,
          segment: {
            borderDash: dash3b,
            borderWidth: (_ctx, opts = {}) => opts.borderColor === '#16a34a' ? 6 : 2,
            borderColor: (_ctx, opts = {}) => opts.borderDash && opts.borderDash.length ? '#16a34a' : '#dc2626'
          }
        }]
      },
      options: {animation: false}
    });
    expect(chart3b.getDatasetMeta(0).dataset.segments[0].style.borderWidth).toBe(6);
    expect(dash3b).toHaveBeenCalledTimes(2);
    releaseChart(chart3b);
  });
});
