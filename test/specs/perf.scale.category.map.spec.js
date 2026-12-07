describe('Perf #90: CategoryScale lazy Map label lookup', function() {
  it('avoids O(N) Array.prototype.indexOf/lastIndexOf scans on offset series while staying lazy when aligned', function() {
    const N = 200;
    const s0 = new Array(N);
    const s1 = new Array(N);
    for (let i = 0; i < N; ++i) {
      s0[i] = {x: 'Cat_' + i, y: i % 50};
      s1[i] = {x: 'Cat_' + (i + 1), y: (i * 3) % 50};
    }

    const idxSpy = vi.spyOn(Array.prototype, 'indexOf');
    const lastSpy = vi.spyOn(Array.prototype, 'lastIndexOf');
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data: s0, pointRadius: 0}, {data: s1, pointRadius: 0}]},
      options: {animation: false, responsive: false, scales: {x: {type: 'category'}}}
    }, {canvas: {width: 400, height: 180}});

    try {
      idxSpy.mockClear();
      lastSpy.mockClear();
      chart.scales.x._labels = undefined;
      chart.scales.x._lm = undefined;
      chart.getDatasetMeta(0).controller.parse(0, N);
      chart.getDatasetMeta(1).controller.parse(0, N);
      // RED before patch: 599 indexOf/lastIndexOf calls; GREEN: 0
      expect(idxSpy.mock.calls.length + lastSpy.mock.calls.length).toBe(0);
      expect(chart.getDatasetMeta(0)._parsed[0].x).toBe(0);
      expect(chart.getDatasetMeta(1)._parsed[0].x).toBe(1);
      expect(chart.scales.x.getLabels().length).toBe(N + 1);
    } finally {
      idxSpy.mockRestore();
      lastSpy.mockRestore();
      releaseChart(chart);
    }

    // Aligned primitive series must keep _lm undefined (zero Map allocation)
    const aligned = acquireChart({
      type: 'line',
      data: {labels: ['a', 'b', 'c'], datasets: [{data: [1, 2, 3]}]},
      options: {animation: false, responsive: false}
    }, {canvas: {width: 240, height: 120}});
    try {
      expect(aligned.scales.x._lm).toBeUndefined();
    } finally {
      releaseChart(aligned);
    }
  });

  it('preserves duplicate label semantics and invalidates stale _lm on shrink plus array-label append', function() {
    const chart = acquireChart({
      type: 'line',
      data: {labels: ['a', 'b', 'a'], datasets: [{data: [1, 2, 3]}]},
      options: {animation: false, responsive: false}
    }, {canvas: {width: 260, height: 140}});
    try {
      const scale = chart.scales.x;
      expect(scale.parse('a', 0)).toBe(0);
      expect(scale.parse('a', 1)).toBe(1);
      expect(scale.parse('a', 2)).toBe(2);
      expect(Number.isNaN(scale.parse('a'))).toBe(true);
      expect(scale.parse('b', 0)).toBe(1);
      expect(scale.parse('a', null)).toBeNull();

      // Shrink to unique ['a', 'b']
      const labels = scale.getLabels();
      labels.pop();
      expect(scale.parse('a', 1)).toBe(0);
    } finally {
      releaseChart(chart);
    }

    // 17edd012 fix #1: shrink duplicate array then push multi-line array label restoring original length
    const chart2 = acquireChart({
      type: 'line',
      data: {labels: ['a', 'dup', 'dup'], datasets: [{data: [1, 2, 3]}]},
      options: {animation: false, responsive: false}
    }, {canvas: {width: 260, height: 140}});
    try {
      const s = chart2.scales.x;
      expect(s.parse('dup', 0)).toBe(0); // misaligned vs labels[0]==='a' -> populates _lm with DUPLICATE
      expect(s._lm).toBeDefined();
      const lbls = s.getLabels();
      lbls.length = 2; // ['a', 'dup']
      expect(s.parse(['L1', 'L2'], 0)).toBe(2); // restores length 3 & clears stale _lm
      expect(s._lm).toBeUndefined();
      expect(s.parse('dup', 0)).toBe(1); // must NOT return stale 0 (DUPLICATE sentinel)
    } finally {
      releaseChart(chart2);
    }
  });

  it('handles NaN, -0/+0, numeric strings, prototype keys, and multi-line array labels identically to indexOf', function() {
    const chart = acquireChart({
      type: 'line',
      data: {
        labels: [NaN, -0, '0', 'toString', 'constructor', '__proto__', ['Line 1', 'Line 2']],
        datasets: [{data: [1, 2, 3, 4, 5, 6, 7]}]
      },
      options: {animation: false, responsive: false}
    }, {canvas: {width: 300, height: 150}});
    try {
      const s = chart.scales.x;
      expect(s.parse(NaN)).toBeNull();
      expect(s.parse(0, 5)).toBe(1);
      expect(s.parse(-0, 5)).toBe(1);
      expect(s.parse('0', 5)).toBe(2);
      expect(s.parse('toString', 0)).toBe(3);
      expect(s.parse('constructor', 0)).toBe(4);
      expect(s.parse('__proto__', 0)).toBe(5);
      expect(s.parse(['Line 1', 'Line 2'], 0)).toBe(6);
      expect(s.parse('Line 1,Line 2', 0)).toBe(7);
      expect(s.parse(null)).toBeNull();
      expect(s.parse(undefined)).toBeNull();
      expect(() => s.parse(Symbol('miss'), 0)).toThrow(TypeError);
    } finally {
      releaseChart(chart);
    }

    // [0, -0] and ['0', '1', '0'] duplicate semantics match indexOf/lastIndexOf
    const dupNum = acquireChart({
      type: 'line',
      data: {labels: [0, -0, '0', '1', '0'], datasets: [{data: [1, 2, 3, 4, 5]}]},
      options: {animation: false, responsive: false}
    }, {canvas: {width: 240, height: 120}});
    try {
      const sn = dupNum.scales.x;
      expect(sn.parse(0, 3)).toBe(3);
      expect(sn.parse(-0, 3)).toBe(3);
      expect(sn.parse('0', 3)).toBe(3);
      expect(sn.parse('0')).toBe(0);
    } finally {
      releaseChart(dupNum);
    }
  });

  it('invalidates cleanly across chart.data.labels mutations, replacement, and reversed string min/max', function() {
    const chart = acquireChart({
      type: 'line',
      data: {labels: ['p', 'q', 'r', 's'], datasets: [{data: [1, 2, 3, 4]}]},
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'category', min: 'q', max: 's', reverse: true}}
      }
    }, {canvas: {width: 300, height: 150}});
    try {
      const s = chart.scales.x;
      expect(s.getPixelForValue('q')).toBeGreaterThan(s.getPixelForValue('s'));
      chart.data.labels.shift();
      chart.data.labels.push('t');
      chart.update('none');
      expect(s.parse('q', 2)).toBe(0);
      expect(s.parse('t', 0)).toBe(3);

      chart.data.labels[0] = 'q2';
      chart.update('none');
      expect(s.parse('q2', 2)).toBe(0);
      chart.data.labels = ['x', 'y', 'z'];
      chart.options.scales.x.min = undefined;
      chart.options.scales.x.max = undefined;
      chart.update('none');
      expect(s.parse('z', 0)).toBe(2);
    } finally {
      releaseChart(chart);
    }
  });
});
