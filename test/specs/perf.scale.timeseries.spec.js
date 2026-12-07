describe('Perf #88: TimeScale balanced merge, CoW insertTimestamp, and _offsets.hint', function() {
  function makeSeries(startMs, count, stepMs, offsetMs) {
    const out = new Array(count);
    for (let i = 0; i < count; ++i) {
      out[i] = {x: startMs + i * stepMs + offsetMs, y: (i * 13) % 100};
    }
    return out;
  }

  it('merges disjoint sorted datasets without Array.prototype.sort and normalizes -0 without mutating input', function() {
    const start = Date.UTC(2025, 6, 15, 0, 0, 0);
    const datasets = [
      {data: makeSeries(start, 200, 4000, 0)},
      {data: makeSeries(start, 200, 4000, 1000)},
      {data: makeSeries(start, 200, 4000, 2000)},
      {data: makeSeries(start, 200, 4000, 3000)}
    ];
    const chart = acquireChart({
      type: 'line',
      data: {datasets},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: false,
        scales: {x: {type: 'time', ticks: {source: 'data'}}, y: {type: 'linear'}}
      }
    }, {canvas: {width: 480, height: 200}});

    try {
      const scale = chart.scales.x;
      scale._cache.data = [];
      const sortSpy = vi.spyOn(Array.prototype, 'sort');
      const merged = scale.getDataTimestamps();
      // RED on #87: calls Array.prototype.sort; GREEN on #88: 0 sort calls
      expect(sortSpy.mock.calls.length).toBe(0);
      expect(merged.length).toBe(800);
      for (let i = 0; i < 800; ++i) {
        expect(merged[i]).toBe(start + i * 1000);
      }

      // Sorted normalize returns same reference with 0 sorts; -0 normalized without mutating input
      const alreadySorted = [10, 20, 30];
      expect(scale.normalize(alreadySorted)).toBe(alreadySorted);
      expect(sortSpy.mock.calls.length).toBe(0);
      sortSpy.mockRestore();

      const negZeroInput = [-10, -0, 10];
      const norm = scale.normalize(negZeroInput);
      expect(Object.is(norm[1], 0)).toBe(true);
      expect(Object.is(negZeroInput[1], -0)).toBe(true);
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });

  it('uses copy-on-write insertTimestamp in TimeSeriesScale._generate without sorting or mutating cached timestamps', function() {
    const start = Date.UTC(2025, 6, 15, 0, 0, 0);
    const data = makeSeries(start, 120, 1500, 0);
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        scales: {x: {type: 'timeseries'}, y: {type: 'linear'}}
      }
    }, {canvas: {width: 480, height: 200}});

    try {
      const scale = chart.scales.x;
      const orig = scale.getDataTimestamps();
      const sortSpy = vi.spyOn(Array.prototype, 'sort');
      const autoGen = scale._generate();
      // RED on #87: sorts and/or mutates; GREEN on #88: 0 sort calls & returns orig reference
      expect(sortSpy.mock.calls.length).toBe(0);
      expect(autoGen).toBe(orig);

      // Explicit outer min/max must not mutate orig cached array
      const snapshot = orig.slice();
      scale.min = start - 5000;
      scale.max = start + 120 * 1500 + 5000;
      const expanded = scale._generate();
      expect(sortSpy.mock.calls.length).toBe(0);
      expect(orig).toEqual(snapshot);
      expect(expanded[0]).toBe(scale.min);
      expect(expanded[expanded.length - 1]).toBe(scale.max);
      expect(expanded.length).toBe(snapshot.length + 2);
      expect(scale._cache.data).toBe(expanded);
      sortSpy.mockRestore();
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });

  it('advances _offsets.hint across forward/backward sweeps and handles stale hints, zoom bounds, null, and reverse', function() {
    const start = Date.UTC(2025, 6, 15, 0, 0, 0);
    const data = [];
    let t = start;
    for (let i = 0; i < 160; ++i) {
      t += 1000 + (i % 7) * 1700;
      data.push({x: t, y: i % 50});
    }
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        scales: {
          x: {type: 'timeseries', offset: true, offsetAfterAutoskip: true},
          y: {type: 'linear'}
        }
      }
    }, {canvas: {width: 520, height: 200}});

    try {
      const scale = chart.scales.x;
      const d1 = scale.getDecimalForValue(data[10].x);
      const h1 = scale._offsets.hint;
      const d2 = scale.getDecimalForValue(data[120].x);
      const h2 = scale._offsets.hint;
      const d3 = scale.getDecimalForValue(data[30].x);
      const h3 = scale._offsets.hint;
      // RED on #87: scale._offsets.hint is undefined
      expect(typeof h1).toBe('number');
      expect(h2).toBeGreaterThan(h1);
      expect(h3).toBeLessThanOrEqual(h2);
      expect(d1).toBeLessThan(d3);
      expect(d3).toBeLessThan(d2);
      expect(Number.isNaN(scale.getDecimalForValue(null))).toBe(true);

      // Stale out-of-bounds hint after shrinking data recovers cleanly
      scale._offsets.hint = 99999;
      expect(scale.getDecimalForValue(data[50].x)).toBeGreaterThan(d3);

      // Reverse + zoomed explicit min/max round-trip
      chart.options.scales.x.reverse = true;
      chart.options.scales.x.min = data[20].x;
      chart.options.scales.x.max = data[100].x;
      chart.update('none');
      expect(scale.getPixelForValue(data[25].x)).toBeGreaterThan(scale.getPixelForValue(data[90].x));
    } finally {
      releaseChart(chart);
    }
  });

  it('honors prototype spies on getAllParsedValues and normalize and handles odd-K, duplicates, and null gaps', function() {
    const start = Date.UTC(2025, 6, 15, 0, 0, 0);
    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [
          {data: [{x: start + 2000, y: 1}, {x: start, y: 2}, {x: start, y: 3}]},
          {data: []},
          {data: [{x: start + 1000, y: 4}, {x: null, y: 5}, {x: start + 4000, y: 6}]},
          {data: [{x: start + 1000, y: 7}, {x: start + 3000, y: 8}]},
          {data: [{x: start + 5000, y: 9}]}
        ]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {x: {type: 'time', ticks: {source: 'data'}}, y: {type: 'linear'}}
      }
    }, {canvas: {width: 400, height: 180}});

    try {
      const scale = chart.scales.x;
      expect(scale.getDataTimestamps()).toEqual([
        start, start + 1000, start + 2000, start + 3000, start + 4000, start + 5000
      ]);

      const gapSpy = vi.spyOn(Chart.DatasetController.prototype, 'getAllParsedValues');
      const normSpy = vi.spyOn(Chart.registry.getScale('time').prototype, 'normalize');
      scale._cache.data = [];
      scale.getDataTimestamps();
      expect(gapSpy.mock.calls.length).toBeGreaterThanOrEqual(5);
      expect(normSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });
});
