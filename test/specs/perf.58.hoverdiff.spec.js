describe('Perf #58: reverse-loop getDatasetMeta and O(K) _updateHoverStyles diff', function() {
  function acquireTwoDatasetChart(extraOpts) {
    return window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [
          {label: 'ds0', data: [{x: 1, y: 1}, {x: 2, y: 2}, {x: 3, y: 3}]},
          {label: 'ds1', data: [{x: 1, y: 2}, {x: 2, y: 3}, {x: 3, y: 4}]}
        ]
      },
      options: Object.assign({
        animation: false,
        responsive: false
      }, extraOpts || {})
    }, {canvas: {width: 300, height: 200}});
  }

  it('should look up getDatasetMeta without calling _metasets.filter and match by _dataset identity across reorders, duplicates, sparse holes, and out-of-bounds indices', function() {
    const chart = acquireTwoDatasetChart();
    const filterSpy = vi.spyOn(chart._metasets, 'filter');
    try {
      const m0 = chart.getDatasetMeta(0);
      const m1 = chart.getDatasetMeta(1);
      expect(m0._dataset).toBe(chart.data.datasets[0]);
      expect(m1._dataset).toBe(chart.data.datasets[1]);
      expect(chart.getDatasetMeta(0)).toBe(m0);
      expect(filterSpy).toHaveBeenCalledTimes(0);

      // Dataset reorder: match by _dataset identity, NOT stale meta.index
      const ds0 = chart.data.datasets[0];
      const ds1 = chart.data.datasets[1];
      chart.data.datasets = [ds1, ds0];
      expect(chart.getDatasetMeta(0)).toBe(m1);
      expect(chart.getDatasetMeta(1)).toBe(m0);

      // Restore original order and verify duplicate _dataset metas return the LAST matching meta (.filter().pop() parity)
      chart.data.datasets = [ds0, ds1];
      const dupMeta = Object.assign({}, m0, {index: 0, _dataset: ds0});
      chart._metasets.push(dupMeta);
      expect(chart.getDatasetMeta(0)).toBe(dupMeta);
      chart._metasets.pop();
      expect(chart.getDatasetMeta(0)).toBe(m0);

      // Sparse holes left by _destroyDatasetMeta(0)
      chart._destroyDatasetMeta(0);
      expect(0 in chart._metasets).toBe(false);
      expect(chart.getDatasetMeta(1)).toBe(m1);
      const recreated = chart.getDatasetMeta(0);
      expect(recreated).not.toBe(m0);
      expect(recreated._dataset).toBe(ds0);

      // Out-of-bounds / negative / undefined indices create & match last _dataset === undefined meta
      const oob1 = chart.getDatasetMeta(99);
      expect(oob1._dataset).toBeUndefined();
      expect(oob1.index).toBe(99);
      expect(chart.getDatasetMeta(-1)).toBe(oob1);
      expect(chart.getDatasetMeta(undefined)).toBe(oob1);
      expect(filterSpy).toHaveBeenCalledTimes(0);
    } finally {
      filterSpy.mockRestore();
    }
  });

  it('should compute exact deactivated/activated sets across empty, single, multi, duplicate, delimiter-boundary, element-replaced, replay, and hover:false cases', function() {
    const chart = acquireTwoDatasetChart();
    const calls = [];
    const hoverSpy = vi.spyOn(chart, 'updateHoverStyle').mockImplementation(function(items, mode, enabled) {
      calls.push({items: items.slice(), mode, enabled});
    });

    function runDiff(active, lastActive, replay) {
      calls.length = 0;
      chart._updateHoverStyles(active, lastActive, replay);
      const deact = calls.find(function(c) {
        return !c.enabled;
      });
      const act = calls.find(function(c) {
        return c.enabled;
      });
      return {
        deactivated: deact ? deact.items : [],
        activated: act ? act.items : [],
        callCount: calls.length
      };
    }

    try {
      const a = {datasetIndex: 0, index: 0, element: {id: 'a'}};
      const b = {datasetIndex: 0, index: 1, element: {id: 'b'}};
      const c = {datasetIndex: 0, index: 2, element: {id: 'c'}};
      const d = {datasetIndex: 1, index: 0, element: {id: 'd'}};

      // Empty fast paths
      expect(runDiff([a, b], [], false)).toEqual({deactivated: [], activated: [a, b], callCount: 1});
      expect(runDiff([], [a, b], false)).toEqual({deactivated: [a, b], activated: [], callCount: 1});
      expect(runDiff([], [], false)).toEqual({deactivated: [], activated: [], callCount: 0});

      // Single-item transitions + replay
      expect(runDiff([b], [a], false)).toEqual({deactivated: [a], activated: [b], callCount: 2});
      expect(runDiff([a], [a], false)).toEqual({deactivated: [], activated: [], callCount: 0});
      expect(runDiff([a], [a], true)).toEqual({deactivated: [], activated: [a], callCount: 1});

      // Multi-item partial overlap + replay
      expect(runDiff([b, c, d], [a, b, c], false)).toEqual({deactivated: [a], activated: [d], callCount: 2});
      expect(runDiff([b, c, d], [a, b, c], true)).toEqual({deactivated: [a], activated: [b, c, d], callCount: 2});

      // Duplicates in a and b preserve upstream filter/some semantics and order
      const aDup = {datasetIndex: 0, index: 0, element: {id: 'aDup'}};
      expect(runDiff([a], [a, aDup, b], false)).toEqual({deactivated: [b], activated: [], callCount: 1});
      expect(runDiff([c], [a, aDup, b], false)).toEqual({deactivated: [a, aDup, b], activated: [c], callCount: 2});
      expect(runDiff([a, aDup], [a, b], false)).toEqual({deactivated: [b], activated: [], callCount: 1});

      // Delimiter boundary: 1:23 vs 12:3 must never collide
      const x123 = {datasetIndex: 1, index: 23, element: {id: '1:23'}};
      const x123b = {datasetIndex: 12, index: 3, element: {id: '12:3'}};
      expect(runDiff([x123b], [x123], false)).toEqual({deactivated: [x123], activated: [x123b], callCount: 2});

      // Element identity ignored: matches strictly on (datasetIndex, index)
      const oldEl = {datasetIndex: 0, index: 1, element: {id: 'old'}};
      const newEl = {datasetIndex: 0, index: 1, element: {id: 'new'}};
      expect(runDiff([newEl], [oldEl], false)).toEqual({deactivated: [], activated: [], callCount: 0});
      expect(runDiff([newEl], [oldEl], true)).toEqual({deactivated: [], activated: [newEl], callCount: 1});

      // hover: false deactivates removed items without activating new ones
      const savedHover = chart.options.hover;
      try {
        chart.options.hover = false;
        expect(runDiff([b], [a], false)).toEqual({deactivated: [a], activated: [], callCount: 1});
        expect(calls[0].mode).toBeUndefined();
      } finally {
        chart.options.hover = savedHover;
      }
    } finally {
      hoverSpy.mockRestore();
    }
  });

  it('should scale in O(K) rather than O(K^2) when diffing large disjoint active element lists', function() {
    const chart = acquireTwoDatasetChart();
    const K = 1000;
    const counter = {reads: 0};

    function makeTrackedItem(datasetIndex, idx) {
      return {
        get datasetIndex() {
          counter.reads++;
          return datasetIndex;
        },
        index: idx,
        element: {}
      };
    }

    function makeTrackedList(datasetIndex) {
      const list = new Array(K);
      for (let i = 0; i < K; ++i) {
        list[i] = makeTrackedItem(datasetIndex, i);
      }
      return list;
    }

    const lastActive = makeTrackedList(0);
    const active = makeTrackedList(1);
    const hoverSpy = vi.spyOn(chart, 'updateHoverStyle').mockImplementation(function() {});
    try {
      chart._updateHoverStyles(active, lastActive, false);
      expect(hoverSpy).toHaveBeenCalledTimes(2);
      expect(hoverSpy.mock.calls[0][0].length).toBe(K);
      expect(hoverSpy.mock.calls[1][0].length).toBe(K);
      // O(K) reads datasetIndex ~4*K times (4,000); O(K^2) reads it 4,000,000 times
      expect(counter.reads).toBeLessThan(10 * K);
    } finally {
      hoverSpy.mockRestore();
    }
  });
});
