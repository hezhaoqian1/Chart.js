describe('Audit NB4 (P1): direct-mode option sharing guard and meta._st leak prevention', function() {
  it('NB4-1: should keep option sharing disabled on update(none) and update(reset) when default animations require element context', function() {
    const data = [
      {x: -5, y: 10, d: 0},
      {x: 1, y: 20, d: 100},
      {x: 5, y: 50, d: 200},
      {x: 9, y: 80, d: 300},
      {x: 15, y: 90, d: 400}
    ];
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'ContextAnimDirect',
          data,
          pointRadius: 4
        }]
      },
      options: {
        responsive: false,
        animation: {
          duration: 300,
          delay: (ctx) => ctx.raw.d
        },
        scales: {
          x: {type: 'linear', min: 0, max: 10},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      const meta = chart.getDatasetMeta(0);
      expect(meta.controller._sharedOptions).toBeUndefined();
      expect(meta.data[0].options).not.toBe(meta.data[1].options);

      chart.update('none');
      expect(meta.controller._sharedOptions).toBeUndefined();
      for (let i = 0; i < meta.data.length; ++i) {
        expect(meta.data[i].options.$shared).toBe(false);
      }
      expect(meta.data[1].options).not.toBe(meta.data[2].options);

      chart.update('reset');
      expect(meta.controller._sharedOptions).toBeUndefined();
      expect(meta.data[1].options).not.toBe(meta.data[2].options);
    } finally {
      chart.stop();
    }
  });

  it('NB4-2: should still allow option sharing when chart.options.animation is false even if scriptable animations config exists', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'AnimDisabledShared',
          data: [{x: 0, y: 10}, {x: 5, y: 20}, {x: 10, y: 30}],
          pointRadius: 4
        }]
      },
      options: {
        responsive: false,
        animation: false,
        animations: {
          radius: {
            duration: (ctx) => ctx.dataIndex * 50
          }
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const meta = chart.getDatasetMeta(0);
    expect(meta.controller._sharedOptions).toBeDefined();
    expect(meta.data[0].options).toBe(meta.data[1].options);
    expect(meta.data[0].options.$shared).toBe(true);
  });

  it('NB4-3: should not leak unhovered elements in meta._st after update(none) with context-dependent option animations', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'NoStLeakOnDirectMode',
          data: [
            {x: 0, y: 10},
            {x: 1, y: 20},
            {x: 2, y: 30},
            {x: 3, y: 40},
            {x: 4, y: 50}
          ],
          pointRadius: 0,
          pointHoverRadius: 12
        }]
      },
      options: {
        responsive: false,
        animation: false,
        scales: {
          x: {type: 'linear', min: 0, max: 4},
          y: {type: 'linear', min: 0, max: 60}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      const meta = chart.getDatasetMeta(0);
      const ctrl = meta.controller;

      chart.options.animation = {duration: 400};
      chart.options.animations = {
        radius: {
          duration: (ctx) => (ctx.dataIndex + 1) * 50
        }
      };
      chart.update('none');

      for (let i = 0; i < meta.data.length; ++i) {
        ctrl.setHoverStyle(meta.data[i], 0, i);
        chart.stop();
        ctrl.removeHoverStyle(meta.data[i], 0, i);
        chart.stop();
      }
      chart.draw();

      expect(meta._st instanceof Map ? meta._st.size : 0).toBe(0);
      expect(ctrl._sharedOptions).toBeUndefined();
    } finally {
      chart.stop();
    }
  });
});
