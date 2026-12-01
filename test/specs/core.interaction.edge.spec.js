describe('Core.Interaction edge cases', function() {
  function makeEvent(chart, x, y) {
    return {
      type: 'mousemove',
      chart,
      native: true,
      x,
      y,
    };
  }

  function queryHits(chart, x, y, mode, options, skipOracle = false) {
    const mapHit = (item) => ({datasetIndex: item.datasetIndex, index: item.index});
    const actual = chart
      .getElementsAtEventForMode(makeEvent(chart, x, y), mode, options, false)
      .map(mapHit);
    if (!skipOracle) {
      const oracle = chart
        .getElementsAtEventForMode(makeEvent(chart, x, y), mode, options, true)
        .map(mapHit);
      expect(actual).toEqual(oracle);
    }
    return actual;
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

  describe('line chart with spanGaps: true edge datasets', function() {
    function createSpanGapsLine(data) {
      const labels = data.map((_, i) => `P${i}`);
      return window.acquireChart({
        type: 'line',
        data: {
          labels,
          datasets: [{
            label: 'Series',
            data,
            spanGaps: true,
          }],
        },
      });
    }

    it('should resolve nearest defined point when leading values are all null', function() {
      const chart = createSpanGapsLine([null, null, null, 20, 40]);
      const meta = chart.getDatasetMeta(0);
      const x = meta.data[0].x;
      const y = (chart.chartArea.top + chart.chartArea.bottom) / 2;

      expect(queryHits(chart, x, y, 'index', {intersect: false})).toEqual([{datasetIndex: 0, index: 3}]);
      expect(queryHits(chart, x, y, 'nearest', {axis: 'x', intersect: false})).toEqual([{datasetIndex: 0, index: 3}]);
    });

    it('should resolve nearest defined point when trailing values are all null', function() {
      const chart = createSpanGapsLine([10, 30, null, null, null]);
      const meta = chart.getDatasetMeta(0);
      const x = meta.data[4].x;
      const y = (chart.chartArea.top + chart.chartArea.bottom) / 2;

      expect(queryHits(chart, x, y, 'index', {intersect: false})).toEqual([{datasetIndex: 0, index: 1}]);
      expect(queryHits(chart, x, y, 'nearest', {axis: 'x', intersect: false})).toEqual([{datasetIndex: 0, index: 1}]);
    });

    it('should return empty array without throwing when all values are null', function() {
      const chart = createSpanGapsLine([null, null, null, null]);
      const cx = (chart.chartArea.left + chart.chartArea.right) / 2;
      const cy = (chart.chartArea.top + chart.chartArea.bottom) / 2;

      expect(() => queryHits(chart, cx, cy, 'index', {intersect: false})).not.toThrow();
      expect(queryHits(chart, cx, cy, 'index', {intersect: false})).toEqual([]);
      expect(queryHits(chart, cx, cy, 'nearest', {axis: 'x', intersect: false})).toEqual([]);
    });

    it('should bridge interior null gaps to the closer defined neighbor', function() {
      const chart = createSpanGapsLine([10, 20, null, null, null, 50, 60]);
      const meta = chart.getDatasetMeta(0);
      const cy = (chart.chartArea.top + chart.chartArea.bottom) / 2;

      expect(queryHits(chart, meta.data[2].x, cy, 'index', {intersect: false})).toEqual([{datasetIndex: 0, index: 1}]);
      expect(queryHits(chart, meta.data[2].x, cy, 'nearest', {axis: 'x', intersect: false})).toEqual([{datasetIndex: 0, index: 1}]);

      expect(queryHits(chart, meta.data[4].x, cy, 'index', {intersect: false})).toEqual([{datasetIndex: 0, index: 5}]);
      expect(queryHits(chart, meta.data[4].x, cy, 'nearest', {axis: 'x', intersect: false})).toEqual([{datasetIndex: 0, index: 5}]);
    });

    it('should return empty array without throwing for an empty dataset', function() {
      const chart = createSpanGapsLine([]);
      const cx = (chart.chartArea.left + chart.chartArea.right) / 2;
      const cy = (chart.chartArea.top + chart.chartArea.bottom) / 2;

      expect(() => queryHits(chart, cx, cy, 'index', {intersect: false})).not.toThrow();
      expect(queryHits(chart, cx, cy, 'index', {intersect: false})).toEqual([]);
      expect(queryHits(chart, cx, cy, 'nearest', {axis: 'x', intersect: false})).toEqual([]);
    });
  });

  describe('axis: "xy" duplicate x, equidistant, and reversed/vertical axes', function() {
    it('should accurately hit every point sharing identical x coordinates without missing boundary indices', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Duplicate X',
            data: [
              {x: 10, y: 20},
              {x: 50, y: 10},
              {x: 50, y: 40},
              {x: 50, y: 70},
              {x: 50, y: 95},
              {x: 90, y: 50},
            ],
            pointRadius: 5,
            pointHitRadius: 3,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const points = chart.getDatasetMeta(0).data;
      for (let i = 0; i < points.length; i++) {
        const pt = points[i];
        expect(queryHits(chart, pt.x, pt.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: i}]);
        expect(queryHits(chart, pt.x + 2, pt.y - 2, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: i}]);
        expect(queryHits(chart, pt.x, pt.y + 4, 'nearest', {axis: 'xy', intersect: false})).toEqual([{datasetIndex: 0, index: i}]);
      }
    });

    it('should preserve stable ascending index ordering for strictly equidistant points within and across datasets', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [
            {
              label: 'D0',
              data: [{x: 25, y: 50}, {x: 50, y: 25}, {x: 75, y: 50}],
              pointRadius: 4,
            },
            {
              label: 'D1',
              data: [{x: 50, y: 75}],
              pointRadius: 4,
            },
          ],
        },
        options: {
          layout: {padding: 0},
          plugins: {legend: {display: false}, title: {display: false}},
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', min: 0, max: 100, display: false},
          },
        },
      });

      // On 512x512 hidden-axis layout, center (50, 50) maps to exact pixel (256, 256)
      // and all 4 points lie at exact Euclidean distance 128px.
      const centerX = chart.scales.x.getPixelForValue(50);
      const centerY = chart.scales.y.getPixelForValue(50);
      expect(queryHits(chart, centerX, centerY, 'nearest', {axis: 'xy', intersect: false})).toEqual([
        {datasetIndex: 0, index: 0},
        {datasetIndex: 0, index: 1},
        {datasetIndex: 0, index: 2},
        {datasetIndex: 1, index: 0},
      ]);

      // Hide dataset 1 and query midpoint between two symmetric points of dataset 0 only.
      chart.setDatasetVisibility(1, false);
      chart.data.datasets[0].data = [{x: 25, y: 50}, {x: 75, y: 50}];
      chart.update();

      expect(queryHits(chart, centerX, centerY, 'nearest', {axis: 'xy', intersect: false})).toEqual([
        {datasetIndex: 0, index: 0},
        {datasetIndex: 0, index: 1},
      ]);
    });

    it('should hit sorted points accurately on a reversed linear x axis', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Reversed X',
            data: [
              {x: 10, y: 20},
              {x: 30, y: 60},
              {x: 50, y: 40},
              {x: 70, y: 80},
              {x: 90, y: 30},
            ],
            pointRadius: 5,
            pointHitRadius: 3,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100, reverse: true},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const points = chart.getDatasetMeta(0).data;
      expect(points[0].x).toBeGreaterThan(points[4].x);

      for (const idx of [0, 2, 4]) {
        const pt = points[idx];
        expect(queryHits(chart, pt.x, pt.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: idx}]);
        expect(queryHits(chart, pt.x - 2, pt.y + 2, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: idx}]);
        expect(queryHits(chart, pt.x + 12, pt.y - 6, 'nearest', {axis: 'xy', intersect: false})).toEqual([{datasetIndex: 0, index: idx}]);
      }
    });

    it('should hit sorted points accurately on an indexAxis: "y" linear chart (normal and reversed y)', function() {
      const data = [
        {x: 20, y: 10},
        {x: 60, y: 30},
        {x: 40, y: 50},
        {x: 80, y: 70},
        {x: 30, y: 90},
      ];

      for (const reverseY of [false, true]) {
        const chart = window.acquireChart({
          type: 'line',
          data: {
            datasets: [{
              label: `Vertical Linear reverse=${reverseY}`,
              data,
              pointRadius: 5,
              pointHitRadius: 3,
            }],
          },
          options: {
            indexAxis: 'y',
            scales: {
              x: {type: 'linear', min: 0, max: 100},
              y: {type: 'linear', min: 0, max: 100, reverse: reverseY},
            },
          },
        });

        const points = chart.getDatasetMeta(0).data;
        for (const idx of [0, 2, 4]) {
          const pt = points[idx];
          expect(queryHits(chart, pt.x, pt.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: idx}]);
          expect(queryHits(chart, pt.x + 2, pt.y - 2, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: idx}]);
          expect(queryHits(chart, pt.x - 10, pt.y + 5, 'nearest', {axis: 'xy', intersect: false})).toEqual([{datasetIndex: 0, index: idx}]);
        }
      }
    });
  });

  describe('point hitRadius, hoverRadius, zero-radius, and dynamic radius arrays', function() {
    it('should respect custom hitRadius and active hoverRadius boundaries', async function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Custom Hit',
            data: [{x: 20, y: 50}, {x: 80, y: 50}],
            pointRadius: 2,
            pointHitRadius: 12,
            pointHoverRadius: 4,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const pt0 = chart.getDatasetMeta(0).data[0];
      expect(queryHits(chart, pt0.x + 11, pt0.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 0}]);
      expect(queryHits(chart, pt0.x + 11, pt0.y, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 0}]);
      expect(queryHits(chart, pt0.x + 16, pt0.y, 'point', {axis: 'xy', intersect: true})).toEqual([]);
      expect(queryHits(chart, pt0.x + 16, pt0.y, 'nearest', {axis: 'xy', intersect: true})).toEqual([]);
      expect(queryHits(chart, pt0.x + 16, pt0.y, 'nearest', {axis: 'xy', intersect: false})).toEqual([{datasetIndex: 0, index: 0}]);

      // Verify enlarged hoverRadius expands the active element's hit range after hover.
      const hoverChart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Active Hover Radius',
            data: [{x: 20, y: 50}, {x: 80, y: 50}],
            pointRadius: 2,
            pointHitRadius: 1,
            pointHoverRadius: 15,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const activePt = hoverChart.getDatasetMeta(0).data[1];
      expect(queryHits(hoverChart, activePt.x + 8, activePt.y, 'point', {axis: 'xy', intersect: true})).toEqual([]);

      await triggerMouseEvent(hoverChart, 'mousemove', activePt);
      expect(queryHits(hoverChart, activePt.x + 8, activePt.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 1}]);
      expect(queryHits(hoverChart, activePt.x + 8, activePt.y, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 1}]);
    });

    it('should not intersect when pointRadius, hitRadius, and hoverRadius are all 0, while intersect: false still finds nearest', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Zero Radius',
            data: [{x: 20, y: 30}, {x: 60, y: 70}],
            pointRadius: 0,
            pointHitRadius: 0,
            pointHoverRadius: 0,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const pt = chart.getDatasetMeta(0).data[1];
      expect(queryHits(chart, pt.x, pt.y, 'point', {axis: 'xy', intersect: true})).toEqual([]);
      expect(queryHits(chart, pt.x, pt.y, 'nearest', {axis: 'xy', intersect: true})).toEqual([]);
      expect(queryHits(chart, pt.x, pt.y, 'nearest', {axis: 'xy', intersect: false})).toEqual([{datasetIndex: 0, index: 1}]);
    });

    it('should hit enlarged points after switching from static pointRadius to a dynamic pointRadius array', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Static To Dynamic',
            data: [{x: 15, y: 50}, {x: 40, y: 50}, {x: 65, y: 50}, {x: 90, y: 50}],
            pointRadius: 2,
            pointHitRadius: 2,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const pt2 = chart.getDatasetMeta(0).data[2];
      expect(queryHits(chart, pt2.x + 12, pt2.y, 'point', {axis: 'xy', intersect: true})).toEqual([]);

      chart.data.datasets[0].pointRadius = [2, 2, 18, 2];
      chart.update();

      const updatedPt2 = chart.getDatasetMeta(0).data[2];
      expect(queryHits(chart, updatedPt2.x + 12, updatedPt2.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 2}]);
      expect(queryHits(chart, updatedPt2.x + 12, updatedPt2.y, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 2}]);
    });
  });

  describe('bar chart point and nearest hit behavior', function() {
    it('should hit vertical and horizontal bars at center and near outer edges', function() {
      const verticalChart = window.acquireChart({
        type: 'bar',
        data: {
          labels: ['A', 'B', 'C'],
          datasets: [{
            label: 'Vertical',
            data: [30, 80, 50],
          }],
        },
        options: {
          scales: {y: {min: 0, max: 100}},
        },
      });

      const vBar1 = verticalChart.getDatasetMeta(0).data[1];
      const vCenter = vBar1.getCenterPoint();
      expect(queryHits(verticalChart, vCenter.x, vCenter.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 1}]);
      expect(queryHits(verticalChart, vBar1.x + vBar1.width * 0.4, vCenter.y, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 1}]);

      const aboveVBar0 = verticalChart.getDatasetMeta(0).data[0];
      const emptyY = verticalChart.scales.y.getPixelForValue(95);
      expect(queryHits(verticalChart, aboveVBar0.x, emptyY, 'point', {axis: 'xy', intersect: true})).toEqual([]);
      expect(queryHits(verticalChart, aboveVBar0.x, emptyY, 'nearest', {axis: 'xy', intersect: false}).length).toBeGreaterThan(0);

      const horizontalChart = window.acquireChart({
        type: 'bar',
        data: {
          labels: ['A', 'B', 'C'],
          datasets: [{
            label: 'Horizontal',
            data: [30, 80, 50],
          }],
        },
        options: {
          indexAxis: 'y',
          scales: {x: {min: 0, max: 100}},
        },
      });

      const hBar1 = horizontalChart.getDatasetMeta(0).data[1];
      const hCenter = hBar1.getCenterPoint();
      expect(queryHits(horizontalChart, hCenter.x, hCenter.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 1}]);
      expect(queryHits(horizontalChart, hCenter.x, hBar1.y + hBar1.height * 0.4, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 1}]);
    });

    it('should hit wide flex bars near their outer edges even when earlier bars are much narrower', function() {
      const chart = window.acquireChart({
        type: 'bar',
        data: {
          datasets: [{
            label: 'Flex Bars',
            barThickness: 'flex',
            data: [
              {x: 0, y: 20},
              {x: 1, y: 30},
              {x: 10, y: 40},
            ],
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: -2, max: 16},
            y: {type: 'linear', min: 0, max: 50},
          },
        },
      });

      const bars = chart.getDatasetMeta(0).data;
      expect(bars[2].width).toBeGreaterThan(bars[0].width * 2);

      const center2 = bars[2].getCenterPoint();
      const leftEdgeX = bars[2].x - bars[2].width * 0.4;
      const rightEdgeX = bars[2].x + bars[2].width * 0.4;

      expect(queryHits(chart, leftEdgeX, center2.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 2}]);
      expect(queryHits(chart, leftEdgeX, center2.y, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 2}]);
      expect(queryHits(chart, rightEdgeX, center2.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 2}]);
      expect(queryHits(chart, rightEdgeX, center2.y, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 2}]);
    });

    it('should hit wider bars accurately when skipNull: true removes sibling null bars', function() {
      const chart = window.acquireChart({
        type: 'bar',
        data: {
          labels: ['Cat 1', 'Cat 2', 'Cat 3'],
          datasets: [
            {
              label: 'With Null',
              data: [40, null, 50],
              skipNull: true,
            },
            {
              label: 'Full',
              data: [30, 70, 60],
              skipNull: true,
            },
          ],
        },
        options: {
          scales: {y: {min: 0, max: 100}},
        },
      });

      const ds1Bars = chart.getDatasetMeta(1).data;
      expect(ds1Bars[1].width).toBeGreaterThan(ds1Bars[0].width * 1.5);

      const wideBar = ds1Bars[1];
      const center = wideBar.getCenterPoint();
      const leftEdge = wideBar.x - wideBar.width * 0.4;
      const rightEdge = wideBar.x + wideBar.width * 0.4;

      expect(queryHits(chart, leftEdge, center.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 1, index: 1}]);
      expect(queryHits(chart, leftEdge, center.y, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 1, index: 1}]);
      expect(queryHits(chart, rightEdge, center.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 1, index: 1}]);
      expect(queryHits(chart, rightEdge, center.y, 'nearest', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 1, index: 1}]);
    });
  });

  describe('reversed pixel axis, duplicate x, nearest-x intersect, and visible-range regressions', function() {
    it('should hit points on reversed x axis and vertical linear y axis with axis-aligned intersect: true and mode x/y', function() {
      const revXChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Reversed X Shared',
            data: [
              {x: 10, y: 20},
              {x: 30, y: 60},
              {x: 50, y: 40},
              {x: 70, y: 80},
              {x: 90, y: 30},
            ],
            pointRadius: 5,
            pointHitRadius: 3,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100, reverse: true},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const xPts = revXChart.getDatasetMeta(0).data;
      expect(xPts[0].x).toBeGreaterThan(xPts[4].x);
      for (const idx of [0, 2, 4]) {
        const pt = xPts[idx];
        const expected = [{datasetIndex: 0, index: idx}];
        expect(queryHits(revXChart, pt.x, pt.y, 'point', {axis: 'x', intersect: true})).toEqual(expected);
        expect(queryHits(revXChart, pt.x + 2, pt.y - 2, 'nearest', {axis: 'x', intersect: true})).toEqual(expected);
        expect(queryHits(revXChart, pt.x, pt.y, 'index', {axis: 'x', intersect: true})).toEqual(expected);
        expect(queryHits(revXChart, pt.x, pt.y, 'x', {intersect: true})).toEqual(expected);
        expect(queryHits(revXChart, pt.x, revXChart.chartArea.top + 10, 'x', {intersect: false})).toEqual(expected);
        expect(queryHits(revXChart, pt.x, revXChart.chartArea.top + 10, 'x', {intersect: true})).toEqual([]);
      }

      const vertYChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Vertical Linear Y Shared',
            data: [
              {x: 20, y: 10},
              {x: 60, y: 30},
              {x: 40, y: 50},
              {x: 80, y: 70},
              {x: 30, y: 90},
            ],
            pointRadius: 5,
            pointHitRadius: 3,
          }],
        },
        options: {
          indexAxis: 'y',
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const yPts = vertYChart.getDatasetMeta(0).data;
      expect(yPts[0].y).toBeGreaterThan(yPts[4].y);
      for (const idx of [0, 2, 4]) {
        const pt = yPts[idx];
        const expected = [{datasetIndex: 0, index: idx}];
        expect(queryHits(vertYChart, pt.x, pt.y, 'point', {axis: 'y', intersect: true})).toEqual(expected);
        expect(queryHits(vertYChart, pt.x - 2, pt.y + 2, 'nearest', {axis: 'y', intersect: true})).toEqual(expected);
        expect(queryHits(vertYChart, pt.x, pt.y, 'index', {axis: 'y', intersect: true})).toEqual(expected);
        expect(queryHits(vertYChart, pt.x, pt.y, 'y', {intersect: true})).toEqual(expected);
        expect(queryHits(vertYChart, vertYChart.chartArea.left + 10, pt.y, 'y', {intersect: false})).toEqual(expected);
        expect(queryHits(vertYChart, vertYChart.chartArea.left + 10, pt.y, 'y', {intersect: true})).toEqual([]);
      }
    });

    it('should return all duplicate-x points under axis: "x" and mode: "x" at exact and slightly offset x', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Duplicate X Axis',
            data: [
              {x: 10, y: 20},
              {x: 50, y: 10},
              {x: 50, y: 40},
              {x: 50, y: 70},
              {x: 50, y: 95},
              {x: 90, y: 50},
            ],
            pointRadius: 6,
            pointHitRadius: 3,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const pt2 = chart.getDatasetMeta(0).data[2];
      const expectedAllFour = [
        {datasetIndex: 0, index: 1},
        {datasetIndex: 0, index: 2},
        {datasetIndex: 0, index: 3},
        {datasetIndex: 0, index: 4},
      ];

      for (const offsetX of [0, 2]) {
        const qx = pt2.x + offsetX;
        expect(queryHits(chart, qx, pt2.y, 'nearest', {axis: 'x', intersect: false})).toEqual(expectedAllFour);
        expect(queryHits(chart, qx, pt2.y, 'x', {intersect: false})).toEqual(expectedAllFour);
        expect(queryHits(chart, qx, pt2.y, 'x', {intersect: true})).toEqual(expectedAllFour);
      }
    });

    it('should hit intersecting neighbors >= 2 indices away in mode: "nearest" with axis: "x" and intersect: true', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Dense Large Radius',
            data: [
              {x: 47.6, y: 10},
              {x: 48.4, y: 80},
              {x: 49.2, y: 10},
              {x: 50.0, y: 10},
              {x: 50.8, y: 10},
              {x: 51.6, y: 85},
              {x: 52.4, y: 10},
            ],
            pointRadius: 15,
            pointHitRadius: 1,
          }],
        },
        options: {
          layout: {padding: 0},
          plugins: {legend: {display: false}, title: {display: false}},
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', min: 0, max: 100, display: false},
          },
        },
      });

      const pts = chart.getDatasetMeta(0).data;
      // Query at x of index 3 and y of index 5 (2 indices right, ~8.2px away < 16px hit radius)
      expect(queryHits(chart, pts[3].x, pts[5].y, 'nearest', {axis: 'x', intersect: true})).toEqual([{datasetIndex: 0, index: 5}]);
      // Query at x of index 3 and y of index 1 (2 indices left, ~8.2px away < 16px hit radius)
      expect(queryHits(chart, pts[3].x, pts[1].y, 'nearest', {axis: 'x', intersect: true})).toEqual([{datasetIndex: 0, index: 1}]);
    });

    it('should keep spanGaps bridging endpoints unskipped and render bridged line pixels on the first frame without a second update()', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'First Frame SpanGaps',
            spanGaps: true,
            borderColor: 'rgb(220, 38, 38)',
            borderWidth: 4,
            data: [
              {x: 0, y: 20},
              {x: 15, y: null},
              {x: 20, y: null},
              {x: 50, y: 60},
              {x: 80, y: null},
              {x: 85, y: null},
              {x: 100, y: 40},
            ],
            pointRadius: 4,
            pointHitRadius: 3,
          }],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 20, max: 80},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      const pts = chart.getDatasetMeta(0).data;
      expect(pts[0].skip).toBe(false);
      expect(Number.isFinite(pts[0].x)).toBe(true);
      expect(Number.isFinite(pts[0].y)).toBe(true);
      expect(pts[3].skip).toBe(false);
      expect(pts[6].skip).toBe(false);
      expect(Number.isFinite(pts[6].x)).toBe(true);
      expect(Number.isFinite(pts[6].y)).toBe(true);

      // Verify first-frame canvas pixels along both bridged segments inside viewport [20, 80]:
      // left bridge (0,20)->(50,60) passes through (25,40); right bridge (50,60)->(100,40) passes through (75,50).
      function hasDrawnRedLineAt(dataX, dataY) {
        const px = Math.round(chart.scales.x.getPixelForValue(dataX));
        const py = Math.round(chart.scales.y.getPixelForValue(dataY));
        const patch = chart.ctx.getImageData(px - 2, py - 2, 5, 5).data;
        for (let i = 0; i < patch.length; i += 4) {
          if (patch[i + 3] > 0 && patch[i] > 180 && patch[i + 2] < 80) {
            return true;
          }
        }
        return false;
      }
      expect(hasDrawnRedLineAt(25, 40)).toBe(true);
      expect(hasDrawnRedLineAt(75, 50)).toBe(true);

      const midY = (chart.chartArea.top + chart.chartArea.bottom) / 2;
      expect(queryHits(chart, pts[3].x, pts[3].y, 'nearest', {axis: 'x', intersect: false})).toEqual([{datasetIndex: 0, index: 3}]);
      expect(queryHits(chart, chart.scales.x.getPixelForValue(22), midY, 'nearest', {axis: 'x', intersect: false, includeInvisible: true}))
        .toEqual([{datasetIndex: 0, index: 0}]);
      expect(queryHits(chart, chart.scales.x.getPixelForValue(78), midY, 'nearest', {axis: 'x', intersect: false, includeInvisible: true}))
        .toEqual([{datasetIndex: 0, index: 6}]);
    });

    it('should keep in-viewport points unskipped and hittable after animated zoom/pan on reversed x and vertical y axes', async function() {
      const xSeries = [];
      const ySeries = [];
      for (let i = 0; i <= 10; i++) {
        xSeries.push({x: i * 10, y: 20 + (i % 5) * 15});
        ySeries.push({x: 20 + (i % 5) * 15, y: i * 10});
      }

      const revXChart = await createAnimatedChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Animated Reversed X Zoom',
            data: xSeries,
            pointRadius: 5,
            pointHitRadius: 3,
          }],
        },
        options: {
          animation: {duration: 20},
          scales: {
            x: {type: 'linear', min: 0, max: 100, reverse: true},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      revXChart.options.scales.x.min = 30;
      revXChart.options.scales.x.max = 70;
      await waitForAnimationComplete(revXChart, () => revXChart.update());

      const revXPts = revXChart.getDatasetMeta(0).data;
      for (let idx = 3; idx <= 7; idx++) {
        const pt = revXPts[idx];
        expect(pt.skip).toBe(false);
        expect(queryHits(revXChart, pt.x, pt.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: idx}]);
        expect(queryHits(revXChart, pt.x, pt.y, 'nearest', {axis: 'x', intersect: true})).toEqual([{datasetIndex: 0, index: idx}]);
      }

      const vertYChart = await createAnimatedChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Animated Vertical Y Zoom',
            data: ySeries,
            pointRadius: 5,
            pointHitRadius: 3,
          }],
        },
        options: {
          indexAxis: 'y',
          animation: {duration: 20},
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });

      vertYChart.options.scales.y.min = 30;
      vertYChart.options.scales.y.max = 70;
      await waitForAnimationComplete(vertYChart, () => vertYChart.update());

      const vertYPts = vertYChart.getDatasetMeta(0).data;
      for (let idx = 3; idx <= 7; idx++) {
        const pt = vertYPts[idx];
        expect(pt.skip).toBe(false);
        expect(queryHits(vertYChart, pt.x, pt.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: idx}]);
        expect(queryHits(vertYChart, pt.x, pt.y, 'nearest', {axis: 'y', intersect: true})).toEqual([{datasetIndex: 0, index: idx}]);
      }
    });

    for (const chartType of ['line', 'scatter']) {
      it(`should hit delayed-populated sorted data with fixed axis bounds accurately (${chartType})`, function() {
        const chart = window.acquireChart({
          type: chartType,
          data: {
            datasets: [{
              label: `SPA Delayed ${chartType}`,
              data: [],
              pointRadius: 5,
              pointHitRadius: 3,
            }],
          },
          options: {
            scales: {
              x: {type: 'linear', min: 60, max: 100},
              y: {type: 'linear', min: 0, max: 100},
            },
          },
        });

        const points = [];
        for (let i = 0; i < 100; i++) {
          points.push({x: i, y: 50});
        }
        chart.data.datasets[0].data = points;
        chart.update('none');

        const meta = chart.getDatasetMeta(0);
        const pt80 = meta.data[80];
        expect(Number.isFinite(pt80.x)).toBe(true);
        expect(Number.isFinite(pt80.y)).toBe(true);

        const expected80 = [{datasetIndex: 0, index: 80}];
        expect(queryHits(chart, pt80.x, pt80.y, 'point', {axis: 'xy', intersect: true})).toEqual(expected80);
        expect(queryHits(chart, pt80.x, pt80.y, 'nearest', {axis: 'xy', intersect: true})).toEqual(expected80);
        expect(queryHits(chart, pt80.x, pt80.y, 'nearest', {axis: 'xy', intersect: false})).toEqual(expected80);
        expect(queryHits(chart, pt80.x, pt80.y, 'index', {axis: 'x', intersect: false})).toEqual(expected80);

        const pt60 = meta.data[60];
        const pt99 = meta.data[99];
        expect(queryHits(chart, pt60.x, pt60.y, 'point', {axis: 'xy', intersect: true})).toEqual([{datasetIndex: 0, index: 60}]);
        expect(queryHits(chart, pt99.x, pt99.y, 'nearest', {axis: 'xy', intersect: false})).toEqual([{datasetIndex: 0, index: 99}]);
      });
    }

    it('should find nearest point after duplicate coordinates on reversed-x and default indexAxis: y multi-dataset charts', function() {
      const revX = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [
            {data: [{x: 52, y: 50}, {x: 60, y: 50}]},
            {data: [{x: 50, y: 10}, {x: 50, y: 20}, {x: 52, y: 49}]},
          ],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 0, max: 100, reverse: true},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });
      const revPt = revX.getDatasetMeta(1).data[2];
      expect(queryHits(revX, revPt.x, revPt.y, 'nearest', {axis: 'xy', intersect: false})).toEqual([{datasetIndex: 1, index: 2}]);

      const vertY = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [
            {data: [{x: 50, y: 52}, {x: 50, y: 60}]},
            {data: [{x: 10, y: 50}, {x: 20, y: 50}, {x: 49, y: 52}]},
          ],
        },
        options: {
          indexAxis: 'y',
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100},
          },
        },
      });
      const vertPt = vertY.getDatasetMeta(1).data[2];
      expect(queryHits(vertY, vertPt.x, vertPt.y, 'nearest', {axis: 'xy', intersect: false})).toEqual([{datasetIndex: 1, index: 2}]);
    });
  });
});
