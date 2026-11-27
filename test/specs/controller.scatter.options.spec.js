describe('Chart.controllers.scatter options and overflow behavior', function() {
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

  function waitForEventAndAnimation(chart, type, el) {
    return waitForAnimationComplete(chart, () => triggerMouseEvent(chart, type, el));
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

  describe('static option updates with update("none")', function() {
    it('should immediately apply updated pointRadius, pointBorderWidth, and pointHoverRadius on update("none")', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Static',
            data: [{x: 1, y: 2}, {x: 2, y: 4}, {x: 3, y: 1}, {x: 4, y: 5}],
            pointRadius: 4,
            pointBorderWidth: 1,
            pointHoverRadius: 6,
          }],
        },
      });

      const dataset = chart.data.datasets[0];
      const meta = chart.getDatasetMeta(0);
      for (const point of meta.data) {
        expect(point.options.radius).toBe(4);
        expect(point.options.borderWidth).toBe(1);
        expect(point.options.hoverRadius).toBe(6);
      }

      dataset.pointRadius = 9;
      dataset.pointBorderWidth = 4;
      dataset.pointHoverRadius = 13;
      chart.update('none');

      for (const point of meta.data) {
        expect(point.options.radius).toBe(9);
        expect(point.options.borderWidth).toBe(4);
        expect(point.options.hoverRadius).toBe(13);
      }
    });

    it('should immediately apply updated static options on update("none") when animations are enabled', async function() {
      const chart = await createAnimatedChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Animated Static',
            data: [{x: 10, y: 10}, {x: 20, y: 30}, {x: 30, y: 20}],
            pointRadius: 3,
            pointBorderWidth: 1,
            pointHoverRadius: 5,
          }],
        },
        options: {
          animation: {duration: 20},
        },
      });

      const dataset = chart.data.datasets[0];
      dataset.pointRadius = 11;
      dataset.pointBorderWidth = 5;
      dataset.pointHoverRadius = 15;
      chart.update('none');

      const meta = chart.getDatasetMeta(0);
      for (const point of meta.data) {
        expect(point.options.radius).toBe(11);
        expect(point.options.borderWidth).toBe(5);
        expect(point.options.hoverRadius).toBe(15);
      }
    });

    for (const chartType of ['scatter', 'line']) {
      it(`should cancel in-flight shared option animations on update("none") without stale overwrite (${chartType})`, async function() {
        const chart = await createAnimatedChart({
          type: chartType,
          data: {
            datasets: [{
              label: `Mid-animation ${chartType}`,
              data: [{x: 10, y: 10}, {x: 20, y: 30}, {x: 30, y: 20}],
              backgroundColor: 'rgb(0, 0, 255)',
              pointRadius: 5,
            }],
          },
          options: {
            animation: {duration: 20},
            scales: {
              x: {type: 'linear', min: 0, max: 40},
              y: {type: 'linear', min: 0, max: 40},
            },
          },
        });

        const dataset = chart.data.datasets[0];
        const meta = chart.getDatasetMeta(0);

        chart.options.animation = {duration: 200};
        dataset.backgroundColor = 'rgb(255, 0, 0)';
        dataset.pointRadius = 12;
        chart.update();

        await waitFrames(2);
        await delay(30);

        dataset.backgroundColor = 'rgb(0, 128, 0)';
        dataset.pointRadius = 7;
        chart.update('none');

        for (const point of meta.data) {
          expect(point.options.backgroundColor).toBe('rgb(0, 128, 0)');
          expect(point.options.radius).toBe(7);
        }

        await delay(250);
        await waitFrames(2);

        for (const point of meta.data) {
          expect(point.options.backgroundColor).toBe('rgb(0, 128, 0)');
          expect(point.options.radius).toBe(7);
        }
      });
    }
  });

  describe('runtime transitions between static, indexable, and scriptable pointRadius', function() {
    it('should resolve exact per-point radii across static -> indexable -> scriptable -> static transitions', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Transitions',
            data: [{x: 1, y: 2}, {x: 2, y: 5}, {x: 3, y: 3}],
            pointRadius: 4,
          }],
        },
      });

      const dataset = chart.data.datasets[0];
      const getRadii = () => chart.getDatasetMeta(0).data.map((pt) => pt.options.radius);

      expect(getRadii()).toEqual([4, 4, 4]);

      dataset.pointRadius = [2, 10, 4];
      chart.update();
      expect(getRadii()).toEqual([2, 10, 4]);

      dataset.pointRadius = (ctx) => ctx.dataIndex * 3 + 2;
      chart.update();
      expect(getRadii()).toEqual([2, 5, 8]);

      dataset.pointRadius = 6;
      chart.update();
      expect(getRadii()).toEqual([6, 6, 6]);

      dataset.pointRadius = 8;
      chart.update('none');
      expect(getRadii()).toEqual([8, 8, 8]);

      dataset.pointRadius = (ctx) => (ctx.dataIndex === 1 ? 12 : 3);
      chart.update();
      expect(getRadii()).toEqual([3, 12, 3]);

      dataset.pointRadius = 5;
      chart.update('none');
      expect(getRadii()).toEqual([5, 5, 5]);
    });

    it('should synchronize all points across static -> indexable -> scriptable -> static transitions with animations enabled', async function() {
      const chart = await createAnimatedChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Animated Transitions',
            data: [{x: 1, y: 2}, {x: 2, y: 5}, {x: 3, y: 3}],
            pointRadius: 4,
            backgroundColor: 'rgb(0, 0, 255)',
          }],
        },
        options: {
          animation: {duration: 20},
        },
      });

      const dataset = chart.data.datasets[0];
      const meta = chart.getDatasetMeta(0);
      const getRadii = () => meta.data.map((pt) => pt.options.radius);

      expect(getRadii()).toEqual([4, 4, 4]);

      dataset.pointRadius = [2, 10, 4];
      await waitForAnimationComplete(chart, () => chart.update());
      expect(getRadii()).toEqual([2, 10, 4]);

      dataset.pointRadius = (ctx) => ctx.dataIndex * 3 + 2;
      await waitForAnimationComplete(chart, () => chart.update());
      expect(getRadii()).toEqual([2, 5, 8]);

      dataset.pointRadius = 6;
      dataset.backgroundColor = 'rgb(0, 128, 0)';
      await waitForAnimationComplete(chart, () => chart.update());
      expect(getRadii()).toEqual([6, 6, 6]);
      for (const point of meta.data) {
        expect(point.options.backgroundColor).toBe('rgb(0, 128, 0)');
      }

      dataset.pointRadius = 9;
      chart.update('none');
      expect(getRadii()).toEqual([9, 9, 9]);
    });

    it('should color each scatter point independently with scriptable pointBackgroundColor/pointBorderColor across initial render, update(), and update("none")', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [
            {
              label: 'Scriptable Color',
              data: [
                {x: 20, y: 2},
                {x: 40, y: 8},
                {x: 60, y: 5},
                {x: 80, y: 3},
              ],
              pointRadius: 8,
              pointBorderWidth: 2,
              pointBackgroundColor: (ctx) => (ctx.raw.y >= 5 ? 'rgb(255, 0, 0)' : 'rgb(0, 0, 255)'),
              pointBorderColor: (ctx) => (ctx.raw.y >= 5 ? 'rgb(128, 0, 0)' : 'rgb(0, 0, 128)'),
            },
            {
              label: 'Static Sibling',
              data: [
                {x: 20, y: 9},
                {x: 80, y: 1},
              ],
              pointRadius: 6,
              pointBorderWidth: 2,
              pointBackgroundColor: 'rgb(0, 180, 0)',
              pointBorderColor: 'rgb(0, 90, 0)',
            },
          ],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 10},
          },
        },
      });

      const ds0 = chart.data.datasets[0];
      const meta0 = chart.getDatasetMeta(0);
      const meta1 = chart.getDatasetMeta(1);

      const getBg0 = () => meta0.data.map((pt) => pt.options.backgroundColor);
      const getBorder0 = () => meta0.data.map((pt) => pt.options.borderColor);
      const assertStaticSiblingIntact = () => {
        for (const pt of meta1.data) {
          expect(pt.options.backgroundColor).toBe('rgb(0, 180, 0)');
          expect(pt.options.borderColor).toBe('rgb(0, 90, 0)');
        }
      };

      expect(getBg0()).toEqual([
        'rgb(0, 0, 255)',
        'rgb(255, 0, 0)',
        'rgb(255, 0, 0)',
        'rgb(0, 0, 255)',
      ]);
      expect(getBorder0()).toEqual([
        'rgb(0, 0, 128)',
        'rgb(128, 0, 0)',
        'rgb(128, 0, 0)',
        'rgb(0, 0, 128)',
      ]);
      assertStaticSiblingIntact();

      ds0.data[0].y = 7;
      ds0.data[2].y = 1;
      chart.update();
      expect(getBg0()).toEqual([
        'rgb(255, 0, 0)',
        'rgb(255, 0, 0)',
        'rgb(0, 0, 255)',
        'rgb(0, 0, 255)',
      ]);
      expect(getBorder0()).toEqual([
        'rgb(128, 0, 0)',
        'rgb(128, 0, 0)',
        'rgb(0, 0, 128)',
        'rgb(0, 0, 128)',
      ]);
      assertStaticSiblingIntact();

      ds0.data[0].y = 2;
      ds0.data[3].y = 9;
      chart.update('none');
      expect(getBg0()).toEqual([
        'rgb(0, 0, 255)',
        'rgb(255, 0, 0)',
        'rgb(0, 0, 255)',
        'rgb(255, 0, 0)',
      ]);
      expect(getBorder0()).toEqual([
        'rgb(0, 0, 128)',
        'rgb(128, 0, 0)',
        'rgb(0, 0, 128)',
        'rgb(128, 0, 0)',
      ]);
      assertStaticSiblingIntact();

      const bluePixel = chart.ctx.getImageData(Math.round(meta0.data[0].x), Math.round(meta0.data[0].y), 1, 1).data;
      const redPixel = chart.ctx.getImageData(Math.round(meta0.data[1].x), Math.round(meta0.data[1].y), 1, 1).data;
      expect(bluePixel[2]).toBeGreaterThan(200);
      expect(bluePixel[0]).toBeLessThan(50);
      expect(redPixel[0]).toBeGreaterThan(200);
      expect(redPixel[2]).toBeLessThan(50);
    });
  });

  describe('getMaxOverflow()', function() {
    it('should return false for an empty dataset when showLine is false', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            data: [],
            pointRadius: 6,
            pointBorderWidth: 2,
          }],
        },
      });

      expect(chart.getDatasetMeta(0).controller.getMaxOverflow()).toBe(false);
    });

    it('should return false when pointRadius is 0 regardless of hoverRadius and borderWidth', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            data: [{x: 1, y: 1}, {x: 2, y: 2}],
            pointRadius: 0,
            pointHoverRadius: 10,
            pointBorderWidth: 4,
          }],
        },
      });

      expect(chart.getDatasetMeta(0).controller.getMaxOverflow()).toBe(false);
    });

    it('should return max(radius, hoverRadius) + borderWidth for static points', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            data: [{x: 1, y: 2}, {x: 2, y: 4}, {x: 3, y: 3}],
            pointRadius: 5,
            pointHoverRadius: 9,
            pointBorderWidth: 2,
          }],
        },
      });

      const controller = chart.getDatasetMeta(0).controller;
      expect(controller.getMaxOverflow()).toBe(11);

      chart.data.datasets[0].pointRadius = 10;
      chart.data.datasets[0].pointHoverRadius = 4;
      chart.data.datasets[0].pointBorderWidth = 3;
      chart.update('none');
      expect(controller.getMaxOverflow()).toBe(13);
    });

    it('should return the maximum overflow across all points for indexable and scriptable radii', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            data: [{x: 1, y: 1}, {x: 2, y: 2}, {x: 3, y: 3}],
            pointRadius: [2, 12, 4],
            pointHoverRadius: 4,
            pointBorderWidth: 2,
          }],
        },
      });

      const controller = chart.getDatasetMeta(0).controller;
      expect(controller.getMaxOverflow()).toBe(14);

      chart.data.datasets[0].pointRadius = (ctx) => (ctx.dataIndex === 2 ? 15 : 2);
      chart.data.datasets[0].pointHoverRadius = 4;
      chart.data.datasets[0].pointBorderWidth = 1;
      chart.update();
      expect(controller.getMaxOverflow()).toBe(16);
    });

    it('should account for line borderWidth when showLine is true', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            showLine: true,
            borderWidth: 20,
            data: [{x: 1, y: 2}, {x: 2, y: 5}, {x: 3, y: 1}],
            pointRadius: 3,
            pointHoverRadius: 4,
            pointBorderWidth: 1,
          }],
        },
      });

      const controller = chart.getDatasetMeta(0).controller;
      expect(controller.getMaxOverflow()).toBe(10);

      chart.data.datasets[0].borderWidth = 2;
      chart.data.datasets[0].pointRadius = 6;
      chart.data.datasets[0].pointHoverRadius = 8;
      chart.data.datasets[0].pointBorderWidth = 2;
      chart.update('none');
      expect(controller.getMaxOverflow()).toBe(10);
    });
  });

  describe('hover and unhover styling', function() {
    it('should apply hover styles only to the hovered point and restore defaults on unhover (animation: false)', async function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Hover Static',
            data: [{x: 10, y: 10}, {x: 50, y: 50}, {x: 90, y: 90}],
            pointRadius: 4,
            pointHoverRadius: 10,
            pointBackgroundColor: 'rgb(10, 20, 30)',
            pointHoverBackgroundColor: 'rgb(200, 30, 40)',
          }],
        },
        options: {
          animation: false,
          scales: {
            x: {min: 0, max: 100},
            y: {min: 0, max: 100},
          },
        },
      });

      const points = chart.getDatasetMeta(0).data;

      await triggerMouseEvent(chart, 'mousemove', points[1]);
      expect(points[1].options.radius).toBe(10);
      expect(points[1].options.backgroundColor).toBe('rgb(200, 30, 40)');
      expect(points[0].options.radius).toBe(4);
      expect(points[0].options.backgroundColor).toBe('rgb(10, 20, 30)');
      expect(points[2].options.radius).toBe(4);
      expect(points[2].options.backgroundColor).toBe('rgb(10, 20, 30)');

      await triggerMouseEvent(chart, 'mouseout', null);
      for (const point of points) {
        expect(point.options.radius).toBe(4);
        expect(point.options.backgroundColor).toBe('rgb(10, 20, 30)');
      }
    });

    it('should apply and restore hover styles cleanly when animation duration is 20ms', async function() {
      const chart = await createAnimatedChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Hover Animated',
            data: [{x: 10, y: 10}, {x: 50, y: 50}, {x: 90, y: 90}],
            pointRadius: 4,
            pointHoverRadius: 10,
            pointBackgroundColor: 'rgb(10, 20, 30)',
            pointHoverBackgroundColor: 'rgb(200, 30, 40)',
          }],
        },
        options: {
          animation: {duration: 20},
          transitions: {
            active: {
              animation: {duration: 20},
            },
          },
          scales: {
            x: {min: 0, max: 100},
            y: {min: 0, max: 100},
          },
        },
      });

      const points = chart.getDatasetMeta(0).data;

      await waitForEventAndAnimation(chart, 'mousemove', points[1]);
      expect(points[1].options.radius).toBe(10);
      expect(points[1].options.backgroundColor).toBe('rgb(200, 30, 40)');
      expect(points[0].options.radius).toBe(4);
      expect(points[0].options.backgroundColor).toBe('rgb(10, 20, 30)');
      expect(points[2].options.radius).toBe(4);
      expect(points[2].options.backgroundColor).toBe('rgb(10, 20, 30)');

      await waitForEventAndAnimation(chart, 'mouseout', null);
      for (const point of points) {
        expect(point.options.radius).toBe(4);
        expect(point.options.backgroundColor).toBe('rgb(10, 20, 30)');
      }
    });
  });

  describe('runtime showLine toggling', function() {
    it('should toggle showLine between false and true without errors or option pollution', async function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Toggle Line',
            showLine: false,
            borderWidth: 2,
            pointRadius: 5,
            pointHoverRadius: 9,
            data: [{x: 10, y: 20}, {x: 50, y: 60}, {x: 90, y: 30}],
          }],
        },
        options: {
          scales: {
            x: {min: 0, max: 100},
            y: {min: 0, max: 100},
          },
        },
      });

      const dataset = chart.data.datasets[0];
      const meta = chart.getDatasetMeta(0);

      expect(meta.dataset instanceof Chart.elements.LineElement).toBe(false);
      expect(meta.data.map((pt) => pt.options.radius)).toEqual([5, 5, 5]);

      dataset.showLine = true;
      expect(() => chart.update()).not.toThrow();
      expect(meta.dataset instanceof Chart.elements.LineElement).toBe(true);
      expect(meta.dataset.options.borderWidth).toBe(2);
      expect(meta.data.map((pt) => pt.options.radius)).toEqual([5, 5, 5]);

      dataset.pointRadius = 8;
      dataset.borderWidth = 4;
      expect(() => chart.update('none')).not.toThrow();
      expect(meta.dataset.options.borderWidth).toBe(4);
      expect(meta.data.map((pt) => pt.options.radius)).toEqual([8, 8, 8]);

      dataset.showLine = false;
      expect(() => chart.update()).not.toThrow();
      expect(meta.dataset instanceof Chart.elements.LineElement).toBe(false);
      expect(meta.data.map((pt) => pt.options.radius)).toEqual([8, 8, 8]);

      await triggerMouseEvent(chart, 'mousemove', meta.data[1]);
      expect(meta.data[1].options.radius).toBe(9);
      expect(meta.data[0].options.radius).toBe(8);
    });
  });
});
