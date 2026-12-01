describe('Curved Scatter and Radar lines without Filler plugin', function() {
  function countRedPixels(chart) {
    const {ctx, canvas} = chart;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 200 && data[i + 1] < 50 && data[i + 2] < 50 && data[i + 3] > 100) {
        count++;
      }
    }
    return count;
  }

  function diffImageBytes(chartA, chartB) {
    const a = chartA.ctx.getImageData(0, 0, chartA.canvas.width, chartA.canvas.height).data;
    const b = chartB.ctx.getImageData(0, 0, chartB.canvas.width, chartB.canvas.height).data;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        diff++;
      }
    }
    return diff;
  }

  function scatterConfig(datasetExtra, extraOptions) {
    return {
      type: 'scatter',
      data: {
        datasets: [Object.assign({
          showLine: true,
          fill: false,
          borderColor: 'rgb(255, 0, 0)',
          borderWidth: 4,
          pointRadius: 0,
          data: [
            {x: 10, y: 20},
            {x: 35, y: 80},
            {x: 65, y: 30},
            {x: 90, y: 75}
          ]
        }, datasetExtra)]
      },
      options: Object.assign({
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 100, display: false},
          y: {type: 'linear', min: 0, max: 100, display: false}
        },
        plugins: {
          legend: {display: false},
          title: {display: false},
          tooltip: {enabled: false}
        }
      }, extraOptions)
    };
  }

  it('should draw curved scatter line with tension > 0 when Filler is disabled or unregistered', function() {
    const refChart = acquireChart(scatterConfig({tension: 0.4}), {canvas: {width: 200, height: 150}});
    const disabledChart = acquireChart(scatterConfig({tension: 0.4}, {
      plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}, filler: false}
    }), {canvas: {width: 200, height: 150}});

    expect(countRedPixels(disabledChart)).toBeGreaterThan(100);
    const pts = disabledChart.getDatasetMeta(0).data;
    expect(Number.isFinite(pts[1].cp1x)).toBe(true);
    expect(Number.isFinite(pts[1].cp2y)).toBe(true);
    expect(diffImageBytes(disabledChart, refChart)).toBe(0);
    releaseChart(disabledChart);

    Chart.unregister(Chart.Filler);
    try {
      const unregChart = acquireChart(scatterConfig({tension: 0.4}), {canvas: {width: 200, height: 150}});
      expect(countRedPixels(unregChart)).toBeGreaterThan(100);
      expect(diffImageBytes(unregChart, refChart)).toBe(0);
      releaseChart(unregChart);
    } finally {
      Chart.register(Chart.Filler);
      releaseChart(refChart);
    }
  });

  it('should draw monotone cubic scatter line when Filler is disabled for both indexAxis x and y', function() {
    for (const indexAxis of ['x', 'y']) {
      const data = indexAxis === 'x'
        ? [{x: 10, y: 20}, {x: 35, y: 80}, {x: 65, y: 30}, {x: 90, y: 75}]
        : [{x: 20, y: 10}, {x: 80, y: 35}, {x: 30, y: 65}, {x: 75, y: 90}];

      const refChart = acquireChart(scatterConfig({
        cubicInterpolationMode: 'monotone',
        data
      }, {indexAxis}), {canvas: {width: 200, height: 150}});

      const noFillerChart = acquireChart(scatterConfig({
        cubicInterpolationMode: 'monotone',
        data
      }, {
        indexAxis,
        plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}, filler: false}
      }), {canvas: {width: 200, height: 150}});

      expect(countRedPixels(noFillerChart)).toBeGreaterThan(100);
      const pts = noFillerChart.getDatasetMeta(0).data;
      expect(Number.isFinite(pts[1].cp1x)).toBe(true);
      expect(Number.isFinite(pts[1].cp2y)).toBe(true);
      expect(diffImageBytes(noFillerChart, refChart)).toBe(0);
      releaseChart(noFillerChart);
      releaseChart(refChart);
    }
  });

  it('should draw curved radar line with tension > 0 when Filler is disabled or unregistered', function() {
    function radarConfig(disableFiller) {
      return {
        type: 'radar',
        data: {
          labels: ['A', 'B', 'C', 'D', 'E'],
          datasets: [{
            fill: false,
            tension: 0.4,
            borderColor: 'rgb(255, 0, 0)',
            borderWidth: 4,
            pointRadius: 0,
            data: [80, 40, 90, 50, 70]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            r: {
              min: 0,
              max: 100,
              grid: {display: false},
              angleLines: {display: false},
              ticks: {display: false},
              pointLabels: {display: false}
            }
          },
          plugins: Object.assign({
            legend: {display: false},
            title: {display: false},
            tooltip: {enabled: false}
          }, disableFiller ? {filler: false} : {})
        }
      };
    }

    const refChart = acquireChart(radarConfig(false), {canvas: {width: 200, height: 200}});
    const disabledChart = acquireChart(radarConfig(true), {canvas: {width: 200, height: 200}});

    expect(countRedPixels(disabledChart)).toBeGreaterThan(100);
    const pts = disabledChart.getDatasetMeta(0).data;
    expect(Number.isFinite(pts[1].cp1x)).toBe(true);
    expect(Number.isFinite(pts[1].cp2y)).toBe(true);
    expect(diffImageBytes(disabledChart, refChart)).toBe(0);
    releaseChart(disabledChart);

    Chart.unregister(Chart.Filler);
    try {
      const unregChart = acquireChart(radarConfig(false), {canvas: {width: 200, height: 200}});
      expect(countRedPixels(unregChart)).toBeGreaterThan(100);
      expect(diffImageBytes(unregChart, refChart)).toBe(0);
      releaseChart(unregChart);
    } finally {
      Chart.register(Chart.Filler);
      releaseChart(refChart);
    }
  });

  it('should handle scatter showLine false -> true -> false toggles with tension > 0 and filler disabled', function() {
    const chart = acquireChart(scatterConfig({showLine: false, tension: 0.4}, {
      plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}, filler: false}
    }), {canvas: {width: 200, height: 150}});

    expect(countRedPixels(chart)).toBe(0);

    chart.data.datasets[0].showLine = true;
    chart.update('none');
    expect(countRedPixels(chart)).toBeGreaterThan(100);

    chart.data.datasets[0].showLine = false;
    chart.update('none');
    expect(countRedPixels(chart)).toBe(0);
  });

  it('should preserve LineController subclass super.draw() behavior without Filler', function() {
    class CustomLineBezierController extends Chart.LineController {
      draw() {
        super.draw();
      }
    }
    CustomLineBezierController.id = 'customLineBezierNoFiller';
    Chart.register(CustomLineBezierController);

    try {
      const makeCfg = (type, disableFiller) => ({
        type,
        data: {
          labels: ['A', 'B', 'C', 'D'],
          datasets: [{
            fill: false,
            tension: 0.4,
            borderColor: 'rgb(255, 0, 0)',
            borderWidth: 4,
            pointRadius: 0,
            data: [20, 80, 30, 75]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {display: false},
            y: {min: 0, max: 100, display: false}
          },
          plugins: Object.assign({
            legend: {display: false},
            title: {display: false},
            tooltip: {enabled: false}
          }, disableFiller ? {filler: false} : {})
        }
      });

      const refChart = acquireChart(makeCfg('line', false), {canvas: {width: 200, height: 150}});
      const subChart = acquireChart(makeCfg('customLineBezierNoFiller', true), {canvas: {width: 200, height: 150}});

      expect(countRedPixels(subChart)).toBeGreaterThan(100);
      expect(diffImageBytes(subChart, refChart)).toBe(0);
      releaseChart(subChart);
      releaseChart(refChart);
    } finally {
      Chart.unregister(CustomLineBezierController);
    }
  });
});
