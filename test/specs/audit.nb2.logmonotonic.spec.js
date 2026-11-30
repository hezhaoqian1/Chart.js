describe('Audit NB2 (P0/P1): LogarithmicScale non-monotonic pixels with parsing:false and normalized:true', function() {
  function acquireLogChart(data, extraXScale) {
    return window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'LogNonMonotonic',
          data,
          pointRadius: 5,
          pointHitRadius: 2
        }]
      },
      options: {
        parsing: false,
        normalized: true,
        animation: false,
        responsive: false,
        scales: {
          x: Object.assign({type: 'logarithmic', min: 1, max: 100}, extraXScale),
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 400, height: 200}});
  }

  for (const reverse of [false, true]) {
    it(`NB2-1: should hit x=0 and x=1 points in point, x, and nearest(xy) modes when x includes 0 and values < min (reverse: ${reverse})`, function() {
      const data = [
        {x: 0, y: 50},
        {x: 0.001, y: 50},
        {x: 0.01, y: 50},
        {x: 0.1, y: 50},
        {x: 1, y: 50},
        {x: 10, y: 50},
        {x: 100, y: 50}
      ];
      const chart = acquireLogChart(data, {reverse});
      const pts = chart.getDatasetMeta(0).data;

      // Pixel array is non-monotonic because getPixelForValue(0) maps to this.min while 0.001..0.1 map past min.
      expect(pts[0].x).toBeCloseTo(pts[4].x, 4);
      if (reverse) {
        expect(pts[1].x).toBeGreaterThan(pts[0].x);
      } else {
        expect(pts[1].x).toBeLessThan(pts[0].x);
      }

      const evt = {x: pts[0].x, y: pts[0].y, native: null};
      const pointHits = chart.getElementsAtEventForMode(evt, 'point', {intersect: true}, false);
      const xHits = chart.getElementsAtEventForMode(evt, 'x', {intersect: true}, false);
      const nearestHits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false);

      expect(pointHits.some(item => item.index === 0)).toBe(true);
      expect(pointHits.some(item => item.index === 4)).toBe(true);
      expect(xHits.some(item => item.index === 0)).toBe(true);
      expect(xHits.some(item => item.index === 4)).toBe(true);
      expect(nearestHits.some(item => item.index === 0)).toBe(true);
      expect(nearestHits.some(item => item.index === 4)).toBe(true);
    });
  }

  it('NB2-2: should handle negative leading x on LogarithmicScale without missing positive points', function() {
    const data = [
      {x: -5, y: 50},
      {x: 1, y: 50},
      {x: 10, y: 50},
      {x: 100, y: 50}
    ];
    const chart = acquireLogChart(data, {});
    const pts = chart.getDatasetMeta(0).data;

    expect(Number.isNaN(pts[0].x)).toBe(true);
    const evt = {x: pts[2].x, y: pts[2].y, native: null};
    const hits = chart.getElementsAtEventForMode(evt, 'point', {intersect: true}, false);
    expect(hits.length).toBe(1);
    expect(hits[0].index).toBe(2);
  });

  it('NB2-3: should keep accurate hits on strictly positive normalized LogarithmicScale data', function() {
    const data = [
      {x: 0.1, y: 50},
      {x: 1, y: 50},
      {x: 10, y: 50},
      {x: 100, y: 50}
    ];
    const chart = acquireLogChart(data, {});
    const pts = chart.getDatasetMeta(0).data;

    const evt = {x: pts[2].x, y: pts[2].y, native: null};
    const hits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false);
    expect(hits.length).toBe(1);
    expect(hits[0].index).toBe(2);
  });

  it('NB2-4: should hit x=0 without explicit scale.min when auto min exceeds positive values between 0 and min', function() {
    const data = [
      {x: 0, y: 50},
      {x: 0.5, y: 50},
      {x: 10, y: 50}
    ];
    const chart = acquireLogChart(data, {min: undefined, max: undefined});
    const pts = chart.getDatasetMeta(0).data;

    expect(pts[1].x).toBeLessThan(pts[0].x);
    const evt = {x: pts[0].x, y: pts[0].y, native: null};
    const pointHits = chart.getElementsAtEventForMode(evt, 'point', {intersect: true}, false);
    const nearestHits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false);
    expect(pointHits.some(item => item.index === 0)).toBe(true);
    expect(nearestHits.some(item => item.index === 0)).toBe(true);
  });

  it('NB2-5: should hit mid-array x=0 on LogarithmicScale when leading x is positive', function() {
    const data = [
      {x: 0.0001, y: 50},
      {x: 0, y: 50},
      {x: 0.001, y: 50},
      {x: 0.01, y: 50},
      {x: 0.1, y: 50},
      {x: 1, y: 50},
      {x: 10, y: 50},
      {x: 100, y: 50}
    ];
    const chart = acquireLogChart(data, {});
    const pts = chart.getDatasetMeta(0).data;

    // Leading x=0.0001 > 0 previously bypassed isMonotonic even though mid-array x=0 jumps to scale.min.
    expect(pts[1].x).toBeCloseTo(pts[5].x, 4);
    expect(pts[2].x).toBeLessThan(pts[1].x);

    const evt = {x: pts[1].x, y: pts[1].y, native: null};
    const pointHits = chart.getElementsAtEventForMode(evt, 'point', {intersect: true}, false);
    const xHits = chart.getElementsAtEventForMode(evt, 'x', {intersect: true}, false);
    const nearestHits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false);

    expect(pointHits.some(item => item.index === 1)).toBe(true);
    expect(pointHits.some(item => item.index === 5)).toBe(true);
    expect(xHits.some(item => item.index === 1)).toBe(true);
    expect(nearestHits.some(item => item.index === 1)).toBe(true);
  });

  it('NB2-6: should handle LogarithmicScale subclasses with custom id when x includes 0', function() {
    class CustomLogScale extends Chart.LogarithmicScale {}
    CustomLogScale.id = 'auditCustomLog';
    CustomLogScale.defaults = Chart.LogarithmicScale.defaults;
    Chart.register(CustomLogScale);

    try {
      const data = [
        {x: 0, y: 50},
        {x: 0.01, y: 50},
        {x: 0.1, y: 50},
        {x: 1, y: 50},
        {x: 10, y: 50},
        {x: 100, y: 50}
      ];
      const chart = acquireLogChart(data, {type: 'auditCustomLog'});
      const pts = chart.getDatasetMeta(0).data;

      expect(pts[0].x).toBeCloseTo(pts[3].x, 4);
      expect(pts[1].x).toBeLessThan(pts[0].x);

      const evt = {x: pts[0].x, y: pts[0].y, native: null};
      const pointHits = chart.getElementsAtEventForMode(evt, 'point', {intersect: true}, false);
      const nearestHits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false);

      expect(pointHits.some(item => item.index === 0)).toBe(true);
      expect(pointHits.some(item => item.index === 3)).toBe(true);
      expect(nearestHits.some(item => item.index === 0)).toBe(true);
    } finally {
      Chart.unregister(CustomLogScale);
    }
  });
});
