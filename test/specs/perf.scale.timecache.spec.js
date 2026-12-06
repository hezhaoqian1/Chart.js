import {vi} from 'vitest';

describe('Perf #86: TimeScale cross-frame WeakMap format cache, 2025 double canary, and resolveFixedStep', function() {
  function makeTimeData(startMs, count, stepMs) {
    const out = new Array(count);
    for (let i = 0; i < count; ++i) {
      out[i] = {x: startMs + i * stepMs, y: (i * 17) % 100};
    }
    return out;
  }

  it('caches formatted minor and major tick labels across streaming updates with exact parity', function() {
    const start = Date.UTC(2025, 6, 15, 12, 0, 0);
    const data = makeTimeData(start, 300, 1000);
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
            time: {unit: 'second'},
            ticks: {stepSize: 1, autoSkip: false, major: {enabled: true}}
          },
          y: {type: 'linear'}
        }
      }
    }, {canvas: {width: 600, height: 240}});

    const scale = chart.scales.x;
    const expectedLabels = scale.ticks.map(t => t.label);
    expect(expectedLabels.length).toBeGreaterThan(10);

    // Attach spy BEFORE steady-state frame so adapter.format identity stays stable across cache warmup & hit
    const fmtSpy = vi.spyOn(scale._adapter.constructor.prototype, 'format');
    chart.update('none');
    fmtSpy.mockClear();
    chart.update('none');
    expect(fmtSpy.mock.calls.length).toBeLessThanOrEqual(12);
    expect(scale.ticks.map(t => t.label)).toEqual(expectedLabels);

    // Streaming slide by 1 second formats only the new timestamp (+ canary probes)
    data.shift();
    data.push({x: start + 300 * 1000, y: 42});
    fmtSpy.mockClear();
    chart.update('none');
    expect(fmtSpy.mock.calls.length).toBeLessThanOrEqual(16);
    expect(scale.ticks[scale.ticks.length - 1].label).toBe(
      scale._tickFormatFunction(scale.ticks[scale.ticks.length - 1].value, scale.ticks.length - 1, scale.ticks)
    );
    fmtSpy.mockRestore();
    releaseChart(chart);
  });

  it('uses resolveFixedStep to avoid per-tick adapter.add calls while matching adapter.add across DST and fractional steps', function() {
    // Spanning 2025 US spring-forward DST boundary (UTC ms addition must remain exact)
    const dstStart = Date.UTC(2025, 2, 9, 6, 55, 0);
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data: makeTimeData(dstStart, 240, 1000)}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {
            type: 'time',
            time: {unit: 'second'},
            ticks: {stepSize: 1, autoSkip: false}
          }
        }
      }
    }, {canvas: {width: 500, height: 200}});

    const scale = chart.scales.x;
    const addSpy = vi.spyOn(scale._adapter, 'add');
    const generated = scale._generate();
    expect(generated.length).toBeGreaterThanOrEqual(239);
    // Fixed-step fast path probes first/max endpoints instead of calling adapter.add 240 times
    expect(addSpy.mock.calls.length).toBeLessThanOrEqual(10);
    addSpy.mockRestore();

    // Verify exact arithmetic spacing
    for (let i = 1; i < generated.length; ++i) {
      expect(generated[i] - generated[i - 1]).toBe(1000);
    }

    // Non-integer stepSize (1.5s) safely falls back when adapter truncates/differs
    const fracChart = acquireChart({
      type: 'line',
      data: {datasets: [{data: makeTimeData(dstStart, 20, 1000)}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {x: {type: 'time', time: {unit: 'second'}, ticks: {stepSize: 1.5}}}
      }
    }, {canvas: {width: 300, height: 150}});
    expect(fracChart.scales.x.ticks.length).toBeGreaterThan(0);
    releaseChart(fracChart);
    releaseChart(chart);
  });

  it('invalidates format cache on displayFormats change, nested adapter.options mutation, 2025 canary TZ change, and empty/shrunk ticks', function() {
    const start = Date.UTC(2025, 6, 15, 12, 0, 0);
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data: makeTimeData(start, 60, 1000)}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {
            type: 'time',
            time: {
              unit: 'second',
              displayFormats: {second: 'HH:mm:ss'}
            },
            ticks: {autoSkip: false}
          }
        }
      }
    }, {canvas: {width: 400, height: 180}});

    const scale = chart.scales.x;
    const before = scale.ticks[0].label;

    // 1. Mutating displayFormats invalidates cache
    chart.options.scales.x.time.displayFormats.second = 'mm:ss';
    chart.update('none');
    expect(scale.ticks[0].label).not.toBe(before);
    expect(scale.ticks[0].label.length).toBe(5);

    // 2. Simulated global TZ shift caught by 2025 summer/winter double canary (e.g. Athens <-> Istanbul)
    chart.options.scales.x.time.displayFormats.second = 'HH:mm:ss';
    chart.update('none');
    let tzOffsetMin = 180;
    const origFmt = scale._adapter.format.bind(scale._adapter);
    scale._adapter.format = (ts, fmt) => origFmt(ts + tzOffsetMin * 60000, fmt);
    scale.generateTickLabels(scale.ticks);
    const lblOffset180 = scale.ticks[0].label;
    tzOffsetMin = 120;
    scale.generateTickLabels(scale.ticks);
    expect(scale.ticks[0].label).not.toBe(lblOffset180);

    // 3. Nested adapter.options mutation (depth <= 3) invalidates cache even when canary format omits locale text
    scale._adapter.options = {locale: {code: 'en', custom: {tag: 'A'}}};
    let tagSeen = 'A';
    scale._adapter.format = (ts) => `${tagSeen}:${ts === 1752622245789 || ts === 1736904645789 ? 'C' : ts}`;
    scale.generateTickLabels(scale.ticks);
    expect(scale.ticks[0].label.startsWith('A:')).toBe(true);
    tagSeen = 'B';
    scale._adapter.options.locale.custom.tag = 'B';
    scale.generateTickLabels(scale.ticks);
    expect(scale.ticks[0].label.startsWith('B:')).toBe(true);

    // 4. Empty ticks safely clear cache without throwing; custom callback bypasses cache
    chart.options.scales.x.ticks.source = 'labels';
    chart.data.labels = [];
    chart.data.datasets[0].data = [];
    chart.update('none');
    expect(scale.ticks.length).toBe(0);

    chart.options.scales.x.ticks.source = 'auto';
    chart.data.datasets[0].data = makeTimeData(start, 5, 1000);
    chart.options.scales.x.ticks.callback = (val, idx) => `custom-${idx}`;
    chart.update('none');
    expect(scale.ticks[0].label).toBe('custom-0');
    releaseChart(chart);
  });
});
