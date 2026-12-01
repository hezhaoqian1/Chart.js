describe('Plugin.decimation LTTB non-finite gaps, fractional width, and lifecycle fixes', function() {
  function createLttbChart(data, extraOptions, extraConfig, datasetExtra) {
    return acquireChart({
      type: 'line',
      data: {
        datasets: [Object.assign({
          data
        }, datasetExtra)]
      },
      options: Object.assign({
        animation: false,
        parsing: false,
        responsive: false,
        scales: {
          x: {type: 'linear'}
        },
        plugins: {
          decimation: {
            enabled: true,
            algorithm: 'lttb',
            threshold: 10,
            samples: 6
          }
        }
      }, extraOptions)
    }, extraConfig || {
      canvas: {width: 50, height: 50}
    });
  }

  it('should not throw TypeError or emit duplicates when lookahead buckets contain NaN or undefined y gaps', function() {
    const rawData = [];
    for (let i = 0; i < 40; i++) {
      rawData.push({x: i, y: 10});
    }
    // Poison lookahead bucket 0 and an interior bucket with NaN and undefined y
    rawData[12].y = NaN;
    rawData[22].y = undefined;
    rawData[5].y = 500;
    rawData[30].y = -400;

    let chart;
    expect(() => {
      chart = createLttbChart(rawData);
    }).not.toThrow();

    const decimated = chart.data.datasets[0].data;
    expect(decimated.length).toBe(6);
    expect(decimated[0]).toEqual(rawData[0]);
    expect(decimated[5]).toEqual(rawData[39]);
    expect(decimated.some(p => p.y === 500)).toBe(true);
    expect(decimated.some(p => p.y === -400)).toBe(true);
    for (let i = 1; i < decimated.length; i++) {
      expect(decimated[i].x).toBeGreaterThan(decimated[i - 1].x);
    }
  });

  it('should handle an all-gap interior bucket without throwing or poisoning subsequent buckets', function() {
    const rawData = [];
    for (let i = 0; i < 42; i++) {
      rawData.push({x: i, y: 10});
    }
    // Wipe out an entire middle bucket (indices 11..20)
    for (let i = 11; i <= 20; i++) {
      rawData[i].y = i % 2 === 0 ? NaN : null;
    }
    rawData[33].y = 800;

    let chart;
    expect(() => {
      chart = createLttbChart(rawData);
    }).not.toThrow();

    const decimated = chart.data.datasets[0].data;
    expect(decimated.length).toBe(6);
    expect(decimated.every(p => p !== undefined)).toBe(true);
    expect(decimated.some(p => p.y === 800)).toBe(true);
    for (let i = 1; i < decimated.length; i++) {
      expect(decimated[i].x).toBeGreaterThan(decimated[i - 1].x);
    }
  });

  it('should ignore y: null gaps instead of coercing them to 0 and picking them over real spikes', function() {
    const rawData = [];
    for (let i = 0; i < 40; i++) {
      rawData.push({x: i, y: 1000});
    }
    // In bucket 1 (around indices 1..10): null gap vs real spike 1150
    rawData[4].y = null;
    rawData[6].y = 1150;

    const chart = createLttbChart(rawData);
    const decimated = chart.data.datasets[0].data;
    expect(decimated.length).toBe(6);
    expect(decimated[1]).toEqual({x: 6, y: 1150});
  });

  it('should handle non-finite or null data[start].y cleanly without coercing to 0 or throwing', function() {
    const rawData = [];
    for (let i = 0; i < 40; i++) {
      rawData.push({x: i, y: 1000});
    }
    rawData[0].y = NaN;
    rawData[15].y = 1300;
    rawData[25].y = 700;

    let chart;
    expect(() => {
      chart = createLttbChart(rawData);
    }).not.toThrow();

    const decimated = chart.data.datasets[0].data;
    expect(decimated.length).toBe(6);
    expect(decimated[0]).toEqual(rawData[0]);
    expect(decimated.some(p => p.y === 1300)).toBe(true);
    expect(decimated.some(p => p.y === 700)).toBe(true);
  });

  it('should floor fractional responsive chart.width when options.samples is omitted', function() {
    const rawData = [];
    for (let i = 0; i < 250; i++) {
      rawData.push({x: i, y: 10});
    }
    rawData[246].y = 600;

    const chart = createLttbChart(rawData, {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        decimation: {
          enabled: true,
          algorithm: 'lttb',
          threshold: 20
        }
      }
    }, {
      wrapper: {style: 'width: 50.8px; height: 100px; position: relative;'}
    });

    const wrapper = chart.$test.wrapper;
    try {
      expect(chart.width).toBeCloseTo(50.8, 1);
      const decimated = chart.data.datasets[0].data;
      expect(decimated.length).toBe(50);
      expect(decimated[decimated.length - 1]).toEqual(rawData[249]);
      expect(decimated[decimated.length - 2].x).toBeLessThan(249);
      expect(decimated.some(p => p.y === 600)).toBe(true);
      for (let i = 1; i < decimated.length; i++) {
        expect(decimated[i].x).toBeGreaterThan(decimated[i - 1].x);
      }
    } finally {
      if (wrapper.parentNode) {
        wrapper.remove();
      }
    }
  });

  it('should handle collapsed width 0, count <= 2, and samples <= 2 without duplicates or NaN', function() {
    const single = [{x: 5, y: 42}];
    const chart1 = createLttbChart(single, {
      plugins: {
        decimation: {
          enabled: true,
          algorithm: 'lttb'
        }
      }
    }, {
      canvas: {width: 0, height: 0}
    });
    expect(chart1.data.datasets[0].data).toEqual([{x: 5, y: 42}]);
    releaseChart(chart1);

    const many = [];
    for (let i = 0; i < 20; i++) {
      many.push({x: i, y: i * 2});
    }
    for (const samples of [1, 2, 2.5]) {
      const chart2 = createLttbChart(many, {
        plugins: {
          decimation: {
            enabled: true,
            algorithm: 'lttb',
            threshold: 5,
            samples
          }
        }
      });
      expect(chart2.data.datasets[0].data).toEqual([many[0], many[19]]);
      releaseChart(chart2);
    }
  });

  it('should handle dataset.data = null on initial create and after decimation without throwing or resurrecting stale data', function() {
    let initChart;
    expect(() => {
      initChart = createLttbChart(null);
    }).not.toThrow();
    expect(initChart.data.datasets[0].data).toEqual([]);
    releaseChart(initChart);

    const rawData = [];
    for (let i = 0; i < 30; i++) {
      rawData.push({x: i, y: i});
    }
    const chart = createLttbChart(rawData, {
      plugins: {
        decimation: {
          enabled: true,
          algorithm: 'lttb',
          threshold: 2,
          samples: 5
        }
      }
    });
    expect(chart.data.datasets[0].data.length).toBe(5);

    chart.data.datasets[0].data = null;
    expect(() => chart.update('none')).not.toThrow();
    expect(chart.data.datasets[0]._decimated).toBeUndefined();
    expect(chart.data.datasets[0]._data).toBeUndefined();
    expect(chart.data.datasets[0].data).toEqual([]);
  });

  it('should restore raw dataset.data when config changes disqualify decimation', function() {
    const switches = [
      (chart) => {
        chart.options.parsing = true;
      },
      (chart) => {
        chart.data.datasets[0].indexAxis = 'y';
      },
      (chart) => {
        chart.options.scales.x.type = 'category';
      }
    ];

    for (const applySwitch of switches) {
      const rawData = [];
      for (let i = 0; i < 30; i++) {
        rawData.push({x: i, y: i + 1});
      }
      const chart = createLttbChart(rawData);
      expect(chart.data.datasets[0].data.length).toBe(6);

      applySwitch(chart);
      chart.update('none');

      expect(chart.data.datasets[0]._decimated).toBeUndefined();
      expect(chart.data.datasets[0]._data).toBeUndefined();
      expect(chart.data.datasets[0].data).toBe(rawData);
      releaseChart(chart);
    }
  });

  it('should respect per-dataset parsing option when deciding whether to decimate', function() {
    const rawData = [];
    for (let i = 0; i < 30; i++) {
      rawData.push({x: i, y: i});
    }
    // Global parsing defaults to true, dataset overrides parsing: false -> should decimate
    const dsFalseChart = createLttbChart(rawData, {parsing: true}, null, {parsing: false});
    expect(dsFalseChart.data.datasets[0].data.length).toBe(6);
    releaseChart(dsFalseChart);

    // Global parsing is false, dataset overrides custom parsing keys -> should NOT decimate
    const customData = [];
    for (let i = 0; i < 30; i++) {
      customData.push({t: i, v: i * 10});
    }
    const dsObjChart = createLttbChart(customData, {parsing: false}, null, {
      parsing: {xAxisKey: 't', yAxisKey: 'v'}
    });
    expect(dsObjChart.data.datasets[0]._decimated).toBeUndefined();
    expect(dsObjChart.data.datasets[0].data.length).toBe(30);
  });
});
