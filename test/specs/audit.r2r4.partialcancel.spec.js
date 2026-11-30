describe('Audit R2 (P1) & R4 (P2): partial shared-option animation cancel redraw and animator entry.initial reset', function() {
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

  function acquireAnimChart(type) {
    return window.acquireChart({
      type,
      data: {
        datasets: [{
          label: `PartialCancel-${type}`,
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
  }

  for (const chartType of ['line', 'scatter']) {
    it(`R2-1: should synchronously redraw canvas on update("show") when show animations disable colors and numbers mid-flight (${chartType})`, async function() {
      const chart = acquireAnimChart(chartType);
      try {
        const dataset = chart.data.datasets[0];
        const meta = chart.getDatasetMeta(0);
        const shared = meta.controller._sharedOptions;

        expect(shared).toBeDefined();
        expect(shared.radius).toBe(3);

        // Start a shared-option radius animation.
        chart.options.animation = {duration: 1000};
        dataset.pointRadius = 15;
        chart.update();

        await waitFrames(2);
        expect(shared.$animations.radius.active()).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');

        // Disable colors and numbers in the show transition while leaving defaults.transitions.show.animations.visible
        // so anims._properties.size > 0 and anims.update(sharedOptions, newOptions) cancels radius and returns undefined.
        chart.options.transitions = {
          show: {
            animations: {
              colors: false,
              numbers: false
            }
          }
        };
        dataset.pointRadius = 22;
        chart.update('show');

        expect(shared.$animations.radius.active()).toBe(false);
        expect(shared.radius).toBe(22);
        expect(drawSpy).toHaveBeenCalledTimes(1);

        await waitFrames(3);
        expect(drawSpy).toHaveBeenCalledTimes(1);
        expect(shared.radius).toBe(22);
      } finally {
        chart.stop();
      }
    });

    it(`R2-2: should synchronously redraw canvas on default update() when partial animations disable numbers/colors mid-flight (${chartType})`, async function() {
      const chart = acquireAnimChart(chartType);
      try {
        const dataset = chart.data.datasets[0];
        const shared = chart.getDatasetMeta(0).controller._sharedOptions;

        chart.options.animation = {duration: 1000};
        dataset.pointRadius = 14;
        chart.update();

        await waitFrames(2);
        expect(shared.$animations.radius.active()).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');

        // Keep one unrelated animated property so anims._properties.size > 0 while disabling colors and numbers.
        chart.options.animations = {
          colors: false,
          numbers: false,
          circumference: {duration: 200}
        };
        dataset.pointRadius = 20;
        chart.update();

        expect(shared.$animations.radius.active()).toBe(false);
        expect(shared.radius).toBe(20);
        expect(drawSpy).toHaveBeenCalledTimes(1);

        await waitFrames(3);
        expect(shared.radius).toBe(20);
      } finally {
        chart.stop();
      }
    });
  }

  for (const cancelMode of ['none', 'show-partial']) {
    it(`R4-1: should clear animator entry.initial after cancelling initial shared animation via ${cancelMode} so subsequent animation reports initial=false`, async function() {
      const chart = acquireAnimChart('line');
      try {
        const dataset = chart.data.datasets[0];
        const shared = chart.getDatasetMeta(0).controller._sharedOptions;

        // First animation on the chart: animator entry.initial starts true.
        chart.options.animation = {duration: 1000};
        dataset.pointRadius = 15;
        chart.update();

        await waitFrames(2);
        expect(shared.$animations.radius.active()).toBe(true);

        if (cancelMode === 'none') {
          dataset.pointRadius = 18;
          chart.update('none');
        } else {
          chart.options.transitions = {
            show: {
              animations: {
                colors: false,
                numbers: false
              }
            }
          };
          dataset.pointRadius = 18;
          chart.update('show');
        }

        expect(shared.$animations.radius.active()).toBe(false);

        // Start a subsequent real animation and verify its completion event reports initial === false.
        let observedInitial = null;
        const done = new Promise((resolve) => {
          chart.options.transitions = {};
          chart.options.animation = {
            duration: 40,
            onComplete(ctx) {
              observedInitial = ctx.initial;
              resolve();
            }
          };
        });
        dataset.pointRadius = 6;
        chart.update();

        await done;
        expect(observedInitial).toBe(false);
      } finally {
        chart.stop();
      }
    });
  }
});
