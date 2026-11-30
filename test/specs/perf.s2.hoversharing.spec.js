describe('Perf S-2 K5: static default hover color sharing', function() {
  it('should share and freeze active point options without allocating el.$context on static scatter/line datasets', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: [{x: 1, y: 1}, {x: 2, y: 2}, {x: 3, y: 3}],
          backgroundColor: 'rgb(255, 0, 0)',
          borderColor: 'rgb(0, 0, 255)'
        }]
      },
      options: {animation: false}
    });

    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;
    ctrl.setHoverStyle(meta.data[0], 0, 0);
    ctrl.setHoverStyle(meta.data[1], 0, 1);

    const active = ctrl._cachedDataOpts['point-active'];
    expect(active && active.$shared).toBe(true);
    expect(Object.isFrozen(active)).toBe(true);
    expect(meta.data[0].options).toBe(active);
    expect(meta.data[1].options).toBe(active);
    expect(meta.data[0].options.backgroundColor).toBe(Chart.helpers.getHoverColor('rgb(255, 0, 0)'));
    expect(meta.data[0].options.borderColor).toBe(Chart.helpers.getHoverColor('rgb(0, 0, 255)'));
    expect(meta.data[0].$context).toBeUndefined();
    expect(meta.data[1].$context).toBeUndefined();

    ctrl.removeHoverStyle(meta.data[0], 0, 0);
    expect(meta.data[0].options).toBe(ctrl._sharedOptions);
  });

  it('should fall back to context for indexable array backgroundColor on Bar/Doughnut/Pie/PolarArea', function() {
    const colors = ['rgb(255, 0, 0)', 'rgb(0, 255, 0)', 'rgb(0, 0, 255)'];
    ['bar', 'doughnut', 'pie', 'polarArea'].forEach(function(type) {
      const chart = window.acquireChart({
        type: type,
        data: {
          labels: ['A', 'B', 'C'],
          datasets: [{data: [10, 20, 30], backgroundColor: colors}]
        },
        options: {animation: false}
      });

      const meta = chart.getDatasetMeta(0);
      for (let i = 0; i < 3; i++) {
        meta.controller.setHoverStyle(meta.data[i], 0, i);
        expect(meta.data[i].options.backgroundColor).toBe(Chart.helpers.getHoverColor(colors[i]));
        expect(meta.data[i].options.$shared).toBe(false);
      }
    });
  });

  it('should fall back to context for scriptable backgroundColor and custom/mutated hoverBackgroundColor', function() {
    const chart1 = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: [{x: 1, y: 1}, {x: 2, y: 2}],
          backgroundColor: function(ctx) {
            return ctx.dataIndex === 0 ? 'rgb(255, 0, 0)' : 'rgb(0, 255, 0)';
          }
        }]
      },
      options: {animation: false}
    });
    const m1 = chart1.getDatasetMeta(0);
    m1.controller.setHoverStyle(m1.data[0], 0, 0);
    m1.controller.setHoverStyle(m1.data[1], 0, 1);
    expect(m1.data[0].options.backgroundColor).toBe(Chart.helpers.getHoverColor('rgb(255, 0, 0)'));
    expect(m1.data[1].options.backgroundColor).toBe(Chart.helpers.getHoverColor('rgb(0, 255, 0)'));

    const origHoverBg = Chart.defaults.hoverBackgroundColor;
    try {
      Chart.defaults.hoverBackgroundColor = function(ctx) {
        return ctx.dataIndex === 0 ? 'orange' : 'pink';
      };
      const chart2 = window.acquireChart({
        type: 'scatter',
        data: {datasets: [{data: [{x: 1, y: 1}, {x: 2, y: 2}]}]},
        options: {animation: false}
      });
      const m2 = chart2.getDatasetMeta(0);
      m2.controller.setHoverStyle(m2.data[0], 0, 0);
      m2.controller.setHoverStyle(m2.data[1], 0, 1);
      expect(m2.data[0].options.backgroundColor).toBe('orange');
      expect(m2.data[1].options.backgroundColor).toBe('pink');
    } finally {
      Chart.defaults.hoverBackgroundColor = origHoverBg;
    }
  });

  it('should recompute hover colors after mutating dataset.backgroundColor or Chart.defaults.backgroundColor + chart.update()', function() {
    const origBg = Chart.defaults.backgroundColor;
    try {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {datasets: [{data: [{x: 1, y: 1}]}]},
        options: {animation: false, plugins: {colors: false}}
      });
      const meta = chart.getDatasetMeta(0);
      meta.controller.setHoverStyle(meta.data[0], 0, 0);
      expect(meta.data[0].options.backgroundColor).toBe(Chart.helpers.getHoverColor(origBg));

      Chart.defaults.backgroundColor = 'rgb(0, 128, 255)';
      chart.update();
      meta.controller.setHoverStyle(meta.data[0], 0, 0);
      expect(meta.data[0].options.backgroundColor).toBe(Chart.helpers.getHoverColor('rgb(0, 128, 255)'));

      chart.data.datasets[0].backgroundColor = 'rgb(10, 200, 30)';
      chart.update('none');
      meta.controller.setHoverStyle(meta.data[0], 0, 0);
      expect(meta.data[0].options.backgroundColor).toBe(Chart.helpers.getHoverColor('rgb(10, 200, 30)'));
      meta.controller.removeHoverStyle(meta.data[0], 0, 0);
      meta.controller.draw();
      expect(meta._st.size).toBe(0);
    } finally {
      Chart.defaults.backgroundColor = origBg;
    }
  });

  it('should clone frozen shared active options cleanly under hover animations, destroy(), BubbleController, and RadarController', async function() {
    const bubble = window.acquireChart({
      type: 'bubble',
      data: {
        datasets: [{
          data: [{x: 1, y: 1, r: 5}, {x: 2, y: 2, r: 12}],
          backgroundColor: 'rgb(200, 50, 50)'
        }]
      },
      options: {animation: false}
    });
    const bm = bubble.getDatasetMeta(0);
    bm.controller.setHoverStyle(bm.data[0], 0, 0);
    bm.controller.setHoverStyle(bm.data[1], 0, 1);
    expect(bm.data[0].options.radius).toBe(9);
    expect(bm.data[1].options.radius).toBe(16);
    expect(bm.data[0].options.backgroundColor).toBe(Chart.helpers.getHoverColor('rgb(200, 50, 50)'));
    expect(bm.data[0].$context).toBeUndefined();

    const radar = window.acquireChart({
      type: 'radar',
      data: {
        labels: ['A', 'B', 'C'],
        datasets: [{data: [1, 2, 3], showLine: false, backgroundColor: 'rgb(50, 100, 200)'}]
      },
      options: {animation: false}
    });
    const rm = radar.getDatasetMeta(0);
    rm.controller.setHoverStyle(rm.data[0], 0, 0);
    expect(rm.data[0].options.backgroundColor).toBe(Chart.helpers.getHoverColor('rgb(50, 100, 200)'));
    expect(rm.data[0].$context).toBeUndefined();

    // Animated hover -> frozen active shared -> animated unhover -> _sharedOptions
    const anim = window.acquireChart({
      type: 'scatter',
      data: {datasets: [{data: [{x: 1, y: 1}], backgroundColor: 'rgb(255, 0, 0)'}]},
      options: {animation: {duration: 200}, transitions: {active: {animation: {duration: 200}}}}
    });
    anim.stop();
    const am = anim.getDatasetMeta(0);
    const pt = am.data[0];
    am.controller.setHoverStyle(pt, 0, 0);
    expect(pt.options.$shared).toBe(false);
    expect(Object.isFrozen(pt.options)).toBe(false);
    const t1 = Date.now() + 500;
    Object.values(pt.options.$animations).forEach(function(a) {
      a.tick(t1);
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(pt.options).toBe(am.controller._cachedDataOpts['point-active']);

    am.controller.removeHoverStyle(pt, 0, 0);
    expect(pt.options.$shared).toBe(false);
    expect(Object.isFrozen(pt.options)).toBe(false);
    Object.values(pt.options.$animations).forEach(function(a) {
      a.tick(t1 + 500);
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(pt.options).toBe(am.controller._sharedOptions);

    // Mid-hover-animation destroy() must cancel cleanly without throwing
    am.controller.setHoverStyle(pt, 0, 0);
    expect(function() {
      anim.destroy();
    }).not.toThrow();
  });

  it('should share CanvasGradient statically and preserve _scriptable: false, aliased hoverBorderColor, static override, and recursion detection', function() {
    const gradChart = window.acquireChart({
      type: 'scatter',
      data: {datasets: [{data: [{x: 1, y: 1}]}]},
      options: {animation: false}
    });
    const grad = gradChart.ctx.createLinearGradient(0, 0, 100, 0);
    grad.addColorStop(0, 'red');
    grad.addColorStop(1, 'blue');
    gradChart.data.datasets[0].backgroundColor = grad;
    gradChart.update('none');
    const gm = gradChart.getDatasetMeta(0);
    gm.controller.setHoverStyle(gm.data[0], 0, 0);
    expect(gm.data[0].options.$shared).toBe(true);
    expect(gm.data[0].options.backgroundColor).toBe(grad);
    expect(gm.data[0].$context).toBeUndefined();

    const noScript = window.acquireChart({
      type: 'scatter',
      data: {datasets: [{data: [{x: 1, y: 1}], _scriptable: false}]},
      options: {animation: false}
    });
    const nm = noScript.getDatasetMeta(0);
    nm.controller.setHoverStyle(nm.data[0], 0, 0);
    expect(nm.data[0].options.backgroundColor).toBe(Chart.defaults.hoverBackgroundColor);

    const aliased = window.acquireChart({
      type: 'bar',
      data: {
        labels: ['A', 'B'],
        datasets: [{
          data: [1, 2],
          backgroundColor: ['rgb(255, 0, 0)', 'rgb(0, 0, 255)'],
          borderColor: 'black',
          hoverBorderColor: Chart.defaults.hoverBackgroundColor
        }]
      },
      options: {animation: false}
    });
    const am = aliased.getDatasetMeta(0);
    am.controller.setHoverStyle(am.data[0], 0, 0);
    am.controller.setHoverStyle(am.data[1], 0, 1);
    expect(am.data[0].options.borderColor).toBe(Chart.helpers.getHoverColor('rgb(255, 0, 0)'));
    expect(am.data[1].options.borderColor).toBe(Chart.helpers.getHoverColor('rgb(0, 0, 255)'));

    const overrideLine = window.acquireChart({
      type: 'line',
      data: {
        labels: ['A', 'B'],
        datasets: [{
          data: [1, 2],
          backgroundColor: ['rgb(255, 0, 0)', 'rgb(0, 0, 255)'],
          pointBackgroundColor: 'rgb(128, 0, 128)'
        }]
      },
      options: {animation: false}
    });
    const om = overrideLine.getDatasetMeta(0);
    om.controller.setHoverStyle(om.data[0], 0, 0);
    expect(om.data[0].options.$shared).toBe(true);
    expect(om.data[0].options.backgroundColor).toBe(Chart.helpers.getHoverColor('rgb(128, 0, 128)'));

    const rec = window.acquireChart({
      type: 'scatter',
      data: {datasets: [{data: [{x: 1, y: 1}]}]},
      options: {animation: false}
    });
    const rm = rec.getDatasetMeta(0);
    rec.data.datasets[0].backgroundColor = Chart.defaults.hoverBackgroundColor;
    rec.config.clearCache();
    rm.controller._cachedDataOpts = {};
    expect(function() {
      rm.controller.setHoverStyle(rm.data[0], 0, 0);
    }).toThrow(/Recursion detected/);
  });
});
