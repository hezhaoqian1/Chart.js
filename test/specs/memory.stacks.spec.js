describe('Stacked sliding-window chart._stacks bucket cleanup regressions', function() {
  function getSingleSubStack(chart) {
    const keys = Object.keys(chart._stacks || {});
    expect(keys.length).toBe(1);
    return {key: keys[0], subStack: chart._stacks[keys[0]]};
  }

  function hasBucket(subStack, key) {
    return Object.prototype.hasOwnProperty.call(subStack, String(key));
  }

  it('should not accumulate empty buckets across 200 stacked sliding-window push+shift frames', function() {
    const windowSize = 50;
    const totalFrames = 200;

    function valueFor(seriesIdx, x) {
      if (seriesIdx === 0) {
        return 10 + (x % 5) * 2;
      }
      if (seriesIdx === 1) {
        return -(5 + (x % 4) * 3);
      }
      const mod = x % 3;
      if (mod === 0) {
        return 0;
      }
      return mod === 1 ? 6 : -4;
    }

    const datasets = [0, 1, 2].map((s) => {
      const data = new Array(windowSize);
      for (let x = 0; x < windowSize; x++) {
        data[x] = {x, y: valueFor(s, x)};
      }
      return {
        label: `Stacked ${s}`,
        data,
        pointRadius: 0,
      };
    });

    const chart = window.acquireChart({
      type: 'line',
      data: {datasets},
      options: {
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', stacked: true, bounds: 'data'},
        },
      },
    });

    for (let frame = 0; frame < totalFrames; frame++) {
      const nextX = windowSize + frame;
      for (let s = 0; s < 3; s++) {
        const arr = chart.data.datasets[s].data;
        arr.push({x: nextX, y: valueFor(s, nextX)});
        arr.shift();
      }
      chart.update('none');
    }

    const {subStack} = getSingleSubStack(chart);
    expect(Object.keys(subStack).length).toBe(windowSize);

    for (let oldX = 0; oldX < totalFrames; oldX++) {
      expect(hasBucket(subStack, oldX)).toBe(false);
    }
    for (let activeX = totalFrames; activeX < totalFrames + windowSize; activeX++) {
      expect(hasBucket(subStack, activeX)).toBe(true);
    }

    // Active window x = 200..249:
    // max positive stack at x=214 (18 + 6 = 24), min negative stack at x=203 (-14 - 4 = -18).
    expect(chart.scales.y.min).toBe(-18);
    expect(chart.scales.y.max).toBe(24);
  });

  it('should preserve shared buckets while any 0, negative, or null entry remains and delete only when completely empty', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [
          {label: 'Zero', data: [{x: 0, y: 0}, {x: 1, y: 10}]},
          {label: 'Negative', data: [{x: 0, y: -5}, {x: 1, y: 20}]},
          {label: 'Null', data: [{x: 0, y: null}, {x: 1, y: 30}]},
        ],
      },
      options: {
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', stacked: true, bounds: 'data'},
        },
      },
    });

    const {key, subStack} = getSingleSubStack(chart);
    expect(hasBucket(subStack, 0)).toBe(true);
    expect(hasBucket(subStack, 1)).toBe(true);

    // Remove dataset 2 (null at x=0): bucket 0 still holds dataset 0 (0) and dataset 1 (-5).
    chart.data.datasets[2].data.shift();
    chart.update('none');
    expect(hasBucket(subStack, 0)).toBe(true);
    expect(subStack[0][0]).toBe(0);
    expect(subStack[0][1]).toBe(-5);
    expect('_top' in subStack[0]).toBe(true);
    expect('_bottom' in subStack[0]).toBe(true);

    // Remove dataset 1 (-5 at x=0): bucket 0 still holds dataset 0 with falsy value 0.
    chart.data.datasets[1].data.shift();
    chart.update('none');
    expect(hasBucket(subStack, 0)).toBe(true);
    expect(subStack[0][0]).toBe(0);
    expect('_top' in subStack[0]).toBe(true);
    expect('_bottom' in subStack[0]).toBe(true);

    // Remove final dataset 0 (0 at x=0): bucket 0 must now be deleted while top-level stack and bucket 1 survive.
    chart.data.datasets[0].data.shift();
    chart.update('none');
    expect(chart._stacks[key]).toBe(subStack);
    expect(hasBucket(subStack, 0)).toBe(false);
    expect(hasBucket(subStack, 1)).toBe(true);
    expect(Object.keys(subStack)).toEqual(['1']);
    expect(chart.scales.y.min).toBe(10);
    expect(chart.scales.y.max).toBe(60);

    // Verify a bucket whose sole remaining entry is null is not prematurely deleted until that entry is removed.
    const nullRemainChart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [
          {label: 'Sole Null', data: [{x: 0, y: null}, {x: 1, y: 5}]},
          {label: 'Positive', data: [{x: 0, y: 12}, {x: 1, y: 15}]},
        ],
      },
      options: {
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', stacked: true, bounds: 'data'},
        },
      },
    });

    const {subStack: nullSub} = getSingleSubStack(nullRemainChart);
    nullRemainChart.data.datasets[1].data.shift();
    nullRemainChart.update('none');
    expect(hasBucket(nullSub, 0)).toBe(true);
    expect(nullSub[0][0]).toBeNull();

    nullRemainChart.data.datasets[0].data.shift();
    nullRemainChart.update('none');
    expect(hasBucket(nullSub, 0)).toBe(false);
    expect(hasBucket(nullSub, 1)).toBe(true);
  });

  it('should rebuild a cleaned bucket cleanly when a previously removed x key is re-inserted', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [
          {label: 'S0', data: [{x: 0, y: 10}, {x: 1, y: 15}, {x: 2, y: 20}]},
          {label: 'S1', data: [{x: 0, y: 20}, {x: 1, y: 25}, {x: 2, y: 30}]},
        ],
      },
      options: {
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', stacked: true, bounds: 'data'},
        },
      },
    });

    const {subStack} = getSingleSubStack(chart);

    chart.data.datasets[0].data.shift();
    chart.data.datasets[1].data.shift();
    chart.update('none');
    expect(hasBucket(subStack, 0)).toBe(false);
    expect(Object.keys(subStack).length).toBe(2);

    // Re-insert x = 0 with new values 40 + 35 = 75.
    chart.data.datasets[0].data.unshift({x: 0, y: 40});
    chart.data.datasets[1].data.unshift({x: 0, y: 35});
    chart.update('none');

    expect(hasBucket(subStack, 0)).toBe(true);
    expect(Object.keys(subStack).length).toBe(3);

    const yScale = chart.scales.y;
    expect(yScale.min).toBe(15);
    expect(yScale.max).toBe(75);
    expect(chart.getDatasetMeta(0).data[0].y).toBeCloseTo(yScale.getPixelForValue(40), 4);
    expect(chart.getDatasetMeta(1).data[0].y).toBeCloseTo(yScale.getPixelForValue(75), 4);
  });

  it('should prune empty buckets when logarithmic scale parses 0 as undefined in stacked sliding windows', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [
          {label: 'LogZero', data: [{x: 0, y: 0}, {x: 1, y: 10}]},
          {label: 'LogPos', data: [{x: 0, y: 5}, {x: 1, y: 15}]},
        ],
      },
      options: {
        animation: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'logarithmic', stacked: true},
        },
      },
    });

    for (let x = 2; x < 52; x++) {
      chart.data.datasets[0].data.push({x, y: 0});
      chart.data.datasets[0].data.shift();
      chart.data.datasets[1].data.push({x, y: 5});
      chart.data.datasets[1].data.shift();
      chart.update('none');
    }

    const {subStack} = getSingleSubStack(chart);
    expect(Object.keys(subStack).length).toBe(2);
    expect(hasBucket(subStack, 0)).toBe(false);
    expect(hasBucket(subStack, 50)).toBe(true);
    expect(hasBucket(subStack, 51)).toBe(true);
  });
});
