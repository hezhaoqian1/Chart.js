describe('P1-4: meta._st retention leak regression guards', function() {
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

  function createAnimatedBarChart(gate, extraDatasetOptions) {
    const labels = [];
    const values = [];
    for (let i = 0; i < 50; ++i) {
      labels.push('Bar ' + i);
      values.push((i % 10) + 1);
    }
    return window.acquireChart({
      type: 'bar',
      data: {
        labels,
        datasets: [Object.assign({
          label: 'AnimatedBarLeak',
          data: values
        }, extraDatasetOptions)]
      },
      options: {
        animation: {
          duration: 0,
          onComplete: gate.onComplete
        },
        transitions: {
          active: {
            animation: {duration: 20}
          }
        },
        responsive: false
      }
    }, {canvas: {width: 400, height: 200}});
  }

  it('should not retain stale elements in meta._st across repeated sync hovers on scatter and line charts', function() {
    const hundredPoints = [];
    for (let i = 0; i < 100; ++i) {
      hundredPoints.push({x: i, y: i % 10});
    }

    for (const chartType of ['scatter', 'line']) {
      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: `HoverLeak-${chartType}`,
            data: hundredPoints.map(p => ({x: p.x, y: p.y})),
            pointRadius: 3
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 10}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      for (let i = 0; i < 100; ++i) {
        chart.setActiveElements([{datasetIndex: 0, index: i}]);
        chart.draw();
      }
      chart.setActiveElements([]);
      chart.draw();

      const meta = chart.getDatasetMeta(0);
      expect(meta._st ? meta._st.size : 0).toBe(0);
    }
  });

  it('should drain meta._st to 0 after animated hover and unhover on a line chart with pointRadius >= 0.1', async function() {
    const gate = createCompleteGate();
    const hasActiveRadiusAnim = (el) => Boolean(
      el.options && el.options.$animations && el.options.$animations.radius && el.options.$animations.radius.active()
    );
    const animChart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'AnimatedHoverLeak',
          data: [
            {x: 10, y: 20},
            {x: 50, y: 60},
            {x: 90, y: 30}
          ],
          pointRadius: 3,
          pointHoverRadius: 8
        }]
      },
      options: {
        animation: {
          duration: 0,
          onComplete: gate.onComplete
        },
        transitions: {
          active: {
            animation: {duration: 20}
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
      const animMeta = animChart.getDatasetMeta(0);
      const shared = animMeta.controller._sharedOptions;
      const pt = animMeta.data[1];

      const hoverComplete = gate.wait();
      animChart.setActiveElements([{datasetIndex: 0, index: 1}]);
      expect(hasActiveRadiusAnim(pt)).toBe(true);
      animChart.render();
      await hoverComplete;
      expect(pt.options).not.toBe(shared);
      expect(pt.options.radius).toBe(8);

      const unhoverComplete = gate.wait();
      animChart.setActiveElements([]);
      expect(hasActiveRadiusAnim(pt)).toBe(true);
      expect(animMeta._st && animMeta._st.has(pt)).toBe(true);
      animChart.render();
      await unhoverComplete;
      await flushMicrotasks();
      expect(pt.options).toBe(shared);

      animChart.draw();
      expect(animMeta._st ? animMeta._st.size : 0).toBe(0);
    } finally {
      animChart.stop();
    }
  });

  it('should not retain bars in meta._st after animated hover and unhover on a default BarController', async function() {
    const gate = createCompleteGate();
    const chart = createAnimatedBarChart(gate, {});

    try {
      const meta = chart.getDatasetMeta(0);
      const shared = meta.controller._sharedOptions;

      for (let i = 0; i < 50; ++i) {
        chart.setActiveElements([{datasetIndex: 0, index: i}]);
      }
      const unhoverComplete = gate.wait();
      chart.setActiveElements([]);
      chart.render();
      await unhoverComplete;
      await flushMicrotasks();

      for (let i = 0; i < 50; ++i) {
        expect(meta.data[i].options).toBe(shared);
      }

      chart.draw();
      expect(meta._st === undefined ? 0 : meta._st.size).toBe(0);
    } finally {
      chart.stop();
    }
  });

  it('should not retain bars in meta._st after animated hover and unhover on a BarController with hoverBackgroundColor', async function() {
    const gate = createCompleteGate();
    const chart = createAnimatedBarChart(gate, {
      hoverBackgroundColor: 'rgb(255, 0, 0)'
    });

    try {
      const meta = chart.getDatasetMeta(0);
      const shared = meta.controller._sharedOptions;
      const bar0 = meta.data[0];

      const hoverComplete = gate.wait();
      chart.setActiveElements([{datasetIndex: 0, index: 0}]);
      chart.render();
      await hoverComplete;
      await flushMicrotasks();
      expect(bar0.options).not.toBe(shared);
      expect(bar0.options.backgroundColor).toBe('rgb(255, 0, 0)');

      const singleUnhoverComplete = gate.wait();
      chart.setActiveElements([]);
      chart.render();
      await singleUnhoverComplete;
      await flushMicrotasks();
      expect(bar0.options).toBe(shared);

      for (let i = 0; i < 50; ++i) {
        chart.setActiveElements([{datasetIndex: 0, index: i}]);
      }
      const sweepUnhoverComplete = gate.wait();
      chart.setActiveElements([]);
      chart.render();
      await sweepUnhoverComplete;
      await flushMicrotasks();

      for (let i = 0; i < 50; ++i) {
        expect(meta.data[i].options).toBe(shared);
      }

      chart.draw();
      expect(meta._st === undefined ? 0 : meta._st.size).toBe(0);
    } finally {
      chart.stop();
    }
  });

  it('should not retain arcs in meta._st on a static-color DoughnutController', function() {
    const chart = window.acquireChart({
      type: 'doughnut',
      data: {
        labels: ['A', 'B', 'C'],
        datasets: [{
          data: [10, 20, 30],
          backgroundColor: 'rgb(200, 0, 0)',
          borderColor: 'rgb(255, 255, 255)'
        }]
      },
      options: {
        animation: false,
        responsive: false
      }
    }, {canvas: {width: 200, height: 200}});

    const meta = chart.getDatasetMeta(0);
    expect(meta.controller._sharedOptions).toBeDefined();

    chart.setActiveElements([{datasetIndex: 0, index: 0}]);
    chart.draw();
    chart.setActiveElements([]);
    chart.draw();

    expect(meta._st === undefined ? 0 : meta._st.size).toBe(0);
  });

  it('should still track active points for custom-id PointElement subclasses inheriting draw() and across PointElement.prototype.draw spies', function() {
    class CustomIdPointElement extends Chart.elements.PointElement {}
    CustomIdPointElement.id = 'p14CustomIdPoint';
    CustomIdPointElement.defaults = Object.assign({}, Chart.elements.PointElement.defaults, {
      radius: 0,
      hoverRadius: 12,
      hoverBackgroundColor: 'rgb(255, 0, 0)',
      borderWidth: 0
    });

    class CustomIdPointLineController extends Chart.LineController {}
    CustomIdPointLineController.id = 'p14CustomIdLine';
    CustomIdPointLineController.defaults = Object.assign(
      {},
      Chart.LineController.defaults,
      {dataElementType: 'p14CustomIdPoint'}
    );

    Chart.register(CustomIdPointElement, CustomIdPointLineController);
    try {
      const chart = window.acquireChart({
        type: 'p14CustomIdLine',
        data: {
          datasets: [{
            data: [{x: 20, y: 50}, {x: 80, y: 50}],
            showLine: false
          }]
        },
        options: {
          animation: false,
          responsive: false,
          layout: {padding: 0, autoPadding: false},
          plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', min: 0, max: 100, display: false}
          }
        }
      }, {canvas: {width: 200, height: 100}});

      const meta = chart.getDatasetMeta(0);
      const pt = meta.data[0];

      const spy = vi.spyOn(Chart.elements.PointElement.prototype, 'draw');
      try {
        chart.setActiveElements([{datasetIndex: 0, index: 0}]);
        chart.draw();
        expect(spy).toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }

      // After spy is restored, active point must still draw on fast path and drain on unhover
      chart.draw();
      const px = chart.ctx.getImageData(Math.round(pt.x), Math.round(pt.y), 1, 1).data;
      expect(px[0]).toBeGreaterThan(180);
      expect(px[3]).toBeGreaterThan(200);

      chart.setActiveElements([]);
      chart.draw();
      expect(meta._st ? meta._st.size : 0).toBe(0);
    } finally {
      Chart.unregister(CustomIdPointLineController, CustomIdPointElement);
    }
  });
});
