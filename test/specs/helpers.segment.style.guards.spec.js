describe('helpers.segment dynamic style splitting and rendering guards (Plan #13)', function() {
  function createSolidPattern(color) {
    const tile = document.createElement('canvas');
    tile.width = 4;
    tile.height = 4;
    const tileCtx = tile.getContext('2d');
    tileCtx.fillStyle = color;
    tileCtx.fillRect(0, 0, 4, 4);
    return tileCtx.createPattern(tile, 'repeat');
  }

  function createSolidGradient(color) {
    const scratch = document.createElement('canvas');
    scratch.width = 16;
    scratch.height = 16;
    const scratchCtx = scratch.getContext('2d');
    const grad = scratchCtx.createLinearGradient(0, 0, 100, 0);
    grad.addColorStop(0, color);
    grad.addColorStop(1, color);
    return grad;
  }

  function createSegmentChart(data, segment, extraDataset) {
    return window.acquireChart({
      type: 'line',
      data: {
        datasets: [Object.assign({
          label: 'Segmented',
          data,
          borderColor: 'rgb(255, 0, 0)',
          borderWidth: 8,
          pointRadius: 0,
          segment
        }, extraDataset || {})]
      },
      options: {
        animation: false,
        responsive: false,
        layout: {padding: 0},
        plugins: {
          legend: {display: false},
          title: {display: false},
          tooltip: {enabled: false}
        },
        scales: {
          x: {type: 'linear', min: 0, max: 100, display: false},
          y: {type: 'linear', min: 0, max: 100, display: false}
        }
      }
    }, {canvas: {width: 400, height: 120}});
  }

  function samplePixel(chart, xVal, yVal) {
    const px = Math.round(chart.scales.x.getPixelForValue(xVal));
    const py = Math.round(chart.scales.y.getPixelForValue(yVal));
    return chart.ctx.getImageData(px, py, 1, 1).data;
  }

  it('should merge identical CanvasGradient references and split on distinct CanvasGradient switches with exact pixels', function() {
    const redGrad = createSolidGradient('rgb(255, 0, 0)');
    const blueGrad = createSolidGradient('rgb(0, 0, 255)');

    const chart = createSegmentChart(
      [
        {x: 0, y: 50},
        {x: 25, y: 50},
        {x: 50, y: 50},
        {x: 75, y: 50},
        {x: 100, y: 50}
      ],
      {
        borderColor: (ctx) => ctx.p0DataIndex < 2 ? redGrad : blueGrad
      }
    );

    const segments = chart.getDatasetMeta(0).dataset.segments;
    expect(segments.length).toBe(2);
    expect(segments[0]).toEqual(expect.objectContaining({start: 0, end: 2}));
    expect(segments[0].style.borderColor).toBe(redGrad);
    expect(segments[1]).toEqual(expect.objectContaining({start: 2, end: 4}));
    expect(segments[1].style.borderColor).toBe(blueGrad);

    const leftPx = samplePixel(chart, 25, 50);
    expect(leftPx[0]).toBeGreaterThan(200);
    expect(leftPx[2]).toBeLessThan(50);
    expect(leftPx[3]).toBeGreaterThan(200);

    const rightPx = samplePixel(chart, 75, 50);
    expect(rightPx[2]).toBeGreaterThan(200);
    expect(rightPx[0]).toBeLessThan(50);
    expect(rightPx[3]).toBeGreaterThan(200);
  });

  it('should merge identical CanvasPattern references and split across CanvasPattern, CanvasGradient, and string switches', function() {
    const redPattern = createSolidPattern('rgb(255, 0, 0)');
    const greenPattern = createSolidPattern('rgb(0, 180, 0)');
    const blueGrad = createSolidGradient('rgb(0, 0, 255)');

    const chart = createSegmentChart(
      [
        {x: 0, y: 50},
        {x: 20, y: 50},
        {x: 40, y: 50},
        {x: 60, y: 50},
        {x: 80, y: 50},
        {x: 100, y: 50}
      ],
      {
        borderColor: (ctx) => {
          if (ctx.p0DataIndex <= 1) {
            return redPattern;
          }
          if (ctx.p0DataIndex === 2) {
            return greenPattern;
          }
          if (ctx.p0DataIndex === 3) {
            return blueGrad;
          }
          return 'rgb(255, 255, 0)';
        }
      }
    );

    const segments = chart.getDatasetMeta(0).dataset.segments;
    expect(segments.length).toBe(4);
    expect(segments.map(s => [s.start, s.end])).toEqual([
      [0, 2],
      [2, 3],
      [3, 4],
      [4, 5]
    ]);
    expect(segments[0].style.borderColor).toBe(redPattern);
    expect(segments[1].style.borderColor).toBe(greenPattern);
    expect(segments[2].style.borderColor).toBe(blueGrad);
    expect(segments[3].style.borderColor).toBe('rgb(255, 255, 0)');

    const pRed = samplePixel(chart, 20, 50);
    const pGreen = samplePixel(chart, 50, 50);
    const pBlue = samplePixel(chart, 70, 50);
    const pYellow = samplePixel(chart, 90, 50);

    expect(pRed[0]).toBeGreaterThan(200);
    expect(pRed[1]).toBeLessThan(50);
    expect(pGreen[1]).toBeGreaterThan(150);
    expect(pGreen[0]).toBeLessThan(50);
    expect(pBlue[2]).toBeGreaterThan(200);
    expect(pBlue[0]).toBeLessThan(50);
    expect(pYellow[0]).toBeGreaterThan(200);
    expect(pYellow[1]).toBeGreaterThan(200);
    expect(pYellow[2]).toBeLessThan(50);
  });

  it('should merge adjacent segments when borderDash returns fresh equivalent [5, 5] arrays and split on content or length changes', function() {
    const sameDashChart = createSegmentChart(
      [
        {x: 0, y: 50},
        {x: 20, y: 50},
        {x: 40, y: 50},
        {x: 60, y: 50},
        {x: 80, y: 50},
        {x: 100, y: 50}
      ],
      {
        borderDash: () => [5, 5]
      }
    );

    const mergedSegments = sameDashChart.getDatasetMeta(0).dataset.segments;
    expect(mergedSegments.length).toBe(1);
    expect(mergedSegments[0]).toEqual(expect.objectContaining({start: 0, end: 5}));
    expect(mergedSegments[0].style.borderDash).toEqual([5, 5]);

    const yPx = Math.round(sameDashChart.scales.y.getPixelForValue(50));
    const row = sameDashChart.ctx.getImageData(20, yPx, 360, 1).data;
    let opaqueCount = 0;
    let transparentCount = 0;
    for (let i = 0; i < row.length; i += 4) {
      if (row[i + 3] > 200) {
        opaqueCount++;
      } else if (row[i + 3] === 0) {
        transparentCount++;
      }
    }
    expect(opaqueCount).toBeGreaterThan(50);
    expect(transparentCount).toBeGreaterThan(50);

    const varyingDashChart = createSegmentChart(
      [
        {x: 0, y: 50},
        {x: 20, y: 50},
        {x: 40, y: 50},
        {x: 60, y: 50},
        {x: 80, y: 50},
        {x: 100, y: 50}
      ],
      {
        borderDash: (ctx) => {
          if (ctx.p0DataIndex <= 1) {
            return [5, 5];
          }
          if (ctx.p0DataIndex === 2) {
            return [10, 2];
          }
          if (ctx.p0DataIndex === 3) {
            return [5, 5, 2];
          }
          return [];
        }
      }
    );

    const splitSegments = varyingDashChart.getDatasetMeta(0).dataset.segments;
    expect(splitSegments.length).toBe(4);
    expect(splitSegments.map(s => [s.start, s.end])).toEqual([
      [0, 2],
      [2, 3],
      [3, 4],
      [4, 5]
    ]);
    expect(splitSegments.map(s => s.style.borderDash)).toEqual([
      [5, 5],
      [10, 2],
      [5, 5, 2],
      []
    ]);
  });

  it('should split accurately when segment callbacks mix undefined fallback with distinct colors and border properties', function() {
    const chart = createSegmentChart(
      [
        {x: 0, y: 50},
        {x: 20, y: 50},
        {x: 40, y: 50},
        {x: 60, y: 50},
        {x: 80, y: 50},
        {x: 100, y: 50}
      ],
      {
        borderColor: (ctx) => {
          if (ctx.p0DataIndex === 1) {
            return 'rgb(0, 0, 255)';
          }
          if (ctx.p0DataIndex === 2) {
            return 'rgb(0, 200, 0)';
          }
          return undefined;
        },
        borderWidth: (ctx) => ctx.p0DataIndex === 4 ? 14 : undefined
      },
      {
        borderColor: 'rgb(255, 0, 0)',
        borderWidth: 6
      }
    );

    const segments = chart.getDatasetMeta(0).dataset.segments;
    expect(segments.length).toBe(5);
    expect(segments.map(s => [s.start, s.end])).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5]
    ]);
    expect(segments[0].style.borderColor).toBeUndefined();
    expect(segments[1].style.borderColor).toBe('rgb(0, 0, 255)');
    expect(segments[2].style.borderColor).toBe('rgb(0, 200, 0)');
    expect(segments[3].style.borderColor).toBeUndefined();
    expect(segments[4].style.borderWidth).toBe(14);

    // Edge 0->1 falls back to dataset base red
    const px0 = samplePixel(chart, 10, 50);
    expect(px0[0]).toBeGreaterThan(200);
    expect(px0[2]).toBeLessThan(50);

    // Edge 1->2 uses blue override
    const px1 = samplePixel(chart, 30, 50);
    expect(px1[2]).toBeGreaterThan(200);
    expect(px1[0]).toBeLessThan(50);

    // Edge 2->3 uses green override
    const px2 = samplePixel(chart, 50, 50);
    expect(px2[1]).toBeGreaterThan(150);
    expect(px2[0]).toBeLessThan(50);

    // Edge 3->4 falls back to red again
    const px3 = samplePixel(chart, 70, 50);
    expect(px3[0]).toBeGreaterThan(200);
    expect(px3[1]).toBeLessThan(50);

    // Edge 4->5 has wider stroke (14px vs 6px), so 5px above center is opaque on edge 4->5 but transparent on edge 3->4
    const centerY = Math.round(chart.scales.y.getPixelForValue(50));
    const narrowX = Math.round(chart.scales.x.getPixelForValue(70));
    const wideX = Math.round(chart.scales.x.getPixelForValue(90));
    expect(chart.ctx.getImageData(narrowX, centerY - 5, 1, 1).data[3]).toBe(0);
    expect(chart.ctx.getImageData(wideX, centerY - 5, 1, 1).data[3]).toBeGreaterThan(200);
  });

  it('should split on borderDashOffset, borderCapStyle, borderJoinStyle, and spanGaps skipped-segment styling', function() {
    const propChart = createSegmentChart(
      [
        {x: 0, y: 50},
        {x: 25, y: 50},
        {x: 50, y: 50},
        {x: 75, y: 50},
        {x: 100, y: 50}
      ],
      {
        borderDashOffset: (ctx) => ctx.p0DataIndex === 1 ? 4 : 0,
        borderCapStyle: (ctx) => ctx.p0DataIndex === 2 ? 'round' : 'butt',
        borderJoinStyle: (ctx) => ctx.p0DataIndex === 3 ? 'bevel' : 'miter'
      }
    );

    const propSegments = propChart.getDatasetMeta(0).dataset.segments;
    expect(propSegments.length).toBe(4);
    expect(propSegments.map(s => [s.start, s.end])).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4]
    ]);

    const gapChart = createSegmentChart(
      [
        {x: 0, y: 50},
        {x: 25, y: 50},
        {x: 50, y: null},
        {x: 75, y: 50},
        {x: 100, y: 50}
      ],
      {
        borderColor: (ctx) => (ctx.p0.skip || ctx.p1.skip) ? 'rgb(0, 0, 255)' : undefined,
        borderDash: (ctx) => (ctx.p0.skip || ctx.p1.skip) ? [6, 6] : undefined
      },
      {
        spanGaps: true,
        borderColor: 'rgb(255, 0, 0)'
      }
    );

    const gapSegments = gapChart.getDatasetMeta(0).dataset.segments;
    expect(gapSegments.length).toBe(3);
    expect(gapSegments.map(s => [s.start, s.end])).toEqual([
      [0, 1],
      [1, 3],
      [3, 4]
    ]);
    expect(gapSegments[1].style.borderColor).toBe('rgb(0, 0, 255)');
    expect(gapSegments[1].style.borderDash).toEqual([6, 6]);

    // Check blue dashed pixels appear across the bridged gap (x in 30..70)
    const yPx = Math.round(gapChart.scales.y.getPixelForValue(50));
    const startX = Math.round(gapChart.scales.x.getPixelForValue(30));
    const endX = Math.round(gapChart.scales.x.getPixelForValue(70));
    const gapRow = gapChart.ctx.getImageData(startX, yPx, endX - startX, 1).data;
    let blueOpaque = 0;
    let gapTransparent = 0;
    for (let i = 0; i < gapRow.length; i += 4) {
      if (gapRow[i + 3] > 200 && gapRow[i + 2] > 200 && gapRow[i] < 50) {
        blueOpaque++;
      } else if (gapRow[i + 3] === 0) {
        gapTransparent++;
      }
    }
    expect(blueOpaque).toBeGreaterThan(20);
    expect(gapTransparent).toBeGreaterThan(20);
  });
});
