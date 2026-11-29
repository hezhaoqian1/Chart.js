describe('NEW-1 & NEW-8: getSortedScale stale zoomed pixels and mid-animation ordering regression guards', function() {
  function makePoints(start, count, y) {
    const data = [];
    for (let i = 0; i < count; ++i) {
      data.push({x: start + i, y});
    }
    return data;
  }

  function expectSingleHit(hits, datasetIndex, index) {
    expect(hits.length).toBe(1);
    expect(hits[0].datasetIndex).toBe(datasetIndex);
    expect(hits[0].index).toBe(index);
  }

  function expectModeHits(chart, pt, datasetIndex, index) {
    const evt = {native: null, x: pt.x, y: pt.y};
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false), datasetIndex, index);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false), datasetIndex, index);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'x', intersect: false}, false), datasetIndex, index);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false), datasetIndex, index);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'x', {intersect: true}, false), datasetIndex, index);
  }

  it('NEW-1: should hit visible zoomed point after partial data replacement on line and scatter charts', function() {
    for (const chartType of ['line', 'scatter']) {
      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: `ZoomedPartial-${chartType}`,
            data: makePoints(0, 20, 2)
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 10, max: 15},
            y: {type: 'linear', min: 0, max: 10}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      chart.data.datasets[0].data = makePoints(10, 20, 5);
      chart.update();

      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;
      const pt4 = pts[4];
      expect(meta._sorted).toBe(true);
      expect(pt4.inRange(pt4.x, pt4.y)).toBe(true);
      expect(pt4.x).toBeGreaterThan(pts[6].x);

      const evt = {native: null, x: pt4.x, y: pt4.y};
      const pointHits = chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false);
      const nearestHits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false);
      const xHits = chart.getElementsAtEventForMode(evt, 'x', {intersect: true}, false);
      const datasetHits = chart.getElementsAtEventForMode(evt, 'dataset', {axis: 'xy', intersect: true}, false);

      expectSingleHit(pointHits, 0, 4);
      expectSingleHit(nearestHits, 0, 4);
      expect(xHits.some((item) => item.datasetIndex === 0 && item.index === 4)).toBe(true);
      expect(datasetHits.length).toBe(20);
      expect(datasetHits[4].datasetIndex).toBe(0);
      expect(datasetHits[4].index).toBe(4);
    }
  });

  it('NEW-1: should hit distance-0 point on dataset 1 in 2-dataset nearest (axis: xy, intersect: false) after zoomed partial update', function() {
    for (const chartType of ['line', 'scatter']) {
      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: `NearNeighbor-${chartType}`,
            data: [{x: 10, y: 6}, {x: 14, y: 6}, {x: 15, y: 6}]
          }, {
            label: `ZoomedReplaced-${chartType}`,
            data: makePoints(0, 20, 2)
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 10, max: 15},
            y: {type: 'linear', min: 0, max: 10}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      chart.data.datasets[1].data = makePoints(10, 20, 5);
      chart.update();

      const ds0Pt = chart.getDatasetMeta(0).data[1];
      const ds1Pts = chart.getDatasetMeta(1).data;
      const ds1Pt4 = ds1Pts[4];
      expect(Math.abs(ds0Pt.y - ds1Pt4.y)).toBeLessThan(Math.abs(ds1Pts[5].x - ds1Pt4.x));

      const evt = {native: null, x: ds1Pt4.x, y: ds1Pt4.y};
      const nearestHits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false);
      expectSingleHit(nearestHits, 1, 4);
    }
  });

  it('NEW-8A: should hit index 2 synchronously while x pixels remain ascending after animated scales.x.reverse = true', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'AnimatedReverse',
          data: makePoints(0, 20, 5)
        }]
      },
      options: {
        animation: {duration: 0},
        animations: {
          x: {duration: 200}
        },
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', min: 0, max: 10}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      chart.stop();
      chart.update('none');

      chart.options.scales.x.reverse = true;
      chart.update();

      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;
      expect(chart.scales.x._reversePixels).toBe(true);
      expect(pts[0].x).toBeLessThan(pts[19].x);
      expect(pts[2].inRange(pts[2].x, pts[2].y)).toBe(true);

      const evt = {native: null, x: pts[2].x, y: pts[2].y};
      const pointHits = chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false);
      const nearestIntersect = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false);
      const nearestX = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'x', intersect: false}, false);
      const nearestXY = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false);
      const datasetHits = chart.getElementsAtEventForMode(evt, 'dataset', {axis: 'xy', intersect: true}, false);

      expectSingleHit(pointHits, 0, 2);
      expectSingleHit(nearestIntersect, 0, 2);
      expectSingleHit(nearestX, 0, 2);
      expectSingleHit(nearestXY, 0, 2);
      expect(datasetHits.length).toBe(20);
      expect(datasetHits[2].datasetIndex).toBe(0);
      expect(datasetHits[2].index).toBe(2);
    } finally {
      chart.stop();
    }
  });

  it('NEW-8A: should hit dataset 1 index 2 in 2-dataset nearest (axis: xy, intersect: false) after animated scales.x.reverse = true', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'ReverseAnchor',
          data: [{x: 2, y: 6}, {x: 19, y: 6}]
        }, {
          label: 'ReverseTarget',
          data: makePoints(0, 20, 5)
        }]
      },
      options: {
        animation: {duration: 0},
        animations: {
          x: {duration: 200}
        },
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', min: 0, max: 10}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      chart.stop();
      chart.update('none');

      chart.options.scales.x.reverse = true;
      chart.update();

      const ds0Pt0 = chart.getDatasetMeta(0).data[0];
      const ds1Pts = chart.getDatasetMeta(1).data;
      expect(chart.scales.x._reversePixels).toBe(true);
      expect(ds1Pts[0].x).toBeLessThan(ds1Pts[19].x);
      expect(Math.abs(ds0Pt0.y - ds1Pts[2].y)).toBeLessThan(Math.abs(ds1Pts[18].x - ds1Pts[2].x));

      const evt = {native: null, x: ds1Pts[2].x, y: ds1Pts[2].y};
      const nearestHits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false);
      expectSingleHit(nearestHits, 1, 2);
    } finally {
      chart.stop();
    }
  });

  it('NEW-8B: should hit index 4 synchronously during animated unsorted-to-sorted transition with ascending endpoints', function() {
    const swapped = [];
    for (let i = 0; i < 20; ++i) {
      const x = i === 4 ? 15 : (i === 15 ? 4 : i);
      swapped.push({x, y: 5});
    }

    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'UnsortedToSorted',
          data: swapped
        }]
      },
      options: {
        animation: {duration: 0},
        animations: {
          x: {duration: 200}
        },
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', min: 0, max: 10}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      chart.stop();
      chart.update('none');

      chart.data.datasets[0].data = makePoints(0, 20, 5);
      chart.update();

      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;
      expect(meta._sorted).toBe(true);
      expect(pts[0].x).toBeLessThan(pts[19].x);
      expect(pts[4].x).toBeGreaterThan(pts[15].x);
      expect(pts[4].inRange(pts[4].x, pts[4].y)).toBe(true);

      const evt = {native: null, x: pts[4].x, y: pts[4].y};
      const pointHits = chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false);
      const nearestIntersect = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false);
      const nearestXY = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false);

      expectSingleHit(pointHits, 0, 4);
      expectSingleHit(nearestIntersect, 0, 4);
      expectSingleHit(nearestXY, 0, 4);
    } finally {
      chart.stop();
    }
  });

  it('NEW-8C: should hit index 10 synchronously during animated 10-to-20 sorted array growth', function() {
    const initial = [];
    for (let i = 0; i < 10; ++i) {
      initial.push({x: i * 10, y: 4});
    }
    const grown = [];
    for (let i = 0; i < 20; ++i) {
      grown.push({x: i * 5, y: i < 10 ? 4 : 5});
    }

    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'AnimatedGrowth',
          data: initial,
          pointRadius: 3,
          pointHitRadius: 1
        }]
      },
      options: {
        animation: {duration: 0},
        animations: {
          x: {duration: 200}
        },
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', min: 0, max: 10}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    try {
      chart.stop();
      chart.update('none');

      chart.data.datasets[0].data = grown;
      chart.update();

      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;
      expect(meta._sorted).toBe(true);
      expect(pts.length).toBe(20);
      expect(pts[0].x).toBeLessThan(pts[19].x);
      expect(pts[9].x).toBeGreaterThan(pts[10].x);
      expect(pts[10].inRange(pts[10].x, pts[10].y)).toBe(true);

      const evt = {native: null, x: pts[10].x, y: pts[10].y};
      const pointHits = chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false);
      const nearestIntersect = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false);
      const nearestXY = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false);

      expectSingleHit(pointHits, 0, 10);
      expectSingleHit(nearestIntersect, 0, 10);
      expectSingleHit(nearestXY, 0, 10);
    } finally {
      chart.stop();
    }
  });

  it('NEW-8D: should hit index 2 after chart.stop() cancels animated reverse mid-flight and restore fast path after update(none)', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'StoppedAnimatedReverse',
          data: makePoints(0, 20, 5)
        }]
      },
      options: {
        animation: {duration: 0},
        animations: {
          x: {duration: 200}
        },
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', min: 0, max: 10}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      chart.stop();
      chart.update('none');

      chart.options.scales.x.reverse = true;
      chart.update();
      chart.stop();

      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;
      expect(chart.scales.x._reversePixels).toBe(true);
      expect(pts[0].x).toBeLessThan(pts[19].x);
      expect(pts[2].inRange(pts[2].x, pts[2].y)).toBe(true);

      expectModeHits(chart, pts[2], 0, 2);

      chart.update('none');

      expect(pts[0].x).toBeGreaterThan(pts[19].x);
      expect(pts[2].inRange(pts[2].x, pts[2].y)).toBe(true);
      expect(meta._ax).toBeFalsy();
      expectModeHits(chart, pts[2], 0, 2);
    } finally {
      chart.stop();
    }
  });

  it('NEW-8E: should not leak destroyed chart into Chart.animator._charts via has() or stop()', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'AnimatorNoLeak',
          data: makePoints(0, 5, 5)
        }]
      },
      options: {
        animation: false,
        responsive: false
      }
    }, {canvas: {width: 200, height: 150}});

    chart.destroy();
    expect(Chart.animator._charts.has(chart)).toBe(false);
    expect(Chart.animator.has(chart)).toBe(false);
    expect(Chart.animator._charts.has(chart)).toBe(false);
    chart.stop();
    expect(Chart.animator._charts.has(chart)).toBe(false);
  });

  it('NEW-8F: should mark _ax = 2 and preserve hits when Chart.animator.stop(chart) is called directly', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'DirectAnimatorStop',
          data: makePoints(0, 20, 5)
        }]
      },
      options: {
        animation: {duration: 0},
        animations: {
          x: {duration: 200}
        },
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', min: 0, max: 10}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      chart.stop();
      chart.update('none');

      chart.options.scales.x.reverse = true;
      chart.update();
      Chart.animator.stop(chart);

      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;
      expect(meta._ax).toBe(2);
      expect(Chart.animator.has(chart)).toBe(false);
      expect(pts[0].x).toBeLessThan(pts[19].x);
      expectModeHits(chart, pts[2], 0, 2);
    } finally {
      chart.stop();
    }
  });

  it('NEW-8G: should lazily clear _ax from 1 to 0 after normal animation completion', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'NormalAnimComplete',
          data: makePoints(0, 20, 5)
        }]
      },
      options: {
        animation: {duration: 0},
        animations: {
          x: {duration: 200}
        },
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', min: 0, max: 10}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      chart.stop();
      chart.update('none');

      chart.options.scales.x.reverse = true;
      chart.update();

      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;
      expect(meta._ax).toBe(1);
      expect(Chart.animator.has(chart)).toBe(true);

      Chart.animator._update(Date.now() + 1000);
      Chart.animator._update(Date.now() + 1000);

      expect(Chart.animator.has(chart)).toBe(false);
      expect(pts[0].x).toBeGreaterThan(pts[19].x);
      expectModeHits(chart, pts[2], 0, 2);
      expect(meta._ax).toBe(0);
    } finally {
      chart.stop();
    }
  });
});
