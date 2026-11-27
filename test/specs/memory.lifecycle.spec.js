describe('Chart lifecycle memory leak regressions', function() {
  function generateSharedSeries(count) {
    const data = new Array(count);
    for (let i = 0; i < count; i++) {
      data[i] = {x: i, y: Math.sin(i / 50) * 40 + 50};
    }
    return data;
  }

  function getArrayListenerCount(arr) {
    if (!arr || !arr._chartjs || !Array.isArray(arr._chartjs.listeners)) {
      return 0;
    }
    return arr._chartjs.listeners.length;
  }

  function waitForCondition(predicate, timeoutMs = 2000) {
    const deadline = performance.now() + timeoutMs;
    return new Promise((resolve, reject) => {
      function check() {
        if (predicate()) {
          resolve();
          return;
        }
        if (performance.now() >= deadline) {
          reject(new Error('Timed out waiting for lifecycle condition'));
          return;
        }
        requestAnimationFrame(check);
      }
      check();
    });
  }

  describe('SPA unmount clearing chart.data.datasets before destroy()', function() {
    it('should detach all external data array listeners across 50 SPA unmount cycles and preserve _metasets length', async function() {
      const sourceData = generateSharedSeries(2000);

      for (let i = 0; i < 50; i++) {
        const chart = window.acquireChart({
          type: 'line',
          data: {
            datasets: [{
              label: `SPA Cycle ${i}`,
              data: sourceData,
              pointRadius: 0,
            }],
          },
          options: {
            scales: {
              x: {type: 'linear'},
              y: {type: 'linear'},
            },
          },
        });

        const area = chart.chartArea;
        await triggerMouseEvent(chart, 'mousemove', {
          x: (area.left + area.right) * 0.5,
          y: (area.top + area.bottom) * 0.5,
        });

        chart.data.datasets = [];
        window.releaseChart(chart);
      }

      expect(getArrayListenerCount(sourceData)).toBe(0);
      expect(sourceData._chartjs).toBeUndefined();
      expect(() => sourceData.push({x: 9999, y: 1})).not.toThrow();
      expect(getArrayListenerCount(sourceData)).toBe(0);

      // Replacing datasets before destroy() must also unlisten original array and keep sparse _metasets length.
      const replacedSource = generateSharedSeries(100);
      const replaceChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Before Replace',
            data: replacedSource,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear'},
          },
        },
      });
      replaceChart.data.datasets = [{label: 'After Replace', data: [{x: 0, y: 1}]}];
      window.releaseChart(replaceChart);

      expect(getArrayListenerCount(replacedSource)).toBe(0);
      expect(replaceChart._metasets.length).toBe(1);
      expect(replaceChart._metasets[0]).toBeUndefined();
    });

    it('should detach all external data listeners when datasets are partially shrunk before destroy()', function() {
      const ds0 = generateSharedSeries(50);
      const ds1 = generateSharedSeries(50);
      const ds2 = generateSharedSeries(50);

      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [
            {label: 'Series 0', data: ds0},
            {label: 'Series 1', data: ds1},
            {label: 'Series 2', data: ds2},
          ],
        },
        options: {
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear'},
          },
        },
      });

      chart.data.datasets = [chart.data.datasets[0]];
      window.releaseChart(chart);

      for (const arr of [ds0, ds1, ds2]) {
        expect(getArrayListenerCount(arr)).toBe(0);
        expect(arr._chartjs).toBeUndefined();
      }
      expect(chart._metasets.length).toBe(3);
      expect(chart._metasets[0]).toBeUndefined();
      expect(chart._metasets[1]).toBeUndefined();
      expect(chart._metasets[2]).toBeUndefined();
    });

    it('should clear active elements, _sortedMetasets, and _lastEvent references on destroy() after hover', async function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Hover Cleanup',
            data: [{x: 10, y: 20}, {x: 50, y: 60}, {x: 90, y: 30}],
            pointRadius: 5,
            pointHitRadius: 5,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const targetPoint = chart.getDatasetMeta(0).data[1];
      await triggerMouseEvent(chart, 'mousemove', targetPoint);

      expect(chart.getActiveElements().length).toBeGreaterThan(0);
      expect(chart._lastEvent).toBeDefined();
      expect(chart._sortedMetasets.length).toBe(1);

      window.releaseChart(chart);

      expect(chart.getActiveElements()).toEqual([]);
      expect(chart._sortedMetasets).toEqual([]);
      expect(chart._lastEvent).toBeUndefined();
    });
  });

  describe('invalid canvas initialization cleanup', function() {
    it('should not leak failed Chart instances into Chart.instances when canvas cannot be acquired', function() {
      const beforeIds = Object.keys(Chart.instances);
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      let failedChart;
      let errorCallCount = 0;
      try {
        failedChart = new Chart('nonexistent-canvas-id-for-leak-test', {
          type: 'line',
          data: {datasets: []},
        });
        errorCallCount = errorSpy.mock.calls.length;
      } finally {
        errorSpy.mockRestore();
      }

      const afterIds = Object.keys(Chart.instances);
      const leakedInstance = Chart.instances[failedChart.id];
      try {
        expect(errorCallCount).toBe(1);
        expect(afterIds.length).toBe(beforeIds.length);
        expect(leakedInstance).toBeUndefined();
      } finally {
        if (leakedInstance) {
          delete Chart.instances[failedChart.id];
        }
      }
    });
  });

  describe('responsive canvas detach and re-attach observer lifecycle', function() {
    it('should remove detach listener when detached from DOM, recover cleanly on re-attach, and destroy without errors', async function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          labels: ['A', 'B', 'C'],
          datasets: [{
            label: 'Responsive Detach',
            data: [10, 20, 30],
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
        },
      }, {
        wrapper: {
          class: 'chartjs-wrapper',
          style: 'width: 320px; height: 200px; position: relative;',
        },
      });

      const wrapper = chart.$test.wrapper;
      const removeSpy = vi.spyOn(chart.platform, 'removeEventListener');

      try {
        expect(chart.attached).toBe(true);

        wrapper.parentNode.removeChild(wrapper);
        await waitForCondition(() => chart.attached === false);

        const detachedCalls = removeSpy.mock.calls.filter((args) => args[0] === chart && args[1] === 'detach');
        expect(detachedCalls.length).toBeGreaterThanOrEqual(1);

        document.body.appendChild(wrapper);
        await waitForCondition(() => chart.attached === true && chart.width > 0 && chart.height > 0);

        expect(chart.width).toBeGreaterThan(0);
        expect(chart.height).toBeGreaterThan(0);
        expect(() => chart.update('none')).not.toThrow();
        expect(() => window.releaseChart(chart)).not.toThrow();
      } finally {
        removeSpy.mockRestore();
        if (wrapper.parentNode) {
          wrapper.parentNode.removeChild(wrapper);
        }
      }
    });
  });
});
