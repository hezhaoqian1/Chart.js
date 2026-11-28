describe('P0-1: getFastPoints draw window, z-order, and removed ghost points regression guards', function() {
  function samplePixel(chart, x, y) {
    return chart.ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
  }

  function acquireGhostPointChart() {
    return window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'GhostPoints',
          data: [
            {x: 20, y: 50},
            {x: 50, y: 50},
            {x: 80, y: 50}
          ],
          showLine: false,
          pointRadius: 0,
          pointHoverRadius: 12,
          pointHoverBackgroundColor: 'rgb(255, 0, 0)',
          pointBorderWidth: 0
        }]
      },
      options: {
        animation: false,
        responsive: false,
        layout: {padding: 0, autoPadding: false},
        plugins: {
          legend: {display: false},
          title: {display: false},
          tooltip: {enabled: false}
        },
        scales: {
          x: {type: 'linear', min: 0, max: 100, display: false},
          y: {type: 'linear', min: 0, max: 100, display: false}
        }
      }
    }, {canvas: {width: 200, height: 100}});
  }

  function expectVisibleRedPoint(chart, x, y) {
    const px = samplePixel(chart, x, y);
    expect(px[0]).toBeGreaterThan(180);
    expect(px[3]).toBeGreaterThan(200);
  }

  it('P0-1A: should not draw out-of-window active points bypassed via getFastPoints (_drawStart/_drawCount)', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'ClippedWindow',
          data: [
            {x: 49, y: 50},
            {x: 49.5, y: 50},
            {x: 60, y: 50},
            {x: 90, y: 50}
          ],
          pointRadius: 0,
          pointHoverRadius: 14,
          pointHoverBackgroundColor: 'rgb(255, 0, 0)',
          pointBorderWidth: 0,
          borderColor: 'rgb(0, 0, 255)',
          borderWidth: 1
        }]
      },
      options: {
        animation: false,
        responsive: false,
        layout: {padding: 0, autoPadding: false},
        plugins: {
          legend: {display: false},
          title: {display: false},
          tooltip: {enabled: false}
        },
        scales: {
          x: {type: 'linear', min: 50, max: 100, display: false},
          y: {type: 'linear', min: 0, max: 100, display: false}
        }
      }
    }, {canvas: {width: 200, height: 100}});

    const meta = chart.getDatasetMeta(0);
    expect(meta.controller._drawStart).toBe(1);
    expect(meta.data[0].skip).toBe(false);

    chart.setActiveElements([{datasetIndex: 0, index: 0}]);
    chart.draw();

    const pt0 = meta.data[0];
    const sample = samplePixel(chart, chart.chartArea.left + 2, pt0.y - 6);
    expect(sample[3] === 0 || sample[0] < 50).toBe(true);
  });

  it('P0-1B: should preserve dataset element z-order for overlapping active points in getFastPoints', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'OverlapOrder',
          data: [
            {x: 50, y: 50},
            {x: 50, y: 50}
          ],
          showLine: false,
          pointRadius: 0,
          pointHoverRadius: 12,
          pointBorderWidth: 0,
          pointHoverBackgroundColor: ['rgb(0, 200, 0)', 'rgb(220, 0, 0)']
        }]
      },
      options: {
        animation: false,
        responsive: false,
        layout: {padding: 0, autoPadding: false},
        plugins: {
          legend: {display: false},
          title: {display: false},
          tooltip: {enabled: false}
        },
        scales: {
          x: {type: 'linear', min: 0, max: 100, display: false},
          y: {type: 'linear', min: 0, max: 100, display: false}
        }
      }
    }, {canvas: {width: 100, height: 100}});

    // Activate index 1 first, then both [0, 1]; index 1 (red) must still draw on top of index 0 (green)
    chart.setActiveElements([{datasetIndex: 0, index: 1}]);
    chart.draw();
    chart.setActiveElements([{datasetIndex: 0, index: 0}, {datasetIndex: 0, index: 1}]);
    chart.draw();

    const pt1 = chart.getDatasetMeta(0).data[1];
    const center = samplePixel(chart, pt1.x, pt1.y);
    expect(center[0]).toBeGreaterThan(180);
    expect(center[1]).toBeLessThan(50);
    expect(center[3]).toBeGreaterThan(200);
  });

  it('should not draw a removed active point as a ghost after data.pop() and update("none")', function() {
    const chart = acquireGhostPointChart();
    const pt2 = chart.getDatasetMeta(0).data[2];
    const oldX = pt2.x;
    const oldY = pt2.y;

    chart.setActiveElements([{datasetIndex: 0, index: 2}]);
    chart.draw();
    expectVisibleRedPoint(chart, oldX, oldY);

    chart.data.datasets[0].data.pop();
    chart.update('none');

    expect(samplePixel(chart, oldX, oldY)[3]).toBe(0);
  });

  it('should not draw a removed active point as a ghost after data.shift() and update("none")', function() {
    const chart = acquireGhostPointChart();
    const pt0 = chart.getDatasetMeta(0).data[0];
    const oldX = pt0.x;
    const oldY = pt0.y;

    chart.setActiveElements([{datasetIndex: 0, index: 0}]);
    chart.draw();
    expectVisibleRedPoint(chart, oldX, oldY);

    chart.data.datasets[0].data.shift();
    chart.update('none');

    expect(samplePixel(chart, oldX, oldY)[3]).toBe(0);
  });

  it('should not resurrect a removed active point after clearing data and pushing a new point', function() {
    const chart = acquireGhostPointChart();
    const pt2 = chart.getDatasetMeta(0).data[2];
    const oldX = pt2.x;
    const oldY = pt2.y;

    chart.setActiveElements([{datasetIndex: 0, index: 2}]);
    chart.draw();
    expectVisibleRedPoint(chart, oldX, oldY);

    const data = chart.data.datasets[0].data;
    data.length = 0;
    chart.update('none');
    expect(samplePixel(chart, oldX, oldY)[3]).toBe(0);

    data.push({x: 10, y: 50});
    chart.update('none');
    expect(samplePixel(chart, oldX, oldY)[3]).toBe(0);
  });

  it('should keep drawing a surviving active point whose index shifts after data.shift() and update("none")', function() {
    const chart = acquireGhostPointChart();
    const meta = chart.getDatasetMeta(0);
    const pt1 = meta.data[1];

    chart.setActiveElements([{datasetIndex: 0, index: 1}]);
    chart.draw();
    expectVisibleRedPoint(chart, pt1.x, pt1.y);

    chart.data.datasets[0].data.shift();
    chart.update('none');

    expect(meta.data[0]).toBe(pt1);
    expect(meta._st.get(pt1)).toBe(0);
    expectVisibleRedPoint(chart, pt1.x, pt1.y);
  });
});
