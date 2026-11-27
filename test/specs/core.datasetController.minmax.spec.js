describe('DatasetController.getMinMax viewport slicing and scalar fast-path contracts', function() {
  describe('ordered X-axis viewport binary-search boundaries', function() {
    for (const normalized of [true, false]) {
      it(`should slice exact y min/max for min-only, max-only, and min+max bounds with duplicate boundary x and adjacent spikes (normalized=${normalized})`, function() {
        const data = [
          {x: 0, y: 9999},
          {x: 9.99, y: -9999},
          {x: 10, y: 50},
          {x: 10, y: -5},
          {x: 10, y: 20},
          {x: 20, y: 30},
          {x: 30, y: 15},
          {x: 30, y: 80},
          {x: 30, y: 25},
          {x: 30.01, y: 8888},
          {x: 40, y: -8888},
        ];

        const chart = window.acquireChart({
          type: 'line',
          data: {
            datasets: [{
              label: 'Viewport Slice',
              data,
            }],
          },
          options: {
            parsing: !normalized,
            normalized,
            scales: {
              x: {type: 'linear', min: 10, max: 30},
              y: {type: 'linear', bounds: 'data'},
            },
          },
        });

        const controller = chart.getDatasetMeta(0).controller;
        expect(controller.getMinMax(chart.scales.y, false)).toEqual({min: -5, max: 80});
        expect(chart.scales.y.min).toBe(-5);
        expect(chart.scales.y.max).toBe(80);

        // Lower bound only (x >= 10): excludes 0 and 9.99, includes 30.01 and 40.
        chart.options.scales.x.min = 10;
        chart.options.scales.x.max = undefined;
        chart.update('none');
        expect(controller.getMinMax(chart.scales.y, false)).toEqual({min: -8888, max: 8888});
        expect(chart.scales.y.min).toBe(-8888);
        expect(chart.scales.y.max).toBe(8888);

        // Upper bound only (x <= 30): includes 0 and 9.99, excludes 30.01 and 40.
        chart.options.scales.x.min = undefined;
        chart.options.scales.x.max = 30;
        chart.update('none');
        expect(controller.getMinMax(chart.scales.y, false)).toEqual({min: -9999, max: 9999});
        expect(chart.scales.y.min).toBe(-9999);
        expect(chart.scales.y.max).toBe(9999);
      });
    }

    it('should slice exact stacked y bounds inside viewport without leaking adjacent spikes', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [
            {
              label: 'Stack 0',
              data: [
                {x: 9, y: 5000},
                {x: 10, y: 10},
                {x: 20, y: -10},
                {x: 30, y: 20},
                {x: 31, y: -5000},
              ],
            },
            {
              label: 'Stack 1',
              data: [
                {x: 9, y: 5000},
                {x: 10, y: 25},
                {x: 20, y: -15},
                {x: 30, y: 30},
                {x: 31, y: -5000},
              ],
            },
          ],
        },
        options: {
          scales: {
            x: {type: 'linear', min: 10, max: 30},
            y: {type: 'linear', stacked: true, bounds: 'data'},
          },
        },
      });

      expect(chart.scales.y.min).toBe(-25);
      expect(chart.scales.y.max).toBe(50);

      chart.options.scales.x.min = 10;
      chart.options.scales.x.max = undefined;
      chart.update('none');
      expect(chart.scales.y.min).toBe(-10000);
      expect(chart.scales.y.max).toBe(50);

      chart.options.scales.x.min = undefined;
      chart.options.scales.x.max = 30;
      chart.update('none');
      expect(chart.scales.y.min).toBe(-25);
      expect(chart.scales.y.max).toBe(10000);
    });

    it('should fall back gracefully without throwing when x viewport is left of, right of, or in a gap between data', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Gapped',
            data: [
              {x: 10, y: 100},
              {x: 20, y: 200},
              {x: 50, y: 300},
              {x: 60, y: 400},
            ],
          }],
        },
        options: {
          parsing: false,
          normalized: true,
          scales: {
            x: {type: 'linear', min: 0, max: 5},
            y: {type: 'linear'},
          },
        },
      });

      const controller = chart.getDatasetMeta(0).controller;
      const emptyRange = {min: Number.POSITIVE_INFINITY, max: Number.NEGATIVE_INFINITY};

      for (const [minX, maxX] of [[0, 5], [70, 90], [25, 45]]) {
        chart.options.scales.x.min = minX;
        chart.options.scales.x.max = maxX;
        expect(() => chart.update('none')).not.toThrow();
        expect(controller.getMinMax(chart.scales.y, false)).toEqual(emptyRange);
        expect(Number.isFinite(chart.scales.y.min)).toBe(true);
        expect(Number.isFinite(chart.scales.y.max)).toBe(true);
      }
    });

    it('should compute accurate viewport y bounds when first or last sorted point has non-finite x', function() {
      const leadingLogChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Log Leading Zero X',
            data: [
              {x: 0, y: 25},
              {x: 1, y: 10},
              {x: 10, y: 40},
              {x: 100, y: 20},
              {x: 1000, y: 8888},
            ],
          }],
        },
        options: {
          scales: {
            x: {type: 'logarithmic', min: 1, max: 100},
            y: {type: 'linear', bounds: 'data'},
          },
        },
      });

      expect(leadingLogChart.scales.y.min).toBe(10);
      expect(leadingLogChart.scales.y.max).toBe(40);

      const trailingLogChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Log Trailing Zero X',
            data: [
              {x: 1, y: 8888},
              {x: 10, y: 15},
              {x: 100, y: 45},
              {x: 0, y: 25},
            ],
          }],
        },
        options: {
          scales: {
            x: {type: 'logarithmic', min: 10, max: 100},
            y: {type: 'linear', bounds: 'data'},
          },
        },
      });

      expect(trailingLogChart.scales.y.min).toBe(15);
      expect(trailingLogChart.scales.y.max).toBe(45);

      const nanEndpointChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Normalized NaN Endpoints',
            data: [
              {x: NaN, y: 25},
              {x: 10, y: 12},
              {x: 20, y: 48},
              {x: 30, y: 18},
              {x: 50, y: 9999},
              {x: NaN, y: 30},
            ],
          }],
        },
        options: {
          parsing: false,
          normalized: true,
          scales: {
            x: {type: 'linear', min: 10, max: 30},
            y: {type: 'linear', bounds: 'data'},
          },
        },
      });

      expect(nanEndpointChart.scales.y.min).toBe(12);
      expect(nanEndpointChart.scales.y.max).toBe(48);
    });
  });

  describe('scalar fast-path numeric type equivalence', function() {
    it('should return primitive numbers for boxed Number, zeros, mixed signs, non-finite values, and empty arrays', function() {
      const boxedSingleChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Boxed Single',
            data: [{x: 0, y: Object(5)}],
          }],
        },
        options: {
          parsing: false,
          normalized: true,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', bounds: 'data'},
          },
        },
      });

      const singleRange = boxedSingleChart.getDatasetMeta(0).controller.getMinMax(boxedSingleChart.scales.y, false);
      expect(singleRange.min).toBe(5);
      expect(singleRange.max).toBe(5);
      expect(typeof singleRange.min).toBe('number');
      expect(typeof singleRange.max).toBe('number');

      const mixedChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Mixed Scalar Values',
            data: [
              {x: 0, y: Object(-12)},
              {x: 1, y: 0},
              {x: 2, y: -0},
              {x: 3, y: NaN},
              {x: 4, y: Infinity},
              {x: 5, y: -Infinity},
              {x: 6, y: null},
              {x: 7, y: undefined},
              {x: 8, y: Object(27)},
            ],
          }],
        },
        options: {
          parsing: false,
          normalized: true,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', bounds: 'data'},
          },
        },
      });

      const mixedCtrl = mixedChart.getDatasetMeta(0).controller;
      const unboundedRange = mixedCtrl.getMinMax(mixedChart.scales.y, false);
      expect(unboundedRange).toEqual({min: -12, max: 27});
      expect(typeof unboundedRange.min).toBe('number');
      expect(typeof unboundedRange.max).toBe('number');
      expect(mixedChart.scales.y.min).toBe(-12);
      expect(mixedChart.scales.y.max).toBe(27);

      // With user bounds selecting only zeros and non-finite entries:
      mixedChart.options.scales.x.min = 1;
      mixedChart.options.scales.x.max = 7;
      mixedChart.update('none');
      const zeroRange = mixedCtrl.getMinMax(mixedChart.scales.y, false);
      expect(zeroRange.min).toBe(0);
      expect(zeroRange.max).toBe(0);
      expect(typeof zeroRange.min).toBe('number');
      expect(typeof zeroRange.max).toBe('number');

      // With user bounds selecting only non-finite/nullish entries:
      mixedChart.options.scales.x.min = 3;
      mixedChart.options.scales.x.max = 7;
      mixedChart.update('none');
      expect(mixedCtrl.getMinMax(mixedChart.scales.y, false)).toEqual({
        min: Number.POSITIVE_INFINITY,
        max: Number.NEGATIVE_INFINITY,
      });

      // Empty dataset:
      const emptyChart = window.acquireChart({
        type: 'line',
        data: {datasets: [{label: 'Empty', data: []}]},
        options: {
          parsing: false,
          normalized: true,
          scales: {x: {type: 'linear'}, y: {type: 'linear'}},
        },
      });
      const emptyCtrl = emptyChart.getDatasetMeta(0).controller;
      expect(emptyCtrl.getMinMax(emptyChart.scales.y, false)).toEqual({
        min: Number.POSITIVE_INFINITY,
        max: Number.NEGATIVE_INFINITY,
      });
      expect(emptyCtrl.getMinMax(emptyChart.scales.x, false)).toEqual({
        min: Number.POSITIVE_INFINITY,
        max: Number.NEGATIVE_INFINITY,
      });
    });
  });

  describe('subclass and instance updateRangeFromParsed overrides', function() {
    it('should still invoke instance-overridden updateRangeFromParsed on unbounded and bounded queries', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'Instance Override',
            data: [{x: 0, y: 10}, {x: 10, y: 20}, {x: 20, y: 30}, {x: 30, y: 40}],
          }],
        },
        options: {
          parsing: false,
          normalized: true,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', bounds: 'data'},
          },
        },
      });

      const controller = chart.getDatasetMeta(0).controller;
      let callCount = 0;
      controller.updateRangeFromParsed = function(range, scale, parsed) {
        callCount++;
        const v = parsed[scale.axis] + 100;
        range.min = Math.min(range.min, v);
        range.max = Math.max(range.max, v);
      };

      const unbounded = controller.getMinMax(chart.scales.y, false);
      expect(callCount).toBe(4);
      expect(unbounded).toEqual({min: 110, max: 140});

      callCount = 0;
      chart.options.scales.x.min = 10;
      chart.options.scales.x.max = 20;
      chart.update('none');
      expect(callCount).toBeGreaterThanOrEqual(2);
      expect(chart.scales.y.min).toBe(120);
      expect(chart.scales.y.max).toBe(130);
    });

    it('should invoke subclass-overridden updateRangeFromParsed on a registered custom controller', function() {
      let subclassCalls = 0;
      class CustomRangeLineController extends Chart.controllers.line {
        updateRangeFromParsed(range, scale, parsed) {
          subclassCalls++;
          const value = parsed[scale.axis];
          if (scale.axis === 'y') {
            range.min = Math.min(range.min, value - 10);
            range.max = Math.max(range.max, value + 10);
          } else {
            range.min = Math.min(range.min, value);
            range.max = Math.max(range.max, value);
          }
        }
      }
      CustomRangeLineController.id = 'customRangeLineMinMaxSpec';

      Chart.register(CustomRangeLineController);
      try {
        const chart = window.acquireChart({
          type: 'customRangeLineMinMaxSpec',
          data: {
            datasets: [{
              label: 'Subclass Override',
              data: [{x: 0, y: 5}, {x: 10, y: 25}, {x: 20, y: 15}],
            }],
          },
          options: {
            parsing: false,
            normalized: true,
            scales: {
              x: {type: 'linear', min: 0, max: 20},
              y: {type: 'linear', bounds: 'data'},
            },
          },
        });

        expect(subclassCalls).toBeGreaterThanOrEqual(3);
        expect(chart.scales.y.min).toBe(-5);
        expect(chart.scales.y.max).toBe(35);
      } finally {
        Chart.unregister(CustomRangeLineController);
      }
    });
  });
});
