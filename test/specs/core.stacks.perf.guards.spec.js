describe('DatasetController updateStacks and applyStack guards (stacked-100k-3ds)', function() {
  function samplePixel(chart, xVal, yVal) {
    const px = Math.round(chart.scales.x.getPixelForValue(xVal));
    const py = Math.round(chart.scales.y.getPixelForValue(yVal));
    return chart.ctx.getImageData(px, py, 1, 1).data;
  }

  it('should compute exact stacked Y pixels, _top/_bottom, and bounds across pos/neg/zero/null values (parsing true & false)', function() {
    function makeSeries() {
      return [
        [
          {x: 0, y: 10},
          {x: 1, y: -10},
          {x: 2, y: 10},
          {x: 3, y: 10},
          {x: 4, y: 0}
        ],
        [
          {x: 0, y: 20},
          {x: 1, y: 15},
          {x: 2, y: 0},
          {x: 3, y: null},
          {x: 4, y: 0}
        ],
        [
          {x: 0, y: 30},
          {x: 1, y: -20},
          {x: 2, y: 25},
          {x: 3, y: 25},
          {x: 4, y: 0}
        ]
      ];
    }

    const expectedStacked = [
      [10, -10, 10, 10, 0],
      [30, 15, 10, null, 0],
      [60, -30, 35, 35, 0]
    ];
    const expectedTop = [2, 1, 2, 2, null];
    const expectedBottom = [null, 2, null, null, null];

    for (const parsing of [true, false]) {
      const series = makeSeries();
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [
            {label: 'D0', data: series[0]},
            {label: 'D1', data: series[1]},
            {label: 'D2', data: series[2]}
          ]
        },
        options: {
          animation: false,
          responsive: false,
          parsing,
          normalized: !parsing,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', stacked: true, bounds: 'data'}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const yScale = chart.scales.y;
      expect(yScale.min).toBe(-30);
      expect(yScale.max).toBe(60);

      for (let d = 0; d < 3; ++d) {
        const pts = chart.getDatasetMeta(d).data;
        for (let i = 0; i < 5; ++i) {
          const expectedY = expectedStacked[d][i];
          if (expectedY === null) {
            expect(pts[i].skip).toBe(true);
          } else {
            expect(pts[i].skip).toBe(false);
            expect(pts[i].y).toBeCloseTo(yScale.getPixelForValue(expectedY), 6);
          }
        }
      }

      const subStack = chart._stacks['x.y.line'];
      for (let i = 0; i < 5; ++i) {
        expect(subStack[i]._top).toBe(expectedTop[i]);
        expect(subStack[i]._bottom).toBe(expectedBottom[i]);
      }
    }
  });

  it('should stack opposite signs cumulatively under scales.y.stacked: single vs sign-separated under stacked: true', function() {
    function buildModeChart(stackedMode) {
      return window.acquireChart({
        type: 'line',
        data: {
          datasets: [
            {
              label: 'D0',
              data: [{x: 0, y: 20}, {x: 100, y: -15}],
              borderColor: 'rgb(255, 0, 0)',
              borderWidth: 6,
              pointRadius: 0
            },
            {
              label: 'D1',
              data: [{x: 0, y: -10}, {x: 100, y: 30}],
              borderColor: 'rgb(0, 180, 0)',
              borderWidth: 6,
              pointRadius: 5,
              pointBackgroundColor: 'rgb(0, 180, 0)',
              pointBorderColor: 'rgb(0, 180, 0)'
            },
            {
              label: 'D2',
              data: [{x: 0, y: 15}, {x: 100, y: -5}],
              borderColor: 'rgb(0, 0, 255)',
              borderWidth: 6,
              pointRadius: 0
            }
          ]
        },
        options: {
          animation: false,
          responsive: false,
          layout: {padding: 0},
          plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', stacked: stackedMode, min: -40, max: 50, display: false}
          }
        }
      }, {canvas: {width: 300, height: 200}});
    }

    const splitChart = buildModeChart(true);
    const singleChart = buildModeChart('single');

    // stacked: true separates signs -> x=0: [+20, -10, +35]; x=100: [-15, +30, -20]
    expect(splitChart.getDatasetMeta(0).data[0].y).toBeCloseTo(splitChart.scales.y.getPixelForValue(20), 6);
    expect(splitChart.getDatasetMeta(1).data[0].y).toBeCloseTo(splitChart.scales.y.getPixelForValue(-10), 6);
    expect(splitChart.getDatasetMeta(2).data[0].y).toBeCloseTo(splitChart.scales.y.getPixelForValue(35), 6);
    expect(splitChart.getDatasetMeta(1).data[1].y).toBeCloseTo(splitChart.scales.y.getPixelForValue(30), 6);
    expect(splitChart.getDatasetMeta(2).data[1].y).toBeCloseTo(splitChart.scales.y.getPixelForValue(-20), 6);

    // stacked: 'single' sums across signs -> x=0: [+20, +10, +25]; x=100: [-15, +15, +10]
    expect(singleChart.getDatasetMeta(0).data[0].y).toBeCloseTo(singleChart.scales.y.getPixelForValue(20), 6);
    expect(singleChart.getDatasetMeta(1).data[0].y).toBeCloseTo(singleChart.scales.y.getPixelForValue(10), 6);
    expect(singleChart.getDatasetMeta(2).data[0].y).toBeCloseTo(singleChart.scales.y.getPixelForValue(25), 6);
    expect(singleChart.getDatasetMeta(1).data[1].y).toBeCloseTo(singleChart.scales.y.getPixelForValue(15), 6);
    expect(singleChart.getDatasetMeta(2).data[1].y).toBeCloseTo(singleChart.scales.y.getPixelForValue(10), 6);

    // Rendered green point for D1 at x=0 appears at y=+10 in single mode vs y=-10 in split mode
    const singleAtPos10 = samplePixel(singleChart, 0, 10);
    const singleAtNeg10 = samplePixel(singleChart, 0, -10);
    expect(singleAtPos10[1]).toBeGreaterThan(150);
    expect(singleAtPos10[3]).toBeGreaterThan(200);
    expect(singleAtNeg10[3]).toBe(0);
  });

  it('should isolate named stack groups and respect dataset order when computing stacked pixels and _top/_bottom', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [
          {label: 'A-Top', stack: 'groupA', order: 2, data: [{x: 0, y: 10}, {x: 1, y: -5}]},
          {label: 'A-Base', stack: 'groupA', order: 1, data: [{x: 0, y: 20}, {x: 1, y: -15}]},
          {label: 'B-Base', stack: 'groupB', data: [{x: 0, y: 25}, {x: 1, y: -10}]},
          {label: 'B-Top', stack: 'groupB', data: [{x: 0, y: 5}, {x: 1, y: -20}]}
        ]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', stacked: true, min: -40, max: 40}
        }
      }
    });

    const yScale = chart.scales.y;
    // In groupA, order: 1 (ds1) is below order: 2 (ds0)
    expect(chart.getDatasetMeta(1).data[0].y).toBeCloseTo(yScale.getPixelForValue(20), 6);
    expect(chart.getDatasetMeta(0).data[0].y).toBeCloseTo(yScale.getPixelForValue(30), 6);
    expect(chart.getDatasetMeta(1).data[1].y).toBeCloseTo(yScale.getPixelForValue(-15), 6);
    expect(chart.getDatasetMeta(0).data[1].y).toBeCloseTo(yScale.getPixelForValue(-20), 6);

    // groupB is completely isolated from groupA
    expect(chart.getDatasetMeta(2).data[0].y).toBeCloseTo(yScale.getPixelForValue(25), 6);
    expect(chart.getDatasetMeta(3).data[0].y).toBeCloseTo(yScale.getPixelForValue(30), 6);
    expect(chart.getDatasetMeta(3).data[1].y).toBeCloseTo(yScale.getPixelForValue(-30), 6);

    expect(chart._stacks['x.y.groupA'][0]._top).toBe(0);
    expect(chart._stacks['x.y.groupA'][1]._bottom).toBe(0);
    expect(chart._stacks['x.y.groupB'][0]._top).toBe(3);
    expect(chart._stacks['x.y.groupB'][1]._bottom).toBe(3);

    // Hiding ds0 updates groupA _top/_bottom to ds1 without moving groupB
    chart.setDatasetVisibility(0, false);
    chart.update('none');

    expect(chart._stacks['x.y.groupA'][0]._top).toBe(1);
    expect(chart._stacks['x.y.groupA'][1]._bottom).toBe(1);
    expect(chart.getDatasetMeta(2).data[0].y).toBeCloseTo(yScale.getPixelForValue(25), 6);
    expect(chart.getDatasetMeta(3).data[0].y).toBeCloseTo(yScale.getPixelForValue(30), 6);
    expect(chart._stacks['x.y.groupB'][0]._top).toBe(3);
  });

  it('should update _top, _bottom, and rendered stacked line pixels dynamically when hiding and restoring datasets', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [
          {
            label: 'S0',
            data: [{x: 0, y: 10}, {x: 50, y: 10}, {x: 100, y: -10}],
            borderColor: 'rgb(255, 0, 0)',
            borderWidth: 6,
            pointRadius: 0
          },
          {
            label: 'S1',
            data: [{x: 0, y: 20}, {x: 50, y: 20}, {x: 100, y: -20}],
            borderColor: 'rgb(0, 180, 0)',
            borderWidth: 6,
            pointRadius: 0
          },
          {
            label: 'S2',
            data: [{x: 0, y: 30}, {x: 50, y: 30}, {x: 100, y: -30}],
            borderColor: 'rgb(0, 0, 255)',
            borderWidth: 6,
            pointRadius: 0
          }
        ]
      },
      options: {
        animation: false,
        responsive: false,
        layout: {padding: 0},
        plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
        scales: {
          x: {type: 'linear', min: 0, max: 100, display: false},
          y: {type: 'linear', stacked: true, min: -80, max: 80, display: false}
        }
      }
    }, {canvas: {width: 300, height: 240}});

    const yScale = chart.scales.y;
    const subStack = chart._stacks['x.y.line'];

    expect(subStack[50]._top).toBe(2);
    expect(subStack[100]._bottom).toBe(2);
    expect(chart.getDatasetMeta(2).data[1].y).toBeCloseTo(yScale.getPixelForValue(60), 6);
    expect(samplePixel(chart, 25, 60)[2]).toBeGreaterThan(200);
    expect(samplePixel(chart, 25, 40)[3]).toBe(0);

    // Hide middle dataset S1 -> S2 shifts down from +60 to +40 and -60 to -40
    chart.setDatasetVisibility(1, false);
    chart.update('none');

    expect(subStack[50]._top).toBe(2);
    expect(subStack[100]._bottom).toBe(2);
    expect(chart.getDatasetMeta(2).data[1].y).toBeCloseTo(yScale.getPixelForValue(40), 6);
    expect(chart.getDatasetMeta(2).data[2].y).toBeCloseTo(yScale.getPixelForValue(-40), 6);
    expect(samplePixel(chart, 25, 40)[2]).toBeGreaterThan(200);
    expect(samplePixel(chart, 25, 60)[3]).toBe(0);

    // Hide top dataset S2 -> _top and _bottom fall back to S0 (index 0)
    chart.setDatasetVisibility(2, false);
    chart.update('none');

    expect(subStack[50]._top).toBe(0);
    expect(subStack[100]._bottom).toBe(0);
    expect(samplePixel(chart, 25, 40)[3]).toBe(0);
    expect(samplePixel(chart, 25, 10)[0]).toBeGreaterThan(200);

    // Restore both S1 and S2 -> back to +60 and _top/_bottom === 2
    chart.setDatasetVisibility(1, true);
    chart.setDatasetVisibility(2, true);
    chart.update('none');

    expect(subStack[50]._top).toBe(2);
    expect(subStack[100]._bottom).toBe(2);
    expect(chart.getDatasetMeta(2).data[1].y).toBeCloseTo(yScale.getPixelForValue(60), 6);
    expect(samplePixel(chart, 25, 60)[2]).toBeGreaterThan(200);
  });

  it('should update stacked bar _top/_bottom and outer borderSkipped edges when hiding outer datasets', function() {
    const chart = window.acquireChart({
      type: 'bar',
      data: {
        labels: ['pos', 'neg'],
        datasets: [
          {label: 'B0', data: [10, -10], borderRadius: 8, borderSkipped: 'middle'},
          {label: 'B1', data: [20, -20], borderRadius: 8, borderSkipped: 'middle'},
          {label: 'B2', data: [30, -30], borderRadius: 8, borderSkipped: 'middle'}
        ]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {stacked: true},
          y: {stacked: true}
        }
      }
    });

    const subStack = chart._stacks['x.y.bar'];
    expect(subStack[0]._top).toBe(2);
    expect(subStack[1]._bottom).toBe(2);
    expect(chart.getDatasetMeta(2).data[0].borderSkipped).toEqual({bottom: true});
    expect(chart.getDatasetMeta(1).data[0].borderSkipped).toEqual({top: true, bottom: true});
    expect(chart.getDatasetMeta(2).data[1].borderSkipped).toEqual({top: true});
    expect(chart.getDatasetMeta(1).data[1].borderSkipped).toEqual({top: true, bottom: true});

    chart.setDatasetVisibility(2, false);
    chart.update('none');

    expect(subStack[0]._top).toBe(1);
    expect(subStack[1]._bottom).toBe(1);
    expect(chart.getDatasetMeta(1).data[0].borderSkipped).toEqual({bottom: true});
    expect(chart.getDatasetMeta(1).data[1].borderSkipped).toEqual({top: true});
    expect(chart.getDatasetMeta(1).data[0].y).toBeCloseTo(chart.scales.y.getPixelForValue(30), 6);
    expect(chart.getDatasetMeta(1).data[1].y).toBeCloseTo(chart.scales.y.getPixelForValue(-30), 6);

    chart.setDatasetVisibility(1, false);
    chart.update('none');

    expect(subStack[0]._top).toBe(0);
    expect(subStack[1]._bottom).toBe(0);
    expect(chart.getDatasetMeta(0).data[0].y).toBeCloseTo(chart.scales.y.getPixelForValue(10), 6);
    expect(chart.getDatasetMeta(0).data[1].y).toBeCloseTo(chart.scales.y.getPixelForValue(-10), 6);

    chart.setDatasetVisibility(1, true);
    chart.setDatasetVisibility(2, true);
    chart.update('none');

    expect(subStack[0]._top).toBe(2);
    expect(subStack[1]._bottom).toBe(2);
  });

  it('should match bulk 3-dataset stacked bounds, pixels, and _top/_bottom between parsing: false and parsing: true', function() {
    const count = 2000;
    function buildBulk() {
      const ds0 = new Array(count);
      const ds1 = new Array(count);
      const ds2 = new Array(count);
      for (let i = 0; i < count; ++i) {
        const signFlip = i % 7 === 0 ? -1 : 1;
        ds0[i] = {x: i, y: signFlip * ((i % 25) + 1)};
        ds1[i] = {x: i, y: i % 11 === 0 ? null : signFlip * ((i % 17) + 2)};
        ds2[i] = {x: i, y: i % 13 === 0 ? 0 : signFlip * ((i % 19) + 3)};
      }
      return [ds0, ds1, ds2];
    }

    function createBulkChart(parsing) {
      const [ds0, ds1, ds2] = buildBulk();
      return window.acquireChart({
        type: 'line',
        data: {
          datasets: [
            {label: 'D0', data: ds0},
            {label: 'D1', data: ds1},
            {label: 'D2', data: ds2}
          ]
        },
        options: {
          animation: false,
          responsive: false,
          parsing,
          normalized: !parsing,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', stacked: true, bounds: 'data'}
          }
        }
      }, {canvas: {width: 400, height: 200}});
    }

    const fastChart = createBulkChart(false);
    const refChart = createBulkChart(true);

    expect(fastChart.scales.y.min).toBe(refChart.scales.y.min);
    expect(fastChart.scales.y.max).toBe(refChart.scales.y.max);

    const fastStack = fastChart._stacks['x.y.line'];
    const refStack = refChart._stacks['x.y.line'];
    const sampleIndices = [0, 7, 11, 13, 77, 143, 500, 1001, 1999];

    for (const idx of sampleIndices) {
      expect(fastStack[idx]._top).toBe(refStack[idx]._top);
      expect(fastStack[idx]._bottom).toBe(refStack[idx]._bottom);
      for (let d = 0; d < 3; ++d) {
        const fPt = fastChart.getDatasetMeta(d).data[idx];
        const rPt = refChart.getDatasetMeta(d).data[idx];
        expect(fPt.skip).toBe(rPt.skip);
        if (!rPt.skip) {
          expect(fPt.y).toBeCloseTo(rPt.y, 6);
        }
      }
    }
  });
});
