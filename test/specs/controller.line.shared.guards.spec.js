describe('Proposal B: shared LineController & ScatterController guards', function() {
  function makeLinearData(count, yFn) {
    const data = new Array(count);
    for (let i = 0; i < count; ++i) {
      data[i] = {x: i, y: yFn(i)};
    }
    return data;
  }

  function isRedPixel(rgba, idx) {
    return rgba[idx] > 180 && rgba[idx + 1] < 60 && rgba[idx + 2] < 60 && rgba[idx + 3] > 0;
  }

  function isBluePixel(rgba, idx) {
    return rgba[idx] < 80 && rgba[idx + 1] > 80 && rgba[idx + 2] > 180 && rgba[idx + 3] > 0;
  }

  function hasColorInRect(ctx, cx, cy, halfW, halfH, predicate) {
    const x0 = Math.max(0, Math.floor(cx - halfW));
    const y0 = Math.max(0, Math.floor(cy - halfH));
    const x1 = Math.min(ctx.canvas.width, Math.ceil(cx + halfW));
    const y1 = Math.min(ctx.canvas.height, Math.ceil(cy + halfH));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) {
      return false;
    }
    const rgba = ctx.getImageData(x0, y0, w, h).data;
    for (let i = 0; i < rgba.length; i += 4) {
      if (predicate(rgba, i)) {
        return true;
      }
    }
    return false;
  }

  function assertPointPixels(chart, data) {
    const meta = chart.getDatasetMeta(0);
    const xScale = chart.scales.x;
    const yScale = chart.scales.y;
    expect(meta.data.length).toBe(data.length);
    for (let i = 0; i < data.length; ++i) {
      expect(meta.data[i].x).toBeCloseTo(xScale.getPixelForValue(data[i].x), 6);
      expect(meta.data[i].y).toBeCloseTo(yScale.getPixelForValue(data[i].y), 6);
      expect(meta.data[i].skip).toBe(false);
    }
  }

  describe('1. skipRange asymmetry (Line vs Scatter)', function() {
    function acquireZoomedChart(type, extraDatasetOpts) {
      return window.acquireChart({
        type,
        data: {
          datasets: [Object.assign({
            label: 'Zoomed',
            data: makeLinearData(10, i => 20 + i * 2)
          }, extraDatasetOpts)]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 4, max: 6},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});
    }

    it('should mark out-of-window LineController points skip=true after non-scale-range-changed update(none)', function() {
      const chart = acquireZoomedChart('line');
      const meta = chart.getDatasetMeta(0);

      // Initial update has _scaleRangesChanged === true, so all points are updated.
      for (let i = 0; i < 10; ++i) {
        expect(meta.data[i].skip).toBe(false);
      }

      // Replace data while keeping fixed scale ranges so _scaleRangesChanged === false.
      const replaced = makeLinearData(10, i => 40 + i * 3);
      chart.data.datasets[0].data = replaced;
      chart.update('none');

      expect(meta.controller._drawStart).toBe(3);
      expect(meta.controller._drawCount).toBe(4);

      for (const idx of [0, 1, 2, 7, 8, 9]) {
        expect(meta.data[idx].skip).toBe(true);
      }
      for (const idx of [3, 4, 5, 6]) {
        expect(meta.data[idx].skip).toBe(false);
        expect(meta.data[idx].y).toBeCloseTo(chart.scales.y.getPixelForValue(replaced[idx].y), 6);
      }

      // In-place update keeps out-of-window points skipped and updates visible window.
      replaced[5].y = 85;
      chart.update('none');
      for (const idx of [0, 1, 2, 7, 8, 9]) {
        expect(meta.data[idx].skip).toBe(true);
      }
      expect(meta.data[5].y).toBeCloseTo(chart.scales.y.getPixelForValue(85), 6);

      // Zooming out changes scale ranges and clears skip on previously clipped points.
      chart.options.scales.x.min = 0;
      chart.options.scales.x.max = 9;
      chart.update('none');
      for (let i = 0; i < 10; ++i) {
        expect(meta.data[i].skip).toBe(false);
      }
    });

    it('should NOT force out-of-window ScatterController points to skip=true when showLine is false', function() {
      const chart = acquireZoomedChart('scatter', {showLine: false});
      const meta = chart.getDatasetMeta(0);

      for (let i = 0; i < 10; ++i) {
        expect(meta.data[i].skip).toBe(false);
      }

      const replaced = makeLinearData(10, i => 40 + i * 3);
      chart.data.datasets[0].data = replaced;
      chart.update('none');

      expect(meta.controller._drawStart).toBe(3);
      expect(meta.controller._drawCount).toBe(4);

      for (const idx of [0, 1, 2, 7, 8, 9]) {
        expect(meta.data[idx].skip).toBe(false);
      }
      for (const idx of [3, 4, 5, 6]) {
        expect(meta.data[idx].skip).toBe(false);
        expect(meta.data[idx].y).toBeCloseTo(chart.scales.y.getPixelForValue(replaced[idx].y), 6);
      }

      // In-place update (both mode='none' and default animation:false) preserves skip=false outside the zoomed window.
      replaced[5].y = 85;
      chart.update('none');
      for (const idx of [0, 1, 2, 7, 8, 9]) {
        expect(meta.data[idx].skip).toBe(false);
      }
      expect(meta.data[5].y).toBeCloseTo(chart.scales.y.getPixelForValue(85), 6);

      replaced[5].y = 90;
      chart.update();
      for (const idx of [0, 1, 2, 7, 8, 9]) {
        expect(meta.data[idx].skip).toBe(false);
      }
      expect(meta.data[5].y).toBeCloseTo(chart.scales.y.getPixelForValue(90), 6);
    });

    it('should mark out-of-window ScatterController points skip=true when showLine is true', function() {
      const chart = acquireZoomedChart('scatter', {showLine: true});
      const meta = chart.getDatasetMeta(0);

      for (let i = 0; i < 10; ++i) {
        expect(meta.data[i].skip).toBe(false);
      }

      const replaced = makeLinearData(10, i => 40 + i * 3);
      chart.data.datasets[0].data = replaced;
      chart.update('none');

      expect(meta.controller._drawStart).toBe(3);
      expect(meta.controller._drawCount).toBe(4);

      for (const idx of [0, 1, 2, 7, 8, 9]) {
        expect(meta.data[idx].skip).toBe(true);
      }
      for (const idx of [3, 4, 5, 6]) {
        expect(meta.data[idx].skip).toBe(false);
        expect(meta.data[idx].y).toBeCloseTo(chart.scales.y.getPixelForValue(replaced[idx].y), 6);
      }

      // In-place update keeps out-of-window points skipped and updates visible window.
      replaced[5].y = 85;
      chart.update('none');
      for (const idx of [0, 1, 2, 7, 8, 9]) {
        expect(meta.data[idx].skip).toBe(true);
      }
      expect(meta.data[5].y).toBeCloseTo(chart.scales.y.getPixelForValue(85), 6);

      // Zooming out changes scale ranges and clears skip on previously clipped points.
      chart.options.scales.x.min = 0;
      chart.options.scales.x.max = 9;
      chart.update('none');
      for (let i = 0; i < 10; ++i) {
        expect(meta.data[i].skip).toBe(false);
      }

      // Zooming back in resets skip=false (_scaleRangesChanged === true); a subsequent default update()
      // with animation: false (directUpdate === true) must re-mark out-of-window points skip=true.
      chart.options.scales.x.min = 4;
      chart.options.scales.x.max = 6;
      chart.update('none');
      for (let i = 0; i < 10; ++i) {
        expect(meta.data[i].skip).toBe(false);
      }
      replaced[5].y = 90;
      chart.update();
      for (const idx of [0, 1, 2, 7, 8, 9]) {
        expect(meta.data[idx].skip).toBe(true);
      }
      expect(meta.data[5].y).toBeCloseTo(chart.scales.y.getPixelForValue(90), 6);
    });
  });

  describe('2. ScatterController showLine runtime toggle (false -> true -> false -> true)', function() {
    it('should create and delete meta.dataset, update datasetElementType, and toggle line drawing cleanly', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'ToggleLine',
            data: [{x: 10, y: 50}, {x: 90, y: 50}],
            showLine: false,
            borderColor: 'rgb(255, 0, 0)',
            borderWidth: 6,
            pointRadius: 4,
            pointHoverRadius: 4,
            pointBorderWidth: 1,
            backgroundColor: 'rgb(0, 0, 255)'
          }]
        },
        options: {
          animation: false,
          responsive: false,
          plugins: {
            legend: {display: false},
            title: {display: false},
            tooltip: {enabled: false}
          },
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', min: 0, max: 100, display: false}
          }
        }
      }, {canvas: {width: 300, height: 120}});

      const ds = chart.data.datasets[0];
      const meta = chart.getDatasetMeta(0);
      const hasMidpointLine = () => hasColorInRect(
        chart.ctx,
        chart.scales.x.getPixelForValue(50),
        chart.scales.y.getPixelForValue(50),
        10,
        10,
        isRedPixel
      );

      // Initial: showLine: false
      expect(meta.dataset).toBeNull();
      expect(meta.controller.datasetElementType).toBe(false);
      expect(meta.controller.getMaxOverflow()).toBe(5);
      expect(hasMidpointLine()).toBe(false);

      // Toggle 1: false -> true
      ds.showLine = true;
      ds.borderWidth = 16;
      chart.update('none');
      expect(meta.dataset instanceof Chart.elements.LineElement).toBe(true);
      expect(meta.controller.datasetElementType).toBe(Chart.elements.LineElement);
      expect(meta.controller.getMaxOverflow()).toBe(8);
      expect(hasMidpointLine()).toBe(true);

      // Toggle 2: true -> false (issue #11333 & if/else if nesting)
      ds.showLine = false;
      chart.update('none');
      expect(meta.dataset).toBeUndefined();
      expect('dataset' in meta).toBe(false);
      expect(meta.controller.datasetElementType).toBe(false);
      expect(meta.controller.getMaxOverflow()).toBe(5);
      expect(hasMidpointLine()).toBe(false);

      // Repeated update while still showLine: false stays clean
      chart.update('none');
      expect(meta.dataset).toBeUndefined();
      expect(meta.controller.datasetElementType).toBe(false);

      // Toggle 3: false -> true again
      ds.showLine = true;
      chart.update('none');
      expect(meta.dataset instanceof Chart.elements.LineElement).toBe(true);
      expect(meta.controller.datasetElementType).toBe(Chart.elements.LineElement);
      expect(meta.controller.getMaxOverflow()).toBe(8);
      expect(hasMidpointLine()).toBe(true);
    });

    it('should compute exact ScatterController.getMaxOverflow() across empty data, radius: 0, normal/indexable points, and showLine: true', function() {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Overflow',
            data: [],
            showLine: false,
            borderWidth: 14,
            pointRadius: 6,
            pointHoverRadius: 6,
            pointBorderWidth: 2
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 10},
            y: {type: 'linear', min: 0, max: 10}
          }
        }
      }, {canvas: {width: 240, height: 160}});

      const ds = chart.data.datasets[0];
      const ctrl = chart.getDatasetMeta(0).controller;

      // Empty data + showLine: false => false
      expect(ctrl.getMaxOverflow()).toBe(false);

      // Empty data + showLine: true => border (NOT border / 2)
      ds.showLine = true;
      chart.update('none');
      expect(ctrl.getMaxOverflow()).toBe(14);

      // Back to showLine: false with empty data => false
      ds.showLine = false;
      chart.update('none');
      expect(ctrl.getMaxOverflow()).toBe(false);

      // Non-empty data + showLine: false + radius: 0 => false
      ds.data = [{x: 2, y: 3}, {x: 5, y: 7}, {x: 8, y: 4}];
      ds.pointRadius = 0;
      chart.update('none');
      expect(ctrl.getMaxOverflow()).toBe(false);

      // Normal shared points + showLine: false => (radius + borderWidth)
      ds.pointRadius = 6;
      ds.pointHoverRadius = 6;
      ds.pointBorderWidth = 2;
      chart.update('none');
      expect(ctrl.getMaxOverflow()).toBe(8);

      // Indexable non-shared points + showLine: false => scans interior max point
      ds.pointRadius = [2, 9, 3];
      ds.pointHoverRadius = 2;
      ds.pointBorderWidth = 1;
      chart.update('none');
      expect(ctrl.getMaxOverflow()).toBe(10);

      // Non-empty data + showLine: true => Math.max(border, firstPoint, lastPoint) / 2
      ds.showLine = true;
      ds.borderWidth = 24;
      ds.pointRadius = 3;
      ds.pointHoverRadius = 3;
      ds.pointBorderWidth = 1;
      chart.update('none');
      expect(ctrl.getMaxOverflow()).toBe(12);
    });
  });

  describe('3. LineController showLine: false + Filler', function() {
    it('should keep meta.dataset with borderWidth 0 and preserve Filler fill when LineController showLine is false', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'LineFiller',
            data: [{x: 0, y: 80}, {x: 100, y: 80}],
            showLine: false,
            fill: 'origin',
            borderWidth: 8,
            borderColor: 'rgb(255, 0, 0)',
            backgroundColor: 'rgb(0, 128, 255)',
            pointRadius: 0
          }]
        },
        options: {
          animation: false,
          responsive: false,
          plugins: {
            legend: {display: false},
            title: {display: false},
            tooltip: {enabled: false}
          },
          scales: {
            x: {type: 'linear', min: 0, max: 100, display: false},
            y: {type: 'linear', min: 0, max: 100, display: false}
          }
        }
      }, {canvas: {width: 240, height: 160}});

      const ds = chart.data.datasets[0];
      const meta = chart.getDatasetMeta(0);
      const midX = chart.scales.x.getPixelForValue(50);
      const lineY = chart.scales.y.getPixelForValue(80);
      const fillY = chart.scales.y.getPixelForValue(40);

      // Unlike ScatterController, LineController retains meta.dataset with borderWidth === 0
      expect(meta.dataset instanceof Chart.elements.LineElement).toBe(true);
      expect(meta.dataset.options.borderWidth).toBe(0);
      expect(meta.$filler).toBeTruthy();
      expect(meta.$filler.line).toBe(meta.dataset);
      expect(meta.$filler.fill).not.toBe(false);
      expect(hasColorInRect(chart.ctx, midX, fillY, 8, 8, isBluePixel)).toBe(true);
      expect(hasColorInRect(chart.ctx, midX, lineY, 8, 8, isRedPixel)).toBe(false);

      // Runtime toggle to showLine: true restores configured borderWidth and draws border
      ds.showLine = true;
      chart.update('none');
      expect(meta.dataset instanceof Chart.elements.LineElement).toBe(true);
      expect(meta.dataset.options.borderWidth).toBe(8);
      expect(hasColorInRect(chart.ctx, midX, lineY, 8, 8, isRedPixel)).toBe(true);

      // Runtime toggle back to showLine: false retains dataset with borderWidth 0
      ds.showLine = false;
      chart.update('none');
      expect(meta.dataset instanceof Chart.elements.LineElement).toBe(true);
      expect(meta.dataset.options.borderWidth).toBe(0);
      expect(hasColorInRect(chart.ctx, midX, fillY, 8, 8, isBluePixel)).toBe(true);
      expect(hasColorInRect(chart.ctx, midX, lineY, 8, 8, isRedPixel)).toBe(false);

      // Empty data with showLine: false => borderWidth is 0 so getMaxOverflow returns 0
      ds.data = [];
      chart.update('none');
      expect(meta.controller.getMaxOverflow()).toBe(0);
    });
  });

  describe('4. setDirectXY, indexAxis: y, in-place mutations, null/NaN/undefined, reset, and applyStack', function() {
    for (const chartType of ['line', 'scatter']) {
      for (const indexAxis of ['x', 'y']) {
        it(`should update point.x and point.y accurately across repeated in-place mutations and update(none) (${chartType}, indexAxis: ${indexAxis})`, function() {
          const data = [
            {x: 10, y: 20},
            {x: 30, y: 40},
            {x: 50, y: 60},
            {x: 70, y: 80}
          ];
          const chart = window.acquireChart({
            type: chartType,
            data: {
              datasets: [{label: 'Mutate', data}]
            },
            options: {
              animation: false,
              responsive: false,
              indexAxis,
              scales: {
                x: {type: 'linear', min: 0, max: 100},
                y: {type: 'linear', min: 0, max: 100}
              }
            }
          }, {canvas: {width: 300, height: 220}});

          assertPointPixels(chart, data);

          // Frame 1: mutate only y in-place
          data[0].y = 15;
          data[1].y = 75;
          data[2].y = 35;
          data[3].y = 95;
          chart.update('none');
          assertPointPixels(chart, data);

          // Frame 2: mutate only x in-place
          data[0].x = 12;
          data[1].x = 34;
          data[2].x = 56;
          data[3].x = 78;
          chart.update('none');
          assertPointPixels(chart, data);

          // Frame 3: mutate both x and y in-place
          data[0].x = 18;
          data[0].y = 82;
          data[2].x = 64;
          data[2].y = 22;
          chart.update('none');
          assertPointPixels(chart, data);

          // Frame 4: revert some coordinates back while moving others
          data[0].x = 10;
          data[0].y = 20;
          data[1].x = 40;
          data[1].y = 50;
          chart.update('none');
          assertPointPixels(chart, data);
        });

        it(`should preserve in-place mutation parity with parsing: false (${chartType}, indexAxis: ${indexAxis})`, function() {
          const data = [
            {x: 10, y: 15},
            {x: 30, y: 35},
            {x: 50, y: 55},
            {x: 70, y: 75}
          ];
          const chart = window.acquireChart({
            type: chartType,
            data: {
              datasets: [{label: 'MutateUnparsed', data}]
            },
            options: {
              animation: false,
              responsive: false,
              parsing: false,
              normalized: true,
              indexAxis,
              scales: {
                x: {type: 'linear', min: 0, max: 100},
                y: {type: 'linear', min: 0, max: 100}
              }
            }
          }, {canvas: {width: 300, height: 220}});

          assertPointPixels(chart, data);

          // Keep both x and y monotonically sorted to satisfy normalized: true for both indexAxis values
          data[1].y = 42;
          data[2].x = 58;
          chart.update('none');
          assertPointPixels(chart, data);

          data[1].x = 26;
          data[2].y = 62;
          chart.update('none');
          assertPointPixels(chart, data);
        });

        it(`should set skip=true and vPixel=vScale.getBasePixel() for null/NaN/undefined and recover cleanly (${chartType}, indexAxis: ${indexAxis})`, function() {
          const vAxis = indexAxis === 'x' ? 'y' : 'x';
          const iAxis = indexAxis;
          const data = [
            {x: 10, y: 20},
            {x: 30, y: 35},
            {x: 50, y: 50},
            {x: 70, y: 65},
            {x: 90, y: 80}
          ];
          const chart = window.acquireChart({
            type: chartType,
            data: {
              datasets: [{label: 'NullRecover', data}]
            },
            options: {
              animation: false,
              responsive: false,
              indexAxis,
              scales: {
                x: {type: 'linear', min: 0, max: 100},
                y: {type: 'linear', min: 0, max: 100}
              }
            }
          }, {canvas: {width: 300, height: 220}});

          const meta = chart.getDatasetMeta(0);
          const vScale = chart.scales[vAxis];
          const iScale = chart.scales[iAxis];
          const basePixel = vScale.getBasePixel();

          data[1][vAxis] = null;
          data[2][vAxis] = NaN;
          data[3][vAxis] = undefined;
          chart.update('none');

          expect(meta.data[0].skip).toBe(false);
          expect(meta.data[4].skip).toBe(false);
          for (const idx of [1, 2, 3]) {
            expect(meta.data[idx].skip).toBe(true);
            expect(meta.data[idx][vAxis]).toBeCloseTo(basePixel, 6);
            expect(meta.data[idx][iAxis]).toBeCloseTo(iScale.getPixelForValue(data[idx][iAxis]), 6);
          }

          data[1][vAxis] = 42;
          data[2][vAxis] = 58;
          data[3][vAxis] = 74;
          chart.update('none');
          assertPointPixels(chart, data);
        });

        it(`should snap vPixel to vScale.getBasePixel() on update(reset) and call getBasePixel() at most once (${chartType}, indexAxis: ${indexAxis})`, function() {
          const vAxis = indexAxis === 'x' ? 'y' : 'x';
          const iAxis = indexAxis;
          const data = [
            {x: -40, y: -30},
            {x: -20, y: 15},
            {x: 0, y: 35},
            {x: 20, y: -10},
            {x: 40, y: 45}
          ];
          const chart = window.acquireChart({
            type: chartType,
            data: {
              datasets: [{label: 'ResetBase', data}]
            },
            options: {
              animation: false,
              responsive: false,
              indexAxis,
              scales: {
                x: {type: 'linear', min: -50, max: 50},
                y: {type: 'linear', min: -50, max: 50}
              }
            }
          }, {canvas: {width: 300, height: 220}});

          const meta = chart.getDatasetMeta(0);
          const vScale = chart.scales[vAxis];
          const iScale = chart.scales[iAxis];
          const expectedBase = vScale.getBasePixel();
          const baseSpy = vi.spyOn(vScale, 'getBasePixel');

          try {
            chart.update('reset');
            expect(baseSpy.mock.calls.length).toBeLessThanOrEqual(1);
            expect(baseSpy).toHaveBeenCalledTimes(1);

            for (let i = 0; i < data.length; ++i) {
              expect(meta.data[i][vAxis]).toBeCloseTo(expectedBase, 6);
              expect(meta.data[i][iAxis]).toBeCloseTo(iScale.getPixelForValue(data[i][iAxis]), 6);
              expect(meta.data[i].skip).toBe(false);
            }

            // Empty dataset on reset must not call getBasePixel()
            baseSpy.mockClear();
            chart.data.datasets[0].data = [];
            chart.update('reset');
            expect(baseSpy).not.toHaveBeenCalled();
          } finally {
            baseSpy.mockRestore();
          }
        });
      }
    }

    for (const chartType of ['line', 'scatter']) {
      it(`should NOT call applyStack on reset or nullData points on stacked ${chartType} chart`, function() {
        const chart = window.acquireChart({
          type: chartType,
          data: {
            datasets: [
              {
                label: 'Base',
                data: [
                  {x: 0, y: 5},
                  {x: 1, y: 15},
                  {x: 2, y: 25},
                  {x: 3, y: 10},
                  {x: 4, y: 5}
                ]
              },
              {
                label: 'StackedTop',
                data: [
                  {x: 0, y: 10},
                  {x: 1, y: null},
                  {x: 2, y: 20},
                  {x: 3, y: undefined},
                  {x: 4, y: NaN}
                ]
              }
            ]
          },
          options: {
            animation: false,
            responsive: false,
            scales: {
              x: {type: 'linear', min: 0, max: 4},
              y: {type: 'linear', stacked: true, min: 0, max: 100}
            }
          }
        }, {canvas: {width: 300, height: 220}});

        const meta1 = chart.getDatasetMeta(1);
        const yScale = chart.scales.y;
        const basePixel = yScale.getBasePixel();
        const stackSpy = vi.spyOn(meta1.controller, 'applyStack');

        try {
          chart.update('none');
          expect(stackSpy).toHaveBeenCalledTimes(2);
          expect(stackSpy.mock.calls.map(c => c[1].y)).toEqual([10, 20]);

          expect(meta1.data[0].skip).toBe(false);
          expect(meta1.data[0].y).toBeCloseTo(yScale.getPixelForValue(15), 6);
          expect(meta1.data[2].skip).toBe(false);
          expect(meta1.data[2].y).toBeCloseTo(yScale.getPixelForValue(45), 6);
          for (const idx of [1, 3, 4]) {
            expect(meta1.data[idx].skip).toBe(true);
            expect(meta1.data[idx].y).toBeCloseTo(basePixel, 6);
          }

          stackSpy.mockClear();
          chart.update('reset');
          expect(stackSpy).not.toHaveBeenCalled();
          for (let i = 0; i < meta1.data.length; ++i) {
            expect(meta1.data[i].y).toBeCloseTo(basePixel, 6);
          }
        } finally {
          stackSpy.mockRestore();
        }
      });
    }
  });

  describe('5. spanGaps exact stop semantics (Line & Scatter)', function() {
    for (const chartType of ['line', 'scatter']) {
      it(`should compute exact boolean point.stop for spanGaps false, true, 0, 2, NaN, and "2" (${chartType})`, function() {
        // Consecutive dx: i=0 (none), i=1 (dx=0), i=2 (dx=1), i=3 (dx=2), i=4 (dx=3)
        const cases = [
          {spanGaps: false, expected: [false, false, false, false, false]},
          {spanGaps: true, expected: [false, false, false, false, false]},
          {spanGaps: 0, expected: [false, false, true, true, true]},
          {spanGaps: 2, expected: [false, false, false, false, true]},
          {spanGaps: NaN, expected: [false, false, false, false, false]},
          {spanGaps: '2', expected: [false, false, false, false, true]}
        ];

        for (const testCase of cases) {
          const chart = window.acquireChart({
            type: chartType,
            data: {
              datasets: [{
                label: 'SpanGaps',
                data: [
                  {x: 0, y: 10},
                  {x: 0, y: 20},
                  {x: 1, y: 30},
                  {x: 3, y: 40},
                  {x: 6, y: 50}
                ],
                spanGaps: testCase.spanGaps
              }]
            },
            options: {
              animation: false,
              responsive: false,
              scales: {
                x: {type: 'linear'},
                y: {type: 'linear'}
              }
            }
          }, {canvas: {width: 260, height: 160}});

          const pts = chart.getDatasetMeta(0).data;
          const stops = pts.map(pt => pt.stop);
          expect(stops).toEqual(testCase.expected);
          for (let i = 0; i < pts.length; ++i) {
            expect(typeof pts[i].stop).toBe('boolean');
          }
        }
      });

      it(`should seed prevParsed from start - 1 when zoomed with numeric/string spanGaps (${chartType})`, function() {
        for (const spanGaps of [2, '2']) {
          const chart = window.acquireChart({
            type: chartType,
            data: {
              datasets: [{
                label: 'ZoomedSpanGaps',
                data: [
                  {x: 0, y: 10},
                  {x: 4, y: 20},
                  {x: 5, y: 30},
                  {x: 6, y: 40}
                ],
                spanGaps
              }]
            },
            options: {
              animation: false,
              responsive: false,
              scales: {
                x: {type: 'linear', min: 4.5, max: 6},
                y: {type: 'linear', min: 0, max: 50}
              }
            }
          }, {canvas: {width: 260, height: 160}});

          // Second update triggers start > 0 with _scaleRangesChanged === false.
          chart.update('none');
          const meta = chart.getDatasetMeta(0);
          expect(meta.controller._drawStart).toBe(1);
          expect(meta.data[1].stop).toBe(true);
          expect(meta.data[2].stop).toBe(false);
          expect(meta.data[3].stop).toBe(false);
        }
      });
    }
  });

  describe('6. Subclass overrides and virtual dispatch', function() {
    it('should invoke overridden getParsed(i) on custom LineController and ScatterController subclasses instead of bypassing via _parsed[i]', function() {
      const lineCalls = [];
      const scatterCalls = [];

      class CustomLineParsedController extends Chart.LineController {
        getParsed(index) {
          lineCalls.push(index);
          const orig = super.getParsed(index);
          return {x: orig.x, y: orig.y + 15};
        }
      }
      CustomLineParsedController.id = 'customLineParsedSharedGuard';

      class CustomScatterParsedController extends Chart.ScatterController {
        getParsed(index) {
          scatterCalls.push(index);
          const orig = super.getParsed(index);
          return {x: orig.x, y: orig.y + 15};
        }
      }
      CustomScatterParsedController.id = 'customScatterParsedSharedGuard';

      Chart.register(CustomLineParsedController, CustomScatterParsedController);
      try {
        const specs = [
          {type: 'customLineParsedSharedGuard', log: lineCalls},
          {type: 'customScatterParsedSharedGuard', log: scatterCalls}
        ];

        for (const spec of specs) {
          for (const parsing of [true, false]) {
            const rawData = [
              {x: 1, y: 10},
              {x: 3, y: 25},
              {x: 5, y: 40},
              {x: 7, y: 55}
            ];
            const chart = window.acquireChart({
              type: spec.type,
              data: {
                datasets: [{
                  label: spec.type,
                  data: rawData.map(pt => ({x: pt.x, y: pt.y}))
                }]
              },
              options: {
                animation: false,
                responsive: false,
                parsing,
                normalized: !parsing,
                scales: {
                  x: {type: 'linear', min: 0, max: 10},
                  y: {type: 'linear', min: 0, max: 100}
                }
              }
            }, {canvas: {width: 280, height: 180}});

            spec.log.length = 0;
            chart.update('none');

            expect(spec.log).toEqual([0, 1, 2, 3]);
            const pts = chart.getDatasetMeta(0).data;
            for (let i = 0; i < rawData.length; ++i) {
              expect(pts[i].x).toBeCloseTo(chart.scales.x.getPixelForValue(rawData[i].x), 6);
              expect(pts[i].y).toBeCloseTo(chart.scales.y.getPixelForValue(rawData[i].y + 15), 6);
            }
          }
        }
      } finally {
        Chart.unregister(CustomLineParsedController, CustomScatterParsedController);
      }
    });

    it('should dispatch update() through virtual this.updateElements on custom LineController and ScatterController subclasses', function() {
      const lineDispatch = [];
      const scatterDispatch = [];

      class CustomLineDispatchController extends Chart.LineController {
        updateElements(points, start, count, mode) {
          lineDispatch.push({start, count, mode, len: points.length});
          super.updateElements(points, start, count, mode);
          for (let i = start; i < start + count; ++i) {
            points[i].customDispatched = mode;
          }
        }
      }
      CustomLineDispatchController.id = 'customLineDispatchSharedGuard';

      class CustomScatterDispatchController extends Chart.ScatterController {
        updateElements(points, start, count, mode) {
          scatterDispatch.push({start, count, mode, len: points.length});
          super.updateElements(points, start, count, mode);
          for (let i = start; i < start + count; ++i) {
            points[i].customDispatched = mode;
          }
        }
      }
      CustomScatterDispatchController.id = 'customScatterDispatchSharedGuard';

      Chart.register(CustomLineDispatchController, CustomScatterDispatchController);
      try {
        const cases = [
          {type: 'customLineDispatchSharedGuard', log: lineDispatch, extra: {}},
          {type: 'customScatterDispatchSharedGuard', log: scatterDispatch, extra: {showLine: false}},
          {type: 'customScatterDispatchSharedGuard', log: scatterDispatch, extra: {showLine: true}}
        ];

        for (const testCase of cases) {
          const data = [
            {x: 1, y: 10},
            {x: 2, y: 30},
            {x: 3, y: 20},
            {x: 4, y: 40}
          ];
          const chart = window.acquireChart({
            type: testCase.type,
            data: {
              datasets: [Object.assign({label: testCase.type, data}, testCase.extra)]
            },
            options: {
              animation: false,
              responsive: false,
              scales: {
                x: {type: 'linear', min: 0, max: 5},
                y: {type: 'linear', min: 0, max: 50}
              }
            }
          }, {canvas: {width: 280, height: 180}});

          const pts = chart.getDatasetMeta(0).data;
          for (let i = 0; i < pts.length; ++i) {
            pts[i].customDispatched = null;
          }
          testCase.log.length = 0;

          chart.update('none');

          expect(testCase.log).toEqual([{start: 0, count: 4, mode: 'none', len: 4}]);
          for (let i = 0; i < pts.length; ++i) {
            expect(pts[i].customDispatched).toBe('none');
            expect(pts[i].x).toBeCloseTo(chart.scales.x.getPixelForValue(data[i].x), 6);
            expect(pts[i].y).toBeCloseTo(chart.scales.y.getPixelForValue(data[i].y), 6);
          }
        }
      } finally {
        Chart.unregister(CustomLineDispatchController, CustomScatterDispatchController);
      }
    });
  });

  describe('7. Conditional options write and ScatterController isFastLinear parity', function() {
    for (const chartType of ['scatter', 'line']) {
      it(`should reset hovered element options on unhover and apply static option updates immediately on update(none) (${chartType})`, function() {
        const chart = window.acquireChart({
          type: chartType,
          data: {
            datasets: [{
              label: 'HoverShared',
              data: [
                {x: 10, y: 20},
                {x: 50, y: 60},
                {x: 90, y: 30}
              ],
              pointRadius: 3,
              pointHoverRadius: 11,
              pointBackgroundColor: '#112233',
              pointHoverBackgroundColor: '#ff0000'
            }]
          },
          options: {
            animation: {duration: 200},
            transitions: {
              active: {
                animation: {duration: 200}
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

          const ds = chart.data.datasets[0];
          const meta = chart.getDatasetMeta(0);
          const shared = meta.controller._sharedOptions;
          const pts = meta.data;

          expect(shared).toBeDefined();
          for (let i = 0; i < pts.length; ++i) {
            expect(pts[i].options).toBe(shared);
            expect(pts[i].options.radius).toBe(3);
            expect(pts[i].options.backgroundColor).toBe('#112233');
          }

          // Hover point 1 -> detaches point 1 from shared options
          chart.setActiveElements([{datasetIndex: 0, index: 1}]);
          expect(pts[1].active).toBe(true);
          expect(pts[1].options).not.toBe(shared);

          // Unhover point 1 while fade animation is still active, then flush with update('none')
          chart.setActiveElements([]);
          expect(pts[1].active).toBe(false);
          expect(pts[1].options).not.toBe(shared);

          chart.update('none');
          expect(pts[1].options).toBe(shared);
          expect(pts[1].options.radius).toBe(3);
          expect(pts[1].options.backgroundColor).toBe('#112233');

          // Static option change reflects immediately across all points on update('none')
          ds.pointRadius = 9;
          ds.pointBackgroundColor = '#00aa55';
          chart.update('none');
          for (let i = 0; i < pts.length; ++i) {
            expect(pts[i].options).toBe(meta.controller._sharedOptions);
            expect(pts[i].options.radius).toBe(9);
            expect(pts[i].options.backgroundColor).toBe('#00aa55');
          }

          // Hover point 1, update static options while hovered, then unhover + update('none')
          chart.setActiveElements([{datasetIndex: 0, index: 1}]);
          ds.pointRadius = 12;
          chart.update('none');
          expect(pts[0].options.radius).toBe(12);
          expect(pts[2].options.radius).toBe(12);
          expect(pts[1].active).toBe(true);

          chart.setActiveElements([]);
          chart.update('none');
          expect(pts[1].active).toBe(false);
          expect(pts[1].options).toBe(meta.controller._sharedOptions);
          expect(pts[1].options.radius).toBe(12);
        } finally {
          chart.stop();
        }
      });
    }

    it('should maintain isFastLinear parity on ScatterController when scales.x.reverse and scales.y.reverse are true', function() {
      const data = [
        {x: 0, y: 10},
        {x: 2.5, y: 35},
        {x: 5, y: 60},
        {x: 10, y: 90}
      ];
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{label: 'ReverseScatter', data}]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 10, reverse: true},
            y: {type: 'linear', min: 0, max: 100, reverse: true}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const pts = chart.getDatasetMeta(0).data;
      assertPointPixels(chart, data);
      expect(pts[0].x).toBeGreaterThan(pts[1].x);
      expect(pts[1].x).toBeGreaterThan(pts[2].x);
      expect(pts[2].x).toBeGreaterThan(pts[3].x);
      expect(pts[0].y).toBeLessThan(pts[1].y);
      expect(pts[1].y).toBeLessThan(pts[2].y);
      expect(pts[2].y).toBeLessThan(pts[3].y);

      chart.options.scales.x.reverse = false;
      chart.update('none');
      assertPointPixels(chart, data);
      expect(pts[0].x).toBeLessThan(pts[3].x);
    });

    it('should bypass fast linear path and align pixels on ScatterController when alignToPixels is true', function() {
      const data = [
        {x: 1 / 3, y: 1 / 7},
        {x: 1.37, y: 2.41},
        {x: 3.19, y: 4.83},
        {x: 5.73, y: 6.11}
      ];
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{label: 'AlignedScatter', data}]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 7, alignToPixels: true},
            y: {type: 'linear', min: 0, max: 7, alignToPixels: true}
          }
        }
      }, {canvas: {width: 317, height: 213}});

      const xScale = chart.scales.x;
      const yScale = chart.scales.y;
      const pts = chart.getDatasetMeta(0).data;

      // Ensure at least one raw unaligned coordinate is fractional so this test cannot pass vacuously.
      const hasFractionalRaw = data.some((pt) => {
        const rawX = xScale._startPixel + ((pt.x - xScale._startValue) / xScale._valueRange) * xScale._length;
        return !Number.isInteger(rawX);
      });
      expect(hasFractionalRaw).toBe(true);

      for (let i = 0; i < data.length; ++i) {
        expect(pts[i].x).toBe(xScale.getPixelForValue(data[i].x));
        expect(pts[i].y).toBe(yScale.getPixelForValue(data[i].y));
        expect(Number.isInteger(pts[i].x)).toBe(true);
        expect(Number.isInteger(pts[i].y)).toBe(true);
      }
    });

    it('should invoke spied chart.scales.x.getPixelForValue and use its return value on ScatterController', function() {
      const data = [
        {x: 1, y: 10},
        {x: 3, y: 30},
        {x: 6, y: 60},
        {x: 9, y: 90}
      ];
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{label: 'SpiedScatter', data}]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 10},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const xScale = chart.scales.x;
      const yScale = chart.scales.y;
      const xSpy = vi.spyOn(xScale, 'getPixelForValue');
      const ySpy = vi.spyOn(yScale, 'getPixelForValue');

      try {
        chart.update('none');
        expect(xSpy).toHaveBeenCalled();
        expect(ySpy).toHaveBeenCalled();
        expect(xSpy.mock.calls.length).toBeGreaterThanOrEqual(4);
        expect(ySpy.mock.calls.length).toBeGreaterThanOrEqual(4);

        const xValuesCalled = xSpy.mock.calls.map(c => c[0]);
        const yValuesCalled = ySpy.mock.calls.map(c => c[0]);
        for (let i = 0; i < data.length; ++i) {
          expect(xValuesCalled).toContain(data[i].x);
          expect(yValuesCalled).toContain(data[i].y);
        }

        // Verify custom spy implementation return value is actually consumed
        xSpy.mockImplementation((val) => Chart.LinearScale.prototype.getPixelForValue.call(xScale, val) + 11);
        chart.update('none');
        const pts = chart.getDatasetMeta(0).data;
        for (let i = 0; i < data.length; ++i) {
          const base = Chart.LinearScale.prototype.getPixelForValue.call(xScale, data[i].x);
          expect(pts[i].x).toBeCloseTo(base + 11, 6);
        }
      } finally {
        xSpy.mockRestore();
        ySpy.mockRestore();
      }
    });
  });
});
