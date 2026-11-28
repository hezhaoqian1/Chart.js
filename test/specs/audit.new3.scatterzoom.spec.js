describe('NEW-3: zoomed non-shared to shared options transition regression guards', function() {
  function createCompleteGate() {
    let completeResolve = null;
    return {
      wait() {
        return new Promise((resolve) => {
          completeResolve = resolve;
        });
      },
      onComplete() {
        if (completeResolve) {
          const resolve = completeResolve;
          completeResolve = null;
          resolve();
        }
      }
    };
  }

  function flushMicrotasks() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  for (const chartType of ['scatter', 'line']) {
    it(`should update out-of-window ${chartType} points to shared options after switching from indexable to static pointRadius while zoomed`, async function() {
      const gate = createCompleteGate();
      const data = [];
      for (let i = 0; i <= 10; ++i) {
        data.push({x: i, y: 5});
      }

      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: `ZoomedOptionSharing-${chartType}`,
            data,
            pointRadius: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
          }]
        },
        options: {
          animation: {
            duration: 20,
            onComplete: gate.onComplete
          },
          responsive: false,
          scales: {
            x: {type: 'linear', min: 5, max: 10},
            y: {type: 'linear', min: 0, max: 10}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        chart.stop();
        chart.update('none');

        const meta = chart.getDatasetMeta(0);
        expect(meta.controller._sharedOptions).toBeUndefined();
        expect(meta.data[0].options.radius).toBe(1);
        expect(meta.data[10].options.radius).toBe(11);

        // While zoomed to x: 5..10, switch from indexable to static/shareable pointRadius
        const switchDone = gate.wait();
        chart.data.datasets[0].pointRadius = 8;
        chart.update();
        await switchDone;
        await flushMicrotasks();

        expect(meta.controller._sharedOptions).toBeDefined();
        expect(meta.controller._sharedOptions.radius).toBe(8);

        // Zoom out with default animated update
        const zoomOutDone = gate.wait();
        chart.options.scales.x.min = 0;
        chart.update();
        await zoomOutDone;
        await flushMicrotasks();

        const shared = meta.controller._sharedOptions;
        for (let i = 0; i <= 10; ++i) {
          expect(meta.data[i].options).toBe(shared);
          expect(meta.data[i].options.radius).toBe(8);
        }
      } finally {
        chart.stop();
      }
    });
  }

  it('should update all existing points when switching to static pointRadius and pushing a new point in the same zoomed update', async function() {
    const gate = createCompleteGate();
    const data = [];
    for (let i = 0; i <= 10; ++i) {
      data.push({x: i, y: 5});
    }

    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'ZoomedPushOptionSharing',
          data,
          pointRadius: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
        }]
      },
      options: {
        animation: {
          duration: 20,
          onComplete: gate.onComplete
        },
        responsive: false,
        scales: {
          x: {type: 'linear', min: 5, max: 11},
          y: {type: 'linear', min: 0, max: 10}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      chart.stop();
      chart.update('none');

      const switchDone = gate.wait();
      chart.data.datasets[0].pointRadius = 8;
      chart.data.datasets[0].data.push({x: 11, y: 5});
      chart.update();
      await switchDone;
      await flushMicrotasks();

      const meta = chart.getDatasetMeta(0);
      const shared = meta.controller._sharedOptions;
      expect(shared).toBeDefined();
      for (let i = 0; i <= 11; ++i) {
        expect(meta.data[i].options).toBe(shared);
        expect(meta.data[i].options.radius).toBe(8);
      }
    } finally {
      chart.stop();
    }
  });

  it('should not cancel or stretch mid-fade hover animations when chart.update() runs', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'MidFadePreservation',
          data: [{x: 20, y: 50}, {x: 50, y: 50}, {x: 80, y: 50}],
          pointRadius: 3,
          pointHitRadius: 1,
          pointHoverRadius: 10,
          pointHoverHitRadius: 20
        }]
      },
      options: {
        animation: {duration: 1000},
        transitions: {
          active: {
            animation: {duration: 100},
            animations: {
              hitRadius: {duration: 200}
            }
          }
        },
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      chart.stop();
      chart.update('none');

      const meta = chart.getDatasetMeta(0);
      const shared = meta.controller._sharedOptions;
      const pt = meta.data[1];

      chart.setActiveElements([{datasetIndex: 0, index: 1}]);
      chart.setActiveElements([]);

      const hitAnimBefore = pt.options.$animations && pt.options.$animations.hitRadius;
      const radAnimBefore = pt.options.$animations && pt.options.$animations.radius;
      expect(hitAnimBefore && hitAnimBefore.active()).toBe(true);
      expect(radAnimBefore && radAnimBefore.active()).toBe(true);
      const radDurationBefore = radAnimBefore._duration;

      chart.update();

      expect(pt.options).not.toBe(shared);
      expect(pt.options.$animations.hitRadius.active()).toBe(true);
      expect(pt.options.$animations.radius.active()).toBe(true);
      expect(pt.options.$animations.radius._duration).toBe(radDurationBefore);
    } finally {
      chart.stop();
    }
  });
});
