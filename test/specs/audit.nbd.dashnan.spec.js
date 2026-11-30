describe('Audit New Bug D (P2): helpers.segment dashChanged() NaN and zero equality guards', function() {
  function createLine(borderDash) {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'DashSegment',
          data: [
            {x: 0, y: 10},
            {x: 10, y: 20},
            {x: 20, y: 15},
            {x: 30, y: 25}
          ],
          borderColor: 'rgb(255, 0, 0)',
          borderWidth: 2,
          pointRadius: 0,
          segment: {
            borderDash
          }
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 30},
          y: {type: 'linear', min: 0, max: 30}
        }
      }
    }, {canvas: {width: 300, height: 150}});

    return chart.getDatasetMeta(0).dataset;
  }

  it('should merge segments across edges when borderDash contains NaN ([5, NaN])', function() {
    const line = createLine(() => [5, NaN]);

    expect(line._segments.length).toBe(1);
    expect(line._segments[0]).toEqual(expect.objectContaining({start: 0, end: 3}));
  });

  it('should still split segments on distinct dash values ([5, 2] vs [5, 3]), NaN vs number, and different lengths ([5] vs [5, 5])', function() {
    const valueSplitLine = createLine((ctx) => ctx.p0DataIndex < 1 ? [5, 2] : [5, 3]);
    expect(valueSplitLine._segments.length).toBe(2);
    expect(valueSplitLine._segments.map(s => [s.start, s.end])).toEqual([[0, 1], [1, 3]]);

    const lengthSplitLine = createLine((ctx) => ctx.p0DataIndex < 2 ? [5] : [5, 5]);
    expect(lengthSplitLine._segments.length).toBe(2);
    expect(lengthSplitLine._segments.map(s => [s.start, s.end])).toEqual([[0, 2], [2, 3]]);

    const nanVsNumLine = createLine((ctx) => ctx.p0DataIndex < 1 ? [5, NaN] : [5, 2]);
    expect(nanVsNumLine._segments.length).toBe(2);
    expect(nanVsNumLine._segments.map(s => [s.start, s.end])).toEqual([[0, 1], [1, 3]]);
  });

  it('should merge Float32Array([5, 5]) and signed-zero ([+0, 5] vs [-0, 5]) dashes into 1 segment', function() {
    const typedLine = createLine(() => new Float32Array([5, 5]));
    expect(typedLine._segments.length).toBe(1);
    expect(typedLine._segments[0]).toEqual(expect.objectContaining({start: 0, end: 3}));

    const zeroLine = createLine((ctx) => ctx.p0DataIndex % 2 === 0 ? [+0, 5] : [-0, 5]);
    expect(zeroLine._segments.length).toBe(1);
    expect(zeroLine._segments[0]).toEqual(expect.objectContaining({start: 0, end: 3}));
  });

  it('should split sparse borderDash holes against dense values and merge TypedArray NaN dashes', function() {
    const sparse = [1, 2, 3];
    delete sparse[1];
    const sparseSplitLine = createLine((ctx) => ctx.p0DataIndex < 1 ? sparse : [1, 2, 3]);
    expect(sparseSplitLine._segments.length).toBe(2);
    expect(sparseSplitLine._segments.map(s => [s.start, s.end])).toEqual([[0, 1], [1, 3]]);

    const typedNanLine = createLine(() => new Float32Array([5, NaN]));
    expect(typedNanLine._segments.length).toBe(1);
    expect(typedNanLine._segments[0]).toEqual(expect.objectContaining({start: 0, end: 3}));
  });
});
