describe('LineController.updateElements and PointElement construction guards (Plan #10)', function() {
  function expectNumberOrNaN(actual, expected) {
    if (Number.isNaN(expected)) {
      expect(Number.isNaN(actual)).toBe(true);
    } else {
      expect(actual).toBeCloseTo(expected, 6);
    }
  }

  function assertPointParity(fastChart, refChart, datasetIndex, checkPointParsed) {
    const fastMeta = fastChart.getDatasetMeta(datasetIndex);
    const refMeta = refChart.getDatasetMeta(datasetIndex);

    expect(fastMeta.data.length).toBe(refMeta.data.length);

    for (let i = 0; i < refMeta.data.length; ++i) {
      const fastPt = fastMeta.data[i];
      const refPt = refMeta.data[i];
      const fastParsed = fastMeta.controller.getParsed(i);
      const refParsed = refMeta.controller.getParsed(i);

      expectNumberOrNaN(fastPt.x, refPt.x);
      expectNumberOrNaN(fastPt.y, refPt.y);
      expect(fastPt.skip).toBe(refPt.skip);
      expect(fastPt.stop).toBe(refPt.stop);
      expect(fastParsed.x).toBe(refParsed.x);
      expect(fastParsed.y).toBe(refParsed.y);

      if (checkPointParsed) {
        expect(fastPt.parsed).toBeDefined();
        expect(fastPt.parsed.x).toBe(refPt.parsed.x);
        expect(fastPt.parsed.y).toBe(refPt.parsed.y);
      }
    }
  }

  function acquireChartPair(makeConfig) {
    const fastChart = window.acquireChart(makeConfig(false, true), {
      canvas: {width: 400, height: 240}
    });
    const refChart = window.acquireChart(makeConfig(true, false), {
      canvas: {width: 400, height: 240}
    });
    return {fastChart, refChart};
  }

  describe('parsing: false / normalized: true vs parsing: true element equivalence', function() {
    it('should produce exact x, y, skip, stop, and parsed parity on linear scales with segment and viewport clipping', function() {
      const {fastChart, refChart} = acquireChartPair((parsing, normalized) => ({
        type: 'line',
        data: {
          datasets: [{
            label: 'Linear',
            data: [
              {x: 0, y: 5},
              {x: 5, y: 20},
              {x: 10, y: null},
              {x: 12, y: 35},
              {x: 30, y: 15},
              {x: 40, y: 25}
            ],
            spanGaps: 15,
            segment: {
              borderColor: () => '#cc0000'
            }
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing,
          normalized,
          scales: {
            x: {type: 'linear', min: 4, max: 32},
            y: {type: 'linear', min: 0, max: 50}
          }
        }
      }));

      assertPointParity(fastChart, refChart, 0, true);
      expect(fastChart.getDatasetMeta(0).data[2].skip).toBe(true);
      expect(fastChart.getDatasetMeta(0).data[4].stop).toBe(true);
    });

    it('should produce exact parity on reversed linear X and Y scales', function() {
      const {fastChart, refChart} = acquireChartPair((parsing, normalized) => ({
        type: 'line',
        data: {
          datasets: [{
            label: 'Reversed',
            data: [
              {x: 0, y: 10},
              {x: 4, y: 40},
              {x: 8, y: null},
              {x: 12, y: 20},
              {x: 16, y: 50}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing,
          normalized,
          scales: {
            x: {type: 'linear', reverse: true},
            y: {type: 'linear', reverse: true}
          }
        }
      }));

      assertPointParity(fastChart, refChart, 0, false);
      const pts = fastChart.getDatasetMeta(0).data;
      expect(pts[0].x).toBeGreaterThan(pts[4].x);
      expect(pts[0].y).toBeLessThan(pts[4].y);
    });

    it('should produce exact parity on stacked multi-dataset linear charts', function() {
      const {fastChart, refChart} = acquireChartPair((parsing, normalized) => ({
        type: 'line',
        data: {
          datasets: [
            {
              label: 'S0',
              data: [
                {x: 0, y: 10},
                {x: 5, y: 25},
                {x: 10, y: -5},
                {x: 15, y: null},
                {x: 20, y: 0}
              ]
            },
            {
              label: 'S1',
              data: [
                {x: 0, y: 15},
                {x: 5, y: 20},
                {x: 10, y: -10},
                {x: 15, y: 12},
                {x: 20, y: 8}
              ]
            }
          ]
        },
        options: {
          animation: false,
          responsive: false,
          parsing,
          normalized,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', stacked: true}
          }
        }
      }));

      assertPointParity(fastChart, refChart, 0, false);
      assertPointParity(fastChart, refChart, 1, false);
    });

    it('should produce exact parity on degenerate min === max scales', function() {
      const zeroRangePair = acquireChartPair((parsing, normalized) => ({
        type: 'line',
        data: {
          datasets: [{
            label: 'ZeroRange',
            data: [
              {x: 8, y: 2},
              {x: 10, y: 5},
              {x: 12, y: 8}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing,
          normalized,
          scales: {
            x: {type: 'linear', min: 10, max: 10},
            y: {type: 'linear', min: 5, max: 5}
          }
        }
      }));

      assertPointParity(zeroRangePair.fastChart, zeroRangePair.refChart, 0, false);

      const constantPair = acquireChartPair((parsing, normalized) => ({
        type: 'line',
        data: {
          datasets: [{
            label: 'Constant',
            data: [
              {x: 0, y: 42},
              {x: 5, y: 42},
              {x: 10, y: 42}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing,
          normalized,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear'}
          }
        }
      }));

      assertPointParity(constantPair.fastChart, constantPair.refChart, 0, false);
    });

    it('should produce exact parity on logarithmic X and Y scales', function() {
      const {fastChart, refChart} = acquireChartPair((parsing, normalized) => ({
        type: 'line',
        data: {
          datasets: [{
            label: 'Log',
            data: [
              {x: 1, y: 1},
              {x: 10, y: 100},
              {x: 100, y: null},
              {x: 1000, y: 10}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing,
          normalized,
          scales: {
            x: {type: 'logarithmic'},
            y: {type: 'logarithmic'}
          }
        }
      }));

      assertPointParity(fastChart, refChart, 0, false);
    });

    it('should produce exact parity on category X scale', function() {
      const {fastChart, refChart} = acquireChartPair((parsing, normalized) => ({
        type: 'line',
        data: {
          labels: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'],
          datasets: [{
            label: 'Category',
            data: parsing
              ? [
                {x: 'Q1', y: 10},
                {x: 'Q2', y: 30},
                {x: 'Q3', y: null},
                {x: 'Q4', y: 20},
                {x: 'Q5', y: 40}
              ]
              : [
                {x: 0, y: 10},
                {x: 1, y: 30},
                {x: 2, y: null},
                {x: 3, y: 20},
                {x: 4, y: 40}
              ],
            segment: {
              borderColor: () => '#0066cc'
            }
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing,
          normalized,
          scales: {
            x: {type: 'category'},
            y: {type: 'linear'}
          }
        }
      }));

      assertPointParity(fastChart, refChart, 0, true);
    });
  });

  describe('spanGaps and stepped skip/stop semantics with null, NaN, and infinities', function() {
    function buildGapDataset() {
      return [
        {x: 0, y: 10},
        {x: 10, y: 20},
        {x: 25, y: 30},
        {x: 45, y: 40},
        {x: 50, y: 50},
        {x: 70, y: 60}
      ];
    }

    it('should preserve exact stop flags for spanGaps: true, false, and numeric 15 across full and zoomed viewports', function() {
      const cases = [
        {spanGaps: false, expectedStop: [false, false, false, false, false, false]},
        {spanGaps: true, expectedStop: [false, false, false, false, false, false]},
        {spanGaps: 15, expectedStop: [false, false, false, true, false, true]}
      ];

      for (const mode of [true, false]) {
        for (const testCase of cases) {
          const chart = window.acquireChart({
            type: 'line',
            data: {
              datasets: [{
                data: buildGapDataset(),
                spanGaps: testCase.spanGaps
              }]
            },
            options: {
              animation: false,
              responsive: false,
              parsing: mode,
              normalized: !mode,
              scales: {
                x: {type: 'linear'},
                y: {type: 'linear'}
              }
            }
          });

          const stops = chart.getDatasetMeta(0).data.map(pt => pt.stop);
          expect(stops).toEqual(testCase.expectedStop);
        }
      }

      const zoomed = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: buildGapDataset(),
            spanGaps: 15
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: false,
          normalized: true,
          scales: {
            x: {type: 'linear', min: 28, max: 60},
            y: {type: 'linear'}
          }
        }
      });

      // Trigger a second update so _scaleRangesChanged is false and start > 0 is exercised
      zoomed.update('none');

      const zoomedPts = zoomed.getDatasetMeta(0).data;
      expect(zoomedPts[0].skip).toBe(true);
      expect(zoomedPts[1].skip).toBe(true);
      expect(zoomedPts[2].skip).toBe(false);
      expect(zoomedPts[2].stop).toBe(false);
      expect(zoomedPts[3].skip).toBe(false);
      expect(zoomedPts[3].stop).toBe(true);
      expect(zoomedPts[4].skip).toBe(false);
      expect(zoomedPts[4].stop).toBe(false);
    });

    it('should preserve skip and stop semantics for null, NaN, +Infinity, and -Infinity across stepped modes', function() {
      const steppedModes = [true, 'before', 'after', 'middle'];
      const spanGapModes = [false, true, 15];

      for (const stepped of steppedModes) {
        for (const spanGaps of spanGapModes) {
          const chart = window.acquireChart({
            type: 'line',
            data: {
              datasets: [{
                data: [
                  {x: 0, y: 10},
                  {x: 5, y: null},
                  {x: 10, y: NaN},
                  {x: 15, y: Infinity},
                  {x: 20, y: -Infinity},
                  {x: 40, y: 30}
                ],
                stepped,
                spanGaps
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
          });

          const meta = chart.getDatasetMeta(0);
          expect(meta.data.map(pt => pt.skip)).toEqual([false, true, true, true, true, false]);
          expect(meta.data[5].stop).toBe(spanGaps === 15);
          expect(meta.dataset.options.stepped).toBe(stepped);
          expect(() => chart.draw()).not.toThrow();
        }
      }
    });

    it('should preserve skip and stop on parsing: false with null, NaN, stepped: middle, and spanGaps: 15', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {x: 0, y: 10},
              {x: 5, y: null},
              {x: 10, y: NaN},
              {x: 30, y: 25}
            ],
            stepped: 'middle',
            spanGaps: 15
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: false,
          normalized: true,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear'}
          }
        }
      });

      const pts = chart.getDatasetMeta(0).data;
      expect(pts.map(pt => pt.skip)).toEqual([false, true, true, false]);
      expect(pts[3].stop).toBe(true);
      expect(() => chart.draw()).not.toThrow();
    });
  });

  describe('subclass override safe fallback', function() {
    it('should invoke custom LineController subclass updateElement override without bypassing it', function() {
      const recordedCalls = [];

      class CustomLineUpdateController extends Chart.LineController {
        updateElement(element, index, properties, mode) {
          recordedCalls.push({index, mode});
          if (index !== undefined) {
            properties.customTaggedIndex = index;
          }
          super.updateElement(element, index, properties, mode);
        }
      }
      CustomLineUpdateController.id = 'customLineUpdateGuardSpec';

      Chart.register(CustomLineUpdateController);
      let animatedChart;
      try {
        animatedChart = window.acquireChart({
          type: 'customLineUpdateGuardSpec',
          data: {
            datasets: [{
              data: [
                {x: 0, y: 10},
                {x: 1, y: 20},
                {x: 2, y: 30},
                {x: 3, y: 40}
              ]
            }]
          },
          options: {
            animation: {duration: 120},
            responsive: false,
            scales: {
              x: {type: 'linear'},
              y: {type: 'linear'}
            }
          }
        });

        const pointCalls = recordedCalls.filter(c => c.index !== undefined);
        const lineCalls = recordedCalls.filter(c => c.index === undefined);
        expect(lineCalls.length).toBeGreaterThanOrEqual(1);
        expect(pointCalls.map(c => c.index)).toEqual([0, 1, 2, 3]);

        const animatedPts = animatedChart.getDatasetMeta(0).data;
        for (let i = 0; i < animatedPts.length; ++i) {
          expect(animatedPts[i].customTaggedIndex).toBe(i);
        }

        recordedCalls.length = 0;
        const fastChart = window.acquireChart({
          type: 'customLineUpdateGuardSpec',
          data: {
            datasets: [{
              data: [
                {x: 0, y: 10},
                {x: 1, y: 20},
                {x: 2, y: 30}
              ]
            }]
          },
          options: {
            animation: false,
            responsive: false,
            parsing: false,
            normalized: true,
            scales: {
              x: {type: 'linear'},
              y: {type: 'linear'}
            }
          }
        });

        expect(recordedCalls.filter(c => c.index === undefined).length).toBeGreaterThanOrEqual(1);
        const fastPts = fastChart.getDatasetMeta(0).data;
        expect(fastPts[1].x).toBeCloseTo(fastChart.scales.x.getPixelForValue(1), 6);
        expect(fastPts[1].y).toBeCloseTo(fastChart.scales.y.getPixelForValue(20), 6);
      } finally {
        if (animatedChart) {
          animatedChart.stop();
        }
        Chart.unregister(CustomLineUpdateController);
      }
    });

    it('should fall back safely when custom LinearScale subclasses override getPixelForValue', function() {
      const xCalls = [];
      const yCalls = [];

      class OffsetXLinearScale extends Chart.LinearScale {
        getPixelForValue(value) {
          xCalls.push(value);
          return super.getPixelForValue(value) + 7;
        }
      }
      OffsetXLinearScale.id = 'offsetXLinearGuardSpec';

      class OffsetYLinearScale extends Chart.LinearScale {
        getPixelForValue(value) {
          yCalls.push(value);
          return super.getPixelForValue(value) - 9;
        }
      }
      OffsetYLinearScale.id = 'offsetYLinearGuardSpec';

      Chart.register(OffsetXLinearScale, OffsetYLinearScale);
      try {
        for (const parsing of [false, true]) {
          xCalls.length = 0;
          yCalls.length = 0;

          const sampleData = [
            {x: 0, y: 10},
            {x: 5, y: 30},
            {x: 10, y: 20}
          ];

          const customChart = window.acquireChart({
            type: 'line',
            data: {
              datasets: [{
                data: sampleData.map(pt => ({x: pt.x, y: pt.y}))
              }]
            },
            options: {
              animation: false,
              responsive: false,
              parsing,
              normalized: !parsing,
              scales: {
                x: {type: 'offsetXLinearGuardSpec', min: 0, max: 10},
                y: {type: 'offsetYLinearGuardSpec', min: 0, max: 40}
              }
            }
          }, {canvas: {width: 400, height: 240}});

          expect(xCalls.length).toBeGreaterThanOrEqual(3);
          expect(yCalls.length).toBeGreaterThanOrEqual(3);

          const customPts = customChart.getDatasetMeta(0).data;
          const xScale = customChart.scales.x;
          const yScale = customChart.scales.y;
          for (let i = 0; i < sampleData.length; ++i) {
            const baseX = Chart.LinearScale.prototype.getPixelForValue.call(xScale, sampleData[i].x);
            const baseY = Chart.LinearScale.prototype.getPixelForValue.call(yScale, sampleData[i].y);
            expect(customPts[i].x).toBeCloseTo(baseX + 7, 6);
            expect(customPts[i].y).toBeCloseTo(baseY - 9, 6);
          }
        }
      } finally {
        Chart.unregister(OffsetXLinearScale, OffsetYLinearScale);
      }
    });
  });

  describe('animation interruption via update(none) and reset animation baseline', function() {
    it('should immediately converge point coordinates and cancel active sharedOptions $animations on update(none)', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {x: 0, y: 10},
              {x: 1, y: 20},
              {x: 2, y: 30}
            ],
            pointRadius: 3,
            pointBackgroundColor: '#ff0000'
          }]
        },
        options: {
          animation: {duration: 250},
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 2},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      });

      try {
        chart.stop();
        chart.update('none');

        const ds = chart.data.datasets[0];
        ds.pointRadius = 10;
        ds.pointBackgroundColor = '#0000ff';
        ds.data = [
          {x: 0, y: 40},
          {x: 1, y: 50},
          {x: 2, y: 60}
        ];
        chart.update();

        const points = chart.getDatasetMeta(0).data;
        expect(points[0].$animations.y.active()).toBe(true);
        expect(points[0].options.$animations.radius.active()).toBe(true);
        expect(points[0].options.$animations.backgroundColor.active()).toBe(true);

        ds.pointRadius = 5;
        ds.pointBackgroundColor = '#00ff00';
        ds.data = [
          {x: 0, y: 80},
          {x: 1, y: 90},
          {x: 2, y: 100}
        ];
        chart.update('none');

        const expectedY = [80, 90, 100].map(v => chart.scales.y.getPixelForValue(v));
        const expectedX = [0, 1, 2].map(v => chart.scales.x.getPixelForValue(v));

        for (let i = 0; i < points.length; ++i) {
          expect(points[i].x).toBeCloseTo(expectedX[i], 6);
          expect(points[i].y).toBeCloseTo(expectedY[i], 6);
        }

        expect(points[0].options.$animations.radius.active()).toBe(false);
        expect(points[0].options.$animations.backgroundColor.active()).toBe(false);
        expect(points[0].options.radius).toBe(5);
        expect(points[0].options.backgroundColor).toBe('#00ff00');
      } finally {
        chart.stop();
      }
    });

    it('should reset point y coordinates to scale base pixel on mode reset and start pushed points from base', function() {
      const signedChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {x: 0, y: -30},
              {x: 1, y: 25},
              {x: 2, y: 45}
            ]
          }]
        },
        options: {
          animation: {duration: 200},
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 3},
            y: {type: 'linear', min: -50, max: 50}
          }
        }
      });

      const positiveChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {x: 0, y: 30},
              {x: 1, y: 70}
            ]
          }]
        },
        options: {
          animation: {duration: 200},
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 1},
            y: {type: 'linear', min: 10, max: 100}
          }
        }
      });

      try {
        signedChart.stop();
        signedChart.update('none');
        positiveChart.stop();
        positiveChart.update('none');

        const signedBase = signedChart.scales.y.getBasePixel();
        expect(signedBase).toBeCloseTo(signedChart.scales.y.getPixelForValue(0), 6);
        expect(signedChart.getDatasetMeta(0).data[1].y).not.toBeCloseTo(signedBase, 2);

        signedChart.update('reset');
        const signedPts = signedChart.getDatasetMeta(0).data;
        for (let i = 0; i < signedPts.length; ++i) {
          expect(signedPts[i].x).toBeCloseTo(signedChart.scales.x.getPixelForValue(i), 6);
          expect(signedPts[i].y).toBeCloseTo(signedBase, 6);
        }

        const positiveBase = positiveChart.scales.y.getBasePixel();
        expect(positiveBase).toBeCloseTo(positiveChart.scales.y.getPixelForValue(10), 6);
        positiveChart.update('reset');
        for (const pt of positiveChart.getDatasetMeta(0).data) {
          expect(pt.y).toBeCloseTo(positiveBase, 6);
        }

        signedChart.data.datasets[0].data.push({x: 3, y: 40});
        signedChart.update();
        const pushedPt = signedChart.getDatasetMeta(0).data[3];
        expect(pushedPt.$animations.y._from).toBeCloseTo(signedBase, 6);
        expect(pushedPt.$animations.y._to).toBeCloseTo(signedChart.scales.y.getPixelForValue(40), 6);
      } finally {
        signedChart.stop();
        positiveChart.stop();
      }
    });
  });

  describe('PointElement pre-updateElements safety and Element own-property contract', function() {
    it('should safely call getProps, inRange, inXRange, inYRange, and tooltipPosition on freshly constructed PointElement', function() {
      const barePoint = new Chart.elements.PointElement();

      expect(Object.prototype.hasOwnProperty.call(barePoint, 'x')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(barePoint, 'y')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(barePoint, 'active')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(barePoint, 'options')).toBe(true);
      expect(barePoint.parsed).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(barePoint, 'skip')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(barePoint, 'stop')).toBe(true);
      expect(barePoint.active).toBe(false);
      expect(barePoint.hasValue()).toBe(false);

      expect(barePoint.inRange(10, 10)).toBe(false);
      expect(barePoint.inXRange(10)).toBe(false);
      expect(barePoint.inYRange(10)).toBe(false);
      expect(barePoint.tooltipPosition()).toEqual({x: undefined, y: undefined});
      expect(barePoint.getProps(['x', 'y'])).toEqual(expect.objectContaining({x: undefined, y: undefined}));
      expect(barePoint.getProps(['x', 'y'], true)).toEqual(expect.objectContaining({x: undefined, y: undefined}));

      const optsOnlyPoint = new Chart.elements.PointElement({
        options: {radius: 3, hitRadius: 1}
      });
      expect(optsOnlyPoint.inRange(10, 10)).toBe(false);
      expect(optsOnlyPoint.inXRange(10)).toBe(false);
      expect(optsOnlyPoint.inYRange(10)).toBe(false);
      expect(optsOnlyPoint.tooltipPosition()).toEqual({x: undefined, y: undefined});
      expect(optsOnlyPoint.getProps(['x', 'y'])).toEqual(expect.objectContaining({x: undefined, y: undefined}));
    });

    it('should preserve own-property x and y contract on new Chart.Element()', function() {
      const elem = new Chart.Element();

      expect(Object.prototype.hasOwnProperty.call(elem, 'x')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(elem, 'y')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(elem, 'active')).toBe(true);
      expect(elem.x).toBeUndefined();
      expect(elem.y).toBeUndefined();
      expect(elem.active).toBe(false);
      expect(elem.hasValue()).toBe(false);
      expect(elem.tooltipPosition()).toEqual({x: undefined, y: undefined});

      elem.x = 12;
      elem.y = 34;
      expect(elem.hasValue()).toBe(true);
      expect(elem.getProps(['x', 'y'])).toEqual(expect.objectContaining({x: 12, y: 34}));
    });
  });
});
