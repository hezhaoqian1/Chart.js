describe('Audit Bug 5 & New Bug A (P1): DatasetController.updateSharedOptions mid-animation cancellation and redraw', function() {
  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function waitFrames(count) {
    let remaining = count;
    return new Promise((resolve) => {
      function step() {
        remaining--;
        if (remaining <= 0) {
          resolve();
        } else {
          requestAnimationFrame(step);
        }
      }
      requestAnimationFrame(step);
    });
  }

  for (const chartType of ['scatter', 'line']) {
    it(`B5-1: should cancel active sharedOptions animations when animation is set to false mid-flight (${chartType})`, async function() {
      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: `SharedAnimCancel-${chartType}`,
            data: [{x: 10, y: 10}, {x: 20, y: 30}, {x: 30, y: 20}],
            pointRadius: 3,
            pointBackgroundColor: 'rgb(0, 0, 255)'
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 40},
            y: {type: 'linear', min: 0, max: 40}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const dataset = chart.data.datasets[0];
        const meta = chart.getDatasetMeta(0);
        const shared = meta.controller._sharedOptions;

        expect(shared).toBeDefined();
        expect(meta.data[0].options).toBe(shared);
        expect(meta.data[0].options.radius).toBe(3);

        // Start a shared-options animation from radius 3 -> 10.
        chart.options.animation = {duration: 1000};
        dataset.pointRadius = 10;
        dataset.pointBackgroundColor = 'rgb(255, 0, 0)';
        chart.update();

        await delay(30);
        expect(shared.$animations.radius.active()).toBe(true);
        expect(shared.$animations.backgroundColor.active()).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');

        // Disable animations mid-flight and update with default mode (not 'none').
        chart.options.animation = false;
        dataset.pointRadius = 20;
        dataset.pointBackgroundColor = 'rgb(0, 128, 0)';
        chart.update();

        expect(shared.$animations.radius.active()).toBe(false);
        expect(shared.$animations.backgroundColor.active()).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);
        expect(meta.data[0].options.radius).toBe(20);
        expect(meta.data[0].options.backgroundColor).toBe('rgb(0, 128, 0)');

        // Allow several rAF ticks to run and verify cancelled animations do not overwrite new values.
        await delay(80);
        await waitFrames(2);

        expect(shared.$animations.radius.active()).toBe(false);
        expect(shared.$animations.backgroundColor.active()).toBe(false);
        for (const point of meta.data) {
          expect(point.options.radius).toBe(20);
          expect(point.options.backgroundColor).toBe('rgb(0, 128, 0)');
        }
      } finally {
        chart.stop();
      }
    });

    it(`B5-2: should cancel active sharedOptions animations when dataset.animation is set to false mid-flight (${chartType})`, async function() {
      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: `DatasetAnimCancel-${chartType}`,
            data: [{x: 10, y: 10}, {x: 20, y: 30}, {x: 30, y: 20}],
            pointRadius: 3,
            pointBackgroundColor: 'rgb(0, 0, 255)'
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 40},
            y: {type: 'linear', min: 0, max: 40}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const dataset = chart.data.datasets[0];
        const meta = chart.getDatasetMeta(0);
        const shared = meta.controller._sharedOptions;

        expect(shared).toBeDefined();

        chart.options.animation = {duration: 1000};
        dataset.pointRadius = 10;
        dataset.pointBackgroundColor = 'rgb(255, 0, 0)';
        chart.update();

        await delay(30);
        expect(shared.$animations.radius.active()).toBe(true);
        expect(shared.$animations.backgroundColor.active()).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');

        // Keep chart.options.animation enabled, disable per-dataset animation only.
        dataset.animation = false;
        dataset.pointRadius = 18;
        dataset.pointBackgroundColor = 'rgb(0, 128, 0)';
        chart.update();

        expect(shared.$animations.radius.active()).toBe(false);
        expect(shared.$animations.backgroundColor.active()).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);
        expect(meta.data[0].options.radius).toBe(18);
        expect(meta.data[0].options.backgroundColor).toBe('rgb(0, 128, 0)');

        await delay(80);
        await waitFrames(2);

        expect(shared.$animations.radius.active()).toBe(false);
        expect(shared.$animations.backgroundColor.active()).toBe(false);
        for (const point of meta.data) {
          expect(point.options.radius).toBe(18);
          expect(point.options.backgroundColor).toBe('rgb(0, 128, 0)');
        }
      } finally {
        chart.stop();
      }
    });
  }

  for (const cfg of [
    {type: 'line', data: [{x: 1, y: 10}, {x: 2, y: 20}], prop: 'pointRadius', init: 3, mid: 18, end: 2},
    {type: 'scatter', data: [{x: 1, y: 10}, {x: 2, y: 20}], prop: 'pointRadius', init: 3, mid: 18, end: 2},
    {type: 'bar', data: [10, 20], labels: ['A', 'B'], prop: 'backgroundColor', init: 'rgb(255, 0, 0)', mid: 'rgb(0, 0, 255)', end: 'rgb(0, 128, 0)'},
    {type: 'doughnut', data: [10, 20], labels: ['A', 'B'], prop: 'backgroundColor', init: 'rgb(255, 0, 0)', mid: 'rgb(0, 0, 255)', end: 'rgb(0, 128, 0)'}
  ]) {
    it(`B5-3 (New Bug A): should synchronously redraw canvas on chart.update('none') mid-shared-option animation (${cfg.type})`, async function() {
      const ds = {label: cfg.type, data: cfg.data};
      ds[cfg.prop] = cfg.init;
      const chart = window.acquireChart({
        type: cfg.type,
        data: {
          labels: cfg.labels,
          datasets: [ds]
        },
        options: {
          animation: false,
          responsive: false
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        let completeCount = 0;
        chart.options.animation = {
          duration: 1000,
          onComplete() {
            completeCount++;
          }
        };
        ds[cfg.prop] = cfg.mid;
        chart.update();

        await waitFrames(2);
        const drawSpy = vi.spyOn(chart, 'draw');

        ds[cfg.prop] = cfg.end;
        chart.update('none');

        // Must synchronously redraw instead of leaving the canvas frozen on the mid-animation frame.
        expect(drawSpy).toHaveBeenCalledTimes(1);
        expect(completeCount).toBe(1);

        await waitFrames(3);
        expect(completeCount).toBe(1);
      } finally {
        chart.stop();
      }
    });
  }

  for (const chartType of ['line', 'scatter']) {
    it(`B5-4 (Issue #2): should cancel looping sharedOptions animations and stop rAF when switching static -> scriptable with animation: false (${chartType})`, async function() {
      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: `LoopToScriptable-${chartType}`,
            data: [{x: 10, y: 10}, {x: 20, y: 30}, {x: 30, y: 20}],
            pointRadius: 3
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 40},
            y: {type: 'linear', min: 0, max: 40}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const dataset = chart.data.datasets[0];
        const meta = chart.getDatasetMeta(0);
        const shared = meta.controller._sharedOptions;

        chart.options.animation = {duration: 200, loop: true};
        dataset.pointRadius = 12;
        chart.update();

        await waitFrames(2);
        expect(shared.$animations.radius.active()).toBe(true);
        expect(Chart.animator.has(chart)).toBe(true);
        expect(Chart.animator.running(chart)).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');

        chart.options.animation = false;
        dataset.pointRadius = (ctx) => (ctx.dataIndex + 1) * 4;
        chart.update();

        expect(shared.$animations.radius.active()).toBe(false);
        expect(meta.controller._sharedOptions).toBeUndefined();
        expect(Chart.animator.has(chart)).toBe(false);
        expect(Chart.animator.running(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);
        expect(meta.data[0].options.radius).toBe(4);
        expect(meta.data[2].options.radius).toBe(12);

        await waitFrames(3);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(Chart.animator.running(chart)).toBe(false);
        expect(Chart.animator._running).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);
      } finally {
        chart.stop();
      }
    });

    it(`B5-5 (Issue #2): should synchronously redraw and cancel finite sharedOptions animations when switching static -> scriptable via update("none") (${chartType})`, async function() {
      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: `FiniteToScriptable-${chartType}`,
            data: [{x: 10, y: 10}, {x: 20, y: 30}, {x: 30, y: 20}],
            pointRadius: 3
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 40},
            y: {type: 'linear', min: 0, max: 40}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const dataset = chart.data.datasets[0];
        const meta = chart.getDatasetMeta(0);
        const shared = meta.controller._sharedOptions;

        chart.options.animation = {duration: 1000};
        dataset.pointRadius = 15;
        chart.update();

        await waitFrames(2);
        expect(shared.$animations.radius.active()).toBe(true);
        expect(Chart.animator.has(chart)).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');

        dataset.pointRadius = (ctx) => (ctx.dataIndex + 1) * 5;
        chart.update('none');

        expect(shared.$animations.radius.active()).toBe(false);
        expect(meta.controller._sharedOptions).toBeUndefined();
        expect(Chart.animator.has(chart)).toBe(false);
        expect(Chart.animator.running(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);
        expect(meta.data[0].options.radius).toBe(5);
        expect(meta.data[2].options.radius).toBe(15);

        await waitFrames(3);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);
      } finally {
        chart.stop();
      }
    });

    it(`B5-8 (Guard): should not cancel a live retargeted sharedOptions animation on a second animated update (${chartType})`, async function() {
      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: `RetargetShared-${chartType}`,
            data: [{x: 10, y: 10}, {x: 20, y: 30}, {x: 30, y: 20}],
            pointRadius: 3
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 40},
            y: {type: 'linear', min: 0, max: 40}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const dataset = chart.data.datasets[0];
        const shared = chart.getDatasetMeta(0).controller._sharedOptions;

        chart.options.animation = {duration: 1000};
        dataset.pointRadius = 10;
        chart.update();

        await waitFrames(2);
        const origAnim = shared.$animations.radius;
        expect(origAnim.active()).toBe(true);
        expect(origAnim._to).toBe(10);

        dataset.pointRadius = 20;
        chart.update();

        expect(shared.$animations.radius).toBe(origAnim);
        expect(shared.$animations.radius.active()).toBe(true);
        expect(shared.$animations.radius._to).toBe(20);
        expect(Chart.animator.has(chart)).toBe(true);
        expect(Chart.animator.running(chart)).toBe(true);

        await waitFrames(2);
        expect(shared.$animations.radius.active()).toBe(true);
        expect(shared.$animations.radius._to).toBe(20);
        expect(Chart.animator.running(chart)).toBe(true);
      } finally {
        chart.stop();
      }
    });
  }

  it('B5-6a (_destroy rAF leak): should cancel looping sharedOptions animations when a dataset is removed via datasets.splice(0, 1)', async function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'RemoveLoop',
          data: [{x: 10, y: 10}, {x: 20, y: 30}],
          pointRadius: 3
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 40},
          y: {type: 'linear', min: 0, max: 40}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      const shared = chart.getDatasetMeta(0).controller._sharedOptions;

      chart.options.animation = {duration: 200, loop: true};
      chart.data.datasets[0].pointRadius = 12;
      chart.update();

      await waitFrames(2);
      expect(shared.$animations.radius.active()).toBe(true);
      expect(Chart.animator.has(chart)).toBe(true);

      const drawSpy = vi.spyOn(chart, 'draw');

      chart.data.datasets.splice(0, 1);
      chart.update();

      expect(shared.$animations.radius.active()).toBe(false);
      expect(Chart.animator.has(chart)).toBe(false);
      expect(Chart.animator.running(chart)).toBe(false);
      expect(drawSpy).toHaveBeenCalledTimes(1);

      await waitFrames(3);
      expect(Chart.animator.has(chart)).toBe(false);
      expect(Chart.animator._running).toBe(false);
      expect(drawSpy).toHaveBeenCalledTimes(1);
    } finally {
      chart.stop();
    }
  });

  it('B5-6b (_destroy rAF leak): should cancel looping sharedOptions animations when dataset.type changes from line to bar mid-flight', async function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['A', 'B', 'C'],
        datasets: [{
          type: 'line',
          label: 'TypeSwitchLoop',
          data: [10, 20, 30],
          pointRadius: 3
        }]
      },
      options: {
        animation: false,
        responsive: false
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      const oldShared = chart.getDatasetMeta(0).controller._sharedOptions;

      chart.options.animation = {duration: 200, loop: true};
      chart.data.datasets[0].pointRadius = 12;
      chart.update();

      await waitFrames(2);
      expect(oldShared.$animations.radius.active()).toBe(true);
      expect(Chart.animator.has(chart)).toBe(true);

      const drawSpy = vi.spyOn(chart, 'draw');

      chart.data.datasets[0].type = 'bar';
      chart.options.animation = false;
      chart.update();

      expect(oldShared.$animations.radius.active()).toBe(false);
      expect(chart.getDatasetMeta(0).type).toBe('bar');
      expect(Chart.animator.has(chart)).toBe(false);
      expect(Chart.animator.running(chart)).toBe(false);
      expect(drawSpy).toHaveBeenCalledTimes(1);

      await waitFrames(3);
      expect(Chart.animator.has(chart)).toBe(false);
      expect(Chart.animator._running).toBe(false);
      expect(drawSpy).toHaveBeenCalledTimes(1);
    } finally {
      chart.stop();
    }
  });

  it('B5-7 (reset keep=true + Guard): should cancel in-flight sharedOptions anims on update("reset") while preserving _sharedOptions identity across all 20 points on zoomed line', async function() {
    const data = [];
    for (let i = 0; i < 20; ++i) {
      data.push({x: i, y: (i % 5) * 20});
    }
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'ZoomedResetShared',
          data,
          pointRadius: 3
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 8, max: 12},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      const dataset = chart.data.datasets[0];
      const meta = chart.getDatasetMeta(0);
      const ctrl = meta.controller;

      chart.update();
      const shared = ctrl._sharedOptions;
      expect(shared).toBeDefined();
      expect(ctrl._drawStart).toBeGreaterThan(0);
      expect(ctrl._drawStart + ctrl._drawCount).toBeLessThan(20);

      chart.options.animation = {duration: 1000};
      dataset.pointRadius = 15;
      chart.update();

      await waitFrames(2);
      expect(shared.$animations.radius.active()).toBe(true);
      expect(Chart.animator.has(chart)).toBe(true);

      const drawSpy = vi.spyOn(chart, 'draw');

      chart.update('reset');

      expect(shared.$animations.radius.active()).toBe(false);
      expect(Chart.animator.has(chart)).toBe(false);
      expect(Chart.animator.running(chart)).toBe(false);
      expect(drawSpy).toHaveBeenCalledTimes(1);

      expect(ctrl._sharedOptions).toBe(shared);
      for (let i = 0; i < meta.data.length; ++i) {
        expect(meta.data[i].options).toBe(shared);
      }

      await waitFrames(3);
      expect(Chart.animator.has(chart)).toBe(false);
      expect(drawSpy).toHaveBeenCalledTimes(1);

      chart.options.scales.x.min = 0;
      chart.options.scales.x.max = 19;
      dataset.pointRadius = 9;
      chart.update('none');
      for (let i = 0; i < meta.data.length; ++i) {
        expect(meta.data[i].options).toBe(shared);
        expect(meta.data[i].options.radius).toBe(9);
      }
    } finally {
      chart.stop();
    }
  });
});
