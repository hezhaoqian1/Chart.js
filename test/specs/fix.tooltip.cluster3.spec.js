import {vi} from 'vitest';

describe('Fix: tooltip single-axis animations, position:false, _size cache, and stop() orphan animations', function() {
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

        // Move active element slightly along both axes and confirm live tracking does not throw
        p1.x += 5;
        p1.y -= 5;
        expect(() => tooltip.draw(chart.ctx)).not.toThrow();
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

  it('caches tooltip _size during animated draws and invalidates on initialize/update', function() {
    const chart = acquireChart({
      type: 'line',
      data: {
        labels: ['alpha', 'beta'],
        datasets: [{label: 'Series', data: [10, 40]}]
      },
      options: {
        animation: {duration: 400},
        responsive: false,
        plugins: {tooltip: {animation: {duration: 400}}}
      }
    }, {canvas: {width: 300, height: 200}});

    const {tooltip} = startTooltipSlide(chart);
    expect(tooltip.$animations && tooltip.$animations.x && tooltip.$animations.y).toBeTruthy();
    const spy = vi.spyOn(chart.ctx, 'measureText');
    for (let i = 0; i < 6; ++i) {
      tooltip.draw(chart.ctx);
    }
    expect(spy.mock.calls.length).toBe(0);
    spy.mockRestore();

    // Updating bodyFont invalidates cached _size cleanly and recomputes on next update/draw
    const prevHeight = tooltip._size.height;
    chart.options.plugins.tooltip.bodyFont = {size: 24};
    chart.update('none');
    expect(tooltip._size).toBeUndefined();
    const recomputeSpy = vi.spyOn(chart.ctx, 'measureText');
    tooltip.update(true);
    expect(recomputeSpy.mock.calls.length).toBeGreaterThan(0);
    expect(tooltip._size.height).toBeGreaterThan(prevHeight);
    recomputeSpy.mockRestore();
    chart.stop();
    releaseChart(chart);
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
