describe('Perf: LineElement idle/tooltip Path2D & Bezier cache and active direct stroke', function() {
  it('reuses cached Path2D and Bezier control points across idle and tooltip-only animated redraws (including Filler)', function() {
    const data = [];
    for (let i = 0; i < 60; ++i) {
      data.push({x: i, y: 50 + Math.sin(i * 0.25) * 30});
    }
    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'S',
          data,
          tension: 0.4,
          fill: true,
          pointRadius: 0,
          borderWidth: 2
        }]
      },
      options: {
        responsive: false,
        parsing: false,
        normalized: true,
        animation: {duration: 200},
        interaction: {mode: 'nearest', axis: 'x', intersect: false},
        scales: {x: {type: 'linear'}, y: {type: 'linear', min: 0, max: 100}}
      }
    }, {canvas: {width: 400, height: 200}});

    try {
      // Settle initial animation while keeping line.animated === true
      chart.update('none');
      const meta = chart.getDatasetMeta(0);
      const line = meta.dataset;
      expect(line.animated).toBe(true);

      // Frame 1 while idle builds _path and keeps _pointsUpdated
      chart.draw();
      const p0 = line._path;
      // RED before patch: p0 is undefined (cleared at end of draw)
      expect(p0).toBeDefined();
      expect(line._pointsUpdated).toBe(true);

      const pathSpy = vi.spyOn(line, 'path');
      // Simulate tooltip-only animation frames while line geometry is idle
      for (let f = 0; f < 5; ++f) {
        const idx = (f * 7) % data.length;
        chart.tooltip.setActiveElements([{datasetIndex: 0, index: idx}], {x: meta.data[idx].x, y: meta.data[idx].y});
        chart.draw();
        expect(line._path).toBe(p0);
        expect(line._pointsUpdated).toBe(true);
      }
      // RED before patch: path() called 5+ times; GREEN: 0 times
      expect(pathSpy.mock.calls.length).toBe(0);
      pathSpy.mockRestore();
    } finally {
      Chart.animator.stop(chart);
      releaseChart(chart);
    }
  });

  it('does not cache _path or _pointsUpdated during active line animation and preserves 0 pixel diff', function() {
    const configs = [
      {tension: 0, borderDash: []},
      {tension: 0, borderDash: [6, 4]},
      {tension: 0.4, cubicInterpolationMode: 'default'},
      {tension: 0, cubicInterpolationMode: 'monotone'},
      {stepped: 'middle'}
    ];
    const data = [];
    for (let i = 0; i < 40; ++i) {
      data.push({x: i, y: i === 20 ? null : 50 + Math.sin(i * 0.3) * 28});
    }

    for (const cfg of configs) {
      const ds = Object.assign({
        label: 'S',
        data: data.map(p => ({x: p.x, y: p.y})),
        borderColor: 'rgba(37, 99, 235, 0.7)',
        borderWidth: 2,
        pointRadius: 0,
        spanGaps: true
      }, cfg);
      const chart = acquireChart({
        type: 'line',
        data: {datasets: [ds]},
        options: {
          responsive: false,
          parsing: false,
          normalized: true,
          animation: {duration: 200},
          scales: {x: {type: 'linear'}, y: {type: 'linear', min: 0, max: 100}}
        }
      }, {canvas: {width: 320, height: 160}});

      try {
        chart.update('none');
        const meta = chart.getDatasetMeta(0);
        const line = meta.dataset;

        // Reference pixels from cached idle Path2D draw
        chart.ctx.clearRect(0, 0, chart.canvas.width, chart.canvas.height);
        chart.draw();
        expect(line._path).toBeDefined();
        const refPx = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);

        // Activate a line-geometry animation on point 0 (zero value delta so pixels must match 0/N)
        const ptAnim = new Chart.Animation({duration: 10000}, meta.data[0], 'y', meta.data[0].y);
        Chart.animator.add(chart, [ptAnim]);

        chart.ctx.clearRect(0, 0, chart.canvas.width, chart.canvas.height);
        chart.draw();
        const animPx = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);

        // Must NOT cache _path or _pointsUpdated while actively animating (uses fresh Path2D)
        expect(line._path).toBeUndefined();
        expect(line._pointsUpdated).toBe(false);

        let diff = 0;
        for (let i = 0; i < refPx.length; ++i) {
          if (refPx[i] !== animPx[i]) {
            diff++;
          }
        }
        expect(diff).toBe(0);
      } finally {
        Chart.animator.stop(chart);
        releaseChart(chart);
      }
    }
  });

  it('invalidates cached path and control points across option, window, area, lifecycle, and plugin mutations', function() {
    let pluginMutate = false;
    const afterUpdatePlugin = {
      id: 'perf-line-after-update',
      afterUpdate(c) {
        if (pluginMutate) {
          const m = c.getDatasetMeta(0);
          // Read segments first, then mutate point y
          expect(m.dataset.segments.length).toBeGreaterThan(0);
          m.data[2].y = 10;
        }
      }
    };

    const chart = acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'S',
          data: [{x: 0, y: 20}, {x: 1, y: 80}, {x: 2, y: 45}, {x: 3, y: 90}, {x: 4, y: 15}],
          tension: 0.4,
          borderWidth: 2,
          pointRadius: 0,
          capBezierPoints: true
        }]
      },
      options: {
        responsive: false,
        parsing: false,
        normalized: true,
        animation: {duration: 200},
        scales: {x: {type: 'linear'}, y: {type: 'linear', min: 0, max: 100}}
      },
      plugins: [afterUpdatePlugin]
    }, {canvas: {width: 300, height: 150}});

    try {
      chart.update('none');
      const line = chart.getDatasetMeta(0).dataset;
      chart.draw();
      const pInitial = line._path;
      expect(pInitial).toBeDefined();

      // (start, count) window change rebuilds Path2D
      line.draw(chart.ctx, chart.chartArea, 1, 3);
      expect(line._path).not.toBe(pInitial);
      const pWindow = line._path;

      // borderDash toggle rebuilds Path2D
      line.options.borderDash = [5, 5];
      line.draw(chart.ctx, chart.chartArea, 1, 3);
      expect(line._path).not.toBe(pWindow);

      // tension change invalidates control points and Path2D
      const cpBefore = line.points[2].cp1x;
      line.options.tension = 0.1;
      line.updateControlPoints(chart.chartArea, 'x');
      expect(line._path).toBeUndefined();
      expect(line.points[2].cp1x).not.toBe(cpBefore);

      // chartArea change with capBezierPoints: true invalidates control points and _path
      line.options.tension = 0.4;
      line.updateControlPoints(chart.chartArea, 'x');
      line.draw(chart.ctx, chart.chartArea);
      expect(line._path).toBeDefined();
      line.updateControlPoints({left: 10, right: 200, top: 40, bottom: 110}, 'x');
      expect(line._path).toBeUndefined();

      // options.segment bypasses cache
      line.options.segment = {borderColor: () => '#ff0000'};
      line.draw(chart.ctx, chart.chartArea);
      expect(line._path).toBeUndefined();
      line.options.segment = undefined;

      // afterUpdate plugin point mutation is reflected (cache cleared after afterUpdate)
      chart.draw();
      const pxBeforeMut = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);
      pluginMutate = true;
      chart.update('none');
      const pxAfterMut = new Uint8ClampedArray(chart.ctx.getImageData(0, 0, chart.canvas.width, chart.canvas.height).data);
      let mutDiff = 0;
      for (let i = 0; i < pxBeforeMut.length; ++i) {
        if (pxBeforeMut[i] !== pxAfterMut[i]) {
          mutDiff++;
        }
      }
      expect(mutDiff).toBeGreaterThan(0);

      // stop() mid-animation clears _path and _pointsUpdated
      const meta = chart.getDatasetMeta(0);
      Chart.animator.add(chart, [new Chart.Animation({duration: 10000}, meta.data[0], 'y', 50)]);
      Chart.animator.stop(chart);
      expect(line._path).toBeUndefined();
      expect(line._pointsUpdated).toBe(false);
    } finally {
      Chart.animator.stop(chart);
      releaseChart(chart);
    }
  });

  it('bypasses cross-frame path cache when a custom beforeDatasetDraw plugin mutates points', function() {
    let shiftY = 0;
    const customDrawPlugin = {
      id: 'perf-line-custom-before-draw',
      beforeDatasetDraw(c) {
        if (shiftY) {
          c.getDatasetMeta(0).data[1].y = shiftY;
        }
      }
    };
    const chart2 = acquireChart({
      type: 'line',
      data: {datasets: [{data: [{x: 0, y: 20}, {x: 1, y: 20}, {x: 2, y: 20}], borderWidth: 3, pointRadius: 0}]},
      options: {
        responsive: false,
        parsing: false,
        normalized: true,
        animation: {duration: 200},
        scales: {x: {type: 'linear'}, y: {type: 'linear', min: 0, max: 100}}
      },
      plugins: [customDrawPlugin]
    }, {canvas: {width: 240, height: 120}});
    try {
      chart2.update('none');
      chart2.draw();
      const px0 = new Uint8ClampedArray(chart2.ctx.getImageData(0, 0, chart2.canvas.width, chart2.canvas.height).data);
      shiftY = 20;
      chart2.draw();
      const px1 = new Uint8ClampedArray(chart2.ctx.getImageData(0, 0, chart2.canvas.width, chart2.canvas.height).data);
      let diff2 = 0;
      for (let i = 0; i < px0.length; ++i) {
        if (px0[i] !== px1[i]) {
          diff2++;
        }
      }
      expect(diff2).toBeGreaterThan(0);
    } finally {
      Chart.animator.stop(chart2);
      releaseChart(chart2);
    }
  });
});
