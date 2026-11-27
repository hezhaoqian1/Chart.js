describe('DatasetController point draw fast-path guards (pointRadius < 0.1)', function() {
  function waitForAnimationComplete(chart, trigger) {
    const animDone = new Promise((resolve) => {
      const prevOnComplete = chart.options.animation && chart.options.animation.onComplete;
      chart.options.animation.onComplete = function(context) {
        chart.options.animation.onComplete = prevOnComplete;
        if (typeof prevOnComplete === 'function') {
          prevOnComplete.call(this, context);
        }
        resolve();
      };
    });
    const res = trigger();
    return Promise.all([animDone, res]);
  }

  function createAnimatedChart(config) {
    return new Promise((resolve) => {
      const options = Object.assign({}, config.options || {});
      const userAnim = Object.assign({duration: 20}, options.animation || {});
      let chart;
      userAnim.onComplete = function() {
        chart.options.animation.onComplete = undefined;
        resolve(chart);
      };
      options.animation = userAnim;
      chart = window.acquireChart(Object.assign({}, config, {options}));
    });
  }

  function pixelAt(chart, x, y) {
    return chart.ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
  }

  describe('static pointRadius < 0.1 rendering parity', function() {
    for (const radius of [0, 0.05]) {
      it(`should render the line without drawing points when static pointRadius is ${radius}`, function() {
        const chart = window.acquireChart({
          type: 'line',
          data: {
            datasets: [{
              label: `Radius ${radius}`,
              data: [{x: 20, y: 50}, {x: 50, y: 50}, {x: 80, y: 50}],
              borderColor: 'rgb(0, 0, 255)',
              borderWidth: 2,
              pointRadius: radius,
              pointBackgroundColor: 'rgb(255, 0, 0)',
              pointBorderWidth: 0,
            }],
          },
          options: {
            layout: {padding: 0},
            plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
            scales: {
              x: {type: 'linear', min: 0, max: 100, display: false},
              y: {type: 'linear', min: 0, max: 100, display: false},
            },
          },
        });

        expect(() => chart.draw()).not.toThrow();

        // Blue line segment is rendered along y = 50.
        const lineX = chart.scales.x.getPixelForValue(35);
        const lineY = chart.scales.y.getPixelForValue(50);
        const linePx = pixelAt(chart, lineX, lineY);
        expect(linePx[3]).toBeGreaterThan(200);
        expect(linePx[2]).toBeGreaterThan(200);
        expect(linePx[0]).toBeLessThan(50);

        // No red point fill is rendered above the 2px line at vertex x = 50.
        const pt1 = chart.getDatasetMeta(0).data[1];
        const abovePt1 = pixelAt(chart, pt1.x, pt1.y - 4);
        expect(abovePt1[3]).toBe(0);
      });
    }
  });

  describe('hover activation and fade-out animation with pointRadius: 0', function() {
    it('should draw only the active hovered point and clear it on unhover (animation: false)', async function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Hover Zero Static',
            data: [{x: 20, y: 50}, {x: 50, y: 50}, {x: 80, y: 50}],
            borderColor: 'rgb(0, 0, 255)',
            borderWidth: 2,
            pointRadius: 0,
            pointHitRadius: 10,
            pointHoverRadius: 8,
            pointHoverBackgroundColor: 'rgb(255, 0, 0)',
            pointHoverBorderWidth: 0,
          }],
        },
        options: {
          layout: {padding: 0},
          plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', min: 0, max: 100, display: false},
          },
        },
      });

      const pts = chart.getDatasetMeta(0).data;
      expect(pixelAt(chart, pts[1].x, pts[1].y - 5)[3]).toBe(0);

      await triggerMouseEvent(chart, 'mousemove', pts[1]);
      const hoveredPx = pixelAt(chart, pts[1].x, pts[1].y - 5);
      expect(hoveredPx[3]).toBeGreaterThan(200);
      expect(hoveredPx[0]).toBeGreaterThan(200);
      expect(hoveredPx[2]).toBeLessThan(50);
      expect(pixelAt(chart, pts[0].x, pts[0].y - 5)[3]).toBe(0);
      expect(pixelAt(chart, pts[2].x, pts[2].y - 5)[3]).toBe(0);

      await triggerMouseEvent(chart, 'mouseout', null);
      expect(pixelAt(chart, pts[1].x, pts[1].y - 5)[3]).toBe(0);
    });

    it('should keep drawing the point during unhover fade-out animation and stop after animation finishes', async function() {
      let sawFadeOutFrame = false;
      let trackFadeOut = false;

      const chart = await createAnimatedChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Hover Fade Out',
            data: [{x: 20, y: 50}, {x: 50, y: 50}, {x: 80, y: 50}],
            borderColor: 'rgb(0, 0, 255)',
            borderWidth: 1,
            pointRadius: 0,
            pointHitRadius: 12,
            pointHoverRadius: 10,
            pointHoverBackgroundColor: 'rgb(255, 0, 0)',
            pointHoverBorderWidth: 0,
          }],
        },
        options: {
          animation: {duration: 20},
          transitions: {
            active: {animation: {duration: 150, easing: 'linear'}},
          },
          layout: {padding: 0},
          plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', min: 0, max: 100, display: false},
          },
        },
        plugins: [{
          id: 'fadeOutInspector',
          afterDraw(c) {
            if (!trackFadeOut) {
              return;
            }
            const pt1 = c.getDatasetMeta(0).data[1];
            if (!pt1.active && pt1.options && pt1.options.radius >= 4) {
              const px = pixelAt(c, pt1.x, pt1.y - 3);
              if (px[3] > 180 && px[0] > 180) {
                sawFadeOutFrame = true;
              }
            }
          },
        }],
      });

      const pt1 = chart.getDatasetMeta(0).data[1];
      await waitForAnimationComplete(chart, () => triggerMouseEvent(chart, 'mousemove', pt1));
      const activePx = pixelAt(chart, pt1.x, pt1.y - 6);
      expect(activePx[3]).toBeGreaterThan(200);
      expect(activePx[0]).toBeGreaterThan(200);

      trackFadeOut = true;
      await waitForAnimationComplete(chart, () => triggerMouseEvent(chart, 'mouseout', null));
      trackFadeOut = false;

      expect(sawFadeOutFrame).toBe(true);
      expect(pt1.options.radius).toBe(0);
      expect(pixelAt(chart, pt1.x, pt1.y - 3)[3]).toBe(0);
    });
  });

  describe('z-order (drawActiveElementsOnTop) and hidden element handling', function() {
    it('should not draw an active point when el.hidden is true', async function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Hidden Active Point',
            data: [{x: 20, y: 50}, {x: 50, y: 50}, {x: 80, y: 50}],
            borderColor: 'rgb(0, 0, 255)',
            borderWidth: 1,
            pointRadius: 0,
            pointHitRadius: 10,
            pointHoverRadius: 10,
            pointHoverBackgroundColor: 'rgb(255, 0, 0)',
            pointHoverBorderWidth: 0,
          }],
        },
        options: {
          layout: {padding: 0},
          plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', min: 0, max: 100, display: false},
          },
        },
      });

      const pt1 = chart.getDatasetMeta(0).data[1];
      await triggerMouseEvent(chart, 'mousemove', pt1);
      expect(pixelAt(chart, pt1.x, pt1.y - 5)[0]).toBeGreaterThan(200);

      pt1.hidden = true;
      chart.draw();
      expect(pixelAt(chart, pt1.x, pt1.y - 5)[3]).toBe(0);
    });

    it('should respect drawActiveElementsOnTop true vs false z-order for overlapping points', function() {
      function renderOverlapCenter(drawActiveOnTop) {
        const chart = window.acquireChart({
          type: 'scatter',
          data: {
            datasets: [{
              label: `ZOrder ${drawActiveOnTop}`,
              data: [{x: 50, y: 50}, {x: 50, y: 50}],
              pointRadius: 14,
              pointHoverRadius: 14,
              pointBorderWidth: 0,
              pointBackgroundColor: ['rgb(0, 200, 0)', 'rgb(220, 0, 0)'],
              pointHoverBackgroundColor: ['rgb(0, 200, 0)', 'rgb(220, 0, 0)'],
              drawActiveElementsOnTop: drawActiveOnTop,
            }],
          },
          options: {
            layout: {padding: 0},
            plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
            scales: {
              x: {type: 'linear', min: 0, max: 100, display: false},
              y: {type: 'linear', min: 0, max: 100, display: false},
            },
          },
        });

        chart.setActiveElements([{datasetIndex: 0, index: 0}]);
        chart.draw();
        const pt = chart.getDatasetMeta(0).data[0];
        return pixelAt(chart, pt.x, pt.y);
      }

      const topActivePx = renderOverlapCenter(true);
      expect(topActivePx[1]).toBeGreaterThan(150);
      expect(topActivePx[0]).toBeLessThan(50);

      const inOrderPx = renderOverlapCenter(false);
      expect(inOrderPx[0]).toBeGreaterThan(180);
      expect(inOrderPx[1]).toBeLessThan(50);
    });
  });

  describe('fallback on PointElement.prototype.draw spy and custom PointElement subclass', function() {
    it('should fall back to the full draw loop when PointElement.prototype.draw is spied on', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Proto Spy Fallback',
            data: [{x: 10, y: 20}, {x: 30, y: 40}, {x: 50, y: 60}, {x: 70, y: 40}, {x: 90, y: 20}],
            pointRadius: 0,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const drawSpy = vi.spyOn(Chart.elements.PointElement.prototype, 'draw');
      try {
        chart.draw();
        expect(drawSpy).toHaveBeenCalledTimes(5);
      } finally {
        drawSpy.mockRestore();
      }
    });

    it('should fall back to the full draw loop when a custom PointElement subclass overrides draw()', function() {
      let customDrawCalls = 0;

      class CustomPointElement extends Chart.elements.PointElement {
        draw(ctx, area) {
          customDrawCalls++;
          super.draw(ctx, area);
        }
      }
      CustomPointElement.id = 'customPointDrawGuardSpec';

      class CustomPointLineController extends Chart.controllers.line {}
      CustomPointLineController.id = 'customPointLineGuardSpec';
      CustomPointLineController.defaults = Object.assign(
        {},
        Chart.controllers.line.defaults,
        {dataElementType: 'customPointDrawGuardSpec'}
      );

      Chart.register(CustomPointElement, CustomPointLineController);
      try {
        const chart = window.acquireChart({
          type: 'customPointLineGuardSpec',
          data: {
            datasets: [{
              label: 'Subclass Point Draw',
              data: [{x: 10, y: 20}, {x: 40, y: 50}, {x: 70, y: 30}, {x: 90, y: 80}],
              pointRadius: 0,
            }],
          },
          options: {
            scales: {
              x: {type: 'linear', min: 0, max: 100},
              y: {type: 'linear', min: 0, max: 100},
            },
          },
        });

        customDrawCalls = 0;
        chart.draw();
        expect(customDrawCalls).toBe(4);
      } finally {
        Chart.unregister(CustomPointLineController, CustomPointElement);
      }
    });
  });

  describe('dataset-level hover must not double-draw LineElement', function() {
    it('should invoke LineElement.prototype.draw exactly once per frame during and after dataset hover', async function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Dataset Hover Single Line Draw',
            data: [{x: 10, y: 20}, {x: 50, y: 80}, {x: 90, y: 30}],
            pointRadius: 0,
            pointHoverRadius: 6,
            pointHitRadius: 10,
            tension: 0,
            hoverTension: 0.3,
          }],
        },
        options: {
          interaction: {mode: 'dataset', intersect: false},
          hover: {mode: 'dataset', intersect: false},
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const meta = chart.getDatasetMeta(0);
      await triggerMouseEvent(chart, 'mousemove', meta.data[1]);
      expect(meta.dataset.options.tension).toBe(0.3);

      const lineSpy = vi.spyOn(Chart.elements.LineElement.prototype, 'draw');
      try {
        chart.draw();
        expect(lineSpy).toHaveBeenCalledTimes(1);

        await triggerMouseEvent(chart, 'mouseout', null);
        lineSpy.mockClear();
        chart.draw();
        expect(lineSpy).toHaveBeenCalledTimes(1);
      } finally {
        lineSpy.mockRestore();
      }
    });
  });

  describe('active point removal and scriptable pointRadius transitions', function() {
    it('should not leave ghost points or throw when a hovered active point is removed via shift() or splice()', async function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Remove Active Point',
            data: [{x: 20, y: 50}, {x: 40, y: 50}, {x: 60, y: 50}, {x: 80, y: 50}],
            borderColor: 'rgb(0, 0, 255)',
            borderWidth: 1,
            pointRadius: 0,
            pointHitRadius: 10,
            pointHoverRadius: 10,
            pointHoverBackgroundColor: 'rgb(255, 0, 0)',
            pointHoverBorderWidth: 0,
          }],
        },
        options: {
          layout: {padding: 0},
          plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', min: 0, max: 100, display: false},
          },
        },
      });

      const pt0 = chart.getDatasetMeta(0).data[0];
      const ghostX0 = pt0.x;
      const ghostY0 = pt0.y - 6;

      await triggerMouseEvent(chart, 'mousemove', pt0);
      expect(pixelAt(chart, ghostX0, ghostY0)[0]).toBeGreaterThan(200);

      chart.data.datasets[0].data.shift();
      expect(() => chart.update('none')).not.toThrow();
      expect(pixelAt(chart, ghostX0, ghostY0)[3]).toBe(0);

      const nextPt1 = chart.getDatasetMeta(0).data[1];
      const ghostX1 = nextPt1.x;
      const ghostY1 = nextPt1.y - 6;

      await triggerMouseEvent(chart, 'mousemove', nextPt1);
      expect(pixelAt(chart, ghostX1, ghostY1)[0]).toBeGreaterThan(200);

      chart.data.datasets[0].data.splice(1, 1);
      expect(() => chart.update('none')).not.toThrow();
      expect(pixelAt(chart, ghostX1, ghostY1)[3]).toBe(0);
    });

    it('should render scriptable pointRadius accurately on initial render and after switching from static 0', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Scriptable Radius',
            data: [{x: 20, y: 50}, {x: 50, y: 50}, {x: 80, y: 50}],
            borderColor: 'rgb(0, 0, 255)',
            borderWidth: 1,
            pointRadius: (ctx) => (ctx.dataIndex === 1 ? 8 : 0),
            pointBackgroundColor: 'rgb(255, 0, 0)',
            pointBorderWidth: 0,
          }],
        },
        options: {
          layout: {padding: 0},
          plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', min: 0, max: 100, display: false},
          },
        },
      });

      const pts = chart.getDatasetMeta(0).data;
      expect(pixelAt(chart, pts[0].x, pts[0].y - 5)[3]).toBe(0);
      expect(pixelAt(chart, pts[1].x, pts[1].y - 5)[0]).toBeGreaterThan(200);
      expect(pixelAt(chart, pts[2].x, pts[2].y - 5)[3]).toBe(0);

      // Start from static 0, switch to scriptable, then switch back to static 0.
      const switchChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Static Zero To Scriptable',
            data: [{x: 20, y: 50}, {x: 50, y: 50}, {x: 80, y: 50}],
            borderColor: 'rgb(0, 0, 255)',
            borderWidth: 1,
            pointRadius: 0,
            pointBackgroundColor: 'rgb(255, 0, 0)',
            pointBorderWidth: 0,
          }],
        },
        options: {
          layout: {padding: 0},
          plugins: {legend: {display: false}, title: {display: false}, tooltip: {enabled: false}},
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', min: 0, max: 100, display: false},
          },
        },
      });

      const sPts = switchChart.getDatasetMeta(0).data;
      expect(pixelAt(switchChart, sPts[1].x, sPts[1].y - 5)[3]).toBe(0);

      switchChart.data.datasets[0].pointRadius = (ctx) => (ctx.dataIndex === 1 ? 8 : 0);
      switchChart.update('none');
      expect(pixelAt(switchChart, sPts[1].x, sPts[1].y - 5)[0]).toBeGreaterThan(200);
      expect(pixelAt(switchChart, sPts[0].x, sPts[0].y - 5)[3]).toBe(0);

      switchChart.data.datasets[0].pointRadius = 0;
      switchChart.update('none');
      expect(pixelAt(switchChart, sPts[1].x, sPts[1].y - 5)[3]).toBe(0);
    });
  });
});
