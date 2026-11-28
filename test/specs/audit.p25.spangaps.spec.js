describe('P2-5: runtime spanGaps update before _getStartAndCountOfVisiblePoints regression guards', function() {
  function samplePixel(chart, x, y) {
    return chart.ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
  }

  function acquireSpanGapsChart(type, extraDatasetOptions) {
    return window.acquireChart({
      type,
      data: {
        datasets: [Object.assign({
          label: `DynamicSpanGaps-${type}`,
          data: [
            {x: 0, y: 20},
            {x: 15, y: null},
            {x: 20, y: null},
            {x: 50, y: 60},
            {x: 80, y: null},
            {x: 85, y: null},
            {x: 100, y: 40}
          ],
          spanGaps: false,
          borderColor: 'rgb(200, 0, 0)',
          borderWidth: 4,
          pointRadius: 0
        }, extraDatasetOptions)]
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
          x: {type: 'linear', min: 20, max: 80, display: false},
          y: {type: 'linear', min: 0, max: 100, display: false}
        }
      }
    }, {canvas: {width: 200, height: 100}});
  }

  function sampleBridges(chart) {
    // Bridge segment (0, 20) -> (50, 60) passes cleanly through (35, 48) inside viewport [20, 80]
    const left = samplePixel(
      chart,
      chart.scales.x.getPixelForValue(35),
      chart.scales.y.getPixelForValue(48)
    );
    // Right bridge segment (50, 60) -> (100, 40) passes cleanly through (65, 54)
    const right = samplePixel(
      chart,
      chart.scales.x.getPixelForValue(65),
      chart.scales.y.getPixelForValue(54)
    );
    return {left, right};
  }

  function expectBridgesVisible(chart) {
    const {left, right} = sampleBridges(chart);
    expect(left[3]).toBeGreaterThan(200);
    expect(left[0]).toBeGreaterThan(150);
    expect(right[3]).toBeGreaterThan(200);
    expect(right[0]).toBeGreaterThan(150);
  }

  function expectBridgesHidden(chart) {
    const {left, right} = sampleBridges(chart);
    expect(left[3]).toBe(0);
    expect(right[3]).toBe(0);
  }

  it('should immediately reflect runtime spanGaps false -> true -> false on LineController', function() {
    const chart = acquireSpanGapsChart('line', {});
    expectBridgesHidden(chart);

    chart.data.datasets[0].spanGaps = true;
    chart.update('none');

    const pts = chart.getDatasetMeta(0).data;
    expect(pts[0].skip).toBe(false);
    expect(pts[6].skip).toBe(false);
    expectBridgesVisible(chart);

    chart.data.datasets[0].spanGaps = false;
    chart.update('none');
    expectBridgesHidden(chart);
  });

  it('should immediately reflect runtime spanGaps false -> true -> false on ScatterController with showLine: true', function() {
    const chart = acquireSpanGapsChart('scatter', {showLine: true});
    expectBridgesHidden(chart);

    chart.data.datasets[0].spanGaps = true;
    chart.update('none');

    const pts = chart.getDatasetMeta(0).data;
    expect(pts[0].skip).toBe(false);
    expect(pts[6].skip).toBe(false);
    expectBridgesVisible(chart);

    chart.data.datasets[0].spanGaps = false;
    chart.update('none');
    expectBridgesHidden(chart);
  });
});
