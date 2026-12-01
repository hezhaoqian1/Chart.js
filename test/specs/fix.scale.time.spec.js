describe('TimeScale and TimeSeriesScale bugfixes (null decimal, bounds: ticks, label font, offsetAfterAutoskip)', function() {
  it('T1: TimeSeriesScale.getDecimalForValue(null) and getPixelForValue(null) should return NaN while preserving epoch 0', function() {
    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [{
          data: [
            {x: '2020-01-01', y: 1},
            {x: '2020-01-02', y: 2},
            {x: '2020-01-05', y: 3}
          ]
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'timeseries'}}
      }
    }, {canvas: {width: 400, height: 200}});

    const scale = chart.scales.x;
    expect(scale.getDecimalForValue(null)).toBeNaN();
    expect(scale.getPixelForValue(null)).toBeNaN();
    expect(scale.getDecimalForValue(undefined)).toBeNaN();
    expect(scale.getDecimalForValue(NaN)).toBeNaN();
    releaseChart(chart);

    const epochChart = acquireChart({
      type: 'line',
      data: {
        datasets: [{
          data: [
            {x: -86400000, y: 1},
            {x: 0, y: 2},
            {x: 86400000, y: 3}
          ]
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'timeseries'}}
      }
    }, {canvas: {width: 400, height: 200}});

    const epochScale = epochChart.scales.x;
    expect(epochScale.getDecimalForValue(null)).toBeNaN();
    expect(epochScale.getDecimalForValue(0)).toBeCloseTo(0.5, 6);
    expect(Number.isFinite(epochScale.getPixelForValue(0))).toBe(true);
  });

  it('T1: line chart on timeseries should skip {x: null} points and break line segments', function() {
    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [{
          data: [
            {x: '2020-01-01', y: 10},
            {x: '2020-01-02', y: 15},
            {x: null, y: 20},
            {x: '2020-01-05', y: 30},
            {x: '2020-01-06', y: 35}
          ]
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'timeseries'}}
      }
    }, {canvas: {width: 400, height: 200}});

    const meta = chart.getDatasetMeta(0);
    expect(meta.data[2].x).toBeNaN();
    expect(meta.data[2].skip).toBe(true);
    expect(meta.dataset.segments.length).toBe(2);
    expect(meta.dataset.segments[0]).toEqual(expect.objectContaining({start: 0, end: 1}));
    expect(meta.dataset.segments[1]).toEqual(expect.objectContaining({start: 3, end: 4}));
  });

  it('T2: bounds: "ticks" should preserve explicit epoch min: 0 and max: 0', function() {
    const minChart = acquireChart({
      type: 'line',
      data: {
        datasets: [{data: [{x: 0, y: 1}, {x: 86400000, y: 2}]}]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'time', bounds: 'ticks', min: 0, time: {unit: 'week'}}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    expect(minChart.scales.x.min).toBe(0);
    expect(minChart.scales.x.getPixelForValue(0)).toBeCloseTo(minChart.scales.x.left, 1);
    releaseChart(minChart);

    const maxChart = acquireChart({
      type: 'line',
      data: {
        datasets: [{data: [{x: -86400000, y: 1}, {x: 0, y: 2}]}]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'time', bounds: 'ticks', max: 0, time: {unit: 'week'}}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    expect(maxChart.scales.x.max).toBe(0);
    expect(maxChart.scales.x.getPixelForValue(0)).toBeCloseTo(maxChart.scales.x.right, 1);
  });

  it('T2: bounds: "ticks" with a single timestamp should not collapse min === max to NaN pixels', function() {
    const t = +window.moment('2020-01-01T00:00:00');
    for (const type of ['time', 'timeseries']) {
      const chart = acquireChart({
        type: 'line',
        data: {
          labels: ['2020-01-01T00:00:00'],
          datasets: [{data: [5]}]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type, bounds: 'ticks', ticks: {source: 'labels'}}
          }
        }
      }, {canvas: {width: 400, height: 200}});

      const scale = chart.scales.x;
      const meta = chart.getDatasetMeta(0);
      expect(scale.min).toBeLessThan(scale.max);
      expect(scale.getDecimalForValue(t)).toBeCloseTo(0.5, 6);
      expect(Number.isFinite(scale.getPixelForValue(t))).toBe(true);
      expect(meta.data[0].skip).toBe(false);
      releaseChart(chart);
    }
  });

  it('T2: bounds: "ticks" should guard inverted or zero-span user bounds and empty timestamps', function() {
    const cases = [
      {
        labels: ['2020-01-01', '2020-01-02'],
        data: [1, 2],
        xOpts: {bounds: 'ticks', ticks: {source: 'labels'}, min: '2020-01-05'}
      },
      {
        labels: ['2020-01-05', '2020-01-06'],
        data: [1, 2],
        xOpts: {bounds: 'ticks', ticks: {source: 'labels'}, max: '2020-01-01'}
      },
      {
        labels: ['2020-01-01', '2020-01-05'],
        data: [1, 2],
        xOpts: {bounds: 'ticks', ticks: {source: 'labels'}, min: '2020-01-03', max: '2020-01-03'}
      }
    ];

    for (const tc of cases) {
      const chart = acquireChart({
        type: 'line',
        data: {labels: tc.labels, datasets: [{data: tc.data}]},
        options: {
          animation: false,
          responsive: false,
          scales: {x: Object.assign({type: 'time'}, tc.xOpts)}
        }
      }, {canvas: {width: 400, height: 200}});

      const scale = chart.scales.x;
      expect(scale.min).toBeLessThan(scale.max);
      expect(Number.isFinite(scale.getPixelForValue(scale.min))).toBe(true);
      releaseChart(chart);
    }

    const emptyChart = acquireChart({
      type: 'line',
      data: {labels: [], datasets: [{data: []}]},
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'time', bounds: 'ticks', ticks: {source: 'labels'}}}
      }
    }, {canvas: {width: 400, height: 200}});
    expect(emptyChart.scales.x.min).toBeLessThan(emptyChart.scales.x.max);
    expect(emptyChart.scales.x.ticks).toEqual([]);
  });

  it('T3: _getLabelSize should apply resolved tick font to ctx.font before measuring', function() {
    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [{data: [{x: '2020-01-01', y: 1}, {x: '2020-01-02', y: 2}]}]
      },
      options: {
        animation: false,
        responsive: false,
        plugins: {legend: {display: false}},
        scales: {
          x: {type: 'time', ticks: {maxRotation: 0, font: {size: 48, family: 'monospace'}}},
          y: {display: false}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    const scale = chart.scales.x;
    const label = '12:00:00.000 am';
    chart.ctx.font = '6px monospace';
    const size = scale._getLabelSize(label);

    const expectedFont = scale._resolveTickFontOptions(0).string;
    expect(chart.ctx.font).toContain('48px');
    chart.ctx.font = expectedFont;
    const expectedWidth = chart.ctx.measureText(label).width;
    expect(size.w).toBeCloseTo(expectedWidth, 2);
  });

  it('T3: auto time unit selection should ignore stale ctx.font left by y axis', function() {
    const data = [
      {x: '2020-01-01T00:00:00', y: 1},
      {x: '2020-01-03T00:00:00', y: 2}
    ];

    const bigXChart = acquireChart({
      type: 'line',
      data: {datasets: [{data}]},
      options: {
        animation: false,
        responsive: false,
        plugins: {legend: {display: false}},
        scales: {
          x: {type: 'time', ticks: {maxRotation: 0, font: {size: 60}}},
          y: {ticks: {font: {size: 8}}}
        }
      }
    }, {canvas: {width: 500, height: 200}});
    expect(bigXChart.scales.x._unit).toBe('day');
    releaseChart(bigXChart);

    const smallXChart = acquireChart({
      type: 'line',
      data: {datasets: [{data}]},
      options: {
        animation: false,
        responsive: false,
        plugins: {legend: {display: false}},
        scales: {
          x: {type: 'time', ticks: {maxRotation: 0, font: {size: 8}}},
          y: {ticks: {font: {size: 60}}}
        }
      }
    }, {canvas: {width: 500, height: 200}});
    expect(smallXChart.scales.x._unit).toBe('hour');
  });

  it('T4: TimeSeriesScale with offset and offsetAfterAutoskip should recompute _offsets from auto-skipped ticks', function() {
    const data = [];
    const base = +window.moment('2020-01-01T00:00:00');
    for (let i = 0; i < 40; i++) {
      data.push({x: base + i * 86400000, y: i + 1});
    }

    const chart = acquireChart({
      type: 'bar',
      data: {datasets: [{data}]},
      options: {
        animation: false,
        responsive: false,
        plugins: {legend: {display: false}},
        scales: {
          x: {
            type: 'timeseries',
            offset: true,
            offsetAfterAutoskip: true,
            ticks: {source: 'data', autoSkip: true, maxRotation: 0}
          },
          y: {display: false}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    const noAutoChart = acquireChart({
      type: 'bar',
      data: {datasets: [{data}]},
      options: {
        animation: false,
        responsive: false,
        plugins: {legend: {display: false}},
        scales: {
          x: {
            type: 'timeseries',
            offset: true,
            offsetAfterAutoskip: false,
            ticks: {source: 'data', autoSkip: true, maxRotation: 0}
          },
          y: {display: false}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    const scale = chart.scales.x;
    const ticks = scale.ticks;
    expect(ticks.length).toBeLessThan(20);
    expect(ticks.length).toBeGreaterThanOrEqual(2);

    const limit = ticks.length < 3 ? 0.5 : 0.25;
    const expectedStart = Math.min(
      (scale.getDecimalForValue(+ticks[1].value) - scale.getDecimalForValue(+ticks[0].value)) / 2,
      limit
    );
    const expectedEnd = Math.min(
      (scale.getDecimalForValue(+ticks[ticks.length - 1].value) - scale.getDecimalForValue(+ticks[ticks.length - 2].value)) / 2,
      limit
    );

    expect(scale._offsets.start).toBeCloseTo(expectedStart, 6);
    expect(scale._offsets.end).toBeCloseTo(expectedEnd, 6);
    expect(scale._offsets.start).toBeGreaterThan(noAutoChart.scales.x._offsets.start * 2);
  });

  it('T4: offsetAfterAutoskip with reverse: true should compute positive offsets on both time and timeseries scales', function() {
    const data = [];
    const base = +window.moment('2020-01-01T00:00:00');
    for (let i = 0; i < 40; i++) {
      data.push({x: base + i * 86400000, y: i + 1});
    }

    for (const type of ['time', 'timeseries']) {
      const chart = acquireChart({
        type: 'bar',
        data: {datasets: [{data}]},
        options: {
          animation: false,
          responsive: false,
          plugins: {legend: {display: false}},
          scales: {
            x: {
              type,
              reverse: true,
              offset: true,
              offsetAfterAutoskip: true,
              ticks: {source: 'data', autoSkip: true, maxRotation: 0}
            },
            y: {display: false}
          }
        }
      }, {canvas: {width: 400, height: 200}});

      const scale = chart.scales.x;
      const asc = scale.ticks.map(t => +t.value).reverse();
      expect(asc.length).toBeLessThan(20);
      expect(asc.length).toBeGreaterThanOrEqual(2);
      expect(asc[0]).toBeLessThan(asc[asc.length - 1]);

      const limit = asc.length < 3 ? 0.5 : 0.25;
      const expectedStart = Math.min(
        (scale.getDecimalForValue(asc[1]) - scale.getDecimalForValue(asc[0])) / 2,
        limit
      );
      const expectedEnd = Math.min(
        (scale.getDecimalForValue(asc[asc.length - 1]) - scale.getDecimalForValue(asc[asc.length - 2])) / 2,
        limit
      );

      expect(scale._offsets.start).toBeGreaterThan(0);
      expect(scale._offsets.end).toBeGreaterThan(0);
      expect(scale._offsets.start).toBeCloseTo(expectedStart, 6);
      expect(scale._offsets.end).toBeCloseTo(expectedEnd, 6);
      releaseChart(chart);
    }
  });

  it('T4: TimeSeriesScale.afterAutoSkip() should not rebuild _table via buildLookupTable', function() {
    const data = [];
    const base = +window.moment('2020-01-01T00:00:00');
    for (let i = 0; i < 40; i++) {
      data.push({x: base + i * 86400000, y: i + 1});
    }

    const chart = acquireChart({
      type: 'bar',
      data: {datasets: [{data}]},
      options: {
        animation: false,
        responsive: false,
        plugins: {legend: {display: false}},
        scales: {
          x: {
            type: 'timeseries',
            offset: true,
            offsetAfterAutoskip: true,
            ticks: {source: 'data', autoSkip: true, maxRotation: 0}
          },
          y: {display: false}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    const scale = chart.scales.x;
    const tableBefore = scale._table;
    const spy = vi.spyOn(scale, 'buildLookupTable');

    scale.afterAutoSkip();
    expect(spy).toHaveBeenCalledTimes(0);
    expect(scale._table).toBe(tableBefore);

    spy.mockClear();
    scale.update(400, 200);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
