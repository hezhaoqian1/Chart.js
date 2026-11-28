describe('P0-3: isNotInOrder NaN and undefined sortedness regression guards', function() {
  const rawWithNaN = [
    {x: 0, y: 10},
    {x: 10, y: 10},
    {x: 20, y: 10},
    {x: 'bad', y: 10},
    {x: 40, y: 500},
    {x: 60, y: 30},
    {x: 100, y: 20}
  ];

  it('should mark meta._sorted false on mid-array NaN x and preserve zoomed Y bounds', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'MidNaNZoom',
          data: rawWithNaN.map(p => ({x: p.x, y: p.y}))
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 30, max: 70},
          y: {type: 'linear'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const meta = chart.getDatasetMeta(0);
    expect(Number.isNaN(meta._parsed[3].x)).toBe(true);
    expect(meta._sorted).toBe(false);
    expect(chart.scales.y.max).toBeGreaterThanOrEqual(500);
  });

  it('should preserve right-half hover hits past a mid-array NaN x', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'MidNaNHover',
          data: rawWithNaN.map(p => ({x: p.x, y: p.y})),
          pointRadius: 4,
          pointHitRadius: 4
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 600}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const meta = chart.getDatasetMeta(0);
    expect(Number.isNaN(meta._parsed[3].x)).toBe(true);
    expect(meta._sorted).toBe(false);

    const pt4 = meta.data[4];
    const evt = {native: null, x: pt4.x, y: pt4.y};
    const pointHits = chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false);
    const nearestHits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false);

    expect(pointHits.length).toBe(1);
    expect(pointHits[0].index).toBe(4);
    expect(nearestHits.length).toBe(1);
    expect(nearestHits[0].index).toBe(4);
  });

  it('should preserve zoomed Y bounds and right-half hover when LogarithmicScale parses 0 to undefined', function() {
    const logData = [
      {x: 1, y: 10},
      {x: 5, y: 10},
      {x: 0, y: 10},
      {x: 20, y: 500},
      {x: 50, y: 30},
      {x: 100, y: 20}
    ];
    const zoomChart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'MidLogZeroUndef',
          data: logData.map(p => ({x: p.x, y: p.y}))
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'logarithmic', min: 10, max: 100},
          y: {type: 'linear'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const zoomMeta = zoomChart.getDatasetMeta(0);
    expect(zoomMeta._parsed[2].x).toBeUndefined();
    expect(zoomChart.scales.y.max).toBeGreaterThanOrEqual(500);
    expect(zoomMeta.controller._drawStart).toBe(0);
    expect(zoomMeta.controller._drawCount).toBe(logData.length);

    zoomChart.update();
    expect(zoomMeta.data[3].skip).toBe(false);
    const zoomPt3 = zoomMeta.data[3];
    const zoomEvt = {native: null, x: zoomPt3.x, y: zoomPt3.y};
    const zoomHits = zoomChart.getElementsAtEventForMode(zoomEvt, 'nearest', {axis: 'xy', intersect: false}, false);
    expect(zoomHits.length).toBe(1);
    expect(zoomHits[0].index).toBe(3);

    const hoverChart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'MidLogZeroHover',
          data: logData.map(p => ({x: p.x, y: p.y})),
          pointRadius: 4,
          pointHitRadius: 4
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'logarithmic', min: 1, max: 100},
          y: {type: 'linear', min: 0, max: 600}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const hoverMeta = hoverChart.getDatasetMeta(0);
    expect(hoverMeta.controller._drawStart).toBe(0);
    expect(hoverMeta.controller._drawCount).toBe(logData.length);

    for (const idx of [1, 3]) {
      const pt = hoverMeta.data[idx];
      const evt = {native: null, x: pt.x, y: pt.y};
      const pointHits = hoverChart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false);
      const nearestHits = hoverChart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false);

      expect(pointHits.length).toBe(1);
      expect(pointHits[0].index).toBe(idx);
      expect(nearestHits.length).toBe(1);
      expect(nearestHits[0].index).toBe(idx);
    }
  });
});
