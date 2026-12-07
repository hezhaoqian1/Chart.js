describe('Perf/Fix #94: pre-compiled scriptable option plans and single sibling callback invocation', function() {
  it('invokes sibling scriptable options once per point instead of twice when read via ctx.options', function() {
    let bgCalls = 0;
    const perIndex = Object.create(null);
    const data = [];
    for (let i = 0; i < 40; ++i) {
      data.push({x: i, y: i * 2});
    }
    const chart = acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data,
          pointBackgroundColor(ctx) {
            bgCalls++;
            if (ctx.type === 'data') {
              perIndex[ctx.dataIndex] = (perIndex[ctx.dataIndex] || 0) + 1;
            }
            return ctx.raw && ctx.raw.y >= 40 ? 'rgb(220, 38, 38)' : 'rgb(37, 99, 235)';
          },
          pointBorderColor(ctx, options) {
            return options.backgroundColor;
          }
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        layout: {autoPadding: false},
        plugins: {legend: {display: false}, tooltip: {enabled: false}}
      }
    }, {canvas: {width: 400, height: 180}});

    try {
      bgCalls = 0;
      for (const k of Object.keys(perIndex)) {
        delete perIndex[k];
      }
      chart.update('none');
      // RED before #94: core.config.js:398 double-wrapped ContextProxy -> bgCalls === 90 (2x per point)
      expect(bgCalls).toBeLessThanOrEqual(50);
      expect(perIndex[10]).toBe(1);
      expect(perIndex[30]).toBe(1);
      const pts = chart.getDatasetMeta(0).data;
      expect(pts[0].options.backgroundColor).toBe('rgb(37, 99, 235)');
      expect(pts[0].options.borderColor).toBe('rgb(37, 99, 235)');
      expect(pts[30].options.backgroundColor).toBe('rgb(220, 38, 38)');
      expect(pts[30].options.borderColor).toBe('rgb(220, 38, 38)');
    } finally {
      releaseChart(chart);
    }
  });

  it('compiles scriptable scatter and line anomaly plans without per-point resolveNamedOptions calls', function() {
    const N = 1000;
    const data = new Array(N);
    for (let i = 0; i < N; ++i) {
      data[i] = {x: i, y: (i * 17) % 100};
    }
    const chart = acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data,
          pointBackgroundColor: (ctx) => (ctx.raw && ctx.raw.y > 70 ? '#ef4444' : '#3b82f6'),
          pointRadius: (ctx) => (ctx.raw && ctx.raw.y > 70 ? 5 : 2)
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        scales: {x: {type: 'linear', min: 0, max: N}, y: {type: 'linear', min: 0, max: 100}}
      }
    }, {canvas: {width: 480, height: 180}});

    try {
      const resolveSpy = vi.spyOn(chart.config, 'resolveNamedOptions');
      data[0].y = 95;
      chart.update('none');
      // RED before #94: calls resolveNamedOptions >= 1000 times (once per point)
      expect(resolveSpy.mock.calls.length).toBeLessThanOrEqual(10);
      const pts = chart.getDatasetMeta(0).data;
      expect(pts[0].options.backgroundColor).toBe('#ef4444');
      expect(pts[0].options.radius).toBe(5);
      for (let i = 1; i < 20; ++i) {
        const hi = data[i].y > 70;
        expect(pts[i].options.backgroundColor).toBe(hi ? '#ef4444' : '#3b82f6');
        expect(pts[i].options.radius).toBe(hi ? 5 : 2);
      }
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });

  it('preserves mixed array+scriptable, undefined fallback, cyclic option guard, hover, and dynamic switches', function() {
    const data = [{x: 0, y: 10}, {x: 1, y: 80}, {x: 2, y: 30}, {x: 3, y: 90}];
    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [{
          data,
          pointBackgroundColor: ['#111', '#222', '#333', '#444'],
          pointBorderColor(ctx, options) {
            return ctx.dataIndex === 0 ? undefined : options.backgroundColor;
          },
          pointRadius(ctx) {
            return ctx.raw && ctx.raw.y > 50 ? 6 : 2;
          },
          pointHoverRadius: (ctx) => (ctx.raw && ctx.raw.y > 50 ? 10 : 4)
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true
      }
    }, {canvas: {width: 400, height: 180}});

    try {
      const pts = chart.getDatasetMeta(0).data;
      expect(pts[0].options.backgroundColor).toBe('#111');
      expect(pts[0].options.borderColor).toBeUndefined();
      expect(pts[1].options.borderColor).toBe('#222');
      expect(pts[1].options.radius).toBe(6);
      expect(pts[2].options.radius).toBe(2);

      // Hover active element applies scriptable pointHoverRadius
      chart.setActiveElements([{datasetIndex: 0, index: 1}]);
      chart.update('none');
      expect(pts[1].options.radius).toBe(10);

      // Dynamic switch from scriptable -> static -> array
      chart.setActiveElements([]);
      chart.data.datasets[0].pointRadius = 3;
      chart.data.datasets[0].pointBackgroundColor = '#0f766e';
      chart.data.datasets[0].pointBorderColor = '#0f766e';
      chart.update('none');
      expect(pts[1].options.radius).toBe(3);
      expect(pts[1].options.backgroundColor).toBe('#0f766e');

      chart.data.datasets[0].pointRadius = [1, 2, 3, 4];
      chart.update('none');
      expect(pts[0].options.radius).toBe(1);
      expect(pts[3].options.radius).toBe(4);

      // Cyclic self-referential scriptable option still throws Chart.js Recursion detected error
      chart.data.datasets[0].pointRadius = (_c, o) => o.radius;
      expect(() => chart.update('none')).toThrow(/Recursion detected: radius->radius/);
    } finally {
      releaseChart(chart);
    }
  });
});
