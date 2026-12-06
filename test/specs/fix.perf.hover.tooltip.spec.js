describe('Perf #78: hover/tooltip hit-cache deduplication and off-canvas tooltip culling', function() {
  const tooltipPlugin = Chart.registry.getPlugin('tooltip');
  const Tooltip = tooltipPlugin._element;

  function makeEvent(chart, type, x, y) {
    const rect = chart.canvas.getBoundingClientRect();
    return {
      type,
      x,
      y,
      native: new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + x,
        clientY: rect.top + y
      })
    };
  }

  function acquireOverlapScatter(extraOpts) {
    const opts = Object.assign({
      animation: false,
      responsive: false,
      interaction: {mode: 'point', intersect: true},
      scales: {
        x: {type: 'linear', min: 0, max: 100},
        y: {type: 'linear', min: 0, max: 100}
      },
      plugins: {
        tooltip: {enabled: true, animation: false}
      }
    }, extraOpts || {});
    return acquireChart({
      type: 'scatter',
      data: {
        datasets: [
          {label: 'DS0', data: [{x: 50, y: 50}], pointRadius: 5, pointHitRadius: 10},
          {label: 'DS1', data: [{x: 50, y: 50}], pointRadius: 5, pointHitRadius: 10}
        ]
      },
      options: opts
    }, {canvas: {width: 300, height: 200}});
  }

  function pixelDiff(ctxA, ctxB, w, h) {
    const a = ctxA.getImageData(0, 0, w, h).data;
    const b = ctxB.getImageData(0, 0, w, h).data;
    let diff = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) {
        diff++;
      }
    }
    return diff;
  }

  function baseTooltipOptions(extra) {
    const opts = Object.assign({
      enabled: true,
      padding: 6,
      bodyFont: {family: 'Arial', size: 12, lineHeight: 1.2},
      bodyColor: 'rgb(255, 255, 255)',
      bodyAlign: 'left',
      bodySpacing: 2,
      titleFont: {family: 'Arial', size: 12, lineHeight: 1.2},
      titleColor: '#fff',
      titleAlign: 'left',
      titleSpacing: 2,
      titleMarginBottom: 6,
      footerFont: {family: 'Arial', size: 12, lineHeight: 1.2},
      footerColor: '#fff',
      footerAlign: 'left',
      footerSpacing: 2,
      footerMarginTop: 6,
      caretSize: 5,
      cornerRadius: 6,
      caretPadding: 2,
      borderColor: '#aaa',
      borderWidth: 0,
      backgroundColor: 'rgba(0,0,0,0.8)',
      multiKeyBackground: '#fff',
      displayColors: true,
      boxWidth: 12,
      boxHeight: 12,
      boxPadding: 2
    }, extra || {});
    opts.setContext = () => opts;
    return opts;
  }

  it('should deduplicate hover and tooltip hit-testing in one event and isolate reverse/onHover mutation', function() {
    let hoverCalls = 0;
    const chart = acquireOverlapScatter({
      onHover(_e, active) {
        hoverCalls++;
        // In-place mutation in onHover must not corrupt cached hitItems for tooltip
        active.reverse();
      },
      plugins: {
        tooltip: {enabled: true, animation: false, reverse: true}
      }
    });

    const pt = chart.getDatasetMeta(0).data[0];
    const inRangeSpy = vi.spyOn(Chart.PointElement.prototype, 'inRange');
    try {
      chart._eventHandler(makeEvent(chart, 'mousemove', pt.x, pt.y));

      // RED before patch (4 calls: 2 hover + 2 tooltip); GREEN after patch (2 calls: 1 cached pass)
      expect(hoverCalls).toBe(1);
      expect(inRangeSpy).toHaveBeenCalledTimes(2);
      expect(chart.tooltip.getActiveElements().map(a => a.datasetIndex)).toEqual([1, 0]);
    } finally {
      inRangeSpy.mockRestore();
      releaseChart(chart);
    }

    // tooltip.reverse: true must not mutate chart._active or trigger spurious redraws
    const chart2 = acquireOverlapScatter({
      plugins: {
        tooltip: {enabled: true, animation: false, reverse: true}
      }
    });
    const pt2 = chart2.getDatasetMeta(0).data[0];
    chart2._eventHandler(makeEvent(chart2, 'mousemove', pt2.x, pt2.y));
    expect(chart2.getActiveElements().map(a => a.datasetIndex)).toEqual([0, 1]);
    expect(chart2.tooltip.getActiveElements().map(a => a.datasetIndex)).toEqual([1, 0]);

    const drawSpy = vi.spyOn(chart2, 'draw');
    chart2._eventHandler(makeEvent(chart2, 'mousemove', pt2.x, pt2.y));
    expect(chart2.getActiveElements().map(a => a.datasetIndex)).toEqual([0, 1]);
    expect(drawSpy).toHaveBeenCalledTimes(0);
    releaseChart(chart2);
  });

  it('should keep O(log N) replay fast path under default active hover transitions (6269a1d8 closure)', function() {
    const data = [];
    for (let i = 0; i < 2000; i++) {
      data.push({x: i, y: (i % 50) + 10});
    }
    const chart = acquireChart({
      type: 'line',
      data: {datasets: [{data, pointRadius: 0, pointHoverRadius: 5}]},
      options: {
        animation: {duration: 0},
        responsive: false,
        parsing: false,
        normalized: true,
        interaction: {mode: 'nearest', axis: 'xy', intersect: false},
        scales: {
          x: {type: 'linear', min: 0, max: 1999},
          y: {type: 'linear', min: 0, max: 100}
        },
        plugins: {tooltip: {enabled: true, animation: false}}
      }
    }, {canvas: {width: 400, height: 200}});

    const area = chart.chartArea;
    const midX = (area.left + area.right) / 2;
    const midY = (area.top + area.bottom) / 2;
    chart._eventHandler(makeEvent(chart, 'mousemove', midX, midY));
    chart.stop();

    const inRangeSpy = vi.spyOn(Chart.PointElement.prototype, 'inRange');
    try {
      chart.update('none');
      // RED before patch (Tooltip sees animator.has(chart)===true from active transition -> O(N) >= 2000)
      expect(inRangeSpy.mock.calls.length).toBeGreaterThan(0);
      expect(inRangeSpy.mock.calls.length).toBeLessThan(100);
    } finally {
      inRangeSpy.mockRestore();
      chart.stop();
      releaseChart(chart);
    }
  });

  it('should invalidate hit cache on onClick, toggleDataVisibility, setDatasetVisibility, update, destroy, e.x mutation, and bypass custom modes', function() {
    // 1. onClick invalidation
    const clickChart = acquireOverlapScatter({
      events: ['mousemove', 'click'],
      onClick(_e, _active, c) {
        c.getDatasetMeta(0).visible = false;
      }
    });
    const pt = clickChart.getDatasetMeta(0).data[0];
    clickChart._eventHandler(makeEvent(clickChart, 'click', pt.x, pt.y));
    expect(clickChart.getActiveElements().map(a => a.datasetIndex)).toEqual([0, 1]);
    expect(clickChart.tooltip.getActiveElements().map(a => a.datasetIndex)).toEqual([1]);
    releaseChart(clickChart);

    // 2. toggleDataVisibility invalidation inside onHover
    const toggleChart = acquireOverlapScatter({
      onHover(_e, _active, c) {
        c.toggleDataVisibility(0);
      }
    });
    const ptT = toggleChart.getDatasetMeta(0).data[0];
    const inRangeToggle = vi.spyOn(Chart.PointElement.prototype, 'inRange');
    try {
      toggleChart._eventHandler(makeEvent(toggleChart, 'mousemove', ptT.x, ptT.y));
      expect(inRangeToggle).toHaveBeenCalledTimes(4);
    } finally {
      inRangeToggle.mockRestore();
      releaseChart(toggleChart);
    }

    // 3. setDatasetVisibility + update('none') invalidation inside onHover
    const visChart = acquireOverlapScatter({
      onHover(_e, _active, c) {
        c.setDatasetVisibility(0, false);
        c.update('none');
      }
    });
    const ptV = visChart.getDatasetMeta(0).data[0];
    visChart._eventHandler(makeEvent(visChart, 'mousemove', ptV.x, ptV.y));
    expect(visChart.tooltip.getActiveElements().map(a => a.datasetIndex)).toEqual([1]);
    releaseChart(visChart);

    // 4. destroy() inside onHover invalidates cache before Tooltip.afterEvent (prevents null controller crash)
    const destroyChart = acquireOverlapScatter({
      onHover(_e, _active, c) {
        c.destroy();
      }
    });
    const ptD = destroyChart.getDatasetMeta(0).data[0];
    expect(() => destroyChart._eventHandler(makeEvent(destroyChart, 'mousemove', ptD.x, ptD.y))).not.toThrow();
    expect(destroyChart.tooltip.getActiveElements().length).toBe(0);

    // 5. In-place e.x mutation inside onHover misses cache
    const moveChart = acquireOverlapScatter({
      onHover(e) {
        e.x = -999;
      }
    });
    const ptM = moveChart.getDatasetMeta(0).data[0];
    moveChart._eventHandler(makeEvent(moveChart, 'mousemove', ptM.x, ptM.y));
    expect(moveChart.getActiveElements().length).toBe(2);
    expect(moveChart.tooltip.getActiveElements().length).toBe(0);
    releaseChart(moveChart);

    // 6. Custom Interaction.modes function bypasses hit cache
    const customSpy = vi.fn(() => []);
    Chart.Interaction.modes._testUncachedMode = customSpy;
    const customChart = acquireOverlapScatter({
      interaction: {mode: '_testUncachedMode', intersect: true},
      plugins: {tooltip: {enabled: true, animation: false, mode: '_testUncachedMode', intersect: true}}
    });
    try {
      const ptC = customChart.getDatasetMeta(0).data[0];
      customChart._eventHandler(makeEvent(customChart, 'mousemove', ptC.x, ptC.y));
      expect(customSpy).toHaveBeenCalledTimes(2);
    } finally {
      delete Chart.Interaction.modes._testUncachedMode;
      releaseChart(customChart);
    }
  });

  it('should recover hitChart state via finally when onHover throws', function() {
    const errChart = acquireOverlapScatter({
      onHover() {
        throw new Error('boom');
      }
    });
    const pt = errChart.getDatasetMeta(0).data[0];
    expect(() => errChart._eventHandler(makeEvent(errChart, 'mousemove', pt.x, pt.y))).toThrow('boom');
    expect(errChart.getElementsAtEventForMode(makeEvent(errChart, 'mousemove', pt.x, pt.y), 'point', {intersect: true}, false).length).toBe(2);
    releaseChart(errChart);
  });

  it('should deduplicate getDatasetMeta lookup in updateHoverStyle for same-dataset items', function() {
    const pts = [];
    for (let i = 0; i < 50; i++) {
      pts.push({x: 50, y: 50});
    }
    const chart = acquireChart({
      type: 'scatter',
      data: {datasets: [{data: pts, pointRadius: 4}]},
      options: {animation: false, responsive: false}
    }, {canvas: {width: 200, height: 150}});

    const meta = chart.getDatasetMeta(0);
    const items = meta.data.map((element, index) => ({element, datasetIndex: 0, index}));
    const metaSpy = vi.spyOn(chart, 'getDatasetMeta');
    try {
      chart.updateHoverStyle(items, 'point', true);
      // RED before patch (50 calls); GREEN after patch (1 call)
      expect(metaSpy).toHaveBeenCalledTimes(1);
    } finally {
      metaSpy.mockRestore();
      releaseChart(chart);
    }
  });

  it('should cull off-canvas tooltip body/footer rows with 0-pixel-diff and prevent footer misplacement', function() {
    const pts = [];
    for (let i = 0; i < 200; i++) {
      pts.push({x: 50, y: 50});
    }
    const chart = acquireChart({
      type: 'scatter',
      data: {datasets: [{label: 'Dense', data: pts, pointRadius: 4, pointHitRadius: 8}]},
      options: {
        animation: false,
        responsive: false,
        interaction: {mode: 'point', intersect: true},
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 100}
        },
        plugins: {
          tooltip: {
            enabled: true,
            animation: false,
            displayColors: true,
            callbacks: {
              labelTextColor(item) {
                return item.dataIndex % 2 ? 'rgb(255, 220, 120)' : 'rgb(160, 230, 255)';
              },
              afterBody: () => ['AfterSummary'],
              footer: () => ['FooterLine']
            }
          }
        }
      }
    }, {canvas: {width: 240, height: 150}});

    const p0 = chart.getDatasetMeta(0).data[0];
    chart._eventHandler(makeEvent(chart, 'mousemove', p0.x, p0.y));

    const fillTextSpy = vi.spyOn(chart.ctx, 'fillText');
    const boxSpy = vi.spyOn(chart.tooltip, '_drawColorBox');
    try {
      chart.draw();
      // RED before patch (>= 200 fillText & 200 _drawColorBox); GREEN after patch (< 30)
      expect(fillTextSpy.mock.calls.length).toBeLessThan(30);
      expect(boxSpy.mock.calls.length).toBeLessThan(30);
      const texts = fillTextSpy.mock.calls.map(c => c[0]);
      expect(texts).not.toContain('AfterSummary');
      expect(texts).not.toContain('FooterLine');
    } finally {
      fillTextSpy.mockRestore();
      boxSpy.mockRestore();
    }

    // 0-pixel-diff vs unculled oracle (height: undefined) for bottom overflow and top+bottom overflow
    const cCulled = document.createElement('canvas');
    const cOracle = document.createElement('canvas');
    cCulled.width = cOracle.width = 240;
    cCulled.height = cOracle.height = 150;
    const ctxCulled = cCulled.getContext('2d');
    const ctxOracle = cOracle.getContext('2d');
    const origY = chart.tooltip.y;
    const origH = chart.height;
    try {
      for (const testY of [origY, -600]) {
        chart.tooltip.y = testY;
        ctxCulled.clearRect(0, 0, 240, 150);
        ctxOracle.clearRect(0, 0, 240, 150);
        chart.height = origH;
        chart.tooltip.draw(ctxCulled);
        chart.height = undefined;
        chart.tooltip.draw(ctxOracle);
        expect(pixelDiff(ctxCulled, ctxOracle, 240, 150)).toBe(0);
      }
    } finally {
      chart.tooltip.y = origY;
      chart.height = origH;
      releaseChart(chart);
    }
  });

  it('should preserve afterBody fillStyle when all body rows are top-culled and stay compatible with mock chart without height', function() {
    const body = [];
    const labelTextColors = [];
    const labelColors = [];
    for (let i = 0; i < 30; i++) {
      body.push({before: [], lines: ['Row ' + i], after: []});
      labelTextColors.push(i === 29 ? 'rgb(0, 200, 120)' : 'rgb(255, 0, 0)');
      labelColors.push({borderColor: '#000', backgroundColor: '#fff', borderWidth: 1, borderRadius: 0});
    }
    const makeTopCulledTooltip = (height) => Object.assign(
      new Tooltip({chart: {height, getContext: () => ({}), options: {}}}),
      {
        opacity: 1,
        x: 10,
        // padding.top=6, 30*(14.4+2)=492 -> row 29 sits at y=-28.4 (row29+14.4+12=-2 < 0, top-culled),
        // while afterBody[1] lands at y=+4.4 (visible) and footer at y=+41.2 (visible)
        y: -510,
        width: 180,
        height: 580,
        xAlign: 'left',
        yAlign: 'top',
        options: baseTooltipOptions(),
        title: [],
        beforeBody: [],
        body,
        afterBody: ['AfterLine0', 'VisibleAfterBody'],
        footer: ['VisibleFooter'],
        labelTextColors,
        labelColors,
        labelPointStyles: labelColors.map(() => ({pointStyle: 'circle', rotation: 0}))
      }
    );

    const mockCtx = createMockContext();
    const culledTip = makeTopCulledTooltip(150);
    const boxSpy = vi.spyOn(culledTip, '_drawColorBox');
    culledTip.draw(mockCtx);
    const calls = mockCtx.getCalls();
    const fillTexts = calls.filter(c => c.name === 'fillText').map(c => c.args[0]);
    expect(boxSpy).toHaveBeenCalledTimes(0);
    expect(fillTexts).toEqual(['AfterLine0', 'VisibleAfterBody', 'VisibleFooter']);

    const afterIdx = calls.findIndex(c => c.name === 'fillText' && c.args[0] === 'VisibleAfterBody');
    let lastFillStyle = null;
    for (let i = 0; i < afterIdx; i++) {
      if (calls[i].name === 'setFillStyle') {
        lastFillStyle = calls[i].args[0];
      }
    }
    expect(lastFillStyle).toBe('rgb(0, 200, 120)');

    // 0-pixel-diff between top-culled (height: 150) and unculled oracle (height: undefined)
    const cCulled = document.createElement('canvas');
    const cOracle = document.createElement('canvas');
    cCulled.width = cOracle.width = 240;
    cCulled.height = cOracle.height = 150;
    const ctxCulled = cCulled.getContext('2d');
    const ctxOracle = cOracle.getContext('2d');
    culledTip.draw(ctxCulled);
    makeTopCulledTooltip(undefined).draw(ctxOracle);
    expect(pixelDiff(ctxCulled, ctxOracle, 240, 150)).toBe(0);

    // Mock chart without height AND without boxHeight (displayColors: false) draws all lines intact
    const mockCtx2 = createMockContext();
    const mockTip = Object.assign(new Tooltip({chart: {getContext: () => ({}), options: {}}}), {
      opacity: 1,
      x: 20,
      y: 20,
      width: 120,
      height: 100,
      xAlign: 'left',
      yAlign: 'top',
      options: baseTooltipOptions({displayColors: false, boxHeight: undefined}),
      title: ['T'],
      beforeBody: ['BB'],
      body: [{before: [], lines: ['L'], after: []}],
      afterBody: ['AB'],
      footer: ['F'],
      labelTextColors: ['#fff'],
      labelColors: []
    });
    mockTip.draw(mockCtx2);
    expect(mockCtx2.getCalls().filter(c => c.name === 'fillText').map(c => c.args[0])).toEqual(['T', 'BB', 'L', 'AB', 'F']);
  });

  it('should keep visible footer with trailing empty body items when bodySpacing > footerMarginTop, disable culling on negative spacing, and isolate nested multi-chart events', function() {
    // 1. Trailing empty body item (e.g. callbacks.label returning null) + bodySpacing > footerMarginTop
    const makeTrailingEmptyTip = (height) => Object.assign(
      new Tooltip({chart: {height, getContext: () => ({}), options: {}}}),
      {
        opacity: 1,
        x: 10,
        y: 58.8,
        width: 160,
        height: 91.2,
        xAlign: 'left',
        yAlign: 'top',
        options: baseTooltipOptions({bodySpacing: 36, footerMarginTop: 0}),
        title: [],
        beforeBody: [],
        body: [
          {before: [], lines: ['DS0: 10'], after: []},
          {before: [], lines: ['DS1: 20'], after: []},
          {before: [], lines: [], after: []}
        ],
        afterBody: [],
        footer: ['Total: 30'],
        labelTextColors: ['#fff', '#fff', '#fff'],
        labelColors: [
          {borderColor: '#000', backgroundColor: '#f00', borderWidth: 1, borderRadius: 0},
          {borderColor: '#000', backgroundColor: '#0f0', borderWidth: 1, borderRadius: 0},
          {borderColor: '#000', backgroundColor: '#00f', borderWidth: 1, borderRadius: 0}
        ],
        labelPointStyles: [
          {pointStyle: 'circle', rotation: 0},
          {pointStyle: 'circle', rotation: 0},
          {pointStyle: 'circle', rotation: 0}
        ]
      }
    );

    const mockCtx = createMockContext();
    const trailingTip = makeTrailingEmptyTip(150);
    trailingTip.draw(mockCtx);
    const drawnTexts = mockCtx.getCalls().filter(c => c.name === 'fillText').map(c => c.args[0]);
    // RED before pt.y - pad - bodySpacing fix: 'Total: 30' was dropped
    expect(drawnTexts).toEqual(['DS0: 10', 'DS1: 20', 'Total: 30']);

    const cCulled = document.createElement('canvas');
    const cOracle = document.createElement('canvas');
    cCulled.width = cOracle.width = 200;
    cCulled.height = cOracle.height = 150;
    const ctxCulled = cCulled.getContext('2d');
    const ctxOracle = cOracle.getContext('2d');
    trailingTip.draw(ctxCulled);
    makeTrailingEmptyTip(undefined).draw(ctxOracle);
    expect(pixelDiff(ctxCulled, ctxOracle, 200, 150)).toBe(0);

    // 2. Negative bodySpacing disables culling completely so wrapped-back visible rows & footer are still drawn
    const negCtx = createMockContext();
    const negTip = Object.assign(
      new Tooltip({chart: {height: 100, getContext: () => ({}), options: {}}}),
      {
        opacity: 1,
        x: 10,
        y: 120,
        width: 120,
        height: 40,
        xAlign: 'left',
        yAlign: 'top',
        options: baseTooltipOptions({bodySpacing: -30, footerMarginTop: 0}),
        title: [],
        beforeBody: [],
        body: [
          {before: [], lines: ['Row0'], after: []},
          {before: [], lines: ['Row1'], after: []},
          {before: [], lines: ['Row2'], after: []},
          {before: [], lines: ['Row3'], after: []}
        ],
        afterBody: [],
        footer: ['NegFooter'],
        labelTextColors: ['#fff', '#fff', '#fff', '#fff'],
        labelColors: [
          {borderColor: '#000', backgroundColor: '#f00', borderWidth: 1, borderRadius: 0},
          {borderColor: '#000', backgroundColor: '#0f0', borderWidth: 1, borderRadius: 0},
          {borderColor: '#000', backgroundColor: '#00f', borderWidth: 1, borderRadius: 0},
          {borderColor: '#000', backgroundColor: '#ff0', borderWidth: 1, borderRadius: 0}
        ],
        labelPointStyles: [
          {pointStyle: 'circle', rotation: 0},
          {pointStyle: 'circle', rotation: 0},
          {pointStyle: 'circle', rotation: 0},
          {pointStyle: 'circle', rotation: 0}
        ]
      }
    );
    negTip.draw(negCtx);
    expect(negCtx.getCalls().filter(c => c.name === 'fillText').map(c => c.args[0])).toEqual(['Row0', 'Row1', 'Row2', 'Row3', 'NegFooter']);

    // 3. Re-entrant nested _eventHandler (chartA.onHover triggers chartB._eventHandler) isolates hit cache per chart
    const chartB = acquireOverlapScatter();
    const ptB = chartB.getDatasetMeta(0).data[0];
    const chartA = acquireOverlapScatter({
      onHover() {
        chartB._eventHandler(makeEvent(chartB, 'mousemove', ptB.x, ptB.y));
      }
    });
    try {
      const ptA = chartA.getDatasetMeta(0).data[0];
      chartA._eventHandler(makeEvent(chartA, 'mousemove', ptA.x, ptA.y));
      expect(chartA.tooltip.getActiveElements().map(a => a.datasetIndex)).toEqual([0, 1]);
      expect(chartB.tooltip.getActiveElements().map(a => a.datasetIndex)).toEqual([0, 1]);
      expect(chartA.tooltip.getActiveElements()[0].element).toBe(chartA.getDatasetMeta(0).data[0]);
      expect(chartB.tooltip.getActiveElements()[0].element).toBe(chartB.getDatasetMeta(0).data[0]);
    } finally {
      releaseChart(chartA);
      releaseChart(chartB);
    }
  });
});
