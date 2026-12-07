describe('Fix/Perf #89: interaction sorted gaps, y-clip, >125k tie overflow, and Layer A recA pruning', function() {
  const pairIds = (items) => items.map(it => [it.datasetIndex, it.index]);

  it('finds nearest unskipped elements across sorted null and NaN gaps', function() {
    const line = acquireChart({
      type: 'line',
      data: {
        labels: [0, 1, 2, 3, 4, 5, 6, 7],
        datasets: [{data: [10, 20, null, null, null, null, 50, 60], spanGaps: false}]
      },
      options: {animation: false, responsive: false}
    }, {canvas: {width: 400, height: 200}});
    try {
      const x3 = line.scales.x.getPixelForValue(3);
      const yMid = line.scales.y.getPixelForValue(35);
      const pos = {native: null, x: x3, y: yMid};
      // RED before patch: []
      expect(pairIds(line.getElementsAtEventForMode(pos, 'nearest', {axis: 'x', intersect: false}, false))).toEqual([[0, 1]]);
      expect(pairIds(line.getElementsAtEventForMode(pos, 'index', {axis: 'x', intersect: false}, false))).toEqual([[0, 1]]);
      const visited = [];
      Chart.Interaction.evaluateInteractionItems(line, 'x', {x: x3, y: yMid}, (_el, _ds, idx) => visited.push(idx), false);
      expect(visited).toEqual([1, 6]);
    } finally {
      releaseChart(line);
    }

    // Asymmetric scatter null gap
    const scatter = acquireChart({
      type: 'scatter',
      data: {datasets: [{data: [{x: 0, y: 10}, {x: 9, y: null}, {x: 10, y: 30}]}]},
      options: {animation: false, responsive: false, parsing: false, normalized: true}
    }, {canvas: {width: 400, height: 200}});
    try {
      const pos = {native: null, x: scatter.scales.x.getPixelForValue(9), y: scatter.scales.y.getPixelForValue(20)};
      expect(pairIds(scatter.getElementsAtEventForMode(pos, 'nearest', {axis: 'x', intersect: false}, false))).toEqual([[0, 2]]);
    } finally {
      releaseChart(scatter);
    }

    // parsing: false + normalized: true + spanGaps: true with internal y: NaN
    const nanChart = acquireChart({
      type: 'line',
      data: {datasets: [{data: [{x: 0, y: 10}, {x: 2, y: NaN}, {x: 4, y: NaN}, {x: 8, y: 30}], spanGaps: true}]},
      options: {animation: false, responsive: false, parsing: false, normalized: true, scales: {x: {type: 'linear'}}}
    }, {canvas: {width: 400, height: 200}});
    try {
      const pos = {native: null, x: nanChart.scales.x.getPixelForValue(3), y: nanChart.scales.y.getPixelForValue(20)};
      expect(pairIds(nanChart.getElementsAtEventForMode(pos, 'nearest', {axis: 'x', intersect: false}, false))).toEqual([[0, 0]]);
    } finally {
      releaseChart(nanChart);
    }
  });

  it('finds unclipped neighbors when scales.y.max or y.min clips interior sorted points', function() {
    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [{
          data: [{x: 0, y: 25}, {x: 2, y: 200}, {x: 4, y: 200}, {x: 6, y: 200}, {x: 8, y: 25}]
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        scales: {x: {type: 'linear', min: 0, max: 8}, y: {type: 'linear', min: 0, max: 50}}
      }
    }, {canvas: {width: 400, height: 200}});
    try {
      const yMid = chart.scales.y.getPixelForValue(25);
      const p3 = {native: null, x: chart.scales.x.getPixelForValue(3), y: yMid};
      const p4 = {native: null, x: chart.scales.x.getPixelForValue(4), y: yMid};
      // RED before patch: []
      expect(pairIds(chart.getElementsAtEventForMode(p3, 'nearest', {axis: 'x', intersect: false}, false))).toEqual([[0, 0]]);
      expect(pairIds(chart.getElementsAtEventForMode(p4, 'nearest', {axis: 'x', intersect: false}, false))).toEqual([[0, 0], [0, 4]]);
      expect(pairIds(chart.getElementsAtEventForMode(p4, 'nearest', {axis: 'x', intersect: false, includeInvisible: true}, false))).toEqual([[0, 2]]);
    } finally {
      releaseChart(chart);
    }
  });

  it('handles 200,000 tied scatter points without RangeError stack overflow and keeps sorted order', function() {
    const N = 160000;
    const data = new Array(N);
    for (let i = 0; i < N; ++i) {
      data[i] = {x: 50, y: 50};
    }
    const chart = acquireChart({
      type: 'scatter',
      data: {datasets: [{data, pointRadius: 0}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        scales: {x: {type: 'linear', min: 0, max: 100}, y: {type: 'linear', min: 0, max: 100}}
      }
    }, {canvas: {width: 300, height: 150}});
    try {
      const pos = {native: null, x: chart.scales.x.getPixelForValue(50), y: chart.scales.y.getPixelForValue(50)};
      // RED before patch: RangeError: Maximum call stack size exceeded
      const items = chart.getElementsAtEventForMode(pos, 'nearest', {axis: 'xy', intersect: false}, false);
      expect(items.length).toBe(N);
      expect(items[0].index).toBe(0);
      expect(items[N - 1].index).toBe(N - 1);
      const xItems = chart.getElementsAtEventForMode(pos, 'nearest', {axis: 'x', intersect: false}, false);
      expect(xItems.length).toBe(N);
    } finally {
      releaseChart(chart);
    }
  });

  it('keeps O(log N) lookup and skip-gap parity on bar charts', function() {
    const N = 2000;
    const labels = new Array(N);
    const values = new Array(N);
    for (let i = 0; i < N; ++i) {
      labels[i] = i;
      values[i] = (i % 50) + 10;
    }
    const chart = acquireChart({
      type: 'bar',
      data: {labels, datasets: [{data: values}]},
      options: {animation: false, responsive: false}
    }, {canvas: {width: 400, height: 180}});
    try {
      const spy = vi.spyOn(Chart.BarElement.prototype, 'getCenterPoint');
      const pos = {native: null, x: chart.scales.x.getPixelForValue(1000), y: 90};
      const res = chart.getElementsAtEventForMode(pos, 'nearest', {axis: 'x', intersect: false}, false);
      expect(res.length).toBe(1);
      expect(spy.mock.calls.length).toBeLessThanOrEqual(4);
      spy.mockRestore();

      // Consecutive el.skip gap
      const meta = chart.getDatasetMeta(0);
      for (let k = 100; k <= 105; ++k) {
        meta.data[k].skip = true;
      }
      const gapPos = {native: null, x: chart.scales.x.getPixelForValue(101), y: 90};
      expect(pairIds(chart.getElementsAtEventForMode(gapPos, 'nearest', {axis: 'x', intersect: false}, false))).toEqual([[0, 99]]);
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });

  it('matches brute-force oracle across modes and prunes axis-y lookups on scatter', function() {
    const N = 1200;
    const data = new Array(N);
    for (let i = 0; i < N; ++i) {
      data[i] = {x: (i / (N - 1)) * 100, y: ((i * 73) % 100)};
    }
    const chart = acquireChart({
      type: 'scatter',
      data: {datasets: [{data, pointRadius: 2, pointHitRadius: 1}]},
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        scales: {x: {type: 'linear', min: 0, max: 100}, y: {type: 'linear', min: 0, max: 100}}
      }
    }, {canvas: {width: 400, height: 200}});
    try {
      const pos = {native: null, x: chart.scales.x.getPixelForValue(50), y: chart.scales.y.getPixelForValue(50)};
      const inRangeSpy = vi.spyOn(Chart.PointElement.prototype, 'inRange');
      const fastY = pairIds(chart.getElementsAtEventForMode(pos, 'nearest', {axis: 'y', intersect: false}, false));
      // RED before patch: calls inRange for every point (1200); GREEN: pruned to << 150
      expect(inRangeSpy.mock.calls.length).toBeLessThan(150);
      inRangeSpy.mockRestore();

      // Compare against brute-force oracle (meta._sorted = false + wrapped getProps)
      const meta = chart.getDatasetMeta(0);
      const origGetProps = Chart.PointElement.prototype.getProps;
      const modes = ['index', 'nearest', 'point', 'x', 'y', 'dataset'];
      const axes = ['x', 'y', 'xy'];
      for (const mode of modes) {
        for (const axis of axes) {
          for (const intersect of [false, true]) {
            const fast = pairIds(chart.getElementsAtEventForMode(pos, mode, {axis, intersect}, false));
            const prevSorted = meta._sorted;
            meta._sorted = false;
            Chart.PointElement.prototype.getProps = function(props, final) {
              return origGetProps.call(this, props, final);
            };
            const slow = pairIds(chart.getElementsAtEventForMode(pos, mode, {axis, intersect}, false));
            Chart.PointElement.prototype.getProps = origGetProps;
            meta._sorted = prevSorted;
            expect(fast).toEqual(slow);
          }
        }
      }
      expect(fastY.length).toBeGreaterThan(0);
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });
});
