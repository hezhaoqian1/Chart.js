describe('Perf S-1 & S-3: default-chart shared range O(log N) hover and XY bounding-box reject', function() {
  function makeSortedPoints(n) {
    const pts = [];
    for (let i = 0; i < n; ++i) {
      pts.push({x: i, y: (i * 17) % 100});
    }
    return pts;
  }

  for (const chartType of ['line', 'scatter']) {
    it('S-1: should keep O(log N) binary search active after hovering default charts without explicit hover colors (' + chartType + ')', function() {
      const chart = window.acquireChart({
        type: chartType,
        data: {
          datasets: [{
            label: 'DefaultHover-' + chartType,
            data: makeSortedPoints(200),
            pointRadius: 3,
            pointHitRadius: 2
          }]
        },
        options: {
          parsing: false,
          normalized: true,
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 200},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 400, height: 200}});

      const meta = chart.getDatasetMeta(0);
      // Trigger Hover #1 so default scriptable hoverBackgroundColor/hoverBorderColor runs.
      chart.setActiveElements([{datasetIndex: 0, index: 100}]);

      const pt = meta.data[100];
      const evt = {x: pt.x, y: pt.y, native: null};
      const spy1 = vi.spyOn(meta.data[1], 'inRange');
      const spy199 = vi.spyOn(meta.data[199], 'inRange');
      const spy1x = vi.spyOn(meta.data[1], 'inXRange');
      try {
        const ptHits = chart.getElementsAtEventForMode(evt, 'point', {intersect: true}, false);
        const nearHits = chart.getElementsAtEventForMode(evt, 'nearest', {intersect: true}, false);
        const xHits = chart.getElementsAtEventForMode(evt, 'x', {intersect: true}, false);

        expect(ptHits.some(item => item.index === 100)).toBe(true);
        expect(nearHits.length).toBe(1);
        expect(nearHits[0].index).toBe(100);
        expect(xHits.some(item => item.index === 100)).toBe(true);
        expect(spy1).not.toHaveBeenCalled();
        expect(spy199).not.toHaveBeenCalled();
        expect(spy1x).not.toHaveBeenCalled();
      } finally {
        spy1.mockRestore();
        spy199.mockRestore();
        spy1x.mockRestore();
      }
    });
  }

  it('S-1: should keep O(log N) and hit accurately with scriptable pointHoverHitRadius', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'ScriptableHoverHit',
          data: makeSortedPoints(200),
          pointRadius: 2,
          pointHitRadius: 1,
          pointHoverHitRadius: (ctx) => ctx.dataIndex === 100 ? 25 : 1
        }]
      },
      options: {
        parsing: false,
        normalized: true,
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

    const pt = meta.data[100];
    const spy1 = vi.spyOn(meta.data[1], 'inRange');
    const spy199 = vi.spyOn(meta.data[199], 'inRange');
    try {
      const hits = chart.getElementsAtEventForMode(
        {x: pt.x + 20, y: pt.y, native: null},
        'point',
        {intersect: true},
        false
      );
      expect(hits.some(item => item.index === 100)).toBe(true);
      expect(spy1).not.toHaveBeenCalled();
      expect(spy199).not.toHaveBeenCalled();
    } finally {
      spy1.mockRestore();
      spy199.mockRestore();
    }
  });

  it('S-3: should reject distant unsorted scatter points via XY bbox while preserving prototype inRange spy fallback', function() {
    const data = [];
    for (let i = 0; i < 200; ++i) {
      data.push({x: ((i * 73) % 200), y: ((i * 37) % 100)});
    }
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'UnsortedScatter',
          data,
          pointRadius: 3,
          pointHitRadius: 2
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
    expect(meta._sorted).toBe(false);
    const target = meta.data[100];
    // Find a far interior element (index > 0) well outside range of target.
    let farIdx = 1;
    for (let i = 1; i < meta.data.length; ++i) {
      if (Math.abs(meta.data[i].x - target.x) > 30 && Math.abs(meta.data[i].y - target.y) > 30) {
        farIdx = i;
        break;
      }
    }

    const evt = {x: target.x, y: target.y, native: null};
    const farSpy = vi.spyOn(meta.data[farIdx], 'inRange');
    try {
      const hits = chart.getElementsAtEventForMode(evt, 'point', {intersect: true}, false);
      expect(hits.some(item => item.index === 100)).toBe(true);
      expect(farSpy).not.toHaveBeenCalled();
    } finally {
      farSpy.mockRestore();
    }

    // Prototype spy disables fast path and visits all elements.
    const protoSpy = vi.spyOn(Chart.elements.PointElement.prototype, 'inRange');
    try {
      const hits = chart.getElementsAtEventForMode(evt, 'point', {intersect: true}, false);
      expect(hits.some(item => item.index === 100)).toBe(true);
      expect(protoSpy.mock.calls.length).toBe(200);
    } finally {
      protoSpy.mockRestore();
    }
  });

  it('S-3: should skip vertically distant points inside a sorted X-band and skip zero-radius datasets in O(1)', function() {
    const data = [];
    for (let i = 0; i < 200; ++i) {
      data.push({x: 50, y: i / 2});
    }
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'VerticalBand',
          data,
          pointRadius: 2,
          pointHitRadius: 1
        }]
      },
      options: {
        parsing: false,
        normalized: true,
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    const meta = chart.getDatasetMeta(0);
    const target = meta.data[100];
    const farSpy = vi.spyOn(meta.data[1], 'inRange');
    try {
      const hits = chart.getElementsAtEventForMode(
        {x: target.x, y: target.y, native: null},
        'point',
        {intersect: true},
        false
      );
      expect(hits.some(item => item.index === 100)).toBe(true);
      expect(farSpy).not.toHaveBeenCalled();
    } finally {
      farSpy.mockRestore();
    }

    // Zero radius + zero hitRadius must skip in O(1) without calling inRange.
    chart.data.datasets[0].pointRadius = 0;
    chart.data.datasets[0].pointHitRadius = 0;
    chart.update();
    const zeroSpy = vi.spyOn(meta.data[100], 'inRange');
    try {
      const hits = chart.getElementsAtEventForMode(
        {x: target.x, y: target.y, native: null},
        'point',
        {intersect: true},
        false
      );
      expect(hits.length).toBe(0);
      expect(zeroSpy).not.toHaveBeenCalled();
    } finally {
      zeroSpy.mockRestore();
    }
  });

  it('S-3: should preserve orthogonal x/y/nearest/dataset modes and edge values (empty, negative radius, NaN)', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [
          {
            label: 'Mixed',
            data: [
              {x: 50, y: 10},
              {x: 10, y: 90},
              {x: NaN, y: 50},
              {x: 50, y: 90}
            ],
            pointRadius: 5,
            pointHitRadius: 0
          },
          {
            label: 'Empty',
            data: []
          },
          {
            label: 'NegRadius',
            data: [{x: 80, y: 20}],
            pointRadius: -10,
            pointHitRadius: 0
          }
        ]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    const meta = chart.getDatasetMeta(0);
    const p0 = meta.data[0];
    const p3 = meta.data[3];
    const negPt = chart.getDatasetMeta(2).data[0];

    // Negative radius still has |radius| = 10 in PointElement.inRange -> hits at dx = 8
    const negHits = chart.getElementsAtEventForMode({x: negPt.x + 8, y: negPt.y, native: null}, 'point', {intersect: true}, false);
    expect(negHits.some(h => h.datasetIndex === 2 && h.index === 0)).toBe(true);

    // mode: 'x' must NOT filter by Y -> hits BOTH p0 (x=50, y=10) and p3 (x=50, y=90)
    const xHits = chart.getElementsAtEventForMode({x: p0.x, y: p0.y, native: null}, 'x', {intersect: true}, false);
    expect(xHits.filter(h => h.datasetIndex === 0).map(h => h.index).sort((a, b) => a - b)).toEqual([0, 3]);

    // mode: 'y' must NOT filter by X -> hits BOTH p1 (x=10, y=90) and p3 (x=50, y=90)
    const yHits = chart.getElementsAtEventForMode({x: p3.x, y: p3.y, native: null}, 'y', {intersect: true}, false);
    expect(yHits.filter(h => h.datasetIndex === 0).map(h => h.index).sort((a, b) => a - b)).toEqual([1, 3]);

    // Parity against useFinalPosition = true oracle across modes
    const evt = {x: p0.x + 3, y: p0.y + 3, native: null};
    for (const cfg of [
      ['nearest', {intersect: false, axis: 'xy'}],
      ['dataset', {intersect: true}],
      ['index', {intersect: true, axis: 'x'}]
    ]) {
      const live = chart.getElementsAtEventForMode(evt, cfg[0], cfg[1], false).map(h => h.datasetIndex + ':' + h.index);
      const oracle = chart.getElementsAtEventForMode(evt, cfg[0], cfg[1], true).map(h => h.datasetIndex + ':' + h.index);
      expect(live).toEqual(oracle);
    }
  });
});
