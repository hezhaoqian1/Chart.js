describe('Plugin.decimation min-max sliding-window and trailing-bucket fixes', function() {
  function createMinMaxChart(data, extraOptions, extraConfig) {
    return acquireChart({
      type: 'line',
      data: {
        datasets: [{
          data
        }]
      },
      options: Object.assign({
        animation: false,
        parsing: false,
        responsive: false,
        scales: {
          x: {
            type: 'linear'
          }
        },
        plugins: {
          decimation: {
            enabled: true,
            algorithm: 'min-max',
            threshold: 20
          }
        }
      }, extraOptions)
    }, extraConfig || {
      canvas: {
        width: 50,
        height: 50
      }
    });
  }

  it('should not include out-of-window data[start - 1] when scales.x.min clips a sliding window', function() {
    const rawData = [];
    for (let i = 0; i < 200; i++) {
      rawData.push({x: i, y: 10});
    }
    rawData[48].y = 9999;

    const chart = createMinMaxChart(rawData, {
      scales: {
        x: {
          type: 'linear',
          min: 50,
          max: 199
        }
      }
    });

    const decimated = chart.data.datasets[0].data;
    expect(decimated.length).toBeGreaterThan(2);
    expect(decimated[0]).toEqual({x: 49, y: 10});
    expect(decimated.every(p => p.x >= 49)).toBe(true);
    expect(chart.scales.y.max).toBeLessThan(100);
  });

  it('should flush trailing-bucket spikes, valleys, and endpoint on fractional availableWidth', function() {
    const rawData = [];
    for (let i = 0; i <= 200; i++) {
      rawData.push({x: i, y: 10});
    }
    rawData[198].y = 500;
    rawData[199].y = -300;
    rawData[200].y = 25;

    const chart = createMinMaxChart(rawData, {
      responsive: true,
      maintainAspectRatio: false
    }, {
      wrapper: {
        style: 'width: 50.8px; height: 100px; position: relative;'
      }
    });

    const wrapper = chart.$test.wrapper;
    try {
      expect(chart.width).toBeCloseTo(50.8, 1);
      const decimated = chart.data.datasets[0].data;
      const tail = decimated.slice(-4);
      expect(tail).toEqual([
        {x: 197, y: 10},
        {x: 199, y: 500},
        {x: 199, y: -300},
        {x: 200, y: 25}
      ]);
      expect(chart.scales.y.max).toBeGreaterThanOrEqual(500);
      expect(chart.scales.y.min).toBeLessThanOrEqual(-300);
    } finally {
      if (wrapper.parentNode) {
        wrapper.remove();
      }
    }
  });

  it('should flush burst points at xMax with integer width preserving min-before-max order', function() {
    const rawData = [];
    for (let i = 0; i < 100; i++) {
      rawData.push({x: i, y: 10});
    }
    rawData.push(
      {x: 100, y: 10},
      {x: 100, y: -250},
      {x: 100, y: 400},
      {x: 100, y: 30}
    );

    const chart = createMinMaxChart(rawData);
    const decimated = chart.data.datasets[0].data;
    const tail = decimated.slice(-4);
    expect(tail).toEqual([
      {x: 100, y: 10},
      {x: 100, y: -250},
      {x: 100, y: 400},
      {x: 100, y: 30}
    ]);
  });

  it('should preserve extrema and final endpoint when dx === 0 (identical x values)', function() {
    const rawData = [];
    for (let i = 0; i < 30; i++) {
      rawData.push({x: 1000, y: 10});
    }
    rawData[8].y = 800;
    rawData[20].y = -400;
    rawData[29].y = 42;

    const chart = createMinMaxChart(rawData, {
      plugins: {
        decimation: {
          enabled: true,
          algorithm: 'min-max',
          threshold: 5
        }
      }
    });

    const decimated = chart.data.datasets[0].data;
    expect(decimated).toEqual([
      {x: 1000, y: 10},
      {x: 1000, y: 800},
      {x: 1000, y: -400},
      {x: 1000, y: 42}
    ]);
  });

  it('should not duplicate single-point trailing bucket and keep chronological extrema order on start === 0', function() {
    const rawData = [];
    for (let i = 0; i <= 200; i++) {
      rawData.push({x: i, y: 10});
    }
    // Bucket 10: x = 40..43 -> max before min
    rawData[41].y = 300;
    rawData[42].y = -150;
    // Bucket 20: x = 80..83 -> min before max
    rawData[81].y = -180;
    rawData[82].y = 260;

    const chart = createMinMaxChart(rawData);
    const decimated = chart.data.datasets[0].data;
    expect(decimated[0]).toEqual({x: 0, y: 10});
    expect(decimated[decimated.length - 1]).toEqual({x: 200, y: 10});
    expect(decimated[decimated.length - 2].x).toBeLessThan(200);

    for (let i = 1; i < decimated.length; i++) {
      expect(decimated[i].x).toBeGreaterThanOrEqual(decimated[i - 1].x);
    }

    const maxIdx1 = decimated.findIndex(p => p.y === 300);
    const minIdx1 = decimated.findIndex(p => p.y === -150);
    expect(maxIdx1).toBeGreaterThan(-1);
    expect(minIdx1).toBeGreaterThan(maxIdx1);

    const minIdx2 = decimated.findIndex(p => p.y === -180);
    const maxIdx2 = decimated.findIndex(p => p.y === 260);
    expect(minIdx2).toBeGreaterThan(-1);
    expect(maxIdx2).toBeGreaterThan(minIdx2);
  });

  it('should stay accurate across live streaming push+shift sliding-window updates', function() {
    const rawData = [];
    for (let i = 0; i < 200; i++) {
      rawData.push({x: i, y: 10});
    }

    const chart = createMinMaxChart(rawData, {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: {
          type: 'linear',
          min: 50,
          max: 199
        }
      }
    }, {
      wrapper: {
        style: 'width: 50.8px; height: 100px; position: relative;'
      }
    });

    const wrapper = chart.$test.wrapper;
    try {
      for (let tick = 1; tick <= 5; tick++) {
        const nextX = rawData[rawData.length - 1].x + 1;
        rawData.push(
          {x: nextX, y: 10},
          {x: nextX + 0.1, y: 600 + tick},
          {x: nextX + 0.2, y: 30 + tick}
        );
        rawData.shift();
        rawData.shift();
        rawData.shift();

        const winMin = rawData[50].x;
        const winMax = rawData[rawData.length - 1].x;
        // Poison the point immediately before start (start = 49, so index 48)
        rawData[48].y = 50000;

        chart.options.scales.x.min = winMin;
        chart.options.scales.x.max = winMax;
        chart.update('none');

        const decimated = chart.data.datasets[0].data;
        expect(decimated[0].x).toBe(rawData[49].x);
        expect(decimated.some(p => p.y === 50000)).toBe(false);
        expect(decimated.some(p => p.y === 600 + tick)).toBe(true);
        expect(decimated[decimated.length - 1]).toEqual({x: nextX + 0.2, y: 30 + tick});
        for (let i = 1; i < decimated.length; i++) {
          expect(decimated[i].x).toBeGreaterThanOrEqual(decimated[i - 1].x);
        }
      }
    } finally {
      if (wrapper.parentNode) {
        wrapper.remove();
      }
    }
  });

  it('should flush extrema and endpoint when container width is 0 (collapsed)', function() {
    const rawData = [];
    for (let i = 0; i < 10; i++) {
      rawData.push({x: i, y: 10});
    }
    rawData[3].y = 500;
    rawData[6].y = -200;
    rawData[9].y = 15;

    const chart = createMinMaxChart(rawData, {
      plugins: {
        decimation: {
          enabled: true,
          algorithm: 'min-max'
        }
      }
    }, {
      canvas: {
        width: 0,
        height: 0
      }
    });

    expect(chart.width).toBe(0);
    const decimated = chart.data.datasets[0].data;
    expect(decimated.length).toBe(4);
    expect(decimated[0]).toEqual({x: 0, y: 10});
    expect(decimated[1].y).toBe(500);
    expect(decimated[2].y).toBe(-200);
    expect(decimated[3]).toEqual({x: 9, y: 15});
    for (let i = 1; i < decimated.length; i++) {
      expect(decimated[i].x).toBeGreaterThanOrEqual(decimated[i - 1].x);
    }
  });
});
