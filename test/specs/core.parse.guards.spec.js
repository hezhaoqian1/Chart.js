describe('DatasetController parsing and LinearScaleBase.parse guards (Plan #11)', function() {
  describe('parseObjectData key resolution, missing/inherited properties, and re-parse updates', function() {
    it('should parse simple x/y keys including numeric strings and nullish field values', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {x: 0, y: 10},
              {x: '2', y: '25.5'},
              {x: 4, y: null},
              {x: 6, y: undefined},
              {x: 8, y: NaN}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', bounds: 'data'}
          }
        }
      });

      const meta = chart.getDatasetMeta(0);
      expect(meta._parsed).toEqual([
        {x: 0, y: 10},
        {x: 2, y: 25.5},
        {x: 4, y: null},
        {x: 6, y: null},
        {x: 8, y: null}
      ]);
      expect(meta._sorted).toBe(true);
      expect(chart.scales.x.min).toBe(0);
      expect(chart.scales.x.max).toBe(8);
      expect(chart.scales.y.min).toBe(10);
      expect(chart.scales.y.max).toBe(25.5);
    });

    it('should parse nested dotted keys (nested.x, a.b.c) and escaped dot keys (a\\.b)', function() {
      const nestedChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {nested: {x: 1}, a: {b: {c: 10}}},
              {nested: {x: 2}, a: {b: {c: 20}}},
              {nested: null, a: {b: null}},
              {nested: {x: 4}, a: {b: {c: 40}}}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: {
            xAxisKey: 'nested.x',
            yAxisKey: 'a.b.c'
          },
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', bounds: 'data'}
          }
        }
      });

      const nestedMeta = nestedChart.getDatasetMeta(0);
      expect(nestedMeta._parsed).toEqual([
        {x: 1, y: 10},
        {x: 2, y: 20},
        {x: null, y: null},
        {x: 4, y: 40}
      ]);
      expect(nestedMeta._sorted).toBe(false);

      const escapedChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {'a.b': 1, metrics: {'c.d': 15}},
              {'a.b': 3, metrics: {'c.d': 35}},
              {'a.b': 5, metrics: {'c.d': 25}}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: {
            xAxisKey: 'a\\.b',
            yAxisKey: 'metrics.c\\.d'
          },
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', bounds: 'data'}
          }
        }
      });

      const escapedMeta = escapedChart.getDatasetMeta(0);
      expect(escapedMeta._parsed).toEqual([
        {x: 1, y: 15},
        {x: 3, y: 35},
        {x: 5, y: 25}
      ]);
      expect(escapedMeta._sorted).toBe(true);
      expect(escapedChart.scales.y.min).toBe(15);
      expect(escapedChart.scales.y.max).toBe(35);
    });

    it('should handle null and undefined items safely under custom and nested object keys', function() {
      const flatKeyChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {px: 0, py: 10},
              null,
              undefined,
              {px: 3, py: 30}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: {
            xAxisKey: 'px',
            yAxisKey: 'py'
          },
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', bounds: 'data'}
          }
        }
      });

      const flatMeta = flatKeyChart.getDatasetMeta(0);
      expect(flatMeta._parsed).toEqual([
        {x: 0, y: 10},
        {x: null, y: null},
        {x: null, y: null},
        {x: 3, y: 30}
      ]);
      expect(flatMeta._sorted).toBe(false);
      expect(flatKeyChart.scales.y.min).toBe(10);
      expect(flatKeyChart.scales.y.max).toBe(30);

      const nestedKeyChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {pos: {x: 0, y: 5}},
              null,
              undefined,
              {pos: {x: 2, y: 25}}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: {
            xAxisKey: 'pos.x',
            yAxisKey: 'pos.y'
          },
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', bounds: 'data'}
          }
        }
      });

      const nestedMeta = nestedKeyChart.getDatasetMeta(0);
      expect(nestedMeta._parsed).toEqual([
        {x: 0, y: 5},
        {x: null, y: null},
        {x: null, y: null},
        {x: 2, y: 25}
      ]);
      expect(nestedMeta._sorted).toBe(false);
    });

    it('should resolve prototype-chain keys and parse missing keys to null', function() {
      const inheritedDefault = Object.create({x: 2, y: 20});
      const defaultChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {x: 0, y: 10},
              inheritedDefault,
              {},
              {x: 5}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', bounds: 'data'}
          }
        }
      });

      expect(defaultChart.getDatasetMeta(0)._parsed).toEqual([
        {x: 0, y: 10},
        {x: 2, y: 20},
        {x: null, y: null},
        {x: 5, y: null}
      ]);

      const inheritedNested = Object.create({nested: {x: 4, y: 40}});
      const nestedChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {nested: {x: 1, y: 10}},
              inheritedNested,
              {nested: {}}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: {
            xAxisKey: 'nested.x',
            yAxisKey: 'nested.y'
          },
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', bounds: 'data'}
          }
        }
      });

      expect(nestedChart.getDatasetMeta(0)._parsed).toEqual([
        {x: 1, y: 10},
        {x: 4, y: 40},
        {x: null, y: null}
      ]);
    });

    it('should update _parsed, _sorted, stack buckets, and scale min/max after in-place mutation and update(none)', function() {
      const ds0 = [{x: 0, y: 10}, {x: 5, y: 20}, {x: 10, y: 30}];
      const ds1 = [{x: 0, y: 5}, {x: 5, y: 15}, {x: 10, y: 25}];

      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [
            {label: 'A', data: ds0},
            {label: 'B', data: ds1}
          ]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', stacked: true, bounds: 'data'}
          }
        }
      });

      const meta0 = chart.getDatasetMeta(0);
      const meta1 = chart.getDatasetMeta(1);
      expect(meta0._sorted).toBe(true);
      expect(chart.scales.y.min).toBe(10);
      expect(chart.scales.y.max).toBe(55);

      ds0[1].y = 100;
      ds1[2].y = 5;
      ds0[2].x = 2;
      chart.update('none');

      expect(meta0._parsed[1].y).toBe(100);
      expect(meta0._parsed[2].x).toBe(2);
      expect(meta1._parsed[2].y).toBe(5);
      expect(meta0._sorted).toBe(false);
      expect(chart.scales.x.min).toBe(0);
      expect(chart.scales.x.max).toBe(10);
      expect(chart.scales.y.max).toBe(115);
      expect(meta1.controller.getMinMax(chart.scales.y, true).max).toBe(115);

      ds0[2].x = 10;
      ds0[1].y = 20;
      chart.update('none');

      expect(meta0._sorted).toBe(true);
      expect(chart.scales.y.max).toBe(35);
      expect(meta1.controller.getMinMax(chart.scales.y, true).max).toBe(35);
    });

    it('should preserve resolveObjectKey trailing backslash and middle backslash single-level key semantics', function() {
      const plainItem = {'a\\b': 42, 'trailing\\': 77};
      const valueOfItem = {
        'a\\b': 18,
        'trailing\\': 88,
        valueOf: () => 99
      };

      expect(Chart.helpers.resolveObjectKey(plainItem, 'a\\b')).toBe(42);
      expect(Chart.helpers.resolveObjectKey(plainItem, 'trailing\\')).toBe(plainItem);

      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [plainItem, valueOfItem]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: {
            xAxisKey: 'a\\b',
            yAxisKey: 'trailing\\'
          },
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', bounds: 'data'}
          }
        }
      });

      const parsed = chart.getDatasetMeta(0)._parsed;
      expect(parsed[0].x).toBe(42);
      expect(Number.isNaN(parsed[0].y)).toBe(true);
      expect(parsed[1].x).toBe(18);
      expect(parsed[1].y).toBe(99);
    });

    it('should parse mixed-axis object data accurately with indexAxis: y (category y, linear x)', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          labels: ['Alpha', 'Beta', 'Gamma'],
          datasets: [{
            data: [
              {x: 15, y: 'Alpha'},
              {x: 40, y: 'Beta'},
              {x: null, y: 'Gamma'}
            ]
          }]
        },
        options: {
          indexAxis: 'y',
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'category'}
          }
        }
      });

      const meta = chart.getDatasetMeta(0);
      expect(meta._parsed).toEqual([
        {x: 15, y: 0},
        {x: 40, y: 1},
        {x: null, y: 2}
      ]);
      expect(meta._sorted).toBe(true);
      expect(chart.scales.x.min).toBe(15);
      expect(chart.scales.x.max).toBe(40);

      const customChart = window.acquireChart({
        type: 'line',
        data: {
          labels: ['Alpha', 'Beta', 'Gamma'],
          datasets: [{
            data: [
              {metric: {val: 25}, group: 'Gamma'},
              {metric: {val: 10}, group: 'Alpha'}
            ]
          }]
        },
        options: {
          indexAxis: 'y',
          animation: false,
          responsive: false,
          parsing: {
            xAxisKey: 'metric.val',
            yAxisKey: 'group'
          },
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'category'}
          }
        }
      });

      const customMeta = customChart.getDatasetMeta(0);
      expect(customMeta._parsed).toEqual([
        {x: 25, y: 2},
        {x: 10, y: 0}
      ]);
      expect(customMeta._sorted).toBe(false);
      expect(customChart.scales.x.min).toBe(10);
      expect(customChart.scales.x.max).toBe(25);
    });

    it('should parse primitive arrays accurately with indexAxis: y (category y, linear x)', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          labels: ['R0', 'R1', 'R2', 'R3'],
          datasets: [{
            label: 'Horizontal Primitive',
            data: [15, '30', null, 45]
          }]
        },
        options: {
          indexAxis: 'y',
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', bounds: 'data'}
          }
        }
      });

      const meta = chart.getDatasetMeta(0);
      expect(meta._parsed).toEqual([
        {y: 0, x: 15},
        {y: 1, x: 30},
        {y: 2, x: null},
        {y: 3, x: 45}
      ]);
      expect(meta._sorted).toBe(true);
      expect(chart.scales.x.min).toBe(15);
      expect(chart.scales.x.max).toBe(45);
    });

    it('should clear trailing stack buckets when stacked dataset arrays are directly truncated via data.length = 2', function() {
      const ds0 = [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 100}];
      const ds1 = [{x: 0, y: 5}, {x: 1, y: 15}, {x: 2, y: 50}];

      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [
            {label: 'S0', data: ds0},
            {label: 'S1', data: ds1}
          ]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', stacked: true, bounds: 'data'}
          }
        }
      });

      const subStack = chart._stacks['x.y.line'];
      expect(subStack).toBeDefined();
      expect(Object.prototype.hasOwnProperty.call(subStack, '2')).toBe(true);
      expect(chart.scales.y.max).toBe(150);

      // Direct truncation bypasses push/pop/splice array listeners and goes through _resyncElements
      ds0.length = 2;
      chart.update('none');

      expect(chart.getDatasetMeta(0)._parsed.length).toBe(2);
      expect(subStack['2'][0]).toBeUndefined();
      expect(subStack['2'][1]).toBe(50);
      expect(chart.scales.y.max).toBe(50);

      ds1.length = 2;
      chart.update('none');

      expect(chart.getDatasetMeta(1)._parsed.length).toBe(2);
      expect(Object.prototype.hasOwnProperty.call(subStack, '2')).toBe(false);
      expect(Object.keys(subStack).sort()).toEqual(['0', '1']);
      expect(chart.scales.y.max).toBe(35);
    });
  });

  describe('LinearScaleBase.parse boundary matrix', function() {
    function createLinearScaleChart() {
      return window.acquireChart({
        type: 'line',
        data: {
          datasets: [{data: [{x: 0, y: 1}]}]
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
    }

    it('should match exact Chart.js parse return values across all boundary inputs', function() {
      const chart = createLinearScaleChart();
      const yScale = chart.scales.y;
      const boxedSeven = Object(7);
      const boxedNaN = Object(NaN);
      const boxedPosInf = Object(Infinity);
      const boxedNegInf = Object(-Infinity);

      expect(boxedSeven instanceof Number).toBe(true);

      expect(Object.is(yScale.parse(0, 0), 0)).toBe(true);
      expect(Object.is(yScale.parse(-0, 1), -0)).toBe(true);
      expect(yScale.parse(-0, 1) === 0).toBe(true);
      expect(yScale.parse(NaN, 2)).toBeNull();
      expect(yScale.parse(Infinity, 3)).toBeNull();
      expect(yScale.parse(-Infinity, 4)).toBeNull();
      expect(yScale.parse(null, 5)).toBeNull();
      expect(yScale.parse(undefined, 6)).toBeNull();
      expect(yScale.parse('', 7)).toBe(0);
      expect(yScale.parse('  42.5  ', 8)).toBe(42.5);
      expect(Number.isNaN(yScale.parse('abc', 9))).toBe(true);
      expect(yScale.parse(true, 10)).toBe(1);
      expect(yScale.parse(false, 11)).toBe(0);
      expect(yScale.parse(boxedSeven, 12)).toBe(7);
      expect(typeof yScale.parse(boxedSeven, 12)).toBe('number');
      expect(yScale.parse(boxedNaN, 13)).toBeNull();
      expect(yScale.parse(boxedPosInf, 14)).toBeNull();
      expect(yScale.parse(boxedNegInf, 15)).toBeNull();
      expect(yScale.parse({valueOf: () => 12}, 16)).toBe(12);
      expect(Number.isNaN(yScale.parse({valueOf: () => NaN}, 17))).toBe(true);
    });

    it('should produce identical parsed values through parseObjectData and parsePrimitiveData', function() {
      const rawInputs = [
        0,
        -0,
        NaN,
        Infinity,
        -Infinity,
        null,
        undefined,
        '',
        '  42.5  ',
        'abc',
        true,
        false,
        Object(7),
        {valueOf: () => 12}
      ];

      const objChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: rawInputs.map((val, i) => ({x: i, y: val}))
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

      const primChart = window.acquireChart({
        type: 'line',
        data: {
          labels: rawInputs.map((_, i) => `L${i}`),
          datasets: [{
            data: rawInputs.slice()
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            y: {type: 'linear'}
          }
        }
      });

      const objParsed = objChart.getDatasetMeta(0)._parsed;
      const primParsed = primChart.getDatasetMeta(0)._parsed;
      const yScale = objChart.scales.y;

      for (let i = 0; i < rawInputs.length; ++i) {
        const expected = yScale.parse(rawInputs[i], i);
        expect(Object.is(objParsed[i].y, expected)).toBe(true);
        expect(Object.is(primParsed[i].y, expected)).toBe(true);
      }
    });

    it('should ignore non-finite values and NaN strings cleanly during scale min/max computation', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {x: 0, y: null},
              {x: 1, y: undefined},
              {x: 2, y: NaN},
              {x: 3, y: Infinity},
              {x: 4, y: -Infinity},
              {x: 5, y: 'abc'},
              {x: 6, y: Object(7)},
              {x: 7, y: '  42.5  '},
              {x: 8, y: {valueOf: () => 12}}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', bounds: 'data'}
          }
        }
      });

      expect(chart.scales.y.min).toBe(7);
      expect(chart.scales.y.max).toBe(42.5);
      const pts = chart.getDatasetMeta(0).data;
      expect(pts.slice(0, 6).every(pt => pt.skip === true)).toBe(true);
      expect(pts.slice(6).every(pt => pt.skip === false)).toBe(true);
    });
  });

  describe('parsePrimitiveData and parseArrayData edge cases', function() {
    it('should parse primitive arrays with null, undefined, NaN, numeric strings, and sparse empty slots', function() {
      const sparse = new Array(7);
      sparse[0] = 10;
      sparse[1] = null;
      sparse[3] = undefined;
      sparse[4] = NaN;
      sparse[5] = '  18.5 ';
      sparse[6] = 30;

      const chart = window.acquireChart({
        type: 'line',
        data: {
          labels: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
          datasets: [{data: sparse}]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            y: {type: 'linear', bounds: 'data'}
          }
        }
      });

      const meta = chart.getDatasetMeta(0);
      expect(meta._parsed.length).toBe(7);
      expect(meta._parsed).toEqual([
        {x: 0, y: 10},
        {x: 1, y: null},
        {x: 2, y: null},
        {x: 3, y: null},
        {x: 4, y: null},
        {x: 5, y: 18.5},
        {x: 6, y: 30}
      ]);
      expect(meta._sorted).toBe(true);
      expect(chart.scales.y.min).toBe(10);
      expect(chart.scales.y.max).toBe(30);

      const leadingHole = new Array(3);
      leadingHole[2] = 25;
      const leadingChart = window.acquireChart({
        type: 'line',
        data: {
          labels: ['p', 'q', 'r'],
          datasets: [{data: leadingHole}]
        },
        options: {
          animation: false,
          responsive: false
        }
      });

      const leadingMeta = leadingChart.getDatasetMeta(0);
      expect(leadingMeta._parsed).toEqual([
        {x: 0, y: null},
        {x: 1, y: null},
        {x: 2, y: 25}
      ]);
      expect(leadingMeta._sorted).toBe(true);
    });

    it('should set _sorted accurately in parsePrimitiveData for monotonic, unordered, and null linear labels', function() {
      function parseWithLinearLabels(labels) {
        const chart = window.acquireChart({
          type: 'line',
          data: {
            labels,
            datasets: [{data: labels.map((_, i) => (i + 1) * 10)}]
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
        return chart.getDatasetMeta(0);
      }

      const orderedMeta = parseWithLinearLabels([0, 5, 10, 10, 20]);
      expect(orderedMeta._sorted).toBe(true);

      const unorderedMeta = parseWithLinearLabels([0, 10, 5, 20]);
      expect(unorderedMeta._sorted).toBe(false);

      const nullLabelMeta = parseWithLinearLabels([0, null, 10]);
      expect(nullLabelMeta._parsed[1].x).toBeNull();
      expect(nullLabelMeta._sorted).toBe(false);
    });

    it('should parse array tuples with null, undefined, NaN, numeric strings, and sparse inner slots and track _sorted', function() {
      const sparseTuple = new Array(2);
      sparseTuple[0] = 4;

      const sortedChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              [0, 10],
              [1, null],
              [2, undefined],
              [3, NaN],
              sparseTuple,
              ['5', '42.5'],
              [6, 'abc']
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', bounds: 'data'}
          }
        }
      });

      const sortedMeta = sortedChart.getDatasetMeta(0);
      expect(sortedMeta._parsed.length).toBe(7);
      expect(sortedMeta._parsed.slice(0, 6)).toEqual([
        {x: 0, y: 10},
        {x: 1, y: null},
        {x: 2, y: null},
        {x: 3, y: null},
        {x: 4, y: null},
        {x: 5, y: 42.5}
      ]);
      expect(sortedMeta._parsed[6].x).toBe(6);
      expect(Number.isNaN(sortedMeta._parsed[6].y)).toBe(true);
      expect(sortedMeta._sorted).toBe(true);
      expect(sortedChart.scales.y.min).toBe(10);
      expect(sortedChart.scales.y.max).toBe(42.5);

      const unorderedChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [[0, 1], [5, 2], [3, 3]]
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
      expect(unorderedChart.getDatasetMeta(0)._sorted).toBe(false);

      const nullXChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [[0, 1], [null, 2], [2, 3]]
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
      expect(nullXChart.getDatasetMeta(0)._parsed[1].x).toBeNull();
      expect(nullXChart.getDatasetMeta(0)._sorted).toBe(false);

      const nanXChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [[0, 1], [NaN, 2], [2, 3]]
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
      expect(nanXChart.getDatasetMeta(0)._parsed[1].x).toBeNull();
      expect(nanXChart.getDatasetMeta(0)._sorted).toBe(false);
    });
  });
});
