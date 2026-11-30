describe('Audit Issue #3 (P0/P1): DoughnutController pre-layout crash, unzoomed animation:false reset suppression, and _sync CategoryScale._labels', function() {
  for (const parsing of [true, false]) {
    for (const animation of [false, {duration: 20}]) {
      const animLabel = animation === false ? 'false' : '20ms';
      it(`I3-1: should not crash when a beforeElementsUpdate plugin pushes data before layout on DoughnutController (parsing: ${parsing}, animation: ${animLabel})`, function() {
        let pushed = false;
        const pushBeforeLayout = {
          id: 'auditI3PushBeforeLayout',
          beforeElementsUpdate(chart) {
            if (!pushed) {
              pushed = true;
              chart.data.datasets[0].data.push(10, 20, 30);
            }
          }
        };

        let chart;
        expect(function() {
          chart = window.acquireChart({
            type: 'doughnut',
            data: {
              labels: ['A', 'B', 'C'],
              datasets: [{
                data: []
              }]
            },
            options: {
              parsing,
              animation,
              responsive: false
            },
            plugins: [pushBeforeLayout]
          }, {canvas: {width: 240, height: 240}});
        }).not.toThrow();

        try {
          const meta = chart.getDatasetMeta(0);
          expect(pushed).toBe(true);
          expect(meta.data.length).toBe(3);
          expect(meta.total).toBe(60);

          let totalCircumference = 0;
          for (let i = 0; i < meta.data.length; ++i) {
            const arc = meta.data[i];
            expect(Number.isFinite(arc.x)).toBe(true);
            expect(Number.isFinite(arc.y)).toBe(true);
            expect(Number.isFinite(arc.innerRadius)).toBe(true);
            expect(Number.isFinite(arc.outerRadius)).toBe(true);
            expect(Number.isFinite(arc.startAngle)).toBe(true);
            expect(Number.isFinite(arc.endAngle)).toBe(true);
            totalCircumference += arc.getProps(['circumference'], true).circumference;
          }
          expect(totalCircumference).toBeCloseTo(2 * Math.PI, 4);
        } finally {
          if (chart) {
            chart.stop();
          }
        }
      });
    }
  }

  it('I3-2: should skip pre-layout reset calls on unzoomed animation:false + parsing:true data.push', function() {
    const seenModes = [];
    const data = [
      {x: 0, y: 10},
      {x: 1, y: 20},
      {x: 2, y: 15}
    ];
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'UnzoomedPush',
          data,
          pointRadius: (ctx) => {
            seenModes.push(ctx.mode);
            return 4;
          }
        }]
      },
      options: {
        parsing: true,
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear'},
          y: {type: 'linear'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const meta = chart.getDatasetMeta(0);
    const updateSpy = vi.spyOn(meta.controller, 'updateElements');
    seenModes.length = 0;

    try {
      data.push({x: 3, y: 30});
      chart.update('none');

      expect(updateSpy.mock.calls.length).toBe(1);
      expect(updateSpy.mock.calls[0][1]).toBe(0);
      expect(updateSpy.mock.calls[0][2]).toBe(4);
      expect(updateSpy.mock.calls[0][3]).toBe('none');
      expect(seenModes.includes('reset')).toBe(false);

      const pt = meta.data[3];
      expect(pt.x).toBeCloseTo(chart.scales.x.getPixelForValue(3), 4);
      expect(pt.y).toBeCloseTo(chart.scales.y.getPixelForValue(30), 4);
      expect(pt.options.radius).toBe(4);
    } finally {
      updateSpy.mockRestore();
    }
  });

  it('I3-3A: should not mutate CategoryScale._labels synchronously during standalone parsing:false data.push', function() {
    const data = [
      {x: 'a', y: 1},
      {x: 'b', y: 2}
    ];
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'CatSyncStandalone',
          data
        }]
      },
      options: {
        parsing: false,
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'category', min: 'a', max: 'c'},
          y: {type: 'linear'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const xScale = chart.scales.x;
    expect(xScale.getLabels()).toEqual(['a', 'c', 'b']);

    data.push({x: 'd', y: 4});
    expect(xScale.getLabels()).toEqual(['a', 'c', 'b']);

    chart.update();
    expect(xScale.getLabels()).toEqual(['a', 'c', 'b', 'd']);
    expect(xScale.min).toBe(0);
    expect(xScale.max).toBe(1);
  });

  it('I3-3B: should preserve CategoryScale min/max label ordering when beforeElementsUpdate pushes under parsing:false', function() {
    let stage = 0;
    const data = [
      {x: 'a', y: 1},
      {x: 'b', y: 2}
    ];
    const pushOnSecondUpdate = {
      id: 'auditI3CatPushSecond',
      beforeElementsUpdate(chart) {
        if (stage === 1) {
          stage = 2;
          chart.data.datasets[0].data.push({x: 'd', y: 4});
        }
      }
    };
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'CatSyncHook',
          data
        }]
      },
      options: {
        parsing: false,
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'category', min: 'a', max: 'c'},
          y: {type: 'linear'}
        }
      },
      plugins: [pushOnSecondUpdate]
    }, {canvas: {width: 300, height: 200}});

    const xScale = chart.scales.x;
    expect(xScale.getLabels()).toEqual(['a', 'c', 'b']);
    expect(xScale.min).toBe(0);
    expect(xScale.max).toBe(1);

    stage = 1;
    chart.update();

    expect(stage).toBe(2);
    expect(xScale.getLabels()).toEqual(['a', 'c', 'b', 'd']);
    expect(xScale.min).toBe(0);
    expect(xScale.max).toBe(1);
  });

  it('I3-4A: should not mutate vScale CategoryScale._labels synchronously during standalone parsing:false data.push', function() {
    const data = [
      {x: 0, y: 'a'},
      {x: 1, y: 'b'}
    ];
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'CatVScaleSync',
          data
        }]
      },
      options: {
        parsing: false,
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 10},
          y: {type: 'category', min: 'a', max: 'c'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const yScale = chart.scales.y;
    expect(yScale.getLabels()).toEqual(['a', 'c', 'b']);
    expect(yScale.min).toBe(0);
    expect(yScale.max).toBe(1);

    data.push({x: 2, y: 'd'});
    expect(yScale.getLabels()).toEqual(['a', 'c', 'b']);

    chart.update();
    expect(yScale.getLabels()).toEqual(['a', 'c', 'b', 'd']);
    expect(yScale.min).toBe(0);
    expect(yScale.max).toBe(1);
  });

  it('I3-4C: should preserve vScale CategoryScale min/max label ordering on plugin-free zoomed array-replacement growth under parsing:false', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'CatVScaleReplace',
          data: [
            {x: 0, y: 'a'},
            {x: 1, y: 'b'}
          ]
        }]
      },
      options: {
        parsing: false,
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 10},
          y: {type: 'category', min: 'a', max: 'c'}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    const yScale = chart.scales.y;
    expect(yScale.getLabels()).toEqual(['a', 'c', 'b']);
    expect(yScale.min).toBe(0);
    expect(yScale.max).toBe(1);

    chart.data.datasets[0].data = [
      {x: 0, y: 'a'},
      {x: 1, y: 'b'},
      {x: 2, y: 'd'}
    ];
    chart.update();
    expect(yScale.getLabels()).toEqual(['a', 'c', 'b', 'd']);
    expect(yScale.min).toBe(0);
    expect(yScale.max).toBe(1);
  });

  it('I3-4B: should preserve vScale CategoryScale min/max label ordering when beforeElementsUpdate pushes under parsing:false', function() {
    let stage = 0;
    const data = [
      {x: 0, y: 'a'},
      {x: 1, y: 'b'}
    ];
    const pushOnSecondUpdate = {
      id: 'auditI3CatVScaleHook',
      beforeElementsUpdate(chart) {
        if (stage === 1) {
          stage = 2;
          chart.data.datasets[0].data.push({x: 2, y: 'd'});
        }
      }
    };
    const chart = window.acquireChart({
      type: 'line',
      data: {
        datasets: [{
          label: 'CatVScaleHook',
          data
        }]
      },
      options: {
        parsing: false,
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 10},
          y: {type: 'category', min: 'a', max: 'c'}
        }
      },
      plugins: [pushOnSecondUpdate]
    }, {canvas: {width: 300, height: 200}});

    const yScale = chart.scales.y;
    expect(yScale.getLabels()).toEqual(['a', 'c', 'b']);
    expect(yScale.min).toBe(0);
    expect(yScale.max).toBe(1);

    stage = 1;
    chart.update();

    expect(stage).toBe(2);
    expect(yScale.getLabels()).toEqual(['a', 'c', 'b', 'd']);
    expect(yScale.min).toBe(0);
    expect(yScale.max).toBe(1);
  });

  for (const order of ['toggle-then-push', 'push-then-toggle']) {
    it(`I3-5A: should animate newly pushed line point from basePixel after runtime animation false -> enabled on parsing:false (${order})`, function() {
      const data = [
        {x: 0, y: 20},
        {x: 1, y: 50},
        {x: 2, y: 80}
      ];
      const chart = window.acquireChart({
        type: 'line',
        data: {datasets: [{data}]},
        options: {
          animation: false,
          parsing: false,
          normalized: true,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 5},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const basePixel = chart.scales.y.getBasePixel();
        const targetY = chart.scales.y.getPixelForValue(70);
        expect(Math.abs(basePixel - targetY)).toBeGreaterThan(20);

        if (order === 'toggle-then-push') {
          chart.options.animation = {duration: 400};
          data.push({x: 3, y: 70});
        } else {
          data.push({x: 3, y: 70});
          chart.options.animation = {duration: 400};
        }
        chart.update();

        const pt = chart.getDatasetMeta(0).data[3];
        expect(pt.$animations.y.active()).toBe(true);
        expect(pt.$animations.y._from).toBeCloseTo(basePixel, 4);
        expect(pt.$animations.y._to).toBeCloseTo(targetY, 4);
      } finally {
        chart.stop();
      }
    });
  }

  it('I3-5B: should animate newly pushed bar from basePixel after runtime animation false -> enabled on parsing:false', function() {
    const data = [
      {x: 'A', y: 20},
      {x: 'B', y: 50}
    ];
    const chart = window.acquireChart({
      type: 'bar',
      data: {
        labels: ['A', 'B', 'C'],
        datasets: [{data}]
      },
      options: {
        animation: false,
        parsing: false,
        responsive: false,
        scales: {
          x: {type: 'category'},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      const basePixel = chart.scales.y.getBasePixel();
      const targetY = chart.scales.y.getPixelForValue(80);
      expect(Math.abs(basePixel - targetY)).toBeGreaterThan(20);

      chart.options.animation = {duration: 400};
      data.push({x: 'C', y: 80});
      chart.update();

      const bar = chart.getDatasetMeta(0).data[2];
      expect(bar.$animations.y.active()).toBe(true);
      expect(bar.$animations.y._from).toBeCloseTo(basePixel, 4);
      expect(bar.$animations.y._to).toBeCloseTo(targetY, 4);
    } finally {
      chart.stop();
    }
  });
});
