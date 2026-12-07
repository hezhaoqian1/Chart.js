describe('Perf #93: TimeScale session-scoped parse() cache and Date fast path', function() {
  function makeIsoData(startMs, count, stepMs) {
    const out = new Array(count);
    for (let i = 0; i < count; ++i) {
      out[i] = {x: new Date(startMs + i * stepMs).toISOString(), y: (i * 7) % 100};
    }
    return out;
  }

  it('caches repeated ISO timestamps across sliding-window updates without re-parsing unchanged strings', function() {
    const start = Date.UTC(2025, 0, 1, 0, 0, 0);
    const data = makeIsoData(start, 500, 1000);
    const parseSpy = vi.spyOn(Chart._adapters._date.prototype, 'parse');
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data}]},
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'time'}}
      }
    }, {canvas: {width: 500, height: 180}});

    try {
      parseSpy.mockClear();
      let cur = data;
      for (let step = 0; step < 3; ++step) {
        // React/immutable sliding window: replaces array reference so all 500 points re-enter parse()
        cur = cur.slice(1);
        cur.push({x: new Date(start + (500 + step) * 1000).toISOString(), y: step});
        chart.data.datasets[0].data = cur;
        chart.update('none');
      }
      // RED before patch: re-parses all 500 ISO strings on every frame (>= 1500 adapter.parse calls)
      expect(parseSpy.mock.calls.length).toBeLessThanOrEqual(15);
      const parsed = chart.getDatasetMeta(0)._parsed;
      expect(parsed[0].x).toBe(start + 3000);
      expect(parsed[499].x).toBe(start + 502000);
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });

  it('caches ISO data.labels and time.round results across double-parse and subsequent updates', function() {
    const start = Date.UTC(2025, 2, 1, 6, 30, 0);
    const labels = new Array(400);
    const values = new Array(400);
    for (let i = 0; i < 400; ++i) {
      labels[i] = new Date(start + i * 3600000).toISOString();
      values[i] = i % 50;
    }
    const parseSpy = vi.spyOn(Chart._adapters._date.prototype, 'parse');
    const chart = acquireChart({
      type: 'line',
      data: {labels, datasets: [{data: values}]},
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'time', time: {round: 'day'}}}
      }
    }, {canvas: {width: 500, height: 180}});

    try {
      const scale = chart.scales.x;
      parseSpy.mockClear();
      // Immutable labels + data replacement triggers full re-parse of all 400 labels twice/frame
      const nextLabels = labels.slice(1);
      nextLabels.push(new Date(start + 400 * 3600000).toISOString());
      const nextValues = values.slice(1);
      nextValues.push(12);
      chart.data.labels = nextLabels;
      chart.data.datasets[0].data = nextValues;
      chart.update('none');
      chart.data.labels = nextLabels.slice();
      chart.data.datasets[0].data = nextValues.slice();
      chart.update('none');
      // RED before patch: parses 400 labels twice per update (>= 1600 calls)
      expect(parseSpy.mock.calls.length).toBeLessThanOrEqual(15);
      const parsed = chart.getDatasetMeta(0)._parsed;
      const expectedFirst = scale._adapter.startOf(Date.parse(nextLabels[0]), 'day');
      const expectedLast = scale._adapter.startOf(Date.parse(nextLabels[399]), 'day');
      expect(parsed[0].x).toBe(expectedFirst);
      expect(parsed[399].x).toBe(expectedLast);
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });

  it('uses Date fast path for valid Dates while honoring mutation, invalid Date, and extreme-date fallback', function() {
    const start = Date.UTC(2025, 6, 1, 0, 0, 0);
    const data = new Array(400);
    for (let i = 0; i < 400; ++i) {
      data[i] = {x: new Date(start + i * 1000), y: i % 20};
    }
    const parseSpy = vi.spyOn(Chart._adapters._date.prototype, 'parse');
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data}]},
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'time'}}
      }
    }, {canvas: {width: 500, height: 180}});

    try {
      const scale = chart.scales.x;
      parseSpy.mockClear();
      // Mutate an existing Date in-place + replace array ref so all 400 Dates re-enter parse()
      const mutatedMs = start + 123456;
      data[0].x.setTime(mutatedMs);
      data[1].x = new Date(NaN);
      chart.data.datasets[0].data = data.slice();
      chart.update('none');
      // RED before patch: calls adapter.parse >= 400 times for every Date object
      expect(parseSpy.mock.calls.length).toBeLessThanOrEqual(10);
      const parsed = chart.getDatasetMeta(0)._parsed;
      expect(parsed[0].x).toBe(mutatedMs);
      expect(parsed[1].x).toBeNull();
      expect(parsed[399].x).toBe(start + 399000);

      // Extreme Date beyond DATE_FAST_LIMIT (8.63e15) must fall back to adapter.parse
      parseSpy.mockClear();
      const extremeDate = new Date(8.635e15);
      chart.options.scales.x.min = start;
      chart.options.scales.x.max = start + 500000;
      const next = data.slice();
      next[2] = {x: extremeDate, y: 10};
      chart.data.datasets[0].data = next;
      chart.update('none');
      expect(parseSpy.mock.calls.some(call => call[0] === extremeDate)).toBe(true);
      expect(chart.getDatasetMeta(0)._parsed[2].x).toBe(scale._adapter.parse(extremeDate));
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });

  it('invalidates parse cache cleanly across round, parser format/function, and invalid strings', function() {
    const iso = '2025-07-15T12:34:56.000Z';
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data: [{x: iso, y: 1}, {x: 'not-a-valid-date', y: 2}]}]},
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'time'}}
      }
    }, {canvas: {width: 400, height: 160}});

    try {
      const scale = chart.scales.x;
      expect(chart.getDatasetMeta(0)._parsed[0].x).toBe(Date.parse(iso));
      expect(chart.getDatasetMeta(0)._parsed[1].x).toBeNull();

      // Enable time.round dynamically — cached unrounded ISO must invalidate
      chart.options.scales.x.time.round = 'day';
      chart.update('none');
      expect(chart.getDatasetMeta(0)._parsed[0].x).toBe(scale._adapter.startOf(Date.parse(iso), 'day'));

      // Custom string parser format — must invalidate prior ISO cache
      chart.options.scales.x.time.round = false;
      chart.options.scales.x.time.parser = 'YYYY/MM/DD';
      chart.data.datasets[0].data = [{x: '2025/07/15', y: 1}, {x: '2025/07/16', y: 2}];
      chart.update('none');
      expect(chart.getDatasetMeta(0)._parsed[0].x).toBe(window.moment('2025/07/15', 'YYYY/MM/DD').valueOf());

      // Custom parser function — must bypass cache and execute user function
      let fnCalls = 0;
      chart.options.scales.x.time.parser = (v) => {
        fnCalls++;
        return v === iso ? Date.UTC(2025, 0, 1) : null;
      };
      chart.data.datasets[0].data = [{x: iso, y: 1}, {x: 'not-a-valid-date', y: 2}];
      chart.update('none');
      expect(fnCalls).toBeGreaterThanOrEqual(2);
      expect(chart.getDatasetMeta(0)._parsed[0].x).toBe(Date.UTC(2025, 0, 1));
      expect(chart.getDatasetMeta(0)._parsed[1].x).toBeNull();
    } finally {
      releaseChart(chart);
    }
  });

  it('closes parse cache session on beforeUpdate cancel, update throw, and direct scale.init', function() {
    const iso = '2025-07-15T12:00:00';
    let cancelUpdate = false;
    let shouldThrow = false;
    let offsetMs = 0;
    const origProtoParse = Chart._adapters._date.prototype.parse;
    const parseSpy = vi.spyOn(Chart._adapters._date.prototype, 'parse').mockImplementation(function(v, f) {
      const res = origProtoParse.call(this, v, f);
      return typeof res === 'number' ? res + offsetMs : res;
    });
    const cancelPlugin = {
      id: 'test-cancel-update',
      beforeUpdate() {
        return !cancelUpdate;
      }
    };
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data: [{x: iso, y: 1}, {x: '2025-07-15T13:00:00', y: 2}]}]},
      plugins: [cancelPlugin],
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {
            type: 'time',
            min: iso,
            ticks: {
              callback(val) {
                if (shouldThrow) {
                  throw new Error('boom');
                }
                return val;
              }
            }
          }
        }
      }
    }, {canvas: {width: 400, height: 160}});

    try {
      const scale = chart.scales.x;
      const baseTs = scale.parse(iso);

      // Trigger 1: cancelable beforeUpdate returns false after init() parsed min
      cancelUpdate = true;
      chart.update('none');
      cancelUpdate = false;
      offsetMs = 3600000;
      parseSpy.mockClear();
      // RED on v1: e.on leaked true with e.st === 1 -> direct scale.parse returns stale baseTs with 0 adapter calls
      expect(scale.parse(iso)).toBe(baseTs + 3600000);
      expect(parseSpy.mock.calls.length).toBeGreaterThan(0);

      // Trigger 2: throw during scale.update() (ticks.callback)
      offsetMs = 0;
      shouldThrow = true;
      expect(() => chart.update('none')).toThrow('boom');
      shouldThrow = false;
      offsetMs = 7200000;
      parseSpy.mockClear();
      expect(scale.parse(iso)).toBe(baseTs + 7200000);
      expect(parseSpy.mock.calls.length).toBeGreaterThan(0);

      // Trigger 3: direct scale.init() outside chart.update() must not leave session open
      offsetMs = 0;
      scale.init(scale.options);
      offsetMs = 10800000;
      parseSpy.mockClear();
      expect(scale.parse(iso)).toBe(baseTs + 10800000);
      expect(parseSpy.mock.calls.length).toBeGreaterThan(0);
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });

  it('invalidates localized time.parser string cache across moment.locale switches', function() {
    const m = window.moment;
    const prevLocale = m.locale();
    if (!m.locales().includes('x-p93-zh')) {
      m.defineLocale('x-p93-zh', {
        meridiemParse: /上午|下午/,
        isPM: (s) => s === '下午',
        meridiem: (h) => (h < 12 ? '上午' : '下午')
      });
    }
    m.locale('en');
    const sample = '2025-07-15 下午 3';
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data: [{x: '2025-07-15 AM 9', y: 1}, {x: sample, y: 2}]}]},
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'time', time: {parser: 'YYYY-MM-DD A h'}}}
      }
    }, {canvas: {width: 400, height: 160}});

    try {
      const enParsed = chart.getDatasetMeta(0)._parsed[1].x;
      m.locale('x-p93-zh');
      const expectedZh = m(sample, 'YYYY-MM-DD A h').valueOf();
      expect(enParsed).not.toBe(expectedZh);
      chart.data.datasets[0].data = [{x: '2025-07-15 上午 9', y: 1}, {x: sample, y: 2}];
      chart.update('none');
      // RED on v1: ISO-only canary collided across en vs zh -> '2025-07-15 下午 3' stayed cached 12 hours off
      expect(chart.getDatasetMeta(0)._parsed[1].x).toBe(expectedZh);
    } finally {
      m.locale(prevLocale);
      releaseChart(chart);
    }
  });
});
