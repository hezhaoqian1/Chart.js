describe('Audit NB #6 (P2): DatasetController direct non-shared -> shared meta._st recovery', function() {
  function makePoints(n) {
    const pts = [];
    for (let i = 0; i < n; ++i) {
      pts.push({x: i, y: 50});
    }
    return pts;
  }

  for (const chartType of ['line', 'scatter']) {
    it('should restore meta._st, fast point draw, and O(log N) hit search after direct non-shared -> shared (' + chartType + ')', function() {
      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: 'NB6-' + chartType,
            data: makePoints(100),
            pointRadius: (ctx) => ctx.dataIndex === 0 ? 5 : 2,
            pointHitRadius: 4,
            pointHoverRadius: 8
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 400, height: 200}});

      const meta = chart.getDatasetMeta(0);
      expect(meta._st).toBe(false);

      chart.data.datasets[0].pointRadius = 0;
      chart.update();

      expect(meta._st).toBeUndefined();
      expect(meta.controller._sharedOptions.radius).toBe(0);

      // Spy on an individual element's draw so PointElement.prototype.draw === _fn[3] stays intact.
      const drawSpy = vi.spyOn(meta.data[50], 'draw');
      try {
        chart.draw();
        expect(drawSpy).toHaveBeenCalledTimes(0);
      } finally {
        drawSpy.mockRestore();
      }

      // Spy on a far-away point's inRange (not data[0], so isDefaultPointHit stays intact):
      // O(log N) binary search around index 50 must skip index 10 completely.
      const pt = meta.data[50];
      const farInRangeSpy = vi.spyOn(meta.data[10], 'inRange');
      try {
        const hit = chart.getElementsAtEventForMode(
          {x: pt.x, y: pt.y, native: null},
          'nearest',
          {intersect: true},
          false
        );
        expect(hit.length).toBe(1);
        expect(hit[0].index).toBe(50);
        expect(farInRangeSpy).toHaveBeenCalledTimes(0);
      } finally {
        farInRangeSpy.mockRestore();
      }
    });
  }

  it('should preserve hovered point rendering and tracking across zoomed direct non-shared -> shared switch', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'NB6-ZoomHover',
          data: makePoints(20),
          showLine: false,
          pointRadius: (ctx) => ctx.dataIndex === 10 ? 5 : 2,
          pointHoverRadius: 10,
          pointHoverBackgroundColor: 'rgb(255, 0, 0)',
          pointBorderWidth: 0
        }]
      },
      options: {
        animation: {duration: 200},
        transitions: {active: {animation: {duration: 0}}},
        responsive: false,
        layout: {padding: 0, autoPadding: false},
        plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
        scales: {
          x: {type: 'linear', min: 8, max: 12, display: false},
          y: {type: 'linear', min: 0, max: 100, display: false}
        }
      }
    }, {canvas: {width: 200, height: 100}});

    try {
      const meta = chart.getDatasetMeta(0);
      chart.update('none');
      chart.setActiveElements([{datasetIndex: 0, index: 10}]);
      expect(meta._st).toBe(false);

      chart.data.datasets[0].pointRadius = 0;
      chart.update('none');

      const shared = meta.controller._sharedOptions;
      const pt10 = meta.data[10];
      expect(meta._st instanceof Map).toBe(true);
      expect(meta._st.has(pt10)).toBe(true);
      expect(meta.data[0].options).toBe(shared);
      expect(meta.data[19].options).toBe(shared);

      const hoveredDrawSpy = vi.spyOn(pt10, 'draw');
      const unhoveredDrawSpy = vi.spyOn(meta.data[9], 'draw');
      try {
        chart.draw();
        expect(hoveredDrawSpy).toHaveBeenCalledTimes(1);
        expect(unhoveredDrawSpy).toHaveBeenCalledTimes(0);
      } finally {
        hoveredDrawSpy.mockRestore();
        unhoveredDrawSpy.mockRestore();
      }
      const px = chart.ctx.getImageData(Math.round(pt10.x), Math.round(pt10.y), 1, 1).data;
      expect(px[0]).toBeGreaterThan(180);
      expect(px[3]).toBeGreaterThan(200);

      chart.options.animation = false;
      chart.update('none');
      chart.setActiveElements([]);
      chart.draw();
      expect(meta._st.size).toBe(0);
    } finally {
      chart.stop();
    }
  });

  it('should keep meta._st false on animated non-shared -> shared without leaving meta._ns stuck, and recover after partial reset + direct update', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'NB6-Anim',
          data: [{x: 0, y: 20}, {x: 1, y: 50}, {x: 2, y: 80}],
          pointRadius: (ctx) => ctx.dataIndex + 3
        }]
      },
      options: {
        animation: {duration: 200},
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 4},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 200, height: 100}});

    try {
      const meta = chart.getDatasetMeta(0);
      expect(meta._st).toBe(false);

      // Animated switch: meta._st must stay false and meta._ns must be cleared to false
      chart.data.datasets[0].pointRadius = 0;
      chart.update();
      expect(meta._st).toBe(false);
      expect(meta._ns).toBe(false);

      // Switch back to non-shared, then push new point + switch to shared via direct mode (triggers initElements partial reset first)
      chart.data.datasets[0].pointRadius = (ctx) => ctx.dataIndex + 2;
      chart.update('none');
      expect(meta._st).toBe(false);

      chart.data.datasets[0].data.push({x: 3, y: 40});
      chart.data.datasets[0].pointRadius = 0;
      chart.update('none');

      const shared = meta.controller._sharedOptions;
      expect(meta._st).toBeUndefined();
      expect(meta._ns).toBe(false);
      for (let i = 0; i < meta.data.length; ++i) {
        expect(meta.data[i].options).toBe(shared);
      }
    } finally {
      chart.stop();
    }
  });
});
