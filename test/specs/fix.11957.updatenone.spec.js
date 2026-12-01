describe('Fix #11957: chart.update("none") and disabled animations mid-flight must cancel active animations', function() {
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

  function hasActiveAnim(obj) {
    return !!(obj && obj.$animations && Object.values(obj.$animations).some(a => a && a.active()));
  }

  const controllerCases = [
    {
      type: 'bar',
      config: () => ({
        type: 'bar',
        data: {labels: ['A', 'B', 'C'], datasets: [{data: [10, 20, 30]}]},
        options: {animation: false, responsive: false, scales: {y: {min: 0, max: 100}}}
      }),
      midUpdate: (chart) => {
        chart.data.datasets[0].data = [80, 70, 60];
      },
      finalUpdate: (chart) => {
        chart.data.datasets[0].data = [25, 35, 45];
      },
      readValue: (chart) => chart.getDatasetMeta(0).data[0].y,
      expected: (chart) => chart.scales.y.getPixelForValue(25),
      hasAnim: (chart) => hasActiveAnim(chart.getDatasetMeta(0).data[0])
    },
    {
      type: 'line',
      config: () => ({
        type: 'line',
        data: {labels: ['A', 'B', 'C'], datasets: [{data: [10, 20, 30]}]},
        options: {animation: false, responsive: false, scales: {y: {min: 0, max: 100}}}
      }),
      midUpdate: (chart) => {
        chart.data.datasets[0].data = [90, 80, 70];
      },
      finalUpdate: (chart) => {
        chart.data.datasets[0].data = [20, 40, 60];
      },
      readValue: (chart) => chart.getDatasetMeta(0).data[0].y,
      expected: (chart) => chart.scales.y.getPixelForValue(20),
      hasAnim: (chart) => hasActiveAnim(chart.getDatasetMeta(0).data[0])
    },
    {
      type: 'scatter',
      config: () => ({
        type: 'scatter',
        data: {datasets: [{data: [{x: 10, y: 10}, {x: 20, y: 20}, {x: 30, y: 30}]}]},
        options: {animation: false, responsive: false, scales: {x: {min: 0, max: 100}, y: {min: 0, max: 100}}}
      }),
      midUpdate: (chart) => {
        chart.data.datasets[0].data = [{x: 80, y: 90}, {x: 70, y: 80}, {x: 60, y: 70}];
      },
      finalUpdate: (chart) => {
        chart.data.datasets[0].data = [{x: 25, y: 35}, {x: 35, y: 45}, {x: 45, y: 55}];
      },
      readValue: (chart) => chart.getDatasetMeta(0).data[0].y,
      expected: (chart) => chart.scales.y.getPixelForValue(35),
      hasAnim: (chart) => hasActiveAnim(chart.getDatasetMeta(0).data[0])
    },
    {
      type: 'doughnut',
      config: () => ({
        type: 'doughnut',
        data: {labels: ['A', 'B'], datasets: [{data: [10, 90]}]},
        options: {animation: false, responsive: false}
      }),
      midUpdate: (chart) => {
        chart.data.datasets[0].data = [80, 20];
      },
      finalUpdate: (chart) => {
        chart.data.datasets[0].data = [30, 70];
      },
      readValue: (chart) => chart.getDatasetMeta(0).data[0].circumference,
      expected: () => 0.3 * Math.PI * 2,
      hasAnim: (chart) => hasActiveAnim(chart.getDatasetMeta(0).data[0])
    },
    {
      type: 'bubble',
      config: () => ({
        type: 'bubble',
        data: {datasets: [{data: [{x: 10, y: 10, r: 5}, {x: 30, y: 30, r: 6}]}]},
        options: {animation: false, responsive: false, scales: {x: {min: 0, max: 100}, y: {min: 0, max: 100}}}
      }),
      midUpdate: (chart) => {
        chart.data.datasets[0].data = [{x: 80, y: 90, r: 20}, {x: 70, y: 80, r: 18}];
      },
      finalUpdate: (chart) => {
        chart.data.datasets[0].data = [{x: 25, y: 35, r: 9}, {x: 40, y: 50, r: 10}];
      },
      readValue: (chart) => chart.getDatasetMeta(0).data[0].options.radius,
      expected: () => 9,
      hasAnim: (chart) => hasActiveAnim(chart.getDatasetMeta(0).data[0]) || hasActiveAnim(chart.getDatasetMeta(0).data[0].options)
    },
    {
      type: 'radar',
      config: () => ({
        type: 'radar',
        data: {labels: ['A', 'B', 'C'], datasets: [{data: [10, 20, 30]}]},
        options: {animation: false, responsive: false, scales: {r: {min: 0, max: 100}}}
      }),
      midUpdate: (chart) => {
        chart.data.datasets[0].data = [90, 80, 70];
      },
      finalUpdate: (chart) => {
        chart.data.datasets[0].data = [25, 35, 45];
      },
      readValue: (chart) => chart.getDatasetMeta(0).data[0].y,
      expected: (chart) => chart.scales.r.getPointPositionForValue(0, 25).y,
      hasAnim: (chart) => hasActiveAnim(chart.getDatasetMeta(0).data[0])
    },
    {
      type: 'polarArea',
      config: () => ({
        type: 'polarArea',
        data: {labels: ['A', 'B', 'C'], datasets: [{data: [10, 20, 30]}]},
        options: {animation: false, responsive: false, scales: {r: {min: 0, max: 100}}}
      }),
      midUpdate: (chart) => {
        chart.data.datasets[0].data = [90, 80, 70];
      },
      finalUpdate: (chart) => {
        chart.data.datasets[0].data = [25, 35, 45];
      },
      readValue: (chart) => chart.getDatasetMeta(0).data[0].outerRadius,
      expected: (chart) => chart.scales.r.getDistanceFromCenterForValue(25),
      hasAnim: (chart) => hasActiveAnim(chart.getDatasetMeta(0).data[0])
    }
  ];

  for (const tc of controllerCases) {
    it('cancels mid-flight animations and synchronously draws on update("none") (' + tc.type + ')', async function() {
      const chart = window.acquireChart(tc.config(), {canvas: {width: 300, height: 200}});
      try {
        chart.options.animation = {duration: 1000};
        tc.midUpdate(chart);
        chart.update();

        await waitFrames(2);
        expect(tc.hasAnim(chart)).toBe(true);
        expect(Chart.animator.running(chart)).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');
        tc.finalUpdate(chart);
        chart.update('none');

        const expected = tc.expected(chart);
        expect(tc.readValue(chart)).toBeCloseTo(expected, 4);
        expect(tc.hasAnim(chart)).toBe(false);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(Chart.animator.running(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);

        await waitFrames(3);
        expect(tc.readValue(chart)).toBeCloseTo(expected, 4);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);
      } finally {
        chart.stop();
      }
    });
  }

  for (const chartType of ['line', 'scatter']) {
    it('cancels both visible and off-screen animations on zoomed update("none") (' + chartType + ')', async function() {
      const data = [];
      for (let i = 0; i < 20; ++i) {
        data.push({x: i, y: 10});
      }
      const chart = window.acquireChart({
        type: chartType,
        data: {datasets: [{data}]},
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
        const meta = chart.getDatasetMeta(0);
        chart.options.animation = {duration: 1000};
        chart.options.scales.x.min = 7;
        chart.options.scales.x.max = 11;
        for (let i = 0; i < 20; ++i) {
          chart.data.datasets[0].data[i].y = 90;
        }
        chart.update();

        await waitFrames(2);
        expect(hasActiveAnim(meta.data[0])).toBe(true);
        expect(hasActiveAnim(meta.data[9])).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');
        chart.data.datasets[0].data[9].y = 30;
        chart.update('none');

        const expectedY = chart.scales.y.getPixelForValue(30);
        expect(meta.data[9].y).toBeCloseTo(expectedY, 4);
        expect(hasActiveAnim(meta.data[0])).toBe(false);
        expect(hasActiveAnim(meta.data[9])).toBe(false);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(Chart.animator.running(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);

        await waitFrames(3);
        expect(meta.data[9].y).toBeCloseTo(expectedY, 4);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);
      } finally {
        chart.stop();
      }
    });

    it('cancels zoomed pan mid-flight when scale bounds change and update("none") is called (' + chartType + ')', async function() {
      const data = [];
      for (let i = 0; i < 20; ++i) {
        data.push({x: i, y: i * 4});
      }
      const chart = window.acquireChart({
        type: chartType,
        data: {datasets: [{data}]},
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 19},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});
      try {
        const meta = chart.getDatasetMeta(0);
        chart.options.animation = {duration: 1000};
        chart.options.scales.x.min = 2;
        chart.options.scales.x.max = 17;
        chart.update();

        await waitFrames(2);
        expect(hasActiveAnim(meta.data[10])).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');
        chart.options.scales.x.min = 8;
        chart.options.scales.x.max = 12;
        chart.update('none');

        const expectedX = chart.scales.x.getPixelForValue(10);
        expect(meta.data[10].x).toBeCloseTo(expectedX, 4);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);

        await waitFrames(3);
        expect(meta.data[10].x).toBeCloseTo(expectedX, 4);
      } finally {
        chart.stop();
      }
    });
  }

  for (const chartType of ['bar', 'line', 'bubble']) {
    it('cancels active animations when chart.options.animation is set to false mid-flight (' + chartType + ')', async function() {
      const initData = chartType === 'bubble'
        ? [{x: 10, y: 10, r: 5}, {x: 30, y: 30, r: 6}]
        : [10, 20, 30];
      const chart = window.acquireChart({
        type: chartType,
        data: {
          labels: chartType === 'bubble' ? undefined : ['A', 'B', 'C'],
          datasets: [{data: initData}]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {y: {min: 0, max: 100}}
        }
      }, {canvas: {width: 300, height: 200}});
      try {
        const meta = chart.getDatasetMeta(0);
        chart.options.animation = {duration: 1000};
        chart.data.datasets[0].data = chartType === 'bubble'
          ? [{x: 80, y: 90, r: 18}, {x: 70, y: 80, r: 16}]
          : [90, 80, 70];
        chart.update();

        await waitFrames(2);
        expect(hasActiveAnim(meta.data[0])).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');
        chart.options.animation = false;
        chart.data.datasets[0].data = chartType === 'bubble'
          ? [{x: 25, y: 35, r: 8}, {x: 40, y: 50, r: 9}]
          : [25, 35, 45];
        chart.update();

        const expectedY = chart.scales.y.getPixelForValue(chartType === 'bubble' ? 35 : 25);
        expect(meta.data[0].y).toBeCloseTo(expectedY, 4);
        if (chartType === 'bubble') {
          expect(meta.data[0].options.radius).toBe(8);
          expect(hasActiveAnim(meta.data[0].options)).toBe(false);
        }
        expect(hasActiveAnim(meta.data[0])).toBe(false);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);

        await waitFrames(3);
        expect(meta.data[0].y).toBeCloseTo(expectedY, 4);
      } finally {
        chart.stop();
      }
    });
  }

  for (const chartType of ['bar', 'line', 'scatter']) {
    it('cancels active animations when dataset.animation is set to false mid-flight (' + chartType + ')', async function() {
      const isScatter = chartType === 'scatter';
      const initData = isScatter
        ? Array.from({length: 20}, (_, i) => ({x: i, y: 10}))
        : [10, 20, 30];
      const chart = window.acquireChart({
        type: chartType,
        data: {
          labels: isScatter ? undefined : ['A', 'B', 'C'],
          datasets: [{data: initData}]
        },
        options: {
          animation: false,
          responsive: false,
          scales: isScatter
            ? {x: {type: 'linear', min: 8, max: 12}, y: {type: 'linear', min: 0, max: 100}}
            : {y: {min: 0, max: 100}}
        }
      }, {canvas: {width: 300, height: 200}});
      try {
        const ds = chart.data.datasets[0];
        const meta = chart.getDatasetMeta(0);
        chart.options.animation = {duration: 1000};
        if (isScatter) {
          chart.options.scales.x.min = 7;
          chart.options.scales.x.max = 11;
          ds.data.forEach(p => {
            p.y = 90;
          });
        } else {
          ds.data = [90, 80, 70];
        }
        chart.update();

        await waitFrames(2);
        const targetIdx = isScatter ? 9 : 0;
        expect(hasActiveAnim(meta.data[targetIdx])).toBe(true);
        if (isScatter) {
          expect(hasActiveAnim(meta.data[0])).toBe(true);
        }

        const drawSpy = vi.spyOn(chart, 'draw');
        ds.animation = false;
        if (isScatter) {
          ds.data[9].y = 30;
        } else {
          ds.data = [30, 40, 50];
        }
        chart.update();

        const expectedY = chart.scales.y.getPixelForValue(30);
        expect(meta.data[targetIdx].y).toBeCloseTo(expectedY, 4);
        expect(hasActiveAnim(meta.data[targetIdx])).toBe(false);
        if (isScatter) {
          expect(hasActiveAnim(meta.data[0])).toBe(false);
        }
        expect(Chart.animator.has(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);

        await waitFrames(3);
        expect(meta.data[targetIdx].y).toBeCloseTo(expectedY, 4);
      } finally {
        chart.stop();
      }
    });
  }

  it('supports per-dataset mode callback cancelling only the "none" dataset while keeping sibling animating', async function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['A', 'B', 'C'],
        datasets: [
          {type: 'line', data: [10, 20, 30]},
          {type: 'bar', data: [10, 20, 30]}
        ]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {y: {min: 0, max: 100}}
      }
    }, {canvas: {width: 300, height: 200}});
    try {
      const meta0 = chart.getDatasetMeta(0);
      const meta1 = chart.getDatasetMeta(1);

      chart.options.animation = {duration: 1000};
      chart.data.datasets[0].data = [90, 80, 70];
      chart.data.datasets[1].data = [85, 75, 65];
      chart.update();

      await waitFrames(2);
      expect(hasActiveAnim(meta0.data[0])).toBe(true);
      expect(hasActiveAnim(meta1.data[0])).toBe(true);

      chart.data.datasets[0].data = [25, 35, 45];
      chart.data.datasets[1].data = [95, 85, 75];
      chart.update(ctx => (ctx.datasetIndex === 0 ? 'none' : 'default'));

      const expectedY0 = chart.scales.y.getPixelForValue(25);
      expect(meta0.data[0].y).toBeCloseTo(expectedY0, 4);
      expect(hasActiveAnim(meta0.data[0])).toBe(false);
      expect(hasActiveAnim(meta1.data[0])).toBe(true);
      expect(Chart.animator.running(chart)).toBe(true);

      await waitFrames(3);
      expect(meta0.data[0].y).toBeCloseTo(expectedY0, 4);
      expect(hasActiveAnim(meta1.data[0])).toBe(true);
    } finally {
      chart.stop();
    }
  });

  it('preserves unrelated hover animations and sharedOptions animations on single-element direct updates', async function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['A', 'B', 'C'],
        datasets: [{
          data: [10, 20, 30],
          pointRadius: 4,
          pointHoverRadius: 12,
          backgroundColor: 'rgb(0, 0, 255)'
        }]
      },
      options: {
        animation: false,
        responsive: false,
        transitions: {active: {animation: {duration: 1000}}},
        scales: {y: {min: 0, max: 100}}
      }
    }, {canvas: {width: 300, height: 200}});
    try {
      const meta = chart.getDatasetMeta(0);
      const ctrl = meta.controller;
      const shared = ctrl._sharedOptions;

      chart.options.animation = {duration: 1000};
      chart.data.datasets[0].pointRadius = 15;
      chart.update();
      await waitFrames(2);
      expect(shared.$animations.radius.active()).toBe(true);

      ctrl.updateElement(meta.data[1], 1, {y: 50, options: {radius: 8, $shared: false}}, 'none');
      expect(shared.$animations.radius.active()).toBe(true);
      expect(meta.data[1].y).toBe(50);

      chart.setActiveElements([{datasetIndex: 0, index: 0}]);
      expect(meta.data[0].options.$shared).toBe(false);
      expect(hasActiveAnim(meta.data[0].options)).toBe(true);

      ctrl.updateElement(meta.data[0], 0, {y: 42}, 'none');
      expect(meta.data[0].y).toBe(42);
      expect(hasActiveAnim(meta.data[0].options)).toBe(true);
    } finally {
      chart.stop();
    }
  });

  for (const chartType of ['bar', 'scatter']) {
    it('does not double-fire onComplete and synchronously draws when onProgress calls update("none") on the final frame (' + chartType + ')', async function() {
      let triggered = false;
      let completeCount = 0;
      let drawSpy;
      const chart = window.acquireChart({
        type: chartType,
        data: {
          labels: chartType === 'bar' ? ['A', 'B'] : undefined,
          datasets: [{
            data: chartType === 'bar' ? [10, 20] : [{x: 10, y: 10}, {x: 20, y: 20}]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: chartType === 'scatter'
            ? {x: {type: 'linear', min: 0, max: 100}, y: {type: 'linear', min: 0, max: 100}}
            : {y: {min: 0, max: 100}}
        }
      }, {canvas: {width: 300, height: 200}});
      try {
        chart.options.animation = {
          duration: 100,
          onProgress(ctx) {
            if (!triggered && ctx.currentStep >= ctx.numSteps) {
              triggered = true;
              drawSpy = vi.spyOn(chart, 'draw');
              chart.data.datasets[0].data = chartType === 'bar' ? [40, 50] : [{x: 40, y: 40}, {x: 50, y: 50}];
              chart.update('none');
            }
          },
          onComplete() {
            completeCount++;
          }
        };
        chart.data.datasets[0].data = chartType === 'bar' ? [80, 90] : [{x: 80, y: 80}, {x: 90, y: 90}];
        chart.update();

        Chart.animator._update(Date.now() + 500);

        const expectedY = chart.scales.y.getPixelForValue(40);
        expect(triggered).toBe(true);
        expect(chart.getDatasetMeta(0).data[0].y).toBeCloseTo(expectedY, 4);
        expect(drawSpy).toHaveBeenCalledTimes(1);
        expect(completeCount).toBe(1);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(Chart.animator.running(chart)).toBe(false);

        await waitFrames(3);
        expect(completeCount).toBe(1);
        expect(drawSpy).toHaveBeenCalledTimes(1);
        expect(chart.getDatasetMeta(0).data[0].y).toBeCloseTo(expectedY, 4);
      } finally {
        chart.stop();
      }
    });
  }

  it('cancels active animations on updated keys only in Animations.update when _properties.size === 0', function() {
    const chart = {draw: function() {}, options: {}};
    const animated = new Chart.Animations(chart, {
      x: {duration: 1000},
      y: {duration: 1000}
    });
    const disabled = new Chart.Animations(chart, {});
    const target = {x: 0, y: 0};

    try {
      expect(animated.update(target, {x: 100, y: 200})).toBe(true);
      Chart.animator.start(chart);
      expect(target.$animations.x.active()).toBe(true);
      expect(target.$animations.y.active()).toBe(true);

      disabled.update(target, {x: 50});
      expect(target.x).toBe(50);
      expect(target.$animations.x.active()).toBe(false);
      expect(target.$animations.y.active()).toBe(true);
      expect(Chart.animator.has(chart)).toBe(true);

      disabled.update(target, {y: 75});
      expect(target.y).toBe(75);
      expect(target.$animations.y.active()).toBe(false);
      expect(Chart.animator.has(chart)).toBe(false);
      expect(Chart.animator.running(chart)).toBe(false);
    } finally {
      Chart.animator.remove(chart);
    }
  });

  describe('Pre-flight P1s & animator lifecycle hardening', function() {
    it('P1-1: cancels meta.$animations.visible on setDatasetVisibility + update("none") mid-hide', async function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          labels: ['A', 'B', 'C'],
          datasets: [{data: [10, 20, 30]}]
        },
        options: {
          responsive: false,
          animation: false
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        chart.options.animation = {duration: 200};
        chart.hide(0);
        await waitFrames(2);

        const meta = chart.getDatasetMeta(0);
        expect(meta.$animations.visible.active()).toBe(true);
        expect(Chart.animator.has(chart)).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');
        chart.setDatasetVisibility(0, true);
        chart.update('none');

        expect(meta.$animations.visible.active()).toBe(false);
        expect(meta.visible).toBe(true);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);

        await new Promise((r) => setTimeout(r, 240));
        await waitFrames(2);
        expect(meta.visible).toBe(true);
        expect(Chart.animator.has(chart)).toBe(false);
      } finally {
        chart.stop();
      }
    });

    it('P1-2a: cancels orphaned element animations in _removeElements on streaming shift/push and data shrink with loop: true', async function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 30}, {x: 3, y: 40}]
          }]
        },
        options: {
          responsive: false,
          animation: false,
          scales: {x: {type: 'linear'}, y: {type: 'linear', min: 0, max: 100}}
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const ds = chart.data.datasets[0];
        const meta = chart.getDatasetMeta(0);
        chart.options.animation = {duration: 200, loop: true};
        ds.data[0].y = 80;
        ds.data[3].y = 90;
        chart.update();
        await waitFrames(2);

        const shiftedEl = meta.data[0];
        expect(shiftedEl.$animations.y.active()).toBe(true);

        const drawSpy = vi.spyOn(chart, 'draw');
        ds.data.shift();
        ds.data.push({x: 4, y: 50});
        chart.update('none');

        expect(shiftedEl.$animations.y.active()).toBe(false);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);

        ds.data[2].y = 10;
        chart.update();
        await waitFrames(2);
        const shrunkEl = meta.data[2];
        expect(shrunkEl.$animations.y.active()).toBe(true);

        drawSpy.mockClear();
        ds.data = [{x: 0, y: 25}];
        chart.update('none');

        expect(shrunkEl.$animations.y.active()).toBe(false);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);
        await waitFrames(3);
        expect(Chart.animator._running).toBe(false);
      } finally {
        chart.stop();
      }
    });

    it('P1-2b: cancels dataset, meta, and element animations on dataset removal (_destroy) and scatter showLine: true -> false', async function() {
      const lineChart = window.acquireChart({
        type: 'line',
        data: {
          labels: ['A', 'B', 'C'],
          datasets: [{data: [10, 20, 30], borderColor: 'rgb(255, 0, 0)'}]
        },
        options: {responsive: false, animation: false}
      }, {canvas: {width: 300, height: 200}});

      try {
        const meta = lineChart.getDatasetMeta(0);
        const oldLine = meta.dataset;
        const oldPt = meta.data[0];
        lineChart.options.animation = {duration: 200, loop: true};
        lineChart.data.datasets[0].data = [30, 10, 20];
        lineChart.data.datasets[0].borderColor = 'rgb(0, 0, 255)';
        lineChart.update();
        await waitFrames(2);

        expect(oldPt.$animations.y.active()).toBe(true);
        expect(oldLine.options.$animations.borderColor.active()).toBe(true);

        const drawSpy = vi.spyOn(lineChart, 'draw');
        lineChart.data.datasets.splice(0, 1);
        lineChart.update('none');

        expect(oldPt.$animations.y.active()).toBe(false);
        expect(oldLine.options.$animations.borderColor.active()).toBe(false);
        expect(Chart.animator.has(lineChart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);
        await waitFrames(3);
        expect(Chart.animator._running).toBe(false);
      } finally {
        lineChart.stop();
      }

      const scatterChart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            showLine: true,
            borderColor: 'rgb(255, 0, 0)',
            data: [{x: 0, y: 10}, {x: 10, y: 30}]
          }]
        },
        options: {responsive: false, animation: false}
      }, {canvas: {width: 300, height: 200}});

      try {
        const ds = scatterChart.data.datasets[0];
        const meta = scatterChart.getDatasetMeta(0);
        scatterChart.options.animation = {duration: 200, loop: true};
        ds.borderColor = 'rgb(0, 0, 255)';
        scatterChart.update();
        await waitFrames(2);

        const oldLine = meta.dataset;
        expect(oldLine.options.$animations.borderColor.active()).toBe(true);

        const drawSpy = vi.spyOn(scatterChart, 'draw');
        ds.showLine = false;
        scatterChart.update('none');

        expect(oldLine.options.$animations.borderColor.active()).toBe(false);
        expect(meta.dataset).toBeUndefined();
        expect(Chart.animator.has(scatterChart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);
        await waitFrames(3);
        expect(Chart.animator._running).toBe(false);
      } finally {
        scatterChart.stop();
      }
    });

    it('P1-3: cancels off-screen unhover option animation and reattaches sharedOptions on zoomed update("none")', async function() {
      const data = [];
      for (let i = 0; i < 20; ++i) {
        data.push({x: i, y: (i % 5) * 10 + 10});
      }
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data,
            pointRadius: 3,
            pointHoverRadius: 12
          }]
        },
        options: {
          responsive: false,
          animation: false,
          scales: {
            x: {type: 'linear', min: 0, max: 19},
            y: {type: 'linear', min: 0, max: 60}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const meta = chart.getDatasetMeta(0);
        const shared = meta.controller._sharedOptions;
        const pt0 = meta.data[0];

        chart.options.animation = {duration: 1000};
        chart.setActiveElements([{datasetIndex: 0, index: 0}]);
        chart.update();
        await waitFrames(2);
        expect(pt0.options).not.toBe(shared);

        chart.setActiveElements([]);
        chart.update();
        await waitFrames(2);
        expect(pt0.options).not.toBe(shared);
        expect(pt0.options.$animations.radius.active()).toBe(true);

        const unhoverOpts = pt0.options;
        const drawSpy = vi.spyOn(chart, 'draw');

        chart.options.scales.x.min = 8;
        chart.options.scales.x.max = 12;
        chart.update('none');

        expect(unhoverOpts.$animations.radius.active()).toBe(false);
        expect(pt0.options).toBe(shared);
        expect(Chart.animator.has(chart)).toBe(false);
        expect(drawSpy).toHaveBeenCalledTimes(1);

        chart.data.datasets[0].pointRadius = 7;
        chart.update('none');
        expect(pt0.options).toBe(shared);
        expect(pt0.options.radius).toBe(7);
      } finally {
        chart.stop();
      }
    });

    it('Cross-fix: onProgress calling chart.stop() or chart.destroy() emits no duplicate onComplete and leaks no rAF', async function() {
      let stopComplete = 0;
      let stopProgress = 0;
      const chartStop = window.acquireChart({
        type: 'bar',
        data: {labels: ['A', 'B'], datasets: [{data: [10, 20]}]},
        options: {
          responsive: false,
          animation: {
            duration: 200,
            onProgress(ctx) {
              stopProgress++;
              if (stopProgress === 1) {
                ctx.chart.stop();
              }
            },
            onComplete() {
              stopComplete++;
            }
          }
        }
      }, {canvas: {width: 200, height: 150}});

      try {
        await waitFrames(4);
        expect(stopProgress).toBe(1);
        expect(stopComplete).toBe(1);
        expect(Chart.animator.running(chartStop)).toBe(false);
        expect(Chart.animator._running).toBe(false);
      } finally {
        chartStop.stop();
      }

      let destroyComplete = 0;
      let destroyProgress = 0;
      const chartDestroy = window.acquireChart({
        type: 'bar',
        data: {labels: ['A', 'B'], datasets: [{data: [10, 20]}]},
        options: {
          responsive: false,
          animation: {
            duration: 200,
            onProgress(ctx) {
              destroyProgress++;
              if (destroyProgress === 1) {
                ctx.chart.destroy();
              }
            },
            onComplete() {
              destroyComplete++;
            }
          }
        }
      }, {canvas: {width: 200, height: 150}});

      await waitFrames(4);
      expect(destroyProgress).toBe(1);
      expect(destroyComplete).toBe(1);
      expect(chartDestroy.canvas).toBeNull();
      expect(Chart.animator.has(chartDestroy)).toBe(false);
      expect(Chart.animator._running).toBe(false);
    });

    it('Cross-fix: onComplete restarting animation on an earlier-registered chart does not freeze rAF', async function() {
      let bCompleted = false;
      const chartB = window.acquireChart({
        type: 'bar',
        data: {labels: ['A'], datasets: [{data: [10]}]},
        options: {
          responsive: false,
          animation: {
            duration: 80,
            onComplete() {
              bCompleted = true;
            }
          }
        }
      }, {canvas: {width: 200, height: 150}});

      await new Promise((r) => setTimeout(r, 140));
      await waitFrames(2);
      bCompleted = false;

      const chartA = window.acquireChart({
        type: 'bar',
        data: {labels: ['A'], datasets: [{data: [10]}]},
        options: {
          responsive: false,
          animation: {
            duration: 60,
            onComplete() {
              chartB.data.datasets[0].data = [50];
              chartB.update();
            }
          }
        }
      }, {canvas: {width: 200, height: 150}});

      try {
        await new Promise((r) => setTimeout(r, 260));
        await waitFrames(3);
        expect(bCompleted).toBe(true);
        expect(Chart.animator._running).toBe(false);
      } finally {
        chartA.stop();
        chartB.stop();
      }
    });
  });
});
