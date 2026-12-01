describe('Replay single-render and non-animated interaction fast-path / unsorted nearest XY', function() {
  function mouseEventAt(chart, x, y) {
    const rect = chart.canvas.getBoundingClientRect();
    return new MouseEvent('mousemove', {
      bubbles: true,
      cancelable: true,
      clientX: rect.left + x,
      clientY: rect.top + y
    });
  }

  it('should call draw(), afterRender, and onComplete only once per update("none") when cursor is inside chartArea', function() {
    for (const tooltipEnabled of [true, false]) {
      let afterRenderCount = 0;
      let completeCount = 0;
      const chart = acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            data: [{x: 10, y: 50}, {x: 50, y: 50}, {x: 90, y: 50}],
            pointRadius: 5,
            pointHitRadius: 10
          }]
        },
        options: {
          animation: false,
          transitions: {active: {animation: {duration: 0}}},
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100}
          },
          plugins: {
            tooltip: {enabled: tooltipEnabled, animation: false}
          }
        },
        plugins: [{
          id: 'renderCounter',
          afterRender() {
            afterRenderCount++;
          }
        }]
      }, {canvas: {width: 300, height: 200}});

      const pt = chart.getDatasetMeta(0).data[1];
      chart._eventHandler({
        type: 'mousemove',
        x: pt.x,
        y: pt.y,
        native: mouseEventAt(chart, pt.x, pt.y)
      });

      const drawSpy = vi.spyOn(chart, 'draw');
      chart.options.animation = {
        duration: 0,
        onComplete() {
          completeCount++;
        }
      };
      afterRenderCount = 0;

      // Shift data so hover state changes even when tooltipEnabled === false
      chart.data.datasets[0].data[1].y = 80;
      chart.update('none');

      expect(drawSpy).toHaveBeenCalledTimes(1);
      expect(afterRenderCount).toBe(1);
      expect(completeCount).toBe(1);
      releaseChart(chart);
    }
  });

  it('should keep O(log N) interaction fast paths on update("none") replay when no animations are active', function() {
    const data = [];
    for (let i = 0; i < 2000; i++) {
      data.push({x: i, y: (i % 50) + 10});
    }
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data, pointRadius: 0}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        interaction: {mode: 'nearest', axis: 'xy', intersect: false},
        scales: {
          x: {type: 'linear', min: 0, max: 1999},
          y: {type: 'linear', min: 0, max: 100}
        },
        plugins: {tooltip: {enabled: true, animation: false}}
      }
    }, {canvas: {width: 400, height: 200}});

    const area = chart.chartArea;
    const midX = (area.left + area.right) / 2;
    const midY = (area.top + area.bottom) / 2;
    chart._eventHandler({
      type: 'mousemove',
      x: midX,
      y: midY,
      native: mouseEventAt(chart, midX, midY)
    });

    const inRangeSpy = vi.spyOn(Chart.PointElement.prototype, 'inRange');
    try {
      chart.update('none');
      // 2 calls per replay (hover + tooltip); O(log N) inspects far fewer than 2 * N = 4000 points
      expect(inRangeSpy.mock.calls.length).toBeGreaterThan(0);
      expect(inRangeSpy.mock.calls.length).toBeLessThan(200);
    } finally {
      inRangeSpy.mockRestore();
    }
  });

  it('should match brute-force oracle exactly for unsorted scatter nearest XY including ties, NaN, skipped points, and multi-dataset order', function() {
    const ds0 = [];
    const ds1 = [];
    let s = 12345;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 300; i++) {
      ds0.push({x: rand() * 100, y: rand() * 100});
      ds1.push({x: rand() * 100, y: rand() * 100});
    }
    // Inject exact tie across datasets, NaN gap, and duplicate point
    ds0[50] = {x: 40, y: 60};
    ds0[120] = {x: 40, y: 60};
    ds1[75] = {x: 40, y: 60};
    ds0[10] = {x: NaN, y: 50};
    ds1[20] = {x: 50, y: NaN};

    const chart = acquireChart({
      type: 'scatter',
      data: {
        datasets: [
          {data: ds0, pointRadius: 2},
          {data: ds1, pointRadius: 2}
        ]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: false,
        interaction: {mode: 'nearest', axis: 'xy', intersect: false},
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const area = chart.chartArea;
    const queries = [
      {x: chart.scales.x.getPixelForValue(40), y: chart.scales.y.getPixelForValue(60)},
      {x: area.left + 15, y: area.top + 15},
      {x: (area.left + area.right) / 2, y: (area.top + area.bottom) / 2},
      {x: area.right - 20, y: area.bottom - 20}
    ];

    for (const pos of queries) {
      const ev = mouseEventAt(chart, pos.x, pos.y);
      const fastItems = chart.getElementsAtEventForMode(ev, 'nearest', {axis: 'xy', intersect: false}, false);
      expect(fastItems.length).toBeGreaterThan(0);

      // Force slow-path brute-force oracle via temporary getCenterPoint wrapper
      const origGetCenter = Chart.PointElement.prototype.getCenterPoint;
      Chart.PointElement.prototype.getCenterPoint = function(useFinal) {
        return origGetCenter.call(this, useFinal);
      };
      let oracleItems;
      try {
        oracleItems = chart.getElementsAtEventForMode(ev, 'nearest', {axis: 'xy', intersect: false}, false);
      } finally {
        Chart.PointElement.prototype.getCenterPoint = origGetCenter;
      }

      expect(fastItems.map(i => [i.datasetIndex, i.index])).toEqual(oracleItems.map(i => [i.datasetIndex, i.index]));
    }

    // Exact tie query must return all 3 tied elements in dataset/index order
    const tieEv = mouseEventAt(chart, queries[0].x, queries[0].y);
    const tieItems = chart.getElementsAtEventForMode(tieEv, 'nearest', {axis: 'xy', intersect: false}, false);
    expect(tieItems.map(i => [i.datasetIndex, i.index])).toEqual([[0, 50], [0, 120], [1, 75]]);

    // Verify unsorted bounding-box reject actually skips the vast majority of the 600 points
    const inRangeSpy = vi.spyOn(Chart.PointElement.prototype, 'inRange');
    try {
      const ev = mouseEventAt(chart, (area.left + area.right) / 2, (area.top + area.bottom) / 2);
      chart.getElementsAtEventForMode(ev, 'nearest', {axis: 'xy', intersect: false}, false);
      expect(inRangeSpy.mock.calls.length).toBeGreaterThan(0);
      expect(inRangeSpy.mock.calls.length).toBeLessThan(100);
    } finally {
      inRangeSpy.mockRestore();
    }
  });

  it('should still use final animation targets during active animations and current positions after chart.stop()', function() {
    const chart = acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: [{x: 10, y: 50}, {x: 90, y: 50}],
          pointRadius: 4
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      chart.options.animation = {duration: 1000};
      chart.data.datasets[0].data[0].x = 80;
      chart.data.datasets[0].data[1].x = 20;
      chart.update();

      const targetX80 = chart.scales.x.getPixelForValue(80);
      const y50 = chart.scales.y.getPixelForValue(50);

      // While animation is active, useFinalPosition = true must find point 0 (target x=80)
      const activeHit = chart.getElementsAtEventForMode(
        mouseEventAt(chart, targetX80, y50),
        'nearest',
        {axis: 'xy', intersect: false},
        true
      );
      expect(activeHit.length).toBe(1);
      expect(activeHit[0].index).toBe(0);

      // After chart.stop(), point 0 is still near x=10 and point 1 near x=90 -> nearest to x=80 is point 1
      chart.stop();
      const stoppedHit = chart.getElementsAtEventForMode(
        mouseEventAt(chart, targetX80, y50),
        'nearest',
        {axis: 'xy', intersect: false},
        true
      );
      expect(stoppedHit.length).toBe(1);
      expect(stoppedHit[0].index).toBe(1);
    } finally {
      chart.stop();
    }
  });
});
