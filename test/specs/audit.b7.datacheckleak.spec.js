describe('Audit Bug 7 (P2): DatasetController._dataCheck listener cleanup when replacing array data with object data', function() {
  it('B7-1: should detach array listeners and clear _syncList when replacing array data with a plain object (parsing: true)', function() {
    const data = [{x: 0, y: 10}, {x: 1, y: 20}];
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'ArrayToObjectParsingTrue',
          data
        }]
      },
      options: {
        parsing: true,
        animation: false,
        responsive: false
      }
    }, {canvas: {width: 300, height: 200}});

    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;

    expect(data._chartjs).toBeDefined();

    // Queue a pending mutation on the original array before replacing dataset.data with a plain object.
    data.push({x: 2, y: 30});
    expect(ctrl._syncList.length).toBeGreaterThan(0);

    const insertSpy = vi.spyOn(ctrl, '_insertElements');
    chart.data.datasets[0].data = {a: 15, b: 25};
    chart.update();

    expect(data._chartjs).toBeUndefined();
    expect(insertSpy).not.toHaveBeenCalled();
    expect(ctrl._syncList.length).toBe(0);
    expect(chart._dataChanges.length).toBe(0);
    expect(meta.data.length).toBe(2);

    // Mutating the replaced array must no longer fire chart listeners, queue sync entries, or throw.
    expect(function() {
      data.push({x: 99, y: 99});
    }).not.toThrow();

    expect(ctrl._syncList.length).toBe(0);
    expect(chart._dataChanges.length).toBe(0);
    expect(meta.data.length).toBe(2);
  });

  it('B7-2: should detach array listeners when replacing array data with a plain object while switching parsing false -> true', function() {
    const data = [{x: 0, y: 10}, {x: 1, y: 20}];
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'ArrayToObjectParsingFalseToTrue',
          data
        }]
      },
      options: {
        parsing: false,
        animation: false,
        responsive: false
      }
    }, {canvas: {width: 300, height: 200}});

    const meta = chart.getDatasetMeta(0);
    const ctrl = meta.controller;

    expect(data._chartjs).toBeDefined();

    data.push({x: 2, y: 30});
    expect(meta.data.length).toBe(3);
    expect(ctrl._syncList.length).toBe(0);
    expect(chart._dataChanges.length).toBeGreaterThan(0);

    const insertSpy = vi.spyOn(ctrl, '_insertElements');
    chart.data.datasets[0].data = {a: 15, b: 25};
    chart.options.parsing = true;
    chart.update();

    expect(data._chartjs).toBeUndefined();
    expect(insertSpy).not.toHaveBeenCalled();
    expect(ctrl._syncList.length).toBe(0);
    expect(chart._dataChanges.length).toBe(0);
    expect(meta.data.length).toBe(2);

    expect(function() {
      data.push({x: 99, y: 99});
    }).not.toThrow();

    expect(ctrl._syncList.length).toBe(0);
    expect(chart._dataChanges.length).toBe(0);
    expect(meta.data.length).toBe(2);

    chart.update();
    expect(meta.data.length).toBe(2);
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it('B7-3: should clear removed stack entries on shift, pop, and splice with parsing: false and stacked: true', function() {
    const d0 = [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 30}, {x: 3, y: 40}];
    const d1 = [{x: 0, y: 5}, {x: 1, y: 5}, {x: 2, y: 5}, {x: 3, y: 5}];
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [
          {label: 'S0', data: d0},
          {label: 'S1', data: d1}
        ]
      },
      options: {
        parsing: false,
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', stacked: true}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const subStack = chart._stacks['x.y.line'];
    expect(subStack[0][0]).toBe(10);
    expect(subStack[3][0]).toBe(40);

    d0.shift();
    expect(subStack[0][0]).toBeUndefined();
    expect(subStack[0][1]).toBe(5);

    d0.pop();
    expect(subStack[3][0]).toBeUndefined();

    d0.splice(0, 1);
    expect(subStack[1][0]).toBeUndefined();
    expect(subStack[2][0]).toBe(30);

    chart.update();
    const yScale = chart.scales.y;
    const pts1 = chart.getDatasetMeta(1).data;
    // x=0, x=1, x=3 have only d1 (y=5); x=2 stacks d0 (30) + d1 (5) = 35
    expect(pts1[0].y).toBeCloseTo(yScale.getPixelForValue(5), 4);
    expect(pts1[1].y).toBeCloseTo(yScale.getPixelForValue(5), 4);
    expect(pts1[2].y).toBeCloseTo(yScale.getPixelForValue(35), 4);
    expect(pts1[3].y).toBeCloseTo(yScale.getPixelForValue(5), 4);

    // Removing the sole remaining dataset entry at x=0 must prune the empty bucket
    d1.shift();
    expect(subStack[0]).toBeUndefined();
  });

  it('B7-4: should clear truncated stack entries on direct data.length truncation with parsing: false and stacked: true', function() {
    const d0 = [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 30}];
    const d1 = [{x: 0, y: 5}, {x: 1, y: 5}, {x: 2, y: 5}];
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [
          {label: 'T0', data: d0},
          {label: 'T1', data: d1}
        ]
      },
      options: {
        parsing: false,
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear', stacked: true}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const subStack = chart._stacks['x.y.line'];
    d0.length = 1;
    chart.update();

    expect(subStack[0][0]).toBe(10);
    expect(subStack[1][0]).toBeUndefined();
    expect(subStack[2][0]).toBeUndefined();

    const yScale = chart.scales.y;
    const pts1 = chart.getDatasetMeta(1).data;
    expect(pts1[0].y).toBeCloseTo(yScale.getPixelForValue(15), 4);
    expect(pts1[1].y).toBeCloseTo(yScale.getPixelForValue(5), 4);
    expect(pts1[2].y).toBeCloseTo(yScale.getPixelForValue(5), 4);

    d0.length = 0;
    d1.length = 0;
    chart.update();
    expect(Object.keys(subStack).length).toBe(0);
  });

  it('B7-5: should clear deleted key stack entries when mutating plain-object data in place', function() {
    const obj0 = {a: 10, b: 20};
    const obj1 = {a: 5, b: 5};
    const chart = window.acquireChart({
      type: 'bar',
      data: {
        labels: ['a', 'b'],
        datasets: [
          {label: 'Obj0', data: obj0},
          {label: 'Obj1', data: obj1}
        ]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'category', stacked: true},
          y: {type: 'linear', stacked: true}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const subStack = chart._stacks['x.y.bar'];
    expect(subStack[0][0]).toBe(10);

    delete obj0.a;
    chart.update();

    expect(subStack[0][0]).toBeUndefined();
    expect(subStack[0][1]).toBe(5);
    expect(subStack[1][0]).toBe(20);
    expect(subStack[1][1]).toBe(5);
  });

  it('B7-6: should not crash when ScatterController toggles showLine false -> true with plain-object data', function() {
    const obj0 = {a: 10, b: 20};
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'ScatterObj',
          data: obj0,
          showLine: false
        }]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'category'},
          y: {type: 'linear'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    chart.data.datasets[0].showLine = true;
    expect(function() {
      chart.update();
    }).not.toThrow();

    const meta = chart.getDatasetMeta(0);
    expect(meta.dataset).toBeDefined();
    expect(meta._parsed.length).toBe(2);
    expect(meta.data.length).toBe(2);
  });

  it('B7-7: should clear previous-axis stack entries when moving a parsing:false stacked dataset across axes', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [
          {label: 'D0', data: [{x: 0, y: 10}], yAxisID: 'y1'},
          {label: 'D1', data: [{x: 0, y: 5}], yAxisID: 'y1'},
          {label: 'D2', data: [{x: 0, y: 20}], yAxisID: 'y2'}
        ]
      },
      options: {
        parsing: false,
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y1: {type: 'linear', stacked: true, beginAtZero: true, bounds: 'data'},
          y2: {type: 'linear', stacked: true, beginAtZero: true, bounds: 'data'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    expect(chart._stacks['x.y1.line'][0][0]).toBe(10);
    expect(chart.scales.y1.max).toBe(15);

    chart.data.datasets[0].yAxisID = 'y2';
    chart.data.datasets[0].data = [{x: 0, y: 30}];
    chart.update();

    expect(chart._stacks['x.y1.line'][0][0]).toBeUndefined();
    expect(chart._stacks['x.y1.line'][0][1]).toBe(5);
    expect(chart.scales.y1.max).toBe(5);
    expect(chart.scales.y2.max).toBe(50);

    const pts1 = chart.getDatasetMeta(1).data;
    expect(pts1[0].y).toBeCloseTo(chart.scales.y1.getPixelForValue(5), 4);
  });
});
