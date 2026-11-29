describe('P1: activePointRange mid-fade hover shrink regression guards', function() {
  function buildDensePoints(indexAxis) {
    // 51 sorted points (~5px spacing on 300x300 canvas); non-25 points sit far off on the value axis
    // so index 25 ({50, 50}) is the unique intersecting point 20px away along the index axis.
    const data = [];
    for (let i = 0; i <= 50; ++i) {
      data.push(indexAxis === 'y'
        ? {x: i === 25 ? 50 : 10, y: i * 2}
        : {x: i * 2, y: i === 25 ? 50 : 10});
    }
    return data;
  }

  function finishAnimations() {
    const finishTime = Date.now() + 2000;
    // First tick completes active animations; second tick drains completed items and clears running state.
    Chart.animator._update(finishTime);
    Chart.animator._update(finishTime);
  }

  function expectSingleHit(hits, datasetIndex, index) {
    expect(hits.length).toBe(1);
    expect(hits[0].datasetIndex).toBe(datasetIndex);
    expect(hits[0].index).toBe(index);
  }

  function createHoverShrinkChart(chartType, indexAxis) {
    return window.acquireChart({
      type: chartType,
      data: {
        datasets: [{
          label: `HoverShrink-${chartType}-${indexAxis}`,
          data: buildDensePoints(indexAxis),
          borderColor: 'red',
          backgroundColor: 'blue',
          pointHoverBorderColor: 'red',
          pointHoverBackgroundColor: 'blue',
          pointRadius: 3,
          pointHitRadius: 1,
          pointHoverRadius: 25
        }]
      },
      options: {
        indexAxis,
        animation: {duration: 0},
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
    }, {canvas: {width: 300, height: 300}});
  }

  function runMidFadeShrinkCase(chartType, indexAxis) {
    const chart = createHoverShrinkChart(chartType, indexAxis);

    try {
      finishAnimations();

      const meta = chart.getDatasetMeta(0);
      const el25 = meta.data[25];

      // Deterministically complete hover-in so el25.options.radius reaches 25.
      chart.setActiveElements([{datasetIndex: 0, index: 25}]);
      chart.render();
      finishAnimations();
      expect(el25.options.radius).toBe(25);
      expect(Chart.animator.has(chart)).toBe(false);

      // Lower pointHoverRadius, update shared options, and hover index 0 so el25 enters shrink
      // animation (radius still 25) while _cachedDataOpts['point-active'] has radius 4.
      chart.data.datasets[0].pointHoverRadius = 4;
      chart.update();
      chart.setActiveElements([{datasetIndex: 0, index: 0}]);

      expect(meta._sorted).toBe(true);
      expect(meta._ax).toBeFalsy();
      expect(meta.iScale.axis).toBe(indexAxis);
      expect(meta.controller._sharedOptions.hoverRadius).toBe(4);
      expect(meta.controller._cachedDataOpts['point-active'].radius).toBe(4);
      expect(meta._st && meta._st.has(el25)).toBe(true);
      expect(el25.options.radius).toBe(25);

      const queryX = indexAxis === 'x' ? el25.x + 20 : el25.x;
      const queryY = indexAxis === 'y' ? el25.y + 20 : el25.y;
      expect(el25.inRange(queryX, queryY)).toBe(true);

      const evt = {native: null, x: queryX, y: queryY};
      expectSingleHit(chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false), 0, 25);
      expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false), 0, 25);

      const axisHits = chart.getElementsAtEventForMode(evt, indexAxis, {intersect: true}, false);
      expect(axisHits.some((item) => item.datasetIndex === 0 && item.index === 25)).toBe(true);
    } finally {
      chart.stop();
    }
  }

  it('should hit mid-fade shrinking hovered point after lowering pointHoverRadius on line and scatter charts', function() {
    for (const chartType of ['line', 'scatter']) {
      runMidFadeShrinkCase(chartType, 'x');
    }
  });

  it('should hit mid-fade shrinking hovered point vertically on indexAxis: "y" charts', function() {
    for (const chartType of ['line', 'scatter']) {
      runMidFadeShrinkCase(chartType, 'y');
    }
  });

  it('should preserve O(log N) binary search with static shared hover options and 1 hovered point', function() {
    const data = [];
    for (let i = 0; i < 200; ++i) {
      data.push({x: i, y: i === 100 ? 50 : 10});
    }

    for (const chartType of ['line', 'scatter']) {
      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: `FastPathGuard-${chartType}`,
            data: data.map((p) => ({x: p.x, y: p.y})),
            borderColor: 'red',
            backgroundColor: 'blue',
            pointHoverBorderColor: 'red',
            pointHoverBackgroundColor: 'blue',
            pointRadius: 3,
            pointHitRadius: 1,
            pointHoverRadius: 8
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 200},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 400, height: 200}});

      const meta = chart.getDatasetMeta(0);
      chart.setActiveElements([{datasetIndex: 0, index: 100}]);

      expect(meta._sorted).toBe(true);
      expect(meta._ax).toBeFalsy();
      expect(meta._st && meta._st.size).toBe(1);
      expect(Boolean(meta.controller._cachedDataOpts['point-active'])).toBe(true);

      // Spy on distant interior endpoints (not data[0], which is checked by isDefaultPointHit).
      const spy1 = vi.spyOn(meta.data[1], 'inRange');
      const spy199 = vi.spyOn(meta.data[199], 'inRange');
      const spy1X = vi.spyOn(meta.data[1], 'inXRange');
      const spy199X = vi.spyOn(meta.data[199], 'inXRange');

      try {
        const pt100 = meta.data[100];
        const evt = {native: null, x: pt100.x + 2, y: pt100.y};

        expectSingleHit(chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false), 0, 100);
        expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false), 0, 100);
        const xHits = chart.getElementsAtEventForMode(evt, 'x', {intersect: true}, false);
        expect(xHits.some((item) => item.datasetIndex === 0 && item.index === 100)).toBe(true);

        expect(spy1).not.toHaveBeenCalled();
        expect(spy199).not.toHaveBeenCalled();
        expect(spy1X).not.toHaveBeenCalled();
        expect(spy199X).not.toHaveBeenCalled();
      } finally {
        spy1.mockRestore();
        spy199.mockRestore();
        spy1X.mockRestore();
        spy199X.mockRestore();
      }
    }
  });
});
