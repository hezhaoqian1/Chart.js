describe('Perf #92: TimeScale tick pipeline v2 (numeric Maps, binary-search majors, fractional-ms fixedStep, P2 hardenings)', function() {
  function makeTimeData(startMs, count, stepMs) {
    const out = new Array(count);
    for (let i = 0; i < count; ++i) {
      out[i] = {x: startMs + i * stepMs, y: (i * 11) % 100};
    }
    return out;
  }

  it('keeps resolveFixedStep active on fractional-ms max bounds instead of calling adapter.add per tick', function() {
    const start = Date.UTC(2025, 6, 15, 12, 0, 0);
    const data = makeTimeData(start, 200, 50);
    data.push({x: start + 10000.5, y: 42});
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {
            type: 'time',
            time: {unit: 'millisecond'},
            min: start,
            max: start + 10000.5,
            ticks: {stepSize: 10}
          }
        }
      }
    }, {canvas: {width: 500, height: 180}});

    try {
      const scale = chart.scales.x;
      const origAdd = scale._adapter.add.bind(scale._adapter);
      // Simulate adapters (like Luxon) that truncate fractional .5 ms inputs on add()
      const addSpy = vi.spyOn(scale._adapter, 'add').mockImplementation((t, amount, unit) => origAdd(Math.trunc(t), amount, unit));
      const generated = scale._generate();
      expect(generated.length).toBeGreaterThanOrEqual(1000);
      // RED before patch: unaligned max (start + 10000.5) truncates -> resolveFixedStep fails -> >1000 adapter.add calls
      expect(addSpy.mock.calls.length).toBeLessThanOrEqual(10);
      expect(generated[0]).toBe(start);
      expect(generated[generated.length - 1]).toBe(start + 10000);
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });

  it('bails cleanly on non-plain Intl.DateTimeFormat displayFormats and throwing datetime/major canaries', function() {
    const start = Date.UTC(2025, 6, 15, 12, 34, 0);
    const fmtSec = new Intl.DateTimeFormat('en-US', {second: '2-digit', timeZone: 'UTC'});
    const fmtMin = new Intl.DateTimeFormat('en-US', {hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC'});
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data: [{x: start, y: 1}, {x: start + 1000, y: 2}]}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {
            type: 'time',
            time: {unit: 'second'},
            ticks: {stepSize: 1, autoSkip: false, major: {enabled: true}}
          }
        }
      }
    }, {canvas: {width: 400, height: 160}});

    try {
      const scale = chart.scales.x;
      const origFmt = scale._adapter.format.bind(scale._adapter);
      const fmtSpy = vi.spyOn(scale._adapter, 'format').mockImplementation((t, f) => {
        if (f instanceof Intl.DateTimeFormat) {
          return f.format(new Date(t));
        }
        return origFmt(t, f);
      });
      scale.options.time.displayFormats = {second: fmtSec, minute: fmtMin};
      const tFirst = [{value: start, major: false}];
      scale.generateTickLabels(tFirst);
      // Non-plain Intl.DateTimeFormat must bail out before running canary format calls
      expect(fmtSpy.mock.calls.length).toBe(1);
      scale.options.time.displayFormats = {second: fmtMin, minute: fmtSec};
      const tSecond = [{value: start, major: false}, {value: start, major: true}];
      scale.generateTickLabels(tSecond);
      // RED before patch: both Intl.DateTimeFormat instances collide via JSON.stringify '{}'
      const expectedSec = fmtSec.format(new Date(start));
      const expectedMin = fmtMin.format(new Date(start));
      expect(expectedSec).not.toBe(expectedMin);
      expect(tFirst[0].label).toBe(expectedSec);
      expect(tSecond[0].label).toBe(expectedMin);
      expect(tSecond[1].label).toBe(expectedSec);

      // Throwing date-fns-style displayFormats.datetime token must fall back uncached instead of throwing
      scale.options.time.displayFormats = {second: 'ss', datetime: 'YYYY-BAD'};
      scale._majorUnit = undefined;
      vi.restoreAllMocks();
      vi.spyOn(scale._adapter, 'format').mockImplementation((t, f) => {
        if (f === 'YYYY-BAD') {
          throw new RangeError('Invalid token YYYY');
        }
        return 'S:' + t;
      });
      const t2 = [{value: start, major: false}];
      expect(() => scale.generateTickLabels(t2)).not.toThrow();
      expect(t2[0].label).toBe('S:' + start);
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });

  it('preserves major tick flags on ascending and duplicate normalized timestamps', function() {
    const start = Date.UTC(2025, 6, 15, 12, 0, 0);
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data: makeTimeData(start, 180, 1000)}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {
            type: 'time',
            time: {unit: 'second'},
            ticks: {stepSize: 1, autoSkip: false, major: {enabled: true}}
          }
        }
      }
    }, {canvas: {width: 500, height: 160}});

    try {
      const scale = chart.scales.x;
      const majors = scale.ticks.filter(t => t.major).map(t => t.value);
      expect(majors).toContain(start);
      expect(majors).toContain(start + 60000);
      expect(majors).toContain(start + 120000);

      // Duplicate timestamps with normalized: true mark last occurrence (matching Map.set)
      chart.options.scales.x.ticks.source = 'labels';
      chart.options.normalized = true;
      chart.data.labels = [start, start + 60000, start + 60000, start + 90000];
      chart.update('none');
      const dupTicks = scale.ticks;
      expect(dupTicks[1].major).toBe(false);
      expect(dupTicks[2].major).toBe(true);
    } finally {
      releaseChart(chart);
    }
  });

  it('does not alias minorMap and majorMap when toggling major.enabled with datetime === major format', function() {
    const start = Date.UTC(2025, 6, 15, 12, 0, 0);
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data: [{x: start, y: 1}, {x: start + 1000, y: 2}]}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {
            type: 'time',
            time: {
              unit: 'second',
              displayFormats: {second: 'ss', minute: 'HH:mm', datetime: 'HH:mm'}
            },
            ticks: {stepSize: 1, autoSkip: false, major: {enabled: false}}
          }
        }
      }
    }, {canvas: {width: 400, height: 160}});

    try {
      const scale = chart.scales.x;
      const expectedMinor = scale._adapter.format(start, 'ss');
      const expectedMajor = scale._adapter.format(start, 'HH:mm');
      expect(expectedMinor).not.toBe(expectedMajor);
      expect(scale.ticks[0].label).toBe(expectedMinor);

      chart.options.scales.x.ticks.major.enabled = true;
      chart.update('none');
      // RED on v1 patch: sig collision kept entry.majorMap === entry.minorMap, serving stale minor label
      expect(scale.ticks[0].major).toBe(true);
      expect(scale.ticks[0].label).toBe(expectedMajor);

      // Re-rendering minor tick at same timestamp must still return minor format (uncorrupted minorMap)
      const checkMinor = [{value: start, major: false}];
      scale.generateTickLabels(checkMinor);
      expect(checkMinor[0].label).toBe(expectedMinor);
    } finally {
      releaseChart(chart);
    }
  });
});
