describe('Audit BUG-1 (#54 S-2 K5): mid-flight hover animation + update(none) must not clobber target.options', function() {
  async function flushMicrotasks() {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  }

  function tickChartAnims(chart, time) {
    const entry = Chart.animator._charts.get(chart);
    if (!entry) {
      return;
    }
    entry.items.slice().forEach(function(anim) {
      anim.tick(time);
    });
  }

  for (const chartType of ['line', 'scatter', 'bar', 'doughnut']) {
    it('should not clobber unhovered element options with stale frozen active options after update(none) (' + chartType + ')', async function() {
      const data = chartType === 'scatter'
        ? [{x: 1, y: 10}, {x: 2, y: 20}]
        : [10, 20];
      const chart = window.acquireChart({
        type: chartType,
        data: {
          labels: ['a', 'b'],
          datasets: [{
            data,
            backgroundColor: 'rgb(255, 0, 0)',
            pointRadius: 5,
            pointHoverRadius: 10
          }]
        },
        options: {
          animation: {duration: 200},
          transitions: {active: {animation: {duration: 200}}}
        }
      });
      chart.stop();

      const meta = chart.getDatasetMeta(0);
      const el0 = meta.data[0];

      // 1. Start hover animation on element 0 (registers awaitAll -> frozen red active options)
      chart.setActiveElements([{datasetIndex: 0, index: 0}]);
      const hoverAnims = Object.values(el0.options.$animations);
      expect(el0.options.$shared).toBe(false);
      expect(hoverAnims.length).toBeGreaterThan(0);

      // 2. Mid-flight: dashboard updates color and calls update('none')
      chart.data.datasets[0].backgroundColor = 'rgb(0, 200, 0)';
      chart.update('none');

      // 3. User unhovers element 0 (starts a later unhover anim or leaves sharedOptions active)
      chart.setActiveElements([]);

      // 4. Stale hover animation from step 1 finishes first (e.g. 50ms before step 3)
      const finishTime = Date.now() + 500;
      hoverAnims.forEach(function(anim) {
        anim.tick(finishTime);
      });
      await flushMicrotasks();

      expect(el0.active).toBe(false);
      expect(el0.options.backgroundColor).toBe('rgb(0, 200, 0)');
      if (chartType === 'line' || chartType === 'scatter') {
        expect(el0.options.radius).toBe(5);
      }

      // 5. All remaining animations settle cleanly to sharedOptions
      tickChartAnims(chart, finishTime + 500);
      await flushMicrotasks();
      expect(el0.options).toBe(meta.controller._sharedOptions);
    });
  }

  it('should not clobber unshared array options or previously hovered point when switching hover target after update(none)', async function() {
    // Case A: switching from shared color to per-element array colors mid-hover
    const chartA = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: [{x: 1, y: 10}, {x: 2, y: 20}],
          backgroundColor: 'rgb(255, 0, 0)',
          pointRadius: 5,
          pointHoverRadius: 10
        }]
      },
      options: {
        animation: {duration: 200},
        transitions: {active: {animation: {duration: 200}}}
      }
    });
    chartA.stop();
    const elA0 = chartA.getDatasetMeta(0).data[0];

    chartA.setActiveElements([{datasetIndex: 0, index: 0}]);
    chartA.data.datasets[0].backgroundColor = ['rgb(0, 200, 0)', 'rgb(0, 0, 200)'];
    chartA.update('none');
    chartA.setActiveElements([]);

    tickChartAnims(chartA, Date.now() + 500);
    await flushMicrotasks();

    expect(elA0.active).toBe(false);
    expect(elA0.options.backgroundColor).toBe('rgb(0, 200, 0)');
    expect(elA0.options.radius).toBe(5);

    // Case B: hover pt0 -> update('none') -> move cursor to pt1 -> pt0 must stay unhovered & meta._st consistent
    const chartB = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: [{x: 1, y: 10}, {x: 2, y: 20}],
          backgroundColor: 'rgb(255, 0, 0)',
          pointRadius: 5,
          pointHoverRadius: 10
        }]
      },
      options: {
        animation: {duration: 200},
        transitions: {active: {animation: {duration: 200}}}
      }
    });
    chartB.stop();
    const metaB = chartB.getDatasetMeta(0);
    const elB0 = metaB.data[0];

    chartB.setActiveElements([{datasetIndex: 0, index: 0}]);
    const hoverAnimsB = Object.values(elB0.options.$animations);
    chartB.data.datasets[0].backgroundColor = 'rgb(0, 200, 0)';
    chartB.update('none');
    chartB.setActiveElements([{datasetIndex: 0, index: 1}]);
    metaB.controller.draw();

    const tB = Date.now() + 500;
    hoverAnimsB.forEach(function(anim) {
      anim.tick(tB);
    });
    await flushMicrotasks();

    expect(elB0.active).toBe(false);
    expect(elB0.options.backgroundColor).toBe('rgb(0, 200, 0)');
    expect(elB0.options.radius).toBe(5);
    tickChartAnims(chartB, tB + 500);
    await flushMicrotasks();
    expect(elB0.options).toBe(metaB.controller._sharedOptions);
    metaB.controller.draw();
    expect(metaB._st && metaB._st.has(elB0)).toBe(false);
  });

  it('should still assign shared active and shared default options normally when not superseded by update(none)', async function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: [{x: 1, y: 10}],
          backgroundColor: 'rgb(255, 0, 0)',
          pointRadius: 5,
          pointHoverRadius: 10
        }]
      },
      options: {
        animation: {duration: 200},
        transitions: {active: {animation: {duration: 200}}}
      }
    });
    chart.stop();
    const meta = chart.getDatasetMeta(0);
    const el = meta.data[0];

    chart.setActiveElements([{datasetIndex: 0, index: 0}]);
    tickChartAnims(chart, Date.now() + 500);
    await flushMicrotasks();
    expect(el.options).toBe(meta.controller._cachedDataOpts['point-active']);

    chart.setActiveElements([]);
    tickChartAnims(chart, Date.now() + 1000);
    await flushMicrotasks();
    expect(el.options).toBe(meta.controller._sharedOptions);
  });

  for (const chartType of ['line', 'scatter', 'bar', 'doughnut']) {
    it('should not stick to frozen active options on synchronous hover+unhover with transitions.active.animation.duration: 0 (' + chartType + ')', async function() {
      const data = chartType === 'scatter'
        ? [{x: 1, y: 10}, {x: 2, y: 20}]
        : [10, 20];
      const chart = window.acquireChart({
        type: chartType,
        data: {
          labels: ['a', 'b'],
          datasets: [{
            data,
            backgroundColor: 'rgb(255, 0, 0)',
            pointRadius: 5,
            pointHoverRadius: 10
          }]
        },
        options: {
          animation: {duration: 200},
          transitions: {active: {animation: {duration: 0}}}
        }
      });
      chart.stop();

      const meta = chart.getDatasetMeta(0);
      const el0 = meta.data[0];

      chart.setActiveElements([{datasetIndex: 0, index: 0}]);
      chart.setActiveElements([]);
      await flushMicrotasks();

      expect(el0.active).toBe(false);
      expect(el0.options).toBe(meta.controller._sharedOptions);
      expect(el0.options.backgroundColor).toBe('rgb(255, 0, 0)');
      if (chartType === 'line' || chartType === 'scatter') {
        expect(el0.options.radius).toBe(5);
        meta.controller.draw();
        expect(meta._st && meta._st.has(el0)).toBe(false);
      }
    });
  }

  it('should not stick on Bar chart with animations.colors: false on synchronous hover+unhover', async function() {
    // Repro 2: Bar chart with animations: {colors: false}
    const bar = window.acquireChart({
      type: 'bar',
      data: {
        labels: ['a', 'b'],
        datasets: [{data: [10, 20], backgroundColor: 'rgb(255, 0, 0)'}]
      },
      options: {
        animation: {duration: 200},
        animations: {colors: false}
      }
    });
    bar.stop();
    const barMeta = bar.getDatasetMeta(0);
    const bar0 = barMeta.data[0];

    bar.setActiveElements([{datasetIndex: 0, index: 0}]);
    bar.setActiveElements([]);
    await flushMicrotasks();

    expect(bar0.active).toBe(false);
    expect(bar0.options).toBe(barMeta.controller._sharedOptions);
    expect(bar0.options.backgroundColor).toBe('rgb(255, 0, 0)');
  });

  it('should not clobber synchronous unshared array update after transitions.active.animation.duration: 0 hover', async function() {
    // Repro 3: duration: 0 hover followed synchronously by unshared array backgroundColor update()
    const scatter = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: [{x: 1, y: 10}, {x: 2, y: 20}],
          backgroundColor: 'rgb(255, 0, 0)',
          pointRadius: 5,
          pointHoverRadius: 10
        }]
      },
      options: {
        animation: {duration: 200},
        transitions: {active: {animation: {duration: 0}}}
      }
    });
    scatter.stop();
    const scEl0 = scatter.getDatasetMeta(0).data[0];

    scatter.setActiveElements([{datasetIndex: 0, index: 0}]);
    scatter.data.datasets[0].backgroundColor = ['rgb(0, 200, 0)', 'rgb(0, 0, 200)'];
    scatter.update();
    await flushMicrotasks();

    tickChartAnims(scatter, Date.now() + 500);
    await flushMicrotasks();

    expect(scEl0.active).toBe(true);
    expect(scEl0.options.$shared).toBe(false);
    expect(scEl0.options.backgroundColor).toBe(Chart.helpers.getHoverColor('rgb(0, 200, 0)'));
  });

  it('should not clobber unhover started synchronously from onProgress on the hover completion tick', async function() {
    // Repro 4: default animated hover + onProgress unhovering synchronously on completion frame
    let unhovered = false;
    let el0;
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          data: [{x: 1, y: 10}, {x: 2, y: 20}],
          backgroundColor: 'rgb(255, 0, 0)',
          pointRadius: 5,
          pointHoverRadius: 10
        }]
      },
      options: {
        animation: {
          duration: 200,
          onProgress: function() {
            if (!unhovered && el0 && chart.getActiveElements().length > 0 && el0.options.radius === 10) {
              unhovered = true;
              chart.setActiveElements([]);
            }
          }
        },
        transitions: {active: {animation: {duration: 200}}}
      }
    });
    chart.stop();
    const meta = chart.getDatasetMeta(0);
    el0 = meta.data[0];

    chart.setActiveElements([{datasetIndex: 0, index: 0}]);
    chart.render();
    // Simulate animator._update(t1): ticks hover anims to completion, draws, and notifies onProgress synchronously before microtasks drain
    const t1 = Date.now() + 500;
    Chart.animator._update(t1);
    expect(unhovered).toBe(true);

    await flushMicrotasks();
    // Mid-unhover or settled, stale hover microtask must NOT have clobbered el0.options with frozen active options
    Chart.animator._update(t1 + 500);
    await flushMicrotasks();

    expect(el0.active).toBe(false);
    expect(el0.options).toBe(meta.controller._sharedOptions);
    expect(el0.options.backgroundColor).toBe('rgb(255, 0, 0)');
    expect(el0.options.radius).toBe(5);
  });
});
