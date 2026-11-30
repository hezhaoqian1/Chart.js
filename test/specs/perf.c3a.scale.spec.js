describe('Perf C3A: Scale.update no-op autoSkip _labelSizes preservation and sampleSize guard', function() {
  it('should invoke _computeLabelSizes only once when autoSkip keeps all ticks on horizontal and vertical scales', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['A', 'B', 'C', 'D'],
        datasets: [{data: [10, 20, 30, 40]}]
      },
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {ticks: {autoSkip: true}},
          y: {ticks: {autoSkip: true}}
        }
      }
    }, {canvas: {width: 600, height: 400}});

    const xScale = chart.scales.x;
    const yScale = chart.scales.y;
    const xSpy = vi.spyOn(xScale, '_computeLabelSizes');
    const ySpy = vi.spyOn(yScale, '_computeLabelSizes');
    try {
      xScale.update(600, 400);
      yScale.update(600, 400);
      expect(xScale.ticks.length).toBe(4);
      expect(xSpy.mock.calls.length).toBe(1);
      expect(ySpy.mock.calls.length).toBe(1);
      expect(xScale._labelSizes.widths.length).toBe(xScale.ticks.length);
      expect(yScale._labelSizes.widths.length).toBe(yScale.ticks.length);
    } finally {
      xSpy.mockRestore();
      ySpy.mockRestore();
    }
  });

  it('should invalidate _labelSizes and recompute when autoSkip drops ticks', function() {
    const labels = [];
    const data = [];
    for (let i = 0; i < 40; ++i) {
      labels.push('LONG_CATEGORY_LABEL_' + i);
      data.push(i);
    }
    const chart = window.acquireChart({
      type: 'line',
      data: {labels, datasets: [{data}]},
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {ticks: {autoSkip: true, maxRotation: 0}}
        }
      }
    }, {canvas: {width: 200, height: 200}});

    const xScale = chart.scales.x;
    const xSpy = vi.spyOn(xScale, '_computeLabelSizes');
    try {
      xScale.update(200, 200);
      expect(xScale.ticks.length).toBeLessThan(40);
      expect(xSpy.mock.calls.length).toBe(2);
      expect(xScale._labelSizes.widths.length).toBe(xScale.ticks.length);
    } finally {
      xSpy.mockRestore();
    }
  });

  it('should invalidate _labelSizes when sampleSize < ticks.length even if autoSkip drops zero ticks', function() {
    const labels = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5'];
    const chart = window.acquireChart({
      type: 'line',
      data: {labels, datasets: [{data: [1, 2, 3, 4, 5, 6]}]},
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {
            ticks: {
              autoSkip: true,
              sampleSize: 3,
              callback: function(val, idx, ticks) {
                return ticks.length === 3 ? 'X' : 'WIDE_FULL_LABEL_' + idx;
              }
            }
          }
        }
      }
    }, {canvas: {width: 900, height: 300}});

    const xScale = chart.scales.x;
    const xSpy = vi.spyOn(xScale, '_computeLabelSizes');
    try {
      xScale.update(900, 300);
      expect(xScale.ticks.length).toBe(6);
      expect(xSpy.mock.calls.length).toBe(2);
      const shortWidth = xScale.ctx.measureText('X').width;
      expect(xScale._labelSizes.widest.width).toBeGreaterThan(shortWidth * 4);
    } finally {
      xSpy.mockRestore();
    }
  });

  it('should invalidate _labelSizes when sampleSize full-pass callback filters out ticks via null', function() {
    const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
    const chart = window.acquireChart({
      type: 'line',
      data: {labels, datasets: [{data: [1, 2, 3, 4, 5, 6]}]},
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {
            ticks: {
              autoSkip: true,
              sampleSize: 3,
              callback: function(val, idx, ticks) {
                if (ticks.length === 3) {
                  return 'S' + idx;
                }
                return idx % 2 === 0 ? 'KEEP_' + idx : null;
              }
            }
          }
        }
      }
    }, {canvas: {width: 900, height: 300}});

    const xScale = chart.scales.x;
    const xSpy = vi.spyOn(xScale, '_computeLabelSizes');
    try {
      xScale.update(900, 300);
      expect(xScale.ticks.length).toBe(3);
      expect(xSpy.mock.calls.length).toBe(2);
      expect(xScale._labelSizes.widths.length).toBe(3);
    } finally {
      xSpy.mockRestore();
    }
  });
});
