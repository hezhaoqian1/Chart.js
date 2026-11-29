describe('Audit Finding 2 (P1): ScatterController & DatasetController context-dependent animation option sharing guards', function() {
  it('F2-1: should not throw TypeError when top-level options.animation.delay reads ctx.raw on scatter charts and should stagger per-point options on scatter and line charts', function() {
    for (const type of ['scatter', 'line']) {
      let chart;
      try {
        expect(function() {
          chart = window.acquireChart({
            type,
            data: {
              datasets: [{
                label: `RawDelay-${type}`,
                data: [
                  {x: 0, y: 10, d: 0},
                  {x: 5, y: 20, d: 200},
                  {x: 10, y: 30, d: 400}
                ],
                pointBackgroundColor: 'red'
              }]
            },
            options: {
              responsive: false,
              animation: {
                duration: 500,
                delay: type === 'scatter' ? (c) => c.raw.d : (c) => (c.type === 'data' ? c.raw.d : 0)
              }
            }
          }, {canvas: {width: 300, height: 200}});
        }).not.toThrow();

        const meta = chart.getDatasetMeta(0);
        expect(meta.data.length).toBe(3);
        expect(meta.data[0].options).not.toBe(meta.data[1].options);
        expect(meta.data[1].options).not.toBe(meta.data[2].options);
        expect(meta.data[0].options.$shared).toBe(false);
        expect(meta.data[0].$animations.y._start).toBeLessThan(meta.data[1].$animations.y._start);
        expect(meta.data[1].$animations.y._start).toBeLessThan(meta.data[2].$animations.y._start);
      } finally {
        if (chart) {
          chart.stop();
        }
      }
    }
  });

  it('F2-2: should animate per-point scriptable radius from without NaN on scatter charts', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'ScriptableFrom',
          data: [
            {x: 0, y: 10},
            {x: 5, y: 20},
            {x: 10, y: 30}
          ],
          pointRadius: 6
        }]
      },
      options: {
        responsive: false,
        animation: {duration: 500},
        animations: {
          radius: {
            type: 'number',
            properties: ['radius'],
            duration: 500,
            from: (c) => c.dataIndex * 5
          }
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      const pts = chart.getDatasetMeta(0).data;
      expect(pts[0].options).not.toBe(pts[1].options);
      expect(pts[1].options).not.toBe(pts[2].options);
      expect(pts[0].options.$animations.radius._from).toBe(0);
      expect(pts[1].options.$animations.radius._from).toBe(5);
      expect(pts[2].options.$animations.radius._from).toBe(10);
      expect(Number.isNaN(pts[0].options.$animations.radius._from)).toBe(false);
    } finally {
      chart.stop();
    }
  });

  it('F2-3: should transition cleanly between context-dependent animated updates, update(none), and unhover without leaking shared options', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'TransitionGuard',
          data: [
            {x: 0, y: 10, d: 0},
            {x: 5, y: 20, d: 100},
            {x: 10, y: 30, d: 200}
          ],
          pointRadius: 5,
          pointHoverRadius: 9,
          pointBackgroundColor: 'blue'
        }]
      },
      options: {
        responsive: false,
        animation: {
          duration: 300,
          delay: (c) => c.raw.d
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      const meta = chart.getDatasetMeta(0);
      expect(meta.controller._sharedOptions).toBeUndefined();

      // Hover & unhover while context-dependent option animations are enabled must not re-create _sharedOptions
      chart.setActiveElements([{datasetIndex: 0, index: 1}]);
      chart.update();
      chart.setActiveElements([]);
      chart.update();
      expect(meta.controller._sharedOptions).toBeUndefined();

      // Direct mode ('none') must keep option sharing disabled when default animations require context
      chart.update('none');
      expect(meta.controller._sharedOptions).toBeUndefined();
      expect(meta.data[0].options).not.toBe(meta.data[1].options);
      expect(meta.data[1].options).not.toBe(meta.data[2].options);

      // Subsequent animated update stays cleanly per-element without throwing
      chart.data.datasets[0].pointRadius = 7;
      expect(function() {
        chart.update();
      }).not.toThrow();
      expect(meta.controller._sharedOptions).toBeUndefined();
      expect(meta.data[0].options).not.toBe(meta.data[1].options);
      expect(meta.data[1].options).not.toBe(meta.data[2].options);
    } finally {
      chart.stop();
    }
  });

  it('F2-4: should preserve shared options when animations do not read data context', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'StaticAnimShared',
          data: [
            {x: 0, y: 10},
            {x: 5, y: 20},
            {x: 10, y: 30}
          ],
          pointRadius: 4,
          pointBackgroundColor: 'green'
        }]
      },
      options: {
        responsive: false,
        animation: {
          duration: 200,
          onComplete: () => {}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      const meta = chart.getDatasetMeta(0);
      expect(meta.controller._sharedOptions).toBeDefined();
      expect(meta.data[0].options).toBe(meta.data[1].options);
      expect(meta.data[1].options).toBe(meta.data[2].options);
      expect(meta.data[0].options.$shared).toBe(true);
    } finally {
      chart.stop();
    }
  });
});
