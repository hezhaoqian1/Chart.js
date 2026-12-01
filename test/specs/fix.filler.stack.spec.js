describe('Plugin.filler stack sub-epsilon, array interpolation, styled segments, and scatter fixes', function() {
  const RED = 'rgba(255, 0, 0, 1)';
  const BLUE = 'rgba(0, 0, 255, 1)';

  function samplePixel(chart, xVal, yVal) {
    const dpr = chart.currentDevicePixelRatio || 1;
    const x = Math.round(chart.scales.x.getPixelForValue(xVal) * dpr);
    const y = Math.round(chart.scales.y.getPixelForValue(yVal) * dpr);
    const d = chart.ctx.getImageData(x, y, 1, 1).data;
    return [d[0], d[1], d[2], d[3]];
  }

  function expectRed(rgba) {
    expect(rgba[0]).toBeGreaterThan(240);
    expect(rgba[1]).toBeLessThan(15);
    expect(rgba[2]).toBeLessThan(15);
    expect(rgba[3]).toBeGreaterThan(240);
  }

  function expectBlue(rgba) {
    expect(rgba[0]).toBeLessThan(15);
    expect(rgba[1]).toBeLessThan(15);
    expect(rgba[2]).toBeGreaterThan(240);
    expect(rgba[3]).toBeGreaterThan(240);
  }

  function createStackedChart(type, datasets, extraOptions) {
    return acquireChart({
      type,
      data: {datasets},
      options: Object.assign({
        animation: false,
        responsive: false,
        parsing: false,
        plugins: {
          legend: {display: false},
          tooltip: {enabled: false}
        },
        elements: {
          point: {radius: 0},
          line: {borderWidth: 0}
        },
        scales: {
          x: {type: 'linear', min: 0, max: 1.2e9, display: false},
          y: {type: 'linear', stacked: true, min: 0, max: 30, display: false}
        }
      }, extraOptions)
    }, {
      canvas: {width: 500, height: 300}
    });
  }

  it('should render stacked area fill when datasets are offset by +1ms or -1ms (<= 1e-6 px)', function() {
    for (const offset of [1, -1]) {
      const chart = createStackedChart('line', [
        {
          fill: 'stack',
          backgroundColor: RED,
          data: [{x: 0, y: 10}, {x: 6e8, y: 10}, {x: 1.2e9, y: 10}]
        },
        {
          fill: 'stack',
          backgroundColor: BLUE,
          // x = 6e8 + offset does not share a stack bucket with dataset 0, so y: 20 keeps top at y = 20
          data: [{x: 0, y: 10}, {x: 6e8 + offset, y: 20}, {x: 1.2e9, y: 10}]
        }
      ]);

      expectRed(samplePixel(chart, 3e8, 5));
      expectRed(samplePixel(chart, 9e8, 5));
      expectBlue(samplePixel(chart, 3e8, 15));
      expectBlue(samplePixel(chart, 9e8, 15));
      releaseChart(chart);
    }
  });

  it('should render stacked area fill when consecutive points are <= 1e-6 px apart', function() {
    const chart = createStackedChart('line', [
      {
        fill: 'stack',
        backgroundColor: RED,
        data: [{x: 0, y: 10}, {x: 6e8, y: 10}, {x: 6e8 + 1, y: 10}, {x: 1.2e9, y: 10}]
      },
      {
        fill: 'stack',
        backgroundColor: BLUE,
        data: [{x: 0, y: 10}, {x: 6e8, y: 10}, {x: 6e8 + 1, y: 10}, {x: 1.2e9, y: 10}]
      }
    ]);

    expectRed(samplePixel(chart, 3e8, 5));
    expectRed(samplePixel(chart, 9e8, 5));
    expectBlue(samplePixel(chart, 3e8, 15));
    expectBlue(samplePixel(chart, 9e8, 15));
  });

  it('should handle sub-epsilon gap in lower stacked dataset without losing upper fill', function() {
    const chart = createStackedChart('line', [
      {
        fill: 'stack',
        backgroundColor: RED,
        spanGaps: false,
        data: [
          {x: 0, y: 10},
          {x: 6e8, y: 10},
          {x: 6e8 + 0.5, y: NaN},
          {x: 6e8 + 1, y: 10},
          {x: 1.2e9, y: 10}
        ]
      },
      {
        fill: 'stack',
        backgroundColor: BLUE,
        data: [
          {x: 0, y: 10},
          {x: 6e8, y: 10},
          {x: 6e8 + 1, y: 10},
          {x: 1.2e9, y: 10}
        ]
      }
    ]);

    expectRed(samplePixel(chart, 3e8, 5));
    expectRed(samplePixel(chart, 9e8, 5));
    expectBlue(samplePixel(chart, 3e8, 15));
    expectBlue(samplePixel(chart, 9e8, 15));
  });

  it('should not vanish or punch a triangular spike through lower dataset with dynamic segment styling', function() {
    const chart = createStackedChart('line', [
      {
        fill: false,
        borderWidth: 1,
        segment: {
          borderColor: (ctx) => ctx.p0DataIndex < 2 ? 'rgb(200, 0, 0)' : 'rgb(180, 20, 0)'
        },
        data: [
          {x: 0, y: 10},
          {x: 25, y: 10},
          {x: 50, y: 10},
          {x: 75, y: 10},
          {x: 100, y: 10}
        ]
      },
      {
        fill: 'stack',
        backgroundColor: BLUE,
        data: [
          {x: 0, y: 10},
          {x: 25, y: 10},
          {x: 50, y: 10},
          {x: 75, y: 10},
          {x: 100, y: 10}
        ]
      }
    ], {
      scales: {
        x: {type: 'linear', min: 0, max: 100, display: false},
        y: {type: 'linear', stacked: true, min: 0, max: 30, display: false}
      }
    });

    // Upper band must stay blue across the style-split vertex at x=50
    expectBlue(samplePixel(chart, 25, 15));
    expectBlue(samplePixel(chart, 50, 15));
    expectBlue(samplePixel(chart, 60, 15));
    expectBlue(samplePixel(chart, 75, 15));
    // Region below dataset 0 (y=0..10) must remain completely unfilled (no triangular blue wedge to scale.bottom!)
    expect(samplePixel(chart, 55, 2)[3]).toBe(0);
    expect(samplePixel(chart, 55, 5)[3]).toBe(0);
    expect(samplePixel(chart, 60, 5)[3]).toBe(0);
    expect(samplePixel(chart, 45, 5)[3]).toBe(0);
  });

  it('should unwrap Array returns from line.interpolate in both fill: "stack" and fill: "-1"', function() {
    const stackChart = createStackedChart('line', [
      {
        fill: 'stack',
        backgroundColor: RED,
        data: [{x: 0, y: 10}, {x: 80, y: 10}, {x: 20, y: 10}, {x: 100, y: 10}]
      },
      {
        fill: 'stack',
        backgroundColor: BLUE,
        data: [{x: 0, y: 10}, {x: 50, y: 20}, {x: 100, y: 10}]
      }
    ], {
      scales: {
        x: {type: 'linear', min: 0, max: 100, display: false},
        y: {type: 'linear', stacked: true, min: 0, max: 30, display: false}
      }
    });

    expectBlue(samplePixel(stackChart, 25, 15));
    expectBlue(samplePixel(stackChart, 75, 15));
    releaseChart(stackChart);

    // Non-monotonic target line + fill: '-1' exercises interpolatedLineTo()
    const relChart = createStackedChart('line', [
      {
        fill: false,
        data: [{x: 0, y: 10}, {x: 80, y: 10}, {x: 20, y: 10}, {x: 100, y: 10}]
      },
      {
        fill: '-1',
        backgroundColor: BLUE,
        data: [{x: 30, y: 20}, {x: 70, y: 20}]
      }
    ], {
      scales: {
        x: {type: 'linear', min: 0, max: 100, display: false},
        y: {type: 'linear', stacked: false, min: 0, max: 30, display: false}
      }
    });

    const lineToSpy = vi.spyOn(relChart.ctx, 'lineTo');
    try {
      relChart.draw();
      const nonFiniteCalls = lineToSpy.mock.calls.filter(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y));
      expect(nonFiniteCalls).toEqual([]);
      expectBlue(samplePixel(relChart, 50, 15));
    } finally {
      lineToSpy.mockRestore();
    }
  });

  it('should stack fill: "stack" properly on scatter charts with showLine: true and ignore showLine: false datasets', function() {
    // Use fill: false on dataset 0 so any erroneous blue overpaint into [0..10] is immediately visible
    const chart = createStackedChart('scatter', [
      {
        showLine: true,
        fill: false,
        data: [{x: 0, y: 10}, {x: 50, y: 10}, {x: 100, y: 10}]
      },
      {
        showLine: true,
        fill: 'stack',
        backgroundColor: BLUE,
        data: [{x: 0, y: 10}, {x: 50, y: 10}, {x: 100, y: 10}]
      }
    ], {
      scales: {
        x: {type: 'linear', min: 0, max: 100, display: false},
        y: {type: 'linear', stacked: true, min: 0, max: 30, display: false}
      }
    });

    expect(samplePixel(chart, 50, 5)[3]).toBe(0);
    expectBlue(samplePixel(chart, 50, 15));
    releaseChart(chart);

    // Lower scatter dataset with showLine: false (meta.dataset === null) must not throw
    const mixedChart = createStackedChart('scatter', [
      {
        showLine: false,
        data: [{x: 0, y: 10}, {x: 50, y: 10}, {x: 100, y: 10}]
      },
      {
        showLine: true,
        fill: 'stack',
        backgroundColor: BLUE,
        data: [{x: 0, y: 10}, {x: 50, y: 10}, {x: 100, y: 10}]
      }
    ], {
      scales: {
        x: {type: 'linear', min: 0, max: 100, display: false},
        y: {type: 'linear', stacked: true, min: 0, max: 30, display: false}
      }
    });

    expectBlue(samplePixel(mixedChart, 50, 5));
    expectBlue(samplePixel(mixedChart, 50, 15));
  });

  it('should preserve !meta.hidden exclusion during chart.hide(0) hide animation on stacked charts', function() {
    const chart = createStackedChart('line', [
      {
        fill: 'stack',
        backgroundColor: RED,
        data: [{x: 0, y: 10}, {x: 50, y: 10}, {x: 100, y: 10}]
      },
      {
        fill: 'stack',
        backgroundColor: BLUE,
        data: [{x: 0, y: 10}, {x: 50, y: 10}, {x: 100, y: 10}]
      }
    ], {
      animation: {duration: 200},
      scales: {
        x: {type: 'linear', min: 0, max: 100, display: false},
        y: {type: 'linear', stacked: true, min: 0, max: 30, display: false}
      }
    });

    chart.stop();
    chart.hide(0);
    const meta0 = chart.getDatasetMeta(0);
    const start = Date.now();
    // Advance mid-flight while meta0.hidden === true and meta0.visible === 1
    Chart.animator._update(start + 100);
    expect(meta0.hidden).toBe(true);
    expect(meta0.visible).toBeTruthy();

    // Dataset 1's stack target must exclude hiding meta0 and fill down to y=0 (scale.bottom)
    expectBlue(samplePixel(chart, 50, 5));
  });

  it('should preserve stepped, gap, and reversed-x parity with sub-epsilon offsets', function() {
    for (const extra of [
      {elements: {point: {radius: 0}, line: {borderWidth: 0, stepped: true}}},
      {scales: {x: {type: 'linear', min: 0, max: 1.2e9, reverse: true, display: false}, y: {type: 'linear', stacked: true, min: 0, max: 30, display: false}}}
    ]) {
      const chart = createStackedChart('line', [
        {
          fill: 'stack',
          backgroundColor: RED,
          data: [{x: 0, y: 10}, {x: 6e8, y: 10}, {x: 1.2e9, y: 10}]
        },
        {
          fill: 'stack',
          backgroundColor: BLUE,
          data: [{x: 0, y: 10}, {x: 6e8 + 1, y: 20}, {x: 1.2e9, y: 10}]
        }
      ], extra);

      expectRed(samplePixel(chart, 3e8, 5));
      expectBlue(samplePixel(chart, 3e8, 15));
      expectRed(samplePixel(chart, 9e8, 5));
      expectBlue(samplePixel(chart, 9e8, 15));
      releaseChart(chart);
    }
  });
});
