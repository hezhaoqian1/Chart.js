describe('Fix: tooltip single-axis animations, position:false, stop() orphan animations, and live sizing', function() {
  afterEach(function() {
    Chart.Tooltip.positioners.testFalse = undefined;
  });

  function startTooltipSlide(chart) {
    const tooltip = chart.tooltip;
    const p0 = chart.getDatasetMeta(0).data[0];
    const p1 = chart.getDatasetMeta(0).data[1];
    tooltip.setActiveElements([{datasetIndex: 0, index: 0}], {x: p0.x, y: p0.y});
    tooltip.update(true);
    // Complete initial appearance so opacity > 0 and x/y are finite before sliding to p1
    tooltip.opacity = 1;
    tooltip.x = p0.x;
    tooltip.y = p0.y;
    tooltip.setActiveElements([{datasetIndex: 0, index: 1}], {x: p1.x, y: p1.y});
    tooltip.update(true);
    Chart.animator.start(chart);
    return {tooltip, p1};
  }

  it('does not throw in _updateAnimationTarget when only one axis animates', function() {
    const configs = [
      {y: {duration: 0}, x: {type: 'number', duration: 400}},
      {x: {duration: 0}, y: {type: 'number', duration: 400}},
      {numbers: {properties: ['x'], duration: 400}},
      {numbers: false, x: {type: 'number', duration: 400}}
    ];

    for (let i = 0; i < configs.length; ++i) {
      const chart = acquireChart({
        type: 'line',
        data: {
          labels: ['a', 'b', 'c'],
          datasets: [{data: [10, 50, 20]}]
        },
        options: {
          animation: {duration: 400},
          responsive: false,
          plugins: {
            tooltip: {
              animation: {duration: 400},
              animations: configs[i]
            }
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const {tooltip, p1} = startTooltipSlide(chart);
        expect(tooltip.$animations && (tooltip.$animations.x || tooltip.$animations.y)).toBeTruthy();
        expect(() => tooltip.draw(chart.ctx)).not.toThrow();

        // Move active element along both axes: animated axis retargets _to and static axis updates live
        const prevX = tooltip.x;
        const prevY = tooltip.y;
        const prevAnimX = tooltip.$animations.x && tooltip.$animations.x.active() ? tooltip.$animations.x._to : null;
        const prevAnimY = tooltip.$animations.y && tooltip.$animations.y.active() ? tooltip.$animations.y._to : null;
        p1.x += 12;
        p1.y -= 12;
        expect(() => tooltip.draw(chart.ctx)).not.toThrow();
        if (prevAnimX !== null) {
          expect(tooltip.$animations.x._to).not.toBe(prevAnimX);
        } else {
          expect(tooltip.x).not.toBe(prevX);
        }
        if (prevAnimY !== null) {
          expect(tooltip.$animations.y._to).not.toBe(prevAnimY);
        } else {
          expect(tooltip.y).not.toBe(prevY);
        }
      } finally {
        chart.stop();
        releaseChart(chart);
      }
    }
  });

  it('hides tooltip without NaN coordinates when positioner returns false or average gets NaN', function() {
    let calls = 0;
    let shouldReturnFalse = true;
    Chart.Tooltip.positioners.testFalse = function(elements) {
      calls++;
      if (shouldReturnFalse || !elements.length) {
        return false;
      }
      return {x: elements[0].element.x, y: elements[0].element.y};
    };

    const chart = acquireChart({
      type: 'scatter',
      data: {datasets: [{data: [{x: 0, y: 10}, {x: 1, y: 20}]}]},
      options: {
        animation: false,
        responsive: false,
        plugins: {tooltip: {position: 'testFalse'}}
      }
    }, {canvas: {width: 240, height: 160}});

    const tooltip = chart.tooltip;
    // Empty active array inside update() must not invoke custom positioner
    tooltip.setActiveElements([], {x: 0, y: 0});
    calls = 0;
    tooltip.update(true);
    expect(calls).toBe(0);

    // Hidden -> false keeps opacity 0 and avoids NaN x/y
    tooltip.setActiveElements([{datasetIndex: 0, index: 0}], {x: 0, y: 0});
    tooltip.update(true);
    expect(calls).toBeGreaterThan(0);
    expect(tooltip.opacity).toBe(0);
    expect(Number.isNaN(tooltip.x)).toBe(false);
    expect(Number.isNaN(tooltip.y)).toBe(false);

    // Visible -> false hides tooltip without polluting prior finite x/y
    shouldReturnFalse = false;
    tooltip.setActiveElements([{datasetIndex: 0, index: 0}], {x: 0, y: 0});
    tooltip.update(true);
    expect(tooltip.opacity).toBe(1);
    const prevX = tooltip.x;
    const prevY = tooltip.y;
    expect(Number.isFinite(prevX)).toBe(true);
    expect(Number.isFinite(prevY)).toBe(true);

    shouldReturnFalse = true;
    tooltip.setActiveElements([{datasetIndex: 0, index: 1}], {x: 0, y: 0});
    tooltip.update(true);
    expect(tooltip.opacity).toBe(0);
    expect(tooltip.x).toBe(prevX);
    expect(tooltip.y).toBe(prevY);
    releaseChart(chart);

    // Built-in average positioner with NaN point (parsing: false)
    const nanChart = acquireChart({
      type: 'scatter',
      data: {datasets: [{data: [{x: 0, y: NaN}]}]},
      options: {animation: false, responsive: false, parsing: false}
    }, {canvas: {width: 200, height: 120}});
    nanChart.tooltip.setActiveElements([{datasetIndex: 0, index: 0}], {x: 10, y: 10});
    nanChart.tooltip.update(true);
    expect(nanChart.tooltip.opacity).toBe(0);
    expect(Number.isNaN(nanChart.tooltip.x)).toBe(false);
    expect(Number.isNaN(nanChart.tooltip.y)).toBe(false);
    releaseChart(nanChart);
  });

  it('recomputes tooltip size during animated draws for scriptable ctx.tooltipItems options and beforeTooltipDraw mutations', function() {
    const cases = [
      {
        name: 'padding',
        xVal: 20,
        tooltipOpts: {padding: (ctx) => ctx.tooltipItems.length > 1 ? 24 : 6},
        check: (t, initial) => t.width > initial.width + 20 && t.height > initial.height + 20
      },
      {
        name: 'bodyFont',
        xVal: 20,
        tooltipOpts: {bodyFont: (ctx) => ({size: ctx.tooltipItems.length > 1 ? 24 : 12})},
        check: (t, initial) => t.width > initial.width + 20 && t.height > initial.height + 15
      },
      {
        name: 'displayColors',
        xVal: 80,
        tooltipOpts: {displayColors: (ctx) => ctx.tooltipItems.length > 1},
        check: (t, initial) => t.width > initial.width + 5
      }
    ];

    for (let i = 0; i < cases.length; ++i) {
      const tc = cases[i];
      const chart = acquireChart({
        type: 'scatter',
        data: {
          datasets: [
            {label: 'Series A', data: [{x: tc.xVal, y: 50}]},
            {label: 'Series B', data: [{x: tc.xVal, y: 50}]}
          ]
        },
        options: {
          animation: {duration: 400},
          responsive: false,
          scales: {x: {min: 0, max: 100}, y: {min: 0, max: 100}},
          plugins: {
            tooltip: Object.assign({animation: {duration: 400}}, tc.tooltipOpts)
          }
        }
      }, {canvas: {width: 400, height: 300}});

      try {
        const tooltip = chart.tooltip;
        const p0 = chart.getDatasetMeta(0).data[0];
        tooltip.opacity = 1;
        tooltip.x = p0.x - 40;
        tooltip.y = p0.y - 40;
        // setActiveElements() invokes update(true) once while _tooltipItems is still []
        tooltip.setActiveElements([
          {datasetIndex: 0, index: 0},
          {datasetIndex: 1, index: 0}
        ], {x: p0.x, y: p0.y});
        const initial = {width: tooltip._size.width, height: tooltip._size.height};
        Chart.animator.start(chart);
        tooltip.draw(chart.ctx);
        expect(tc.check(tooltip, initial), `${tc.name}: t=(${tooltip.width},${tooltip.height}) init=(${initial.width},${initial.height})`).toBe(true);
      } finally {
        chart.stop();
        releaseChart(chart);
      }
    }

    // Also reflect beforeTooltipDraw text mutations during animated draw
    const mutChart = acquireChart({
      type: 'line',
      data: {labels: ['a', 'b'], datasets: [{label: 'S', data: [10, 40]}]},
      options: {
        animation: {duration: 400},
        responsive: false,
        plugins: {tooltip: {animation: {duration: 400}}}
      },
      plugins: [{
        id: 'mutateTooltipTitle',
        beforeTooltipDraw(c, args) {
          args.tooltip.title = ['Much Longer Dynamic Tooltip Title Added In Hook'];
        }
      }]
    }, {canvas: {width: 400, height: 220}});
    try {
      const {tooltip} = startTooltipSlide(mutChart);
      const baseWidth = tooltip._size.width;
      mutChart.draw();
      expect(tooltip._size.width).toBeGreaterThan(baseWidth + 40);
    } finally {
      mutChart.stop();
      releaseChart(mutChart);
    }
  });

  it('does not queue orphan tooltip animations on draw/render after chart.stop()', function() {
    const chart = acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b'],
        datasets: [{data: [10, 90]}]
      },
      options: {
        animation: {duration: 400},
        responsive: false,
        plugins: {tooltip: {animation: {duration: 400}}}
      }
    }, {canvas: {width: 300, height: 200}});

    const {tooltip, p1} = startTooltipSlide(chart);
    expect(tooltip.$animations && tooltip.$animations.x).toBeTruthy();
    chart.stop();

    // Shift active element post-stop (simulates element stepped during cancel/tick)
    p1.x += 12;
    const frozenX = tooltip.x;
    const frozenCaretX = tooltip.caretX;

    tooltip.draw(chart.ctx);
    chart.render();
    expect(Chart.animator.running(chart)).toBe(false);
    expect(Chart.animator.has(chart)).toBe(false);
    expect(tooltip.x).toBe(frozenX);
    expect(tooltip.caretX).toBe(frozenCaretX);
    releaseChart(chart);
  });
});
