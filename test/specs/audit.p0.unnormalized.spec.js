describe('P0/P1: parsing: false without normalized: true interaction and getSortedBounds guards', function() {
  function expectSingleHit(hits, datasetIndex, index) {
    expect(hits.length).toBe(1);
    expect(hits[0].datasetIndex).toBe(datasetIndex);
    expect(hits[0].index).toBe(index);
  }

  it('P0-1A: should hit points after interior null/NaN x on parsing: false (without normalized: true) in point and nearest xy modes', function() {
    for (const chartType of ['scatter', 'line']) {
      for (const badX of [null, NaN, undefined]) {
        const chart = window.acquireChart({
          type: chartType,
          data: {
            datasets: [{
              label: `InteriorGap-${chartType}-${String(badX)}`,
              data: [
                {x: 0, y: 10},
                {x: 10, y: 10},
                {x: badX, y: null},
                {x: 50, y: 10},
                {x: 100, y: 10}
              ]
            }]
          },
          options: {
            animation: false,
            responsive: false,
            parsing: false,
            scales: {
              x: {type: 'linear', min: 0, max: 100},
              y: {type: 'linear', min: 0, max: 100}
            }
          }
        }, {canvas: {width: 300, height: 200}});

        const pt4 = chart.getDatasetMeta(0).data[4];
        const evt = {native: null, x: pt4.x, y: pt4.y};
        expectSingleHit(chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false), 0, 4);
        expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false), 0, 4);
      }
    }
  });

  it('P0-1B: should hit distance-0 point on dataset 1 after interior null/NaN x in 2-dataset searchNearestXY (intersect: false)', function() {
    for (const reverse of [false, true]) {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'Anchor',
            data: [{x: 0, y: 10}, {x: 100, y: 20}]
          }, {
            label: 'WithInteriorNull',
            data: [
              {x: 0, y: 10},
              {x: 10, y: 10},
              {x: null, y: null},
              {x: 50, y: 10},
              {x: 100, y: 10}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: false,
          scales: {
            x: {type: 'linear', min: 0, max: 100, reverse},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const pt4 = chart.getDatasetMeta(1).data[4];
      const evt = {native: null, x: pt4.x, y: pt4.y};
      expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false), 1, 4);
    }
  });

  it('P0-1C: should compute exact zoomed y scale bounds when parsing: false (without normalized: true) has interior NaN or null x', function() {
    const nanChart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'InteriorNaN',
          data: [
            {x: 0, y: 10},
            {x: 10, y: 10},
            {x: NaN, y: 10},
            {x: 50, y: 500},
            {x: 100, y: 10}
          ]
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {type: 'linear', min: 30, max: 70},
          y: {type: 'linear'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    expect(nanChart.scales.y.max).toBeGreaterThanOrEqual(500);

    const negNullChart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'InteriorNullNegBounds',
          data: [
            {x: -100, y: 10},
            {x: -80, y: 10},
            {x: null, y: null},
            {x: -50, y: 500},
            {x: -10, y: 10}
          ]
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {type: 'linear', min: -70, max: -30},
          y: {type: 'linear'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    expect(negNullChart.scales.y.max).toBeGreaterThanOrEqual(500);
  });

  it('P1-1: should hit unsorted 2D scatter points and compute zoomed y bounds on parsing: false without normalized: true', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'Unsorted2D',
          data: [
            {x: 0, y: 10},
            {x: 80, y: 50},
            {x: 20, y: 50},
            {x: 100, y: 10}
          ]
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const pt2 = chart.getDatasetMeta(0).data[2];
    const evt = {native: null, x: pt2.x, y: pt2.y};
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false), 0, 2);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false), 0, 2);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false), 0, 2);

    const zoomedChart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'UnsortedZoomed',
          data: [
            {x: 0, y: 10},
            {x: 80, y: 10},
            {x: 20, y: 400},
            {x: 100, y: 10}
          ]
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {type: 'linear', min: 10, max: 30},
          y: {type: 'linear'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    expect(zoomedChart.scales.y.max).toBeGreaterThanOrEqual(400);
  });

  it('P1-2: should hit scatter points in axis: x intersect: true modes on unnormalized parsing: false data', function() {
    const cases = [
      [
        {x: 0, y: 10},
        {x: 10, y: 10},
        {x: null, y: null},
        {x: 50, y: 10},
        {x: 100, y: 10}
      ],
      [
        {x: 0, y: 10},
        {x: 80, y: 50},
        {x: 20, y: 50},
        {x: 100, y: 10}
      ]
    ];
    const targetIndices = [4, 2];

    for (let c = 0; c < cases.length; ++c) {
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: `ScatterAxisX-${c}`,
            data: cases[c]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          parsing: false,
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const idx = targetIndices[c];
      const pt = chart.getDatasetMeta(0).data[idx];
      const evt = {native: null, x: pt.x, y: pt.y};
      expectSingleHit(chart.getElementsAtEventForMode(evt, 'point', {axis: 'x', intersect: true}, false), 0, idx);
      expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'x', intersect: true}, false), 0, idx);
      expectSingleHit(chart.getElementsAtEventForMode(evt, 'index', {axis: 'x', intersect: true}, false), 0, idx);
    }
  });

  it('P1-3: should refresh unnormalized state immediately when chart.options is replaced or normalized toggles dynamically', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'DynamicNormalized',
          data: [
            {x: 0, y: 10},
            {x: 20, y: 10},
            {x: 50, y: 10},
            {x: 100, y: 10}
          ]
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        scales: {
          x: {type: 'linear', min: 10, max: 30},
          y: {type: 'linear'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    // Replace chart.options with normalized: false and supply unsorted data
    chart.options = {
      animation: false,
      responsive: false,
      parsing: false,
      normalized: false,
      scales: {
        x: {type: 'linear', min: 10, max: 30},
        y: {type: 'linear'}
      }
    };
    chart.data.datasets[0].data = [
      {x: 0, y: 10},
      {x: 80, y: 10},
      {x: 20, y: 400},
      {x: 100, y: 10}
    ];
    chart.update();

    expect(chart.scales.y.max).toBeGreaterThanOrEqual(400);
    const pt2 = chart.getDatasetMeta(0).data[2];
    const evt = {native: null, x: pt2.x, y: pt2.y};
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false), 0, 2);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false), 0, 2);
  });

  it('P1-4: should hit unsorted bars and !intersect modes on parsing: false without normalized: true', function() {
    const xs = [0, 100, 50, 10, 90, 20, 80, 30, 70, 40, 60, 5, 95, 15, 85, 25, 75, 35, 65, 45];
    const chart = window.acquireChart({
      type: 'bar',
      data: {
        datasets: [{
          label: 'UnsortedBars',
          data: xs.map((x, i) => ({x, y: 10 + (i % 5)})),
          barThickness: 4
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 20}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    const el = chart.getDatasetMeta(0).data[2]; // x = 50
    const evt = {native: null, x: el.x, y: (el.y + el.base) / 2};
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'point', {axis: 'x', intersect: true}, false), 0, 2);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'x', intersect: true}, false), 0, 2);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'x', intersect: false}, false), 0, 2);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'x', {intersect: true}, false), 0, 2);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'x', {intersect: false}, false), 0, 2);
    expectSingleHit(chart.getElementsAtEventForMode(evt, 'index', {intersect: false}, false), 0, 2);
  });

  it('should preserve O(log N) binary search fast path when parsing: false AND normalized: true are both set', function() {
    const data = [];
    for (let i = 0; i < 200; ++i) {
      data.push({x: i, y: i === 100 ? 50 : 10});
    }

    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'NormalizedFast',
          data
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: false,
        normalized: true,
        scales: {
          x: {type: 'linear', min: 0, max: 200},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    const meta = chart.getDatasetMeta(0);
    const spy1 = vi.spyOn(meta.data[1], 'inRange');
    const spy199 = vi.spyOn(meta.data[199], 'inRange');
    const centerSpy1 = vi.spyOn(meta.data[1], 'getCenterPoint');
    const centerSpy199 = vi.spyOn(meta.data[199], 'getCenterPoint');

    try {
      const pt100 = meta.data[100];
      const evt = {native: null, x: pt100.x, y: pt100.y};
      expectSingleHit(chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false), 0, 100);
      expectSingleHit(chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false), 0, 100);
      expect(spy1).not.toHaveBeenCalled();
      expect(spy199).not.toHaveBeenCalled();
      expect(centerSpy1).not.toHaveBeenCalled();
      expect(centerSpy199).not.toHaveBeenCalled();
    } finally {
      spy1.mockRestore();
      spy199.mockRestore();
      centerSpy1.mockRestore();
      centerSpy199.mockRestore();
    }
  });
});
