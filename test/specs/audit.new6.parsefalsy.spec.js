describe('NEW-6: parseObjectData falsy primitive handling regression guard', function() {
  it('should parse falsy primitives (0, false, "", null, undefined) as {x: null, y: null} and skip them with default keys', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'FalsyPrimitivesDefaultKeys',
          data: [{x: 1, y: 10}, 0, false, '', null, undefined, {x: 5, y: 50}]
        }]
      },
      options: {
        animation: false,
        responsive: false
      }
    }, {canvas: {width: 300, height: 200}});

    const meta = chart.getDatasetMeta(0);
    expect(meta._parsed.length).toBe(7);
    expect(meta._parsed[0]).toEqual({x: 1, y: 10});
    expect(meta.data[0].skip).toBe(false);

    for (let i = 1; i <= 5; ++i) {
      expect(meta._parsed[i]).toEqual({x: null, y: null});
      expect(meta.data[i].skip).toBe(true);
    }

    expect(meta._parsed[6]).toEqual({x: 5, y: 50});
    expect(meta.data[6].skip).toBe(false);
  });

  it('should parse falsy primitives as {x: null, y: null} and skip them with custom simple keys', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'FalsyPrimitivesCustomKeys',
          data: [{a: 1, b: 10}, 0, false, '', null, undefined, {a: 5, b: 50}]
        }]
      },
      options: {
        animation: false,
        responsive: false,
        parsing: {
          xAxisKey: 'a',
          yAxisKey: 'b'
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const meta = chart.getDatasetMeta(0);
    expect(meta._parsed.length).toBe(7);
    expect(meta._parsed[0]).toEqual({x: 1, y: 10});
    expect(meta.data[0].skip).toBe(false);

    for (let i = 1; i <= 5; ++i) {
      expect(meta._parsed[i]).toEqual({x: null, y: null});
      expect(meta.data[i].skip).toBe(true);
    }

    expect(meta._parsed[6]).toEqual({x: 5, y: 50});
    expect(meta.data[6].skip).toBe(false);
  });
});
