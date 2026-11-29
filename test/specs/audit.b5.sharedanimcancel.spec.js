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
});
