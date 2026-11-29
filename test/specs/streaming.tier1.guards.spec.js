describe('Streaming Tier 1 guards', function() {
  function recordPath(draw) {
    const calls = [];
    draw({
      moveTo: (x, y) => calls.push(['moveTo', x, y]),
      lineTo: (x, y) => calls.push(['lineTo', x, y])
    });
    return calls;
  }

  function isRedStroke(rgba, idx) {
    return rgba[idx] > 180 && rgba[idx + 1] < 60 && rgba[idx + 2] < 60 && rgba[idx + 3] > 0;
  }

  function getRegionImageData(ctx, x, y, w, h) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(ctx.canvas.width, Math.ceil(x + w));
    const y1 = Math.min(ctx.canvas.height, Math.ceil(y + h));
    const cw = Math.max(0, x1 - x0);
    const ch = Math.max(0, y1 - y0);
    if (!cw || !ch) {
      return {x0, y0, width: 0, height: 0, data: new Uint8ClampedArray(0)};
    }
    const img = ctx.getImageData(x0, y0, cw, ch);
    return {x0, y0, width: cw, height: ch, data: img.data};
  }

  function scanRedRegion(ctx, x, y, w, h) {
    const region = getRegionImageData(ctx, x, y, w, h);
    const rgba = region.data;
    let count = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (let row = 0; row < region.height; ++row) {
      const py = region.y0 + row;
      const rowOffset = row * region.width * 4;
      for (let col = 0; col < region.width; ++col) {
        if (isRedStroke(rgba, rowOffset + col * 4)) {
          const px = region.x0 + col;
          count++;
          if (px < minX) {
            minX = px;
          }
          if (px > maxX) {
            maxX = px;
          }
          if (py < minY) {
            minY = py;
          }
          if (py > maxY) {
            maxY = py;
          }
        }
      }
    }
    return {count, minX, maxX, minY, maxY};
  }

  function hasRedNear(ctx, cx, cy, radius) {
    const r = radius || 3;
    return scanRedRegion(ctx, Math.floor(cx) - r, Math.floor(cy) - r, r * 2 + 1, r * 2 + 1).count > 0;
  }

  function countDiffBytes(a, b) {
    expect(a.length).toBe(b.length);
    let diffs = 0;
    for (let i = 0; i < a.length; ++i) {
      if (a[i] !== b[i]) {
        diffs++;
      }
    }
    return diffs;
  }

  function waveY(i) {
    return 50 + Math.round(35 * Math.sin(i * 0.7));
  }

  function assertPointMatchesData(chart, meta, data) {
    const xScale = chart.scales.x;
    const yScale = chart.scales.y;
    expect(meta.data.length).toBe(data.length);
    expect(meta._parsed.length).toBe(data.length);

    for (let i = 0; i < data.length; ++i) {
      const pt = meta.data[i];
      const parsed = meta.controller.getParsed(i);
      expect(pt.x).toBeCloseTo(xScale.getPixelForValue(data[i].x), 6);
      expect(pt.y).toBeCloseTo(yScale.getPixelForValue(data[i].y), 6);
      expect(pt.skip).toBe(false);
      expect(parsed.x).toBe(data[i].x);
      expect(parsed.y).toBe(data[i].y);
    }
  }

  function assertChartParity(fastChart, refChart) {
    const fastMeta = fastChart.getDatasetMeta(0);
    const refMeta = refChart.getDatasetMeta(0);
    expect(fastMeta.data.length).toBe(refMeta.data.length);
    expect(fastMeta._parsed.length).toBe(refMeta._parsed.length);

    for (let i = 0; i < refMeta.data.length; ++i) {
      const fastPt = fastMeta.data[i];
      const refPt = refMeta.data[i];
      const fastParsed = fastMeta.controller.getParsed(i);
      const refParsed = refMeta.controller.getParsed(i);
      expect(fastPt.x).toBeCloseTo(refPt.x, 6);
      expect(fastPt.y).toBeCloseTo(refPt.y, 6);
      expect(fastPt.skip).toBe(refPt.skip);
      expect(fastParsed.x).toBe(refParsed.x);
      expect(fastParsed.y).toBe(refParsed.y);
    }
  }

  function makeDensePoints(count, gapStart, gapEnd) {
    const points = new Array(count);
    for (let i = 0; i < count; ++i) {
      let y;
      if (i >= gapStart && i <= gapEnd) {
        y = NaN;
      } else if (i % 3 === 0) {
        y = 15;
      } else if (i % 3 === 1) {
        y = 85;
      } else {
        y = 50;
      }
      points[i] = {x: i, y};
    }
    return points;
  }

  describe('Opt 1: synchronous parsing:false _sync and O(1) element reset', function() {
    function makeStreamingConfig(data, parsing, normalized) {
      return {
        type: 'line',
        data: {
          datasets: [{
            data,
            borderColor: '#ff0000',
            borderWidth: 3,
            pointRadius: 0,
            tension: 0
          }]
        },
        options: {
          animation: false,
          parsing,
          normalized,
          responsive: false,
          plugins: {
            legend: {display: false},
            tooltip: {enabled: false}
          },
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      };
    }

    it('should stream 10 frames on parsing:false + animation:false with O(1) synchronous per-push reset and exact pixels', function() {
      const initialCount = 20;
      const data = [];
      for (let i = 0; i < initialCount; ++i) {
        data.push({x: i, y: waveY(i)});
      }

      const chart = window.acquireChart(makeStreamingConfig(data, false, true), {
        canvas: {width: 320, height: 200}
      });
      const meta = chart.getDatasetMeta(0);
      const updateElementsSpy = vi.spyOn(meta.controller, 'updateElements');

      for (let frame = 0; frame < 10; ++frame) {
        const callsBefore = updateElementsSpy.mock.calls.length;
        data.push({x: initialCount + frame, y: waveY(initialCount + frame)});
        // Synchronous _sync on parsing:false immediately inserts & resets only the 1 pushed point without skipping existing points
        expect(meta.data.length).toBe(initialCount + 1);
        expect(meta.data[0].skip).toBe(false);
        expect(Number.isFinite(meta.data[initialCount].x)).toBe(true);
        expect(Number.isFinite(meta.data[initialCount].y)).toBe(true);
        expect(meta.data[initialCount].options).toBeDefined();

        data.shift();
        expect(meta.data.length).toBe(initialCount);
        expect(updateElementsSpy.mock.calls.length).toBe(callsBefore + 1);
        expect(updateElementsSpy.mock.calls[callsBefore].slice(1)).toEqual([initialCount, 1, 'reset']);

        chart.update('none');
        expect(meta.data.length).toBe(initialCount);
        expect(meta._parsed.length).toBe(initialCount);
      }

      expect(updateElementsSpy.mock.calls.length).toBe(20);
      const resetCalls = updateElementsSpy.mock.calls.filter(call => call[3] === 'reset');
      const noneCalls = updateElementsSpy.mock.calls.filter(call => call[3] === 'none');
      expect(resetCalls.length).toBe(10);
      expect(resetCalls.every(call => call[1] === initialCount && call[2] === 1)).toBe(true);
      expect(noneCalls.length).toBe(10);

      assertPointMatchesData(chart, meta, data);

      const refData = data.map(pt => ({x: pt.x, y: pt.y}));
      const refChart = window.acquireChart(makeStreamingConfig(refData, false, true), {
        canvas: {width: 320, height: 200}
      });

      const area = chart.chartArea;
      expect(area.left).toBeCloseTo(refChart.chartArea.left, 6);
      expect(area.top).toBeCloseTo(refChart.chartArea.top, 6);
      expect(area.right).toBeCloseTo(refChart.chartArea.right, 6);
      expect(area.bottom).toBeCloseTo(refChart.chartArea.bottom, 6);

      const redScan = scanRedRegion(chart.ctx, area.left, area.top, area.right - area.left, area.bottom - area.top);
      expect(redScan.count).toBeGreaterThan(50);
      expect(hasRedNear(chart.ctx, meta.data[0].x, meta.data[0].y, 3)).toBe(true);
      expect(hasRedNear(chart.ctx, meta.data[initialCount - 1].x, meta.data[initialCount - 1].y, 3)).toBe(true);

      const streamedImg = getRegionImageData(chart.ctx, area.left, area.top, area.right - area.left, area.bottom - area.top);
      const refImg = getRegionImageData(refChart.ctx, area.left, area.top, area.right - area.left, area.bottom - area.top);
      expect(countDiffBytes(streamedImg.data, refImg.data)).toBe(0);
    });

    it('should reset push + unshift points synchronously at insertion indices on parsing:false + animation duration:20 without NaN coords', async function() {
      const data = [
        {x: 1, y: 20},
        {x: 2, y: 50},
        {x: 3, y: 80}
      ];
      let onDone = null;
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data
          }]
        },
        options: {
          animation: {
            duration: 20,
            onComplete: () => {
              if (onDone) {
                const fn = onDone;
                onDone = null;
                fn();
              }
            }
          },
          parsing: false,
          normalized: true,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 5},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {
        canvas: {width: 300, height: 200}
      });

      try {
        chart.stop();
        chart.update('none');

        const meta = chart.getDatasetMeta(0);
        const existingElements = meta.data.slice();
        const existingY = existingElements.map(pt => pt.y);
        const basePixel = chart.scales.y.getBasePixel();
        expect(Math.abs(existingY[0] - basePixel)).toBeGreaterThan(10);

        const updateElementsSpy = vi.spyOn(meta.controller, 'updateElements');
        const completed = new Promise((resolve) => {
          onDone = resolve;
        });

        expect(function() {
          data.push({x: 4, y: 80});
          expect(meta.data.length).toBe(4);
          data.unshift({x: 0, y: 50});
          expect(meta.data.length).toBe(5);
          chart.update();
        }).not.toThrow();

        expect(meta.data.length).toBe(5);
        for (let i = 0; i < meta.data.length; ++i) {
          expect(Number.isFinite(meta.data[i].x)).toBe(true);
          expect(Number.isFinite(meta.data[i].y)).toBe(true);
        }

        const resetRanges = updateElementsSpy.mock.calls
          .filter(call => call[3] === 'reset')
          .map(call => [call[1], call[2]]);
        expect(resetRanges).toEqual([[3, 1], [0, 1]]);

        const unshiftedPt = meta.data[0];
        const pushedPt = meta.data[4];
        expect(unshiftedPt.$animations.y._from).toBeCloseTo(basePixel, 6);
        expect(unshiftedPt.$animations.y._to).toBeCloseTo(chart.scales.y.getPixelForValue(50), 6);
        expect(unshiftedPt.$animations.x._from).toBeCloseTo(chart.scales.x.getPixelForValue(0), 6);
        expect(unshiftedPt.$animations.x._to).toBeCloseTo(chart.scales.x.getPixelForValue(0), 6);

        expect(pushedPt.$animations.y._from).toBeCloseTo(basePixel, 6);
        expect(pushedPt.$animations.y._to).toBeCloseTo(chart.scales.y.getPixelForValue(80), 6);
        expect(pushedPt.$animations.x._from).toBeCloseTo(chart.scales.x.getPixelForValue(4), 6);
        expect(pushedPt.$animations.x._to).toBeCloseTo(chart.scales.x.getPixelForValue(4), 6);

        expect(meta.data[1]).toBe(existingElements[0]);
        expect(meta.data[2]).toBe(existingElements[1]);
        expect(meta.data[3]).toBe(existingElements[2]);
        expect(meta.data[1].$animations.y._from).toBeCloseTo(existingY[0], 6);
        expect(meta.data[2].$animations.y._from).toBeCloseTo(existingY[1], 6);
        expect(meta.data[3].$animations.y._from).toBeCloseTo(existingY[2], 6);

        await completed;
        assertPointMatchesData(chart, meta, data);
      } finally {
        chart.stop();
      }
    });

    it('should animate newly pushed point from base after animation false -> enabled runtime toggle before update on parsing:false', function() {
      const data = [
        {x: 0, y: 20},
        {x: 1, y: 50},
        {x: 2, y: 80}
      ];
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data
          }]
        },
        options: {
          animation: false,
          parsing: false,
          normalized: true,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 4},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {
        canvas: {width: 300, height: 200}
      });

      try {
        expect(chart._animationsDisabled).toBe(true);
        const basePixel = chart.scales.y.getBasePixel();
        const targetY = chart.scales.y.getPixelForValue(70);
        expect(Math.abs(basePixel - targetY)).toBeGreaterThan(20);

        data.push({x: 3, y: 70});
        chart.options.animation = {duration: 200};
        chart.update();

        expect(chart._animationsDisabled).toBe(false);
        const meta = chart.getDatasetMeta(0);
        expect(meta.data.length).toBe(4);

        const pushedPt = meta.data[3];
        expect(Number.isFinite(pushedPt.x)).toBe(true);
        expect(Number.isFinite(pushedPt.y)).toBe(true);
        expect(pushedPt.$animations.y.active()).toBe(true);
        expect(pushedPt.$animations.y._from).toBeCloseTo(basePixel, 6);
        expect(pushedPt.$animations.y._to).toBeCloseTo(targetY, 6);
        expect(pushedPt.$animations.x._to).toBeCloseTo(chart.scales.x.getPixelForValue(3), 6);
      } finally {
        chart.stop();
      }
    });

    it('should maintain exact meta.data and meta._parsed parity across push+pop, pop+push, push+splice, direct mutation, and length truncation', function() {
      const makeInitial = () => [
        {x: 0, y: 10},
        {x: 1, y: 20},
        {x: 2, y: 30},
        {x: 3, y: 40}
      ];
      const fastData = makeInitial();
      const refData = makeInitial();
      const makeCfg = (data, parsing, normalized) => ({
        type: 'line',
        data: {
          datasets: [{data}]
        },
        options: {
          animation: false,
          parsing,
          normalized,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 10},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      });

      const fastChart = window.acquireChart(makeCfg(fastData, false, true), {canvas: {width: 300, height: 200}});
      const refChart = window.acquireChart(makeCfg(refData, true, false), {canvas: {width: 300, height: 200}});
      const fastMeta = fastChart.getDatasetMeta(0);

      function applyBoth(mutate) {
        mutate(fastData);
        mutate(refData);
        fastChart.update('none');
        refChart.update('none');
        assertPointMatchesData(fastChart, fastMeta, fastData);
        assertChartParity(fastChart, refChart);
      }

      // push + pop (net +1)
      applyBoth((d) => {
        d.push({x: 4, y: 50}, {x: 5, y: 60});
        d.pop();
      });
      expect(fastMeta.data.length).toBe(5);

      // push + pop (net 0, pushed item immediately popped)
      applyBoth((d) => {
        d.push({x: 9, y: 90});
        d.pop();
      });
      expect(fastMeta.data.length).toBe(5);

      // pop + push (replace tail)
      applyBoth((d) => {
        d.pop();
        d.push({x: 4, y: 85});
      });
      expect(fastMeta._parsed[4].y).toBe(85);

      // push + splice (insert and delete in same turn)
      applyBoth((d) => {
        d.push({x: 5, y: 75});
        d.splice(1, 2, {x: 1, y: 25});
      });
      expect(fastMeta.data.length).toBe(5);

      // push + splice removing newly pushed item
      applyBoth((d) => {
        d.push({x: 6, y: 65});
        d.splice(3, 3);
      });
      expect(fastMeta.data.length).toBe(3);

      // direct in-place mutation without array method hooks
      const yBeforeMutate = fastMeta.data[1].y;
      applyBoth((d) => {
        d[1].y = 92;
      });
      expect(fastMeta.data[1].y).not.toBeCloseTo(yBeforeMutate, 2);
      expect(fastMeta.data[1].y).toBeCloseTo(fastChart.scales.y.getPixelForValue(92), 6);

      // data.length truncation
      applyBoth((d) => {
        d.length = 2;
      });
      expect(fastMeta.data.length).toBe(2);

      // data.length empty truncation
      applyBoth((d) => {
        d.length = 0;
      });
      expect(fastMeta.data.length).toBe(0);
      expect(fastMeta._parsed.length).toBe(0);
    });

    it('should trigger only O(1) single-point reset calls on updateElements for parsing:true + animation:false during push + shift + update(none)', function() {
      const initialCount = 20;
      const data = [];
      for (let i = 0; i < initialCount; ++i) {
        data.push({x: i, y: waveY(i)});
      }

      const chart = window.acquireChart(makeStreamingConfig(data, true, false), {
        canvas: {width: 320, height: 200}
      });
      const meta = chart.getDatasetMeta(0);
      const updateElementsSpy = vi.spyOn(meta.controller, 'updateElements');

      for (let frame = 0; frame < 10; ++frame) {
        const callsBefore = updateElementsSpy.mock.calls.length;
        data.push({x: initialCount + frame, y: waveY(initialCount + frame)});
        data.shift();
        // Deferred _syncList on parsing:true must not invoke updateElements before chart.update()
        expect(updateElementsSpy.mock.calls.length).toBe(callsBefore);
        chart.update('none');
      }

      expect(updateElementsSpy.mock.calls.length).toBe(20);
      const resetCalls = updateElementsSpy.mock.calls.filter(call => call[3] === 'reset');
      const noneCalls = updateElementsSpy.mock.calls.filter(call => call[3] === 'none');
      expect(resetCalls.length).toBe(10);
      expect(resetCalls.every(call => call[1] === initialCount - 1 && call[2] === 1)).toBe(true);
      expect(noneCalls.length).toBe(10);
      assertPointMatchesData(chart, meta, data);
    });

    it('should preserve element-identity pool reuse during push + shift on parsing:false + animation:false', function() {
      const initialCount = 6;
      const data = [];
      for (let i = 0; i < initialCount; ++i) {
        data.push({x: i, y: waveY(i)});
      }

      const chart = window.acquireChart(makeStreamingConfig(data, false, true), {
        canvas: {width: 300, height: 200}
      });
      const meta = chart.getDatasetMeta(0);

      for (let frame = 0; frame < 4; ++frame) {
        const prevElements = meta.data.slice();
        const prev1 = meta.data[1];
        data.push({x: initialCount + frame, y: waveY(initialCount + frame)});
        data.shift();
        chart.update('none');

        expect(meta.data.length).toBe(initialCount);
        expect(meta.data[0]).toBe(prev1);
        for (let i = 1; i < initialCount - 1; ++i) {
          expect(meta.data[i]).toBe(prevElements[i + 1]);
        }
        assertPointMatchesData(chart, meta, data);
      }
    });

    it('should maintain exact parity and O(newCount) synchronous resets across unshift+shift and push+unshift on parsing:false + animation:false', function() {
      const makeInitial = () => [
        {x: 1, y: 20},
        {x: 2, y: 40},
        {x: 3, y: 60}
      ];
      const fastData = makeInitial();
      const refData = makeInitial();
      const makeCfg = (data, parsing, normalized) => ({
        type: 'line',
        data: {
          datasets: [{data}]
        },
        options: {
          animation: false,
          parsing,
          normalized,
          responsive: false,
          scales: {
            x: {type: 'linear', min: -5, max: 10},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      });

      const fastChart = window.acquireChart(makeCfg(fastData, false, true), {canvas: {width: 300, height: 200}});
      const refChart = window.acquireChart(makeCfg(refData, true, false), {canvas: {width: 300, height: 200}});
      const fastMeta = fastChart.getDatasetMeta(0);
      const updateElementsSpy = vi.spyOn(fastMeta.controller, 'updateElements');

      function applyBoth(mutate) {
        mutate(fastData);
        mutate(refData);
        fastChart.update('none');
        refChart.update('none');
        assertPointMatchesData(fastChart, fastMeta, fastData);
        assertChartParity(fastChart, refChart);
      }

      // unshift + shift (net 0) preserves all surviving element identities
      const beforeNetZero = fastMeta.data.slice();
      applyBoth((d) => {
        d.unshift({x: 0, y: 10});
        d.shift();
      });
      expect(fastMeta.data.length).toBe(3);
      expect(fastMeta.data[0]).toBe(beforeNetZero[0]);
      expect(fastMeta.data[1]).toBe(beforeNetZero[1]);
      expect(fastMeta.data[2]).toBe(beforeNetZero[2]);

      // unshift(2) + shift() (net +1) shifts surviving elements right by 1
      const beforeUnshiftShift = fastMeta.data.slice();
      applyBoth((d) => {
        d.unshift({x: -1, y: 5}, {x: 0, y: 15});
        d.shift();
      });
      expect(fastMeta.data.length).toBe(4);
      expect(fastMeta.data[1]).toBe(beforeUnshiftShift[0]);
      expect(fastMeta.data[2]).toBe(beforeUnshiftShift[1]);
      expect(fastMeta.data[3]).toBe(beforeUnshiftShift[2]);

      // push + unshift (net +2) shifts surviving elements right by 1 and appends tail
      const beforePushUnshift = fastMeta.data.slice();
      applyBoth((d) => {
        d.push({x: 4, y: 80});
        d.unshift({x: -2, y: 25});
      });
      expect(fastMeta.data.length).toBe(6);
      expect(fastMeta.data[1]).toBe(beforePushUnshift[0]);
      expect(fastMeta.data[2]).toBe(beforePushUnshift[1]);
      expect(fastMeta.data[3]).toBe(beforePushUnshift[2]);
      expect(fastMeta.data[4]).toBe(beforePushUnshift[3]);

      const resetRanges = updateElementsSpy.mock.calls
        .filter(call => call[3] === 'reset')
        .map(call => [call[1], call[2]]);
      const noneCalls = updateElementsSpy.mock.calls.filter(call => call[3] === 'none');
      expect(resetRanges).toEqual([[0, 1], [0, 2], [4, 1], [0, 1]]);
      expect(noneCalls.length).toBe(3);
      expect(updateElementsSpy.mock.calls.length).toBe(7);
    });

    it('should handle chart.update(reset) after push + shift on parsing:false + animation:false', function() {
      const data = [
        {x: 0, y: 20},
        {x: 1, y: 50},
        {x: 2, y: 80},
        {x: 3, y: 35}
      ];
      const chart = window.acquireChart(makeStreamingConfig(data, false, true), {
        canvas: {width: 300, height: 200}
      });
      const meta = chart.getDatasetMeta(0);
      const prev1 = meta.data[1];
      const prevLast = meta.data[3];
      const updateElementsSpy = vi.spyOn(meta.controller, 'updateElements');

      data.push({x: 4, y: 65});
      data.shift();
      expect(meta.data.length).toBe(4);
      expect(meta.data[0]).toBe(prev1);
      expect(meta.data[2]).toBe(prevLast);
      expect(meta.data[0].skip).toBe(false);
      expect(Number.isFinite(meta.data[3].x)).toBe(true);
      expect(Number.isFinite(meta.data[3].y)).toBe(true);
      expect(updateElementsSpy.mock.calls.length).toBe(1);
      expect(updateElementsSpy.mock.calls[0].slice(1)).toEqual([4, 1, 'reset']);

      chart.update('reset');

      expect(meta.data.length).toBe(4);
      expect(meta._parsed.length).toBe(4);
      expect(meta.data[0]).toBe(prev1);
      expect(meta.data[2]).toBe(prevLast);

      const resetRanges = updateElementsSpy.mock.calls
        .filter(call => call[3] === 'reset')
        .map(call => [call[1], call[2]]);
      expect(resetRanges).toEqual([[4, 1], [0, 4]]);

      const basePixel = chart.scales.y.getBasePixel();
      for (let i = 0; i < data.length; ++i) {
        expect(meta.data[i].x).toBeCloseTo(chart.scales.x.getPixelForValue(data[i].x), 6);
        expect(meta.data[i].y).toBeCloseTo(basePixel, 6);
        expect(meta.data[i].skip).toBe(false);
      }

      chart.update('none');
      assertPointMatchesData(chart, meta, data);
    });

    it('should stream stacked datasets with parsing:false + push + shift + update(none) in exact parity with parsing:true', function() {
      const s0 = [
        {x: 0, y: 200},
        {x: 1, y: 10},
        {x: 2, y: 20},
        {x: 3, y: 30}
      ];
      const s1 = [
        {x: 0, y: 100},
        {x: 1, y: 15},
        {x: 2, y: 25},
        {x: 3, y: 35}
      ];
      const makeStackedCfg = (d0, d1, parsing, normalized) => ({
        type: 'line',
        data: {
          datasets: [
            {label: 'S0', data: d0},
            {label: 'S1', data: d1}
          ]
        },
        options: {
          animation: false,
          parsing,
          normalized,
          responsive: false,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', stacked: true, bounds: 'data'}
          }
        }
      });

      const chart = window.acquireChart(makeStackedCfg(s0, s1, false, true), {
        canvas: {width: 300, height: 200}
      });
      expect(chart.scales.y.min).toBe(10);
      expect(chart.scales.y.max).toBe(300);

      const meta0 = chart.getDatasetMeta(0);
      const meta1 = chart.getDatasetMeta(1);
      const spy0 = vi.spyOn(meta0.controller, 'updateElements');
      const spy1 = vi.spyOn(meta1.controller, 'updateElements');

      const nextY0 = [12, 24, 18, 22];
      const nextY1 = [18, 16, 22, 13];
      for (let frame = 0; frame < nextY0.length; ++frame) {
        const prev0 = meta0.data[1];
        const prev1 = meta1.data[1];
        s0.push({x: 4 + frame, y: nextY0[frame]});
        s0.shift();
        s1.push({x: 4 + frame, y: nextY1[frame]});
        s1.shift();
        chart.update('none');

        expect(meta0.data[0]).toBe(prev0);
        expect(meta1.data[0]).toBe(prev1);
        if (frame === 0) {
          expect(chart.scales.y.max).toBe(65);
        }
      }

      const resets0 = spy0.mock.calls.filter(call => call[3] === 'reset');
      const resets1 = spy1.mock.calls.filter(call => call[3] === 'reset');
      expect(resets0.map(call => [call[1], call[2]])).toEqual([[4, 1], [4, 1], [4, 1], [4, 1]]);
      expect(resets1.map(call => [call[1], call[2]])).toEqual([[4, 1], [4, 1], [4, 1], [4, 1]]);
      expect(spy0.mock.calls.filter(call => call[3] === 'none').length).toBe(nextY0.length);
      expect(spy1.mock.calls.filter(call => call[3] === 'none').length).toBe(nextY1.length);

      const xScale = chart.scales.x;
      const yScale = chart.scales.y;
      for (let i = 0; i < s0.length; ++i) {
        expect(meta0.data[i].x).toBeCloseTo(xScale.getPixelForValue(s0[i].x), 6);
        expect(meta0.data[i].y).toBeCloseTo(yScale.getPixelForValue(s0[i].y), 6);
        expect(meta1.data[i].x).toBeCloseTo(xScale.getPixelForValue(s1[i].x), 6);
        expect(meta1.data[i].y).toBeCloseTo(yScale.getPixelForValue(s0[i].y + s1[i].y), 6);
      }

      const refChart = window.acquireChart(
        makeStackedCfg(
          s0.map(pt => ({x: pt.x, y: pt.y})),
          s1.map(pt => ({x: pt.x, y: pt.y})),
          true,
          false
        ),
        {canvas: {width: 300, height: 200}}
      );
      expect(chart.scales.y.min).toBe(refChart.scales.y.min);
      expect(chart.scales.y.max).toBe(refChart.scales.y.max);
      for (let ds = 0; ds < 2; ++ds) {
        const fastM = chart.getDatasetMeta(ds);
        const refM = refChart.getDatasetMeta(ds);
        expect(fastM.data.length).toBe(refM.data.length);
        for (let i = 0; i < refM.data.length; ++i) {
          expect(fastM.data[i].x).toBeCloseTo(refM.data[i].x, 6);
          expect(fastM.data[i].y).toBeCloseTo(refM.data[i].y, 6);
          expect(fastM.data[i].skip).toBe(refM.data[i].skip);
        }
      }
    });

    it('should update only the pushed item stack bucket in O(1) on stacked parsing:false push()', function() {
      const count = 200;
      const data = [];
      for (let i = 0; i < count; ++i) {
        data.push({x: i, y: 10 + (i % 5)});
      }
      const chart = window.acquireChart({
        type: 'line',
        data: {datasets: [{label: 'S0', data}]},
        options: {
          animation: false,
          parsing: false,
          normalized: true,
          responsive: false,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', stacked: true}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      delete data[0]._stacks;
      data.push({x: count, y: 42});

      // Sliced updateStacks(this, parsed, start, count) must touch only index `count`, not index 0
      expect(data[0]._stacks).toBeUndefined();
      expect(data[count]._stacks).toBeDefined();
      expect(chart._stacks['x.y.line'][count][0]).toBe(42);

      chart.update('none');
      expect(data[0]._stacks).toBeDefined();
      expect(chart.getDatasetMeta(0).data[count].y).toBeCloseTo(chart.scales.y.getPixelForValue(42), 6);
    });
  });

  describe('Opt 3a & Opt 3b: fastPathSegment prevX=NaN and branch-wrapped segment indexing', function() {
    function acquireDenseLine(spanGaps, reverseAxes) {
      const data = makeDensePoints(700, 280, 420);
      return window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data,
            borderColor: '#ff0000',
            borderWidth: 2,
            borderJoinStyle: 'bevel',
            pointRadius: 0,
            tension: 0,
            stepped: false,
            borderDash: [],
            spanGaps
          }]
        },
        options: {
          animation: false,
          parsing: false,
          normalized: true,
          responsive: false,
          plugins: {
            legend: {display: false},
            tooltip: {enabled: false}
          },
          scales: {
            x: {type: 'linear', min: 0, max: 699, reverse: reverseAxes},
            y: {type: 'linear', min: 0, max: 100, reverse: reverseAxes}
          }
        }
      }, {
        canvas: {width: 240, height: 200}
      });
    }

    function assertDenseLinePixels(chart, spanGaps) {
      const area = chart.chartArea;
      const xScale = chart.scales.x;
      const yScale = chart.scales.y;
      const peakY = yScale.getPixelForValue(85);
      const troughY = yScale.getPixelForValue(15);
      const topExpected = Math.min(peakY, troughY);
      const bottomExpected = Math.max(peakY, troughY);

      const fullScan = scanRedRegion(chart.ctx, area.left, area.top, area.right - area.left, area.bottom - area.top);
      expect(fullScan.count).toBeGreaterThan(200);
      expect(Math.abs(fullScan.minY - topExpected)).toBeLessThanOrEqual(3);
      expect(Math.abs(fullScan.maxY - bottomExpected)).toBeLessThanOrEqual(3);

      // Guard against accidental minY=0 / maxY=0 leak outside the data band
      const aboveBand = scanRedRegion(chart.ctx, 0, 0, chart.canvas.width, Math.max(0, Math.floor(topExpected) - 4));
      expect(aboveBand.count).toBe(0);
      const belowStart = Math.ceil(bottomExpected) + 4;
      const belowBand = scanRedRegion(chart.ctx, 0, belowStart, chart.canvas.width, Math.max(0, chart.canvas.height - belowStart));
      expect(belowBand.count).toBe(0);

      // Both halves must draw peaks and troughs within shared integer x columns
      const leftX = xScale.getPixelForValue(140);
      const rightX = xScale.getPixelForValue(560);
      expect(hasRedNear(chart.ctx, leftX, peakY, 3)).toBe(true);
      expect(hasRedNear(chart.ctx, leftX, troughY, 3)).toBe(true);
      expect(hasRedNear(chart.ctx, rightX, peakY, 3)).toBe(true);
      expect(hasRedNear(chart.ctx, rightX, troughY, 3)).toBe(true);

      // Interior of the NaN gap [280..420] -> inspect safe inner range [305..395]
      const gapX0 = xScale.getPixelForValue(305);
      const gapX1 = xScale.getPixelForValue(395);
      const gapLeft = Math.min(gapX0, gapX1);
      const gapWidth = Math.abs(gapX1 - gapX0);
      expect(gapWidth).toBeGreaterThan(12);
      const gapScan = scanRedRegion(chart.ctx, gapLeft, area.top, gapWidth, area.bottom - area.top);
      if (spanGaps) {
        expect(gapScan.count).toBeGreaterThan(15);
      } else {
        expect(gapScan.count).toBe(0);
      }
    }

    it('should render exact peaks, troughs, and NaN gap pixels for a dense 700-point line with spanGaps:false and spanGaps:true', function() {
      const gappedChart = acquireDenseLine(false, false);
      expect(gappedChart.getDatasetMeta(0).dataset.segments).toEqual([
        {start: 0, end: 279, loop: false},
        {start: 421, end: 699, loop: false}
      ]);
      assertDenseLinePixels(gappedChart, false);

      const spannedChart = acquireDenseLine(true, false);
      expect(spannedChart.getDatasetMeta(0).dataset.segments).toEqual([
        {start: 0, end: 699, loop: false}
      ]);
      assertDenseLinePixels(spannedChart, true);
    });

    it('should render exact peaks, troughs, and gap pixels for a dense 700-point line on reversed x and y scales', function() {
      const revGapped = acquireDenseLine(false, true);
      expect(revGapped.scales.x.getPixelForValue(0)).toBeGreaterThan(revGapped.scales.x.getPixelForValue(699));
      expect(revGapped.scales.y.getPixelForValue(85)).toBeGreaterThan(revGapped.scales.y.getPixelForValue(15));
      assertDenseLinePixels(revGapped, false);

      const revSpanned = acquireDenseLine(true, true);
      assertDenseLinePixels(revSpanned, true);
    });

    it('should wrap segment boundaries past count in solidSegments (loop:true) and render wrapped radar edges', function() {
      const labels = [];
      for (let i = 0; i < 12; ++i) {
        labels.push('S' + i);
      }
      const chart = window.acquireChart({
        type: 'radar',
        data: {
          labels,
          datasets: [{
            data: [80, 80, null, null, 80, 80, 80, 80, 80, 80, 80, 80],
            borderColor: '#ff0000',
            borderWidth: 3,
            pointRadius: 0,
            fill: false,
            spanGaps: false
          }]
        },
        options: {
          animation: false,
          responsive: false,
          plugins: {
            legend: {display: false},
            tooltip: {enabled: false}
          },
          scales: {
            r: {
              min: 0,
              max: 100,
              ticks: {display: false},
              pointLabels: {display: false}
            }
          }
        }
      }, {
        canvas: {width: 260, height: 260}
      });

      const meta = chart.getDatasetMeta(0);
      expect(meta.dataset.segments).toEqual([{start: 4, end: 1, loop: false}]);

      const pts = meta.data;
      const midWrapA = {x: (pts[11].x + pts[0].x) / 2, y: (pts[11].y + pts[0].y) / 2};
      const midWrapB = {x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2};
      expect(hasRedNear(chart.ctx, midWrapA.x, midWrapA.y, 3)).toBe(true);
      expect(hasRedNear(chart.ctx, midWrapB.x, midWrapB.y, 3)).toBe(true);

      const gapPos2 = chart.scales.r.getPointPositionForValue(2, 80);
      const gapPos3 = chart.scales.r.getPointPositionForValue(3, 80);
      expect(hasRedNear(chart.ctx, gapPos2.x, gapPos2.y, 3)).toBe(false);
      expect(hasRedNear(chart.ctx, gapPos3.x, gapPos3.y, 3)).toBe(false);

      // Direct _computeSegments/solidSegments check with skip + stop crossing count
      const loopPoints = [];
      for (let i = 0; i < 10; ++i) {
        loopPoints.push({
          x: i * 10,
          y: 50,
          skip: i === 2 || i === 7,
          stop: i === 0
        });
      }
      const line = new Chart.elements.LineElement({
        points: loopPoints,
        _loop: true,
        options: {spanGaps: false}
      });
      expect(Chart.helpers._computeSegments(line)).toEqual([
        {start: 3, end: 6, loop: false},
        {start: 8, end: 9, loop: false},
        {start: 0, end: 1, loop: false}
      ]);
    });

    it('should produce exact path commands and pixels across wrapped fastPathSegment boundaries (start + ilen >= count)', function() {
      const count = 520;
      const start = 400;
      const end = 119;
      const points = new Array(count);

      // Populate wrapped order [400..519, 0..119] with dense shared integer x columns across the wrap boundary
      // step 119 (idx 519), step 120 (idx 0), and step 121 (idx 1) all share truncX = 48 with y = 60, 20, 100
      for (let step = 0; step < count; ++step) {
        const idx = (start + step) % count;
        const x = 10 + step * 0.32;
        let y;
        if (step % 3 === 0) {
          y = 20;
        } else if (step % 3 === 1) {
          y = 100;
        } else {
          y = 60;
        }
        points[idx] = {x, y, skip: idx === 2};
      }

      const opts = {
        borderDash: [],
        cubicInterpolationMode: 'default',
        spanGaps: true,
        stepped: false,
        tension: 0
      };
      const wrappedLine = new Chart.elements.LineElement({points, _loop: false, options: opts});
      const unwrappedPoints = points.slice(start).concat(points.slice(0, end + 1));
      const unwrappedLine = new Chart.elements.LineElement({points: unwrappedPoints, _loop: false, options: opts});
      const wrappedSeg = {start, end, loop: false};
      const unwrappedSeg = {start: 0, end: unwrappedPoints.length - 1, loop: false};

      const fwdWrapped = recordPath((ctx) => wrappedLine.pathSegment(ctx, wrappedSeg));
      const fwdUnwrapped = recordPath((ctx) => unwrappedLine.pathSegment(ctx, unwrappedSeg));
      expect(fwdWrapped.length).toBeGreaterThan(80);
      expect(fwdWrapped).toEqual(fwdUnwrapped);

      const revWrapped = recordPath((ctx) => wrappedLine.pathSegment(ctx, wrappedSeg, {reverse: true}));
      const revUnwrapped = recordPath((ctx) => unwrappedLine.pathSegment(ctx, unwrappedSeg, {reverse: true}));
      expect(revWrapped).toEqual(revUnwrapped);

      const revNoMoveWrapped = recordPath((ctx) => wrappedLine.pathSegment(ctx, wrappedSeg, {reverse: true, move: false}));
      const revNoMoveUnwrapped = recordPath((ctx) => unwrappedLine.pathSegment(ctx, unwrappedSeg, {reverse: true, move: false}));
      expect(revNoMoveWrapped[0][0]).toBe('lineTo');
      expect(revNoMoveWrapped).toEqual(revNoMoveUnwrapped);

      function renderToCanvas(line, segment) {
        const canvas = document.createElement('canvas');
        canvas.width = 220;
        canvas.height = 120;
        const ctx = canvas.getContext('2d');
        ctx.strokeStyle = '#ff0000';
        ctx.lineWidth = 2;
        ctx.beginPath();
        line.pathSegment(ctx, segment);
        ctx.stroke();
        return ctx;
      }

      const wrappedCtx = renderToCanvas(wrappedLine, wrappedSeg);
      const unwrappedCtx = renderToCanvas(unwrappedLine, unwrappedSeg);
      const boundaryX = points[0].x;
      expect(hasRedNear(wrappedCtx, boundaryX, 20, 3)).toBe(true);
      expect(hasRedNear(wrappedCtx, boundaryX, 100, 3)).toBe(true);

      const wrappedImg = wrappedCtx.getImageData(0, 0, 220, 120);
      const unwrappedImg = unwrappedCtx.getImageData(0, 0, 220, 120);
      expect(countDiffBytes(wrappedImg.data, unwrappedImg.data)).toBe(0);
    });

    it('should not collide with initial prevX=NaN at x=-2147483648, 0, -1, 2147483647 or custom extreme scales', function() {
      const opts = {
        borderDash: [],
        cubicInterpolationMode: 'default',
        spanGaps: false,
        stepped: false,
        tension: 0
      };

      const extremeXs = [-2147483648, 0, -1, 2147483647];
      for (let i = 0; i < extremeXs.length; ++i) {
        const sx = extremeXs[i];
        const line = new Chart.elements.LineElement({
          points: [
            {x: sx, y: 20},
            {x: sx, y: 80},
            {x: sx, y: 40},
            {x: 10, y: 50},
            {x: 20, y: 30}
          ],
          _loop: false,
          options: opts
        });

        expect(recordPath((ctx) => line.path(ctx))).toEqual([
          ['moveTo', sx, 20],
          ['lineTo', sx, 20],
          ['lineTo', sx, 80],
          ['lineTo', sx, 20],
          ['lineTo', sx, 40],
          ['lineTo', 10, 50],
          ['lineTo', 20, 30]
        ]);
      }

      class ExtremeNegXLinearScale extends Chart.LinearScale {
        getPixelForValue(value) {
          if (value <= 0) {
            return -2147483648;
          }
          return super.getPixelForValue(value);
        }
      }
      ExtremeNegXLinearScale.id = 'extremeNegXLinear';

      Chart.register(ExtremeNegXLinearScale);
      try {
        const chart = window.acquireChart({
          type: 'line',
          data: {
            datasets: [{
              data: [
                {x: 0, y: 20},
                {x: 0, y: 80},
                {x: 0, y: 40},
                {x: 5, y: 50},
                {x: 10, y: 30}
              ],
              tension: 0,
              pointRadius: 0
            }]
          },
          options: {
            animation: false,
            parsing: false,
            normalized: true,
            responsive: false,
            scales: {
              x: {type: 'extremeNegXLinear', min: 0, max: 10},
              y: {type: 'linear', min: 0, max: 100}
            }
          }
        }, {
          canvas: {width: 240, height: 180}
        });

        const meta = chart.getDatasetMeta(0);
        const pts = meta.data;
        expect(pts[0].x).toBe(-2147483648);
        expect(pts[1].x).toBe(-2147483648);
        expect(pts[2].x).toBe(-2147483648);

        const y0 = pts[0].y;
        const y1 = pts[1].y;
        const y2 = pts[2].y;
        const minY = Math.min(y0, y1, y2);
        const maxY = Math.max(y0, y1, y2);
        expect(minY).toBeGreaterThan(5);

        expect(recordPath((ctx) => meta.dataset.path(ctx))).toEqual([
          ['moveTo', -2147483648, y0],
          ['lineTo', -2147483648, y0],
          ['lineTo', -2147483648, maxY],
          ['lineTo', -2147483648, minY],
          ['lineTo', -2147483648, y2],
          ['lineTo', pts[3].x, pts[3].y],
          ['lineTo', pts[4].x, pts[4].y]
        ]);
      } finally {
        Chart.unregister(ExtremeNegXLinearScale);
      }
    });
  });

  describe('Opt 6: helpers.intl formatNumber fast key when options is undefined', function() {
    it('should match undefined and empty options without colliding with custom options or other locales', function() {
      const formatNumber = Chart.helpers.formatNumber;

      const undefDefault = formatNumber(1234.5, 'en-US');
      const explicitUndef = formatNumber(1234.5, 'en-US', undefined);
      const emptyOpts = formatNumber(1234.5, 'en-US', {});
      const noFrac = formatNumber(1234.5, 'en-US', {maximumFractionDigits: 0});
      const twoFrac = formatNumber(1234.5, 'en-US', {minimumFractionDigits: 2});

      expect(undefDefault).toBe('1,234.5');
      expect(explicitUndef).toBe(undefDefault);
      expect(emptyOpts).toBe(undefDefault);
      expect(noFrac).toBe('1,235');
      expect(noFrac).not.toBe(undefDefault);
      expect(twoFrac).toBe('1,234.50');
      expect(twoFrac).not.toBe(undefDefault);

      // Re-query in reverse order to verify zero cache collision / poisoning
      expect(formatNumber(1234.5, 'en-US')).toBe('1,234.5');
      expect(formatNumber(1234.5, 'en-US', {})).toBe('1,234.5');
      expect(formatNumber(1234.5, 'en-US', {maximumFractionDigits: 0})).toBe('1,235');
      expect(formatNumber(1234.5, 'en-US', {minimumFractionDigits: 2})).toBe('1,234.50');

      // Separate locale with undefined options must not collide with en-US
      const deUndef = formatNumber(1234.5, 'de-DE');
      const deEmpty = formatNumber(1234.5, 'de-DE', {});
      const deNoFrac = formatNumber(1234.5, 'de-DE', {maximumFractionDigits: 0});
      expect(deUndef).toBe(deEmpty);
      expect(deUndef).not.toBe(undefDefault);
      expect(deNoFrac).not.toBe(deUndef);

      // Parity against Intl.NumberFormat across boundary numbers
      const refFmt = new Intl.NumberFormat('en-US');
      const samples = [-1234.5, 0, 42, 1000000.25];
      for (let i = 0; i < samples.length; ++i) {
        expect(formatNumber(samples[i], 'en-US')).toBe(refFmt.format(samples[i]));
        expect(formatNumber(samples[i], 'en-US', {})).toBe(refFmt.format(samples[i]));
      }
    });

    it('should handle options=null on an uncached locale, notation:compact, and locale=undefined across option variants', function() {
      const formatNumber = Chart.helpers.formatNumber;

      // options = null on a fresh uncached locale must not throw or poison cache
      const frRef = new Intl.NumberFormat('fr-FR').format(1234.5);
      expect(formatNumber(1234.5, 'fr-FR', null)).toBe(frRef);
      expect(formatNumber(1234.5, 'fr-FR')).toBe(frRef);
      expect(formatNumber(1234.5, 'fr-FR', {})).toBe(frRef);

      // non-default options such as notation: 'compact'
      expect(formatNumber(1234.5, 'en-US', {notation: 'compact'}))
        .toBe(new Intl.NumberFormat('en-US', {notation: 'compact'}).format(1234.5));
      expect(formatNumber(1234.5, 'en-US')).toBe(new Intl.NumberFormat('en-US').format(1234.5));

      // locale = undefined with options as undefined, null, and {}
      const undefLocaleRef = new Intl.NumberFormat(undefined).format(1234.5);
      expect(formatNumber(1234.5, undefined)).toBe(undefLocaleRef);
      expect(formatNumber(1234.5, undefined, undefined)).toBe(undefLocaleRef);
      expect(formatNumber(1234.5, undefined, null)).toBe(undefLocaleRef);
      expect(formatNumber(1234.5, undefined, {})).toBe(undefLocaleRef);
      expect(formatNumber(1234.5, undefined, {maximumFractionDigits: 0}))
        .toBe(new Intl.NumberFormat(undefined, {maximumFractionDigits: 0}).format(1234.5));
    });
  });

  describe('Opt 5: DatasetController.getMinMax module-level skipParsed for stacked charts', function() {
    it('should preserve exact stacked yScale min/max with NaN/null values and scales.x user bounds', function() {
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [
            {
              label: 'S0',
              data: [
                {x: 0, y: 100},
                {x: 2, y: 10},
                {x: 3, y: null},
                {x: 4, y: NaN},
                {x: 5, y: 40},
                {x: 6, y: -15},
                {x: 8, y: -200}
              ]
            },
            {
              label: 'S1',
              data: [
                {x: 0, y: 150},
                {x: 2, y: 25},
                {x: 3, y: 12},
                {x: 4, y: null},
                {x: 5, y: NaN},
                {x: 6, y: -5},
                {x: 8, y: -300}
              ]
            }
          ]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 2, max: 6},
            y: {type: 'linear', stacked: true, bounds: 'data'}
          }
        }
      }, {
        canvas: {width: 300, height: 200}
      });

      expect(chart.scales.y.min).toBe(-20);
      expect(chart.scales.y.max).toBe(40);
      expect(chart.getDatasetMeta(0).controller.getMinMax(chart.scales.y, true)).toEqual({min: -15, max: 40});
      expect(chart.getDatasetMeta(1).controller.getMinMax(chart.scales.y, true)).toEqual({min: -20, max: 35});

      // Also guard the sorted forward + reverse loops in getMinMax when otherScale (y) has user bounds
      const sortedXChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            data: [
              {x: 1, y: 100},
              {x: 2, y: 20},
              {x: 3, y: 30},
              {x: 4, y: -10}
            ]
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', bounds: 'data'},
            y: {type: 'linear', min: 0, max: 50, stacked: true}
          }
        }
      }, {
        canvas: {width: 300, height: 200}
      });

      expect(sortedXChart.scales.x.min).toBe(2);
      expect(sortedXChart.scales.x.max).toBe(3);
    });

    it('should preserve exact stacked yScale min/max when xScale is unbounded with NaN and undefined otherAxis values', function() {
      // Directly guards IEEE-754 semantics (otherMin > otherValue || otherMax < otherValue):
      // replacing with !(otherMin <= otherValue && otherMax >= otherValue) would silently drop
      // NaN and undefined otherValue entries when otherMin = -Infinity and otherMax = +Infinity.
      const unboundedChart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [
            {
              label: 'S0',
              data: [
                {x: 0, y: 10},
                {x: NaN, y: 50},
                {x: undefined, y: -30},
                {x: 1, y: 5}
              ]
            },
            {
              label: 'S1',
              data: [
                {x: 0, y: 15},
                {x: NaN, y: 40},
                {x: undefined, y: -25},
                {x: 1, y: 5}
              ]
            }
          ]
        },
        options: {
          animation: false,
          parsing: false,
          responsive: false,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', stacked: true, bounds: 'data'}
          }
        }
      }, {
        canvas: {width: 300, height: 200}
      });

      expect(unboundedChart.scales.y.min).toBe(-55);
      expect(unboundedChart.scales.y.max).toBe(90);
      expect(unboundedChart.getDatasetMeta(0).controller.getMinMax(unboundedChart.scales.y, true)).toEqual({min: -30, max: 50});
      expect(unboundedChart.getDatasetMeta(1).controller.getMinMax(unboundedChart.scales.y, true)).toEqual({min: -55, max: 90});

      const parsedUnbounded = window.acquireChart({
        type: 'line',
        data: {
          datasets: [
            {
              label: 'P0',
              data: [
                {x: 0, y: 10},
                {x: 1, y: null},
                {x: 2, y: NaN},
                {x: 3, y: -12}
              ]
            },
            {
              label: 'P1',
              data: [
                {x: 0, y: 20},
                {x: 1, y: 15},
                {x: 2, y: NaN},
                {x: 3, y: -8}
              ]
            }
          ]
        },
        options: {
          animation: false,
          parsing: true,
          responsive: false,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', stacked: true, bounds: 'data'}
          }
        }
      }, {
        canvas: {width: 300, height: 200}
      });

      expect(parsedUnbounded.scales.y.min).toBe(-20);
      expect(parsedUnbounded.scales.y.max).toBe(30);
    });
  });

});
