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
      line.draw(chart.ctx, chart.chartArea);
      // Differential setStyle must skip redundant setLineDash calls across consecutive solid segments
      expect(setDashSpy.mock.calls.length).toBeLessThan(fastSegments.length);
    } finally {
      setDashSpy.mockRestore();
    }

    // Compare against genuine slow path forced via 2-arg callback (raw.length > 1)
    chart.data.datasets[0].segment = {
      borderColor: (ctx, opts) => opts && ctx.p0.parsed.y > ctx.p1.parsed.y ? '#ef4444' : '#2563eb',
      borderDash: (ctx, opts) => opts && ctx.p1.parsed.y > 75 ? [6, 4] : undefined,
    };
    chart.update('none');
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
});
