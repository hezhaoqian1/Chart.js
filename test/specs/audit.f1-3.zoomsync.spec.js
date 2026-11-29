describe('Audit Findings 1 & 3 (P0/P1): zoomed out-of-window element initialization & synchronous parsing:false sync', function() {
  function isRedPixel(rgba, idx) {
    return rgba[idx] > 180 && rgba[idx + 1] < 60 && rgba[idx + 2] < 60 && rgba[idx + 3] > 0;
  }

  function countRedPixelsInChartArea(chart) {
    const dpr = chart.currentDevicePixelRatio || 1;
    const area = chart.chartArea;
    const x0 = Math.max(0, Math.floor(area.left * dpr));
    const y0 = Math.max(0, Math.floor(area.top * dpr));
    const x1 = Math.min(chart.ctx.canvas.width, Math.ceil(area.right * dpr));
    const y1 = Math.min(chart.ctx.canvas.height, Math.ceil(area.bottom * dpr));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) {
      return 0;
    }
    const rgba = chart.ctx.getImageData(x0, y0, w, h).data;
    let count = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (isRedPixel(rgba, i)) {
        count++;
      }
    }
    return count;
  }

  function makeZoomedData() {
    return [
      {x: -5, y: 10},
      {x: 1, y: 20},
      {x: 5, y: 80},
      {x: 9, y: 30},
      {x: 15, y: 60}
    ];
  }

  function assertInitializedEndpoint(chart, point) {
    expect(Number.isFinite(point.x)).toBe(true);
    expect(Number.isFinite(point.y)).toBe(true);
    expect(point.options).toBeDefined();
    expect(Number.isFinite(point.options.radius)).toBe(true);
    expect(function() {
      point.draw(chart.ctx, chart.chartArea);
    }).not.toThrow();
  }

  function acquireZoomedChart(type, data, extraDatasetOpts, extraChartOpts) {
    return window.acquireChart({
      type,
      data: {
        datasets: [Object.assign({
          label: `Zoomed-${type}`,
          data,
          pointRadius: 4
        }, extraDatasetOpts)]
      },
      options: Object.assign({
        animation: false,
        responsive: false,
        plugins: {
          legend: {display: false},
          title: {display: false},
          tooltip: {enabled: false}
        },
        scales: {
          x: {type: 'linear', min: 0, max: 10},
          y: {type: 'linear', min: 0, max: 100}
        }
      }, extraChartOpts)
    }, {canvas: {width: 300, height: 200}});
  }

  describe('Finding 1A (P0): zoomed scatter (showLine: false, animation: false) out-of-window unshift/push', function() {
    for (const parsing of [true, false]) {
      it(`should initialize out-of-window unshifted and pushed points without throwing on draw (parsing: ${parsing})`, function() {
        const data = makeZoomedData();
        const chart = acquireZoomedChart('scatter', data, {showLine: false}, {parsing});
        const meta = chart.getDatasetMeta(0);

        data.unshift({x: -10, y: 1});
        data.push({x: 20, y: 50});
        chart.update();

        const last = meta.data.length - 1;
        expect(meta.data.length).toBe(7);
        expect(meta.controller._drawStart).toBeGreaterThan(0);
        expect(meta.controller._drawStart + meta.controller._drawCount).toBeLessThan(meta.data.length);

        assertInitializedEndpoint(chart, meta.data[0]);
        assertInitializedEndpoint(chart, meta.data[last]);
      });
    }
  });

  describe('Finding 1B (P0): zoomed line (animation: false) out-of-window unshift/push', function() {
    for (const parsing of [true, false]) {
      it(`should initialize out-of-window unshifted and pushed points without throwing on draw (parsing: ${parsing})`, function() {
        const data = makeZoomedData();
        const chart = acquireZoomedChart('line', data, {}, {parsing});
        const meta = chart.getDatasetMeta(0);

        data.unshift({x: -10, y: 1});
        data.push({x: 20, y: 50});
        chart.update();

        const last = meta.data.length - 1;
        expect(meta.data.length).toBe(7);
        expect(meta.controller._drawStart).toBeGreaterThan(0);
        expect(meta.controller._drawStart + meta.controller._drawCount).toBeLessThan(meta.data.length);

        assertInitializedEndpoint(chart, meta.data[0]);
        assertInitializedEndpoint(chart, meta.data[last]);
      });
    }
  });

  describe('Finding 1C (P0): zoomed line & scatter (showLine: true) bezier curves after unshift/push', function() {
    const curveCases = [
      {type: 'line', name: 'line + monotone (filler: false)', datasetOpts: {cubicInterpolationMode: 'monotone'}, extraOpts: {plugins: {filler: false, legend: {display: false}, title: {display: false}, tooltip: {enabled: false}}}},
      {type: 'line', name: 'line + tension: 0.4 (filler: false)', datasetOpts: {tension: 0.4}, extraOpts: {plugins: {filler: false, legend: {display: false}, title: {display: false}, tooltip: {enabled: false}}}},
      {type: 'scatter', name: 'scatter showLine:true + monotone', datasetOpts: {showLine: true, cubicInterpolationMode: 'monotone'}, extraOpts: {}},
      {type: 'scatter', name: 'scatter showLine:true + tension: 0.4', datasetOpts: {showLine: true, tension: 0.4}, extraOpts: {}}
    ];

    for (const tc of curveCases) {
      it(`should render visible red curve pixels with zero NaN control points (${tc.name})`, function() {
        const data = makeZoomedData();
        const chart = acquireZoomedChart(tc.type, data, Object.assign({
          fill: false,
          borderColor: 'rgb(255, 0, 0)',
          borderWidth: 4,
          pointRadius: 0
        }, tc.datasetOpts), tc.extraOpts);
        const meta = chart.getDatasetMeta(0);

        data.unshift({x: -10, y: 1});
        data.push({x: 20, y: 50});
        chart.update();

        expect(countRedPixelsInChartArea(chart)).toBeGreaterThan(0);

        for (let i = 0; i < meta.data.length; ++i) {
          const pt = meta.data[i];
          expect(Number.isNaN(pt.cp1x)).toBe(false);
          expect(Number.isNaN(pt.cp1y)).toBe(false);
          expect(Number.isNaN(pt.cp2x)).toBe(false);
          expect(Number.isNaN(pt.cp2y)).toBe(false);
        }

        const start = meta.controller._drawStart;
        const end = start + meta.controller._drawCount;
        for (let i = start + 1; i < end - 1; ++i) {
          const pt = meta.data[i];
          expect(Number.isFinite(pt.cp1x)).toBe(true);
          expect(Number.isFinite(pt.cp1y)).toBe(true);
          expect(Number.isFinite(pt.cp2x)).toBe(true);
          expect(Number.isFinite(pt.cp2y)).toBe(true);
        }

        const last = meta.data.length - 1;
        assertInitializedEndpoint(chart, meta.data[0]);
        assertInitializedEndpoint(chart, meta.data[last]);
      });
    }
  });

  describe('Finding 1D & 1E (P0/P1): beforeDatasetUpdate cancel, animation toggle, and zoomed O(visible) streaming', function() {
    it('should keep unshifted out-of-window point initialized even if beforeDatasetUpdate cancels and animation toggles on', function() {
      let cancelOnce = false;
      const data = makeZoomedData();
      const chart = window.acquireChart({
        type: 'scatter',
        data: {
          datasets: [{
            label: 'CancelToggle',
            data,
            showLine: false,
            pointRadius: 4
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 10},
            y: {type: 'linear', min: 0, max: 100}
          }
        },
        plugins: [{
          id: 'auditCancelDatasetUpdate',
          beforeDatasetUpdate() {
            if (cancelOnce) {
              return false;
            }
          },
          beforeRender() {
            if (cancelOnce) {
              return false;
            }
          }
        }]
      }, {canvas: {width: 300, height: 200}});

      try {
        data.unshift({x: -10, y: 1});
        cancelOnce = true;
        chart.update();
        cancelOnce = false;
        chart.options.animation = {duration: 300};
        chart.update();

        assertInitializedEndpoint(chart, chart.getDatasetMeta(0).data[0]);
      } finally {
        chart.stop();
      }
    });

    it('should keep zoomed streaming push+shift at O(visible) updates rather than scanning the whole array', function() {
      const data = [];
      for (let i = 0; i < 1000; ++i) {
        data.push({x: i, y: i % 100});
      }
      const chart = acquireZoomedChart('line', data, {pointRadius: 0}, {
        parsing: false,
        normalized: true,
        scales: {
          x: {type: 'linear', min: 990, max: 1000},
          y: {type: 'linear', min: 0, max: 100}
        }
      });
      const meta = chart.getDatasetMeta(0);
      const pixelSpy = vi.spyOn(chart.scales.x, 'getPixelForValue');

      data.push({x: 1000, y: 50});
      data.shift();
      chart.update();

      // Should only compute pixels for the 1 newly inserted point + ~12 visible points, never all 1000.
      expect(pixelSpy.mock.calls.length).toBeLessThan(50);
      expect(meta.controller._drawCount).toBeLessThan(20);
      assertInitializedEndpoint(chart, meta.data[meta.data.length - 1]);
    });
  });

  describe('Finding 3A (P1): synchronous meta.data.length and pre-update draw/render/mousemove safety on parsing: false', function() {
    it('should update meta.data.length synchronously on push, inside beforeUpdate, and allow setActiveElements before chart.update()', function() {
      const observedBeforeUpdate = [];
      const data = [{x: 0, y: 10}, {x: 1, y: 20}];
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'SyncPush',
            data
          }]
        },
        options: {
          parsing: false,
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear'}
          }
        },
        plugins: [{
          id: 'auditF3BeforeUpdateObserver',
          beforeUpdate(c) {
            observedBeforeUpdate.push(c.getDatasetMeta(0).data.length);
          }
        }]
      }, {canvas: {width: 300, height: 200}});

      const meta = chart.getDatasetMeta(0);
      expect(meta.data.length).toBe(2);
      observedBeforeUpdate.length = 0;

      data.push({x: 2, y: 30});

      expect(meta.data.length).toBe(3);
      expect(function() {
        chart.setActiveElements([{datasetIndex: 0, index: 2}]);
        chart.render();
      }).not.toThrow();

      const activeBefore = chart.getActiveElements();
      expect(activeBefore.length).toBe(1);
      expect(activeBefore[0].datasetIndex).toBe(0);
      expect(activeBefore[0].index).toBe(2);
      const pushedElement = meta.data[2];

      chart.update();

      expect(observedBeforeUpdate).toEqual([3]);
      expect(meta.data.length).toBe(3);
      expect(meta.data[2]).toBe(pushedElement);
      const activeAfter = chart.getActiveElements();
      expect(activeAfter.length).toBe(1);
      expect(activeAfter[0].index).toBe(2);
      expect(activeAfter[0].element).toBe(pushedElement);
      expect(Number.isFinite(meta.data[2].x)).toBe(true);
      expect(Number.isFinite(meta.data[2].y)).toBe(true);
    });

    it('should not throw on draw, render, or mousemove between parsing: false mutations and chart.update() across chart types', function() {
      for (const type of ['line', 'scatter', 'bar', 'bubble']) {
        const data = type === 'bubble'
          ? [{x: 1, y: 10, r: 5}, {x: 2, y: 20, r: 5}]
          : [{x: 1, y: 10}, {x: 2, y: 20}];
        const chart = window.acquireChart({
          type,
          data: {datasets: [{label: type, data}]},
          options: {
            parsing: false,
            animation: false,
            responsive: false,
            scales: {
              x: {type: 'linear'},
              y: {type: 'linear'}
            }
          }
        }, {canvas: {width: 300, height: 200}});
        const meta = chart.getDatasetMeta(0);
        const existingPt = meta.data[0];

        data.unshift(type === 'bubble' ? {x: 0, y: 5, r: 5} : {x: 0, y: 5});
        data.push(type === 'bubble' ? {x: 3, y: 30, r: 5} : {x: 3, y: 30});

        expect(meta.data.length).toBe(4);
        expect(existingPt.skip).not.toBe(true);
        expect(function() {
          chart.render();
          chart._eventHandler({type: 'mousemove', x: existingPt.x, y: existingPt.y, native: {type: 'mousemove'}});
        }).not.toThrow();
      }

      const doughnutData = [10, 20];
      const doughnut = window.acquireChart({
        type: 'doughnut',
        data: {datasets: [{data: doughnutData}]},
        options: {parsing: false, animation: false, responsive: false}
      }, {canvas: {width: 300, height: 200}});
      doughnutData.push(30);
      expect(doughnut.getDatasetMeta(0).data.length).toBe(3);
      expect(function() {
        doughnut.render();
        doughnut._eventHandler({type: 'mousemove', x: 150, y: 100, native: {type: 'mousemove'}});
      }).not.toThrow();
    });

    it('should keep elements initialized after push + dataset.data = data.slice() replacement with animations enabled and zoomed', function() {
      for (const type of ['line', 'bar']) {
        const data = [{x: 0, y: 10}, {x: 1, y: 20}];
        const chart = window.acquireChart({
          type,
          data: {datasets: [{label: type, data}]},
          options: {
            parsing: false,
            animation: {duration: 200},
            responsive: false,
            scales: {
              x: {type: 'linear'},
              y: {type: 'linear'}
            }
          }
        }, {canvas: {width: 300, height: 200}});
        try {
          data.push({x: 2, y: 30});
          chart.data.datasets[0].data = data.slice();
          expect(function() {
            chart.update();
            chart.draw();
          }).not.toThrow();
          expect(chart.getDatasetMeta(0).data[2].options).toBeDefined();
        } finally {
          chart.stop();
        }
      }

      const scatterData = makeZoomedData();
      const scatter = acquireZoomedChart('scatter', scatterData, {showLine: false}, {parsing: false});
      scatterData.unshift({x: -10, y: 1});
      scatter.data.datasets[0].data = scatterData.slice();
      scatter.update();
      assertInitializedEndpoint(scatter, scatter.getDatasetMeta(0).data[0]);
    });

    it('should update meta.data.length synchronously on shift/unshift/splice and only reset O(1) inserted elements during push+shift streaming', function() {
      const data = [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 30}];
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'SyncMutationsAndStreaming',
            data
          }]
        },
        options: {
          parsing: false,
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear'}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const meta = chart.getDatasetMeta(0);
      const ctrl = meta.controller;

      data.shift();
      expect(meta.data.length).toBe(2);

      data.unshift({x: -1, y: 5}, {x: 0, y: 10});
      expect(meta.data.length).toBe(4);

      data.splice(1, 2, {x: 0.5, y: 15});
      expect(meta.data.length).toBe(3);

      chart.update();
      expect(meta.data.length).toBe(3);

      const updateSpy = vi.spyOn(ctrl, 'updateElements');
      try {
        for (let i = 0; i < 10; ++i) {
          data.push({x: 3 + i, y: 20 + i * 5});
          expect(meta.data.length).toBe(4);
          // Existing points must not be marked skip=true by single-point reset.
          expect(meta.data[0].skip).toBe(false);
          data.shift();
          expect(meta.data.length).toBe(3);
          chart.update();
        }

        const resetCalls = updateSpy.mock.calls.filter(call => call[3] === 'reset');
        expect(resetCalls.every(call => call[2] === 1)).toBe(true);
        for (let i = 0; i < meta.data.length; ++i) {
          expect(Number.isFinite(meta.data[i].x)).toBe(true);
          expect(Number.isFinite(meta.data[i].y)).toBe(true);
          expect(meta.data[i].options).toBeDefined();
        }
      } finally {
        updateSpy.mockRestore();
      }
    });
  });

  describe('Finding 3B (P1): zero _newElements accumulation across 500 push+shift cycles without update() and clean data replacement', function() {
    it('should not retain _newElements over 500 un-updated push+shift cycles and should update cleanly on data replacement', function() {
      const data = [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 30}];
      const chart = window.acquireChart({
        type: 'line',
        data: {
          datasets: [{
            label: 'NewElementsBound',
            data
          }]
        },
        options: {
          parsing: false,
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear'}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const meta = chart.getDatasetMeta(0);
      const ctrl = meta.controller;
      const initialFirst = meta.data[0];

      for (let i = 0; i < 500; ++i) {
        data.push({x: 3 + i, y: 10 + (i % 50)});
        data.shift();
      }

      expect(meta.data.length).toBe(3);
      expect(meta.data[0]).not.toBe(initialFirst);
      expect(!ctrl._newElements || ctrl._newElements.length === 0).toBe(true);
      assertInitializedEndpoint(chart, meta.data[0]);

      data.push({x: 600, y: 40});
      expect(meta.data.length).toBe(4);

      const replacement = [{x: 1000, y: 15}, {x: 1001, y: 35}];
      chart.data.datasets[0].data = replacement;
      ctrl._dataCheck();

      expect(!ctrl._newElements || ctrl._newElements.length === 0).toBe(true);

      chart.update();

      expect(meta.data.length).toBe(2);
      expect(!ctrl._newElements || ctrl._newElements.length === 0).toBe(true);
      expect(meta.data[0].x).toBeCloseTo(chart.scales.x.getPixelForValue(1000), 6);
      expect(meta.data[0].y).toBeCloseTo(chart.scales.y.getPixelForValue(15), 6);
      expect(meta.data[1].x).toBeCloseTo(chart.scales.x.getPixelForValue(1001), 6);
      expect(meta.data[1].y).toBeCloseTo(chart.scales.y.getPixelForValue(35), 6);
      expect(meta.data[0].options).toBeDefined();
      expect(meta.data[1].options).toBeDefined();
    });
  });

  describe('Commit #34 Review Hardening: bounded CategoryScale grow, full-dataset reset skipRange, and negative splice start', function() {
    it('should preserve CategoryScale label order and ticks on parsing:false + animation:false array-replacement grow with string and numeric bounds', function() {
      const chartStr = window.acquireChart({
        type: 'line',
        data: {datasets: [{data: [{x: 'a', y: 1}, {x: 'b', y: 2}]}]},
        options: {
          parsing: false,
          animation: false,
          responsive: false,
          scales: {x: {type: 'category', min: 'a', max: 'c'}}
        }
      }, {canvas: {width: 300, height: 200}});

      chartStr.data.datasets[0].data = [{x: 'a', y: 1}, {x: 'b', y: 2}, {x: 'c', y: 3}, {x: 'd', y: 4}];
      chartStr.update();
      expect(chartStr.scales.x.getLabels()).toEqual(['a', 'c', 'b', 'd']);
      expect(chartStr.scales.x.min).toBe(0);
      expect(chartStr.scales.x.max).toBe(1);
      expect(chartStr.scales.x.ticks.length).toBeGreaterThan(0);

      const chartNum = window.acquireChart({
        type: 'line',
        data: {
          labels: ['user1'],
          datasets: [{data: [{x: 'One', y: 1}, {x: 'Two', y: 2}]}]
        },
        options: {
          parsing: false,
          animation: false,
          responsive: false,
          scales: {x: {type: 'category', min: 0, max: 2}}
        }
      }, {canvas: {width: 300, height: 200}});

      chartNum.data.datasets[0].data = [{x: 'Three', y: 3}, {x: 'Four', y: 4}, {x: 'Five', y: 5}];
      chartNum.update();
      expect(chartNum.scales.x.getLabels()).toEqual(['user1', 'Three', 'Four', 'Five']);
    });

    it('should mark out-of-window points skip=true on zoomed line chart.update(reset) without bezier distortion', function() {
      const data = [];
      for (let i = 0; i < 10; ++i) {
        data.push({x: i, y: 100});
      }
      const chart = acquireZoomedChart('line', data, {tension: 0.4, pointRadius: 0}, {
        scales: {
          x: {type: 'linear', min: 4, max: 6},
          y: {type: 'linear', min: -100, max: 100}
        }
      });
      const meta = chart.getDatasetMeta(0);
      const base = chart.scales.y.getBasePixel();

      chart.update('reset');

      for (const idx of [0, 1, 2, 7, 8, 9]) {
        expect(meta.data[idx].skip).toBe(true);
      }
      for (const idx of [3, 4, 5, 6]) {
        expect(meta.data[idx].skip).toBe(false);
        expect(meta.data[idx].y).toBeCloseTo(base, 6);
      }
      expect(meta.data[3].cp2y).toBeCloseTo(base, 4);
      expect(meta.data[6].cp1y).toBeCloseTo(base, 4);
    });

    it('should not throw in updateStacks when negative start is passed via splice on stacked parsing:false data', function() {
      const data = [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 30}];
      const chart = window.acquireChart({
        type: 'line',
        data: {datasets: [{label: 'NegSplice', data}]},
        options: {
          parsing: false,
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear'},
            y: {type: 'linear', stacked: true}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      const ctrl = chart.getDatasetMeta(0).controller;
      expect(function() {
        ctrl.parse(-1, 1);
      }).not.toThrow();
      expect(function() {
        chart.update('none');
      }).not.toThrow();
      expect(function() {
        data.splice(-1, 0, {x: 2.5, y: 15});
      }).not.toThrow();
    });
  });
});
