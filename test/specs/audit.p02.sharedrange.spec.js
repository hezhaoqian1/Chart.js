describe('P0-2: getSharedRange non-shared active hover regression guards', function() {
  function buildDensePoints() {
    // Dense 51 sorted points (x = 0, 2, ..., 100; ~5.5px x-spacing on 300px canvas) with
    // non-active neighbors placed at y = 10 (80px away vertically) so index 25 ({x: 50, y: 50})
    // is the UNIQUE intersecting point at (pts[25].x + 15, pts[25].y) for both 'point' and 'nearest'.
    const denseData = [];
    const indexableHoverHitRadius = [];
    for (let i = 0; i <= 50; ++i) {
      denseData.push({x: i * 2, y: i === 25 ? 50 : 10});
      indexableHoverHitRadius.push(i === 25 ? 25 : 1);
    }
    return {denseData, indexableHoverHitRadius};
  }

  function expectUniqueHitAtOffset(chart, index, offsetX) {
    const pts = chart.getDatasetMeta(0).data;
    const queryX = pts[index].x + offsetX;
    const queryY = pts[index].y;
    expect(pts[index].inRange(queryX, queryY)).toBe(true);

    const evt = {native: null, x: queryX, y: queryY};
    const pointHits = chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false);
    const nearestHits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false);

    expect(pointHits.length).toBe(1);
    expect(pointHits[0].datasetIndex).toBe(0);
    expect(pointHits[0].index).toBe(index);
    expect(nearestHits.length).toBe(1);
    expect(nearestHits[0].datasetIndex).toBe(0);
    expect(nearestHits[0].index).toBe(index);
  }

  it('should not truncate binary search hit window with scriptable pointHoverBackgroundColor and pointHoverHitRadius', function() {
    const {denseData} = buildDensePoints();
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'ScriptableHoverColorWithHoverHitRadius',
          data: denseData,
          pointRadius: 3,
          pointHitRadius: 1,
          pointHoverHitRadius: 25,
          pointHoverBackgroundColor: (ctx) => (ctx.dataIndex === 25 ? 'rgb(255, 0, 0)' : 'rgb(0, 0, 255)')
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    chart.setActiveElements([{datasetIndex: 0, index: 25}]);
    expectUniqueHitAtOffset(chart, 25, 15);
  });

  it('should not truncate binary search hit window with indexable pointHoverHitRadius array', function() {
    const {denseData, indexableHoverHitRadius} = buildDensePoints();
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'IndexableHoverHitRadius',
          data: denseData,
          pointRadius: 3,
          pointHitRadius: 1,
          pointHoverHitRadius: indexableHoverHitRadius
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    chart.setActiveElements([{datasetIndex: 0, index: 25}]);
    expectUniqueHitAtOffset(chart, 25, 15);
  });

  it('should keep hitting a mid-fade point after chart.update() clears _cachedDataOpts', async function() {
    const {denseData, indexableHoverHitRadius} = buildDensePoints();
    let completeResolve = null;
    const waitForComplete = () => new Promise((resolve) => {
      completeResolve = resolve;
    });

    const initialComplete = waitForComplete();
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'MidFadeIndexableHoverHitRadius',
          data: denseData,
          pointRadius: 3,
          pointHitRadius: 1,
          pointHoverHitRadius: indexableHoverHitRadius
        }]
      },
      options: {
        animation: {
          duration: 0,
          onComplete() {
            if (completeResolve) {
              const resolve = completeResolve;
              completeResolve = null;
              resolve();
            }
          }
        },
        animations: {
          hitRadius: {duration: 200}
        },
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
      await initialComplete;

      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;

      // Complete hover-in so pts[25].options.hitRadius genuinely reaches 25
      const hoverComplete = waitForComplete();
      chart.setActiveElements([{datasetIndex: 0, index: 25}]);
      chart.render();
      await hoverComplete;
      expect(pts[25].options.hitRadius).toBe(25);

      // Start animated unhover fade and run chart.update() mid-fade (clears _cachedDataOpts via configure())
      chart.setActiveElements([]);
      expect(meta._st && meta._st.has(pts[25])).toBe(true);
      expect(pts[25].options).not.toBe(meta.controller._sharedOptions);

      chart.update();

      expect(meta._st && meta._st.has(pts[25])).toBe(true);
      expect(pts[25].options).not.toBe(meta.controller._sharedOptions);
      expectUniqueHitAtOffset(chart, 25, 15);
    } finally {
      chart.stop();
    }
  });

  it('should not truncate hit window after scriptable-to-static transition when meta._st is false', function() {
    const {denseData} = buildDensePoints();
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'ScriptableToStaticTransition',
          data: denseData,
          pointRadius: (ctx) => (ctx.dataIndex === 25 ? 25 : 3),
          pointHitRadius: 1
        }]
      },
      options: {
        animation: {duration: 0},
        animations: {
          radius: {duration: 200}
        },
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;
      expect(meta._st).toBe(false);
      expect(pts[25].options.radius).toBe(25);

      // Switch to static pointRadius so _sharedOptions is created while meta._st stays false
      // and pts[25].options.radius begins animating from 25 -> 3.
      chart.data.datasets[0].pointRadius = 3;
      chart.update();

      expect(meta._st).toBe(false);
      expect(meta.controller._sharedOptions).toBeDefined();
      expect(pts[25].options.radius).toBe(25);
      expectUniqueHitAtOffset(chart, 25, 15);
    } finally {
      chart.stop();
    }
  });
});
