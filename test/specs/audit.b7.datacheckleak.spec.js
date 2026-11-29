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
});
