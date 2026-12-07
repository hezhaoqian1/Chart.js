describe('Fix #95: legend/tooltip RTL restore, multiline title, hidden ghost clicks, stacked layout dims, and optionless boxes', function() {
  it('restores original canvas direction in Legend and Tooltip instead of leaking textDirection', function() {
    const chart = acquireChart({
      type: 'line',
      data: {labels: ['A', 'B'], datasets: [{label: 'Series 1', data: [10, 20]}]},
      options: {
        animation: false,
        responsive: false,
        plugins: {
          legend: {display: true, textDirection: 'rtl'},
          tooltip: {enabled: true, textDirection: 'rtl'}
        }
      }
    }, {canvas: {width: 400, height: 200}});

    try {
      chart.canvas.style.setProperty('direction', 'ltr', '');
      chart.draw();
      // RED before patch: restoreTextDirection received 'rtl' -> setProperty('direction', 'r', 't'), leaking 'rtl !important'
      expect(chart.canvas.style.getPropertyValue('direction')).toBe('ltr');
      expect(chart.canvas.style.getPropertyPriority('direction')).toBe('');

      // Also verify Tooltip.draw restores direction
      chart.tooltip.setActiveElements([{datasetIndex: 0, index: 0}], {x: 100, y: 100});
      chart.draw();
      expect(chart.canvas.style.getPropertyValue('direction')).toBe('ltr');
      expect(chart.canvas.style.getPropertyPriority('direction')).toBe('');
    } finally {
      releaseChart(chart);
    }
  });

  it('computes multiline legend title height and applies rtlHelper.x on RTL title', function() {
    const chart = acquireChart({
      type: 'line',
      data: {labels: ['A'], datasets: [{label: 'S1', data: [1]}]},
      options: {
        animation: false,
        responsive: false,
        plugins: {
          legend: {
            display: true,
            rtl: true,
            align: 'start',
            title: {display: true, text: ['Line 1', 'Line 2', 'Line 3'], font: {size: 12, lineHeight: 1.5}, padding: 4}
          }
        }
      }
    }, {canvas: {width: 400, height: 200}});

    try {
      const legend = chart.legend;
      // 3 lines * 18px lineHeight + 8px padding = 62px (RED before patch: 1 * 18 + 8 = 26px)
      expect(legend._computeTitleHeight()).toBeCloseTo(62, 1);

      const fillSpy = vi.spyOn(chart.ctx, 'fillText');
      legend.drawTitle();
      const titleCall = fillSpy.mock.calls.find(c => c[0] === 'Line 1');
      expect(titleCall).toBeDefined();
      // With rtl: true and align: 'start', title x must mirror to right side of legend (> midpoint)
      expect(titleCall[1]).toBeGreaterThan((legend.left + legend.right) / 2);
    } finally {
      vi.restoreAllMocks();
      releaseChart(chart);
    }
  });

  it('clears legendHitBoxes and _hoveredItem when legend display toggles false and guards shrunk legendItems', function() {
    const chart = acquireChart({
      type: 'line',
      data: {labels: ['A'], datasets: [{label: 'One', data: [1]}, {label: 'Two', data: [2]}]},
      options: {animation: false, responsive: false, plugins: {legend: {display: true}}}
    }, {canvas: {width: 400, height: 200}});

    try {
      const legend = chart.legend;
      expect(legend.legendHitBoxes.length).toBe(2);
      const box1 = legend.legendHitBoxes[1];
      // Simulate shrunk legendItems before next fit
      legend.legendItems = [legend.legendItems[0]];
      const hit = legend._getLegendItemAt(box1.left + 1, box1.top + 1);
      // RED before patch: returned undefined instead of null
      expect(hit).toBeNull();

      // Hide legend: hit boxes and hover item must clear so ghost clicks cannot trigger
      legend._hoveredItem = legend.legendItems[0];
      chart.options.plugins.legend.display = false;
      chart.update('none');
      expect(legend.legendHitBoxes.length).toBe(0);
      expect(legend._hoveredItem).toBeNull();
    } finally {
      releaseChart(chart);
    }
  });

  it('handles custom layout boxes without options and sizes unequal stacked scales accurately', function() {
    const customBox = {
      position: 'top',
      weight: 0,
      fullSize: false,
      isHorizontal: () => true,
      update(w) {
        this.width = w;
        this.height = 10;
      },
      draw() {},
      beforeLayout() {}
    };
    const boxPlugin = {
      id: 'optionless-box-test',
      beforeInit(chart) {
        Chart.layouts.addBox(chart, customBox);
      }
    };
    // RED before patch: wrapBoxes destructured box.options -> TypeError when options is undefined
    const chart = acquireChart({
      type: 'line',
      data: {labels: ['A', 'B'], datasets: [{data: [1, 2], yAxisID: 'y1'}, {data: [100000, 200000], yAxisID: 'y2'}]},
      plugins: [boxPlugin],
      options: {
        animation: false,
        responsive: false,
        scales: {
          y1: {position: 'left', stack: 'grp', ticks: {padding: 2}},
          y2: {position: 'left', stack: 'grp', ticks: {padding: 40}}
        }
      }
    }, {canvas: {width: 400, height: 240}});

    try {
      const y1 = chart.scales.y1;
      const y2 = chart.scales.y2;
      const expectedLeft = Math.max(y1.width, y2.width);
      // RED before patch: updateDims added y1.width/2 + max/2 < max(y1.width, y2.width) when y1 is narrower than y2
      expect(chart.chartArea.left).toBeGreaterThanOrEqual(expectedLeft - 1);
    } finally {
      releaseChart(chart);
    }
  });
});
