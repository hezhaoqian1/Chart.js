describe('Audit R3 (P1) & R5 (P2): update("resize") option-sharing guard and -1 sentinel getContext safety', function() {
  for (const cfg of [
    {type: 'line', data: [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 30}, {x: 3, y: 40}], extra: {pointRadius: 4}},
    {type: 'scatter', data: [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 30}, {x: 3, y: 40}], extra: {pointRadius: 4}},
    {type: 'bar', data: [10, 20, 30, 40], labels: ['A', 'B', 'C', 'D'], extra: {backgroundColor: 'rgb(255, 0, 0)'}}
  ]) {
    it(`R3-1: should keep option sharing disabled on chart.update("resize") when animation.duration is scriptable (${cfg.type})`, function() {
      const chart = window.acquireChart({
        type: cfg.type,
        data: {
          labels: cfg.labels,
          datasets: [Object.assign({label: cfg.type, data: cfg.data}, cfg.extra)]
        },
        options: {
          responsive: false,
          animation: {
            duration: (ctx) => (ctx.dataIndex + 1) * 50
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const meta = chart.getDatasetMeta(0);
        const ctrl = meta.controller;

        expect(ctrl._sharedOptions).toBeUndefined();
        expect(meta.data[0].options).not.toBe(meta.data[1].options);

        // defaults.transitions.resize sets animation.duration = 0, which must NOT re-enable $shared.
        chart.update('resize');

        expect(ctrl._sharedOptions).toBeUndefined();
        for (let i = 0; i < meta.data.length; ++i) {
          expect(meta.data[i].options.$shared).toBe(false);
        }
        expect(meta.data[0].options).not.toBe(meta.data[1].options);
      } finally {
        chart.stop();
      }
    });
  }

  for (const type of ['line', 'scatter']) {
    it(`R3-2: should leave no orphan $shared options across resize -> default updates on zoomed ${type} with scriptable animation.duration`, function() {
      const chart = window.acquireChart({
        type,
        data: {
          datasets: [{
            label: `ZoomedResize-${type}`,
            data: [{x: -5, y: 10}, {x: 0, y: 20}, {x: 2, y: 80}, {x: 4, y: 20}, {x: 10, y: 90}],
            pointRadius: 4
          }]
        },
        options: {
          responsive: false,
          animation: {
            duration: (ctx) => (ctx.dataIndex + 1) * 40
          },
          scales: {
            x: {type: 'linear', min: 1, max: 3},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const meta = chart.getDatasetMeta(0);
        const ctrl = meta.controller;

        chart.update('resize');
        expect(ctrl._sharedOptions).toBeUndefined();
        for (let i = 0; i < meta.data.length; ++i) {
          expect(meta.data[i].options.$shared).toBe(false);
        }

        chart.data.datasets[0].pointRadius = 8;
        chart.update();
        expect(ctrl._sharedOptions).toBeUndefined();
        for (let i = 0; i < meta.data.length; ++i) {
          expect(meta.data[i].options.$shared).toBe(false);
        }
        expect(meta.data[0].options).not.toBe(meta.data[2].options);
        expect(meta.data[2].options).not.toBe(meta.data[4].options);
      } finally {
        chart.stop();
      }
    });
  }

  it('R3-3: should disable sharing on a scriptable custom transition even when default animations are static', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'ScriptableCustomMode',
          data: [{x: 0, y: 10}, {x: 5, y: 20}, {x: 10, y: 30}],
          pointRadius: 4
        }]
      },
      options: {
        responsive: false,
        animation: {duration: 200},
        transitions: {
          stagger: {
            animation: {
              duration: (ctx) => (ctx.dataIndex + 1) * 60
            }
          }
        }
      }
    }, {canvas: {width: 300, height: 200}});

    try {
      const meta = chart.getDatasetMeta(0);
      const ctrl = meta.controller;
      expect(ctrl._sharedOptions).toBeDefined();
      expect(meta.data[0].options.$shared).toBe(true);

      chart.update('stagger');
      expect(ctrl._sharedOptions).toBeUndefined();
      for (let i = 0; i < meta.data.length; ++i) {
        expect(meta.data[i].options.$shared).toBe(false);
      }
    } finally {
      chart.stop();
    }
  });

  it('R5-1: should pass -1 sentinel to _resolveAnimations so subclasses calling getContext(index) receive dataset context without throwing', function() {
    const seenContexts = [];

    class ContextInspectingLineController extends Chart.LineController {
      _resolveAnimations(index, transition, active) {
        const ctx = this.getContext(index, active, transition);
        seenContexts.push({index, transition, type: ctx.type});
        return super._resolveAnimations(index, transition, active);
      }
    }
    ContextInspectingLineController.id = 'auditR5ContextLine';

    Chart.register(ContextInspectingLineController);
    try {
      let chart;
      expect(function() {
        chart = window.acquireChart({
          type: 'auditR5ContextLine',
          data: {
            datasets: [{
              label: 'SubclassContext',
              data: [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 30}],
              pointRadius: 4
            }]
          },
          options: {
            responsive: false,
            animation: {duration: 200}
          }
        }, {canvas: {width: 300, height: 200}});
      }).not.toThrow();

      try {
        expect(function() {
          chart.update('resize');
          chart.update('none');
        }).not.toThrow();

        const sentinelCalls = seenContexts.filter((c) => c.index === -1);
        expect(sentinelCalls.length).toBeGreaterThan(0);
        expect(sentinelCalls.every((c) => c.type === 'dataset')).toBe(true);
        expect(seenContexts.some((c) => c.index === false)).toBe(false);

        const ctrl = chart.getDatasetMeta(0).controller;
        expect(ctrl._sharedOptions).toBeDefined();
      } finally {
        if (chart) {
          chart.stop();
        }
      }
    } finally {
      Chart.unregister(ContextInspectingLineController);
    }
  });

  for (const type of ['line', 'scatter']) {
    it(`R3-4a (cloneIfNotShared): should prevent bidirectional $shared cache poisoning between undefined and index 0 under static animation (${type})`, function() {
      const chart = window.acquireChart({
        type,
        data: {
          datasets: [{
            label: `CachePoisonStatic-${type}`,
            data: [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 30}],
            pointRadius: 4
          }]
        },
        options: {
          responsive: false,
          animation: {duration: 200}
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const ctrl = chart.getDatasetMeta(0).controller;

        ctrl.configure();
        const undefFirst = ctrl.resolveDataElementOptions(undefined);
        const idxAfterUndef = ctrl.resolveDataElementOptions(0);
        expect(undefFirst.$shared).toBe(false);
        expect(Object.isFrozen(undefFirst)).toBe(false);
        expect(idxAfterUndef.$shared).toBe(true);
        expect(idxAfterUndef).not.toBe(undefFirst);
        expect(ctrl.getSharedOptions(idxAfterUndef)).toBeDefined();

        ctrl.configure();
        const idxFirst = ctrl.resolveDataElementOptions(0);
        const undefAfterIdx = ctrl.resolveDataElementOptions(undefined);
        expect(idxFirst.$shared).toBe(true);
        expect(undefAfterIdx.$shared).toBe(false);
        expect(Object.isFrozen(undefAfterIdx)).toBe(false);
        expect(undefAfterIdx).not.toBe(idxFirst);
        expect(ctrl.getSharedOptions(undefAfterIdx)).toBeUndefined();
      } finally {
        chart.stop();
      }
    });

    it(`R3-4b (cloneIfNotShared): should return distinct $shared: false clones for undefined <-> 0 under scriptable animation in default and resize modes (${type})`, function() {
      const chart = window.acquireChart({
        type,
        data: {
          datasets: [{
            label: `CachePoisonScriptable-${type}`,
            data: [{x: 0, y: 10}, {x: 1, y: 20}, {x: 2, y: 30}],
            pointRadius: 4
          }]
        },
        options: {
          responsive: false,
          animation: {
            duration: (ctx) => (ctx.dataIndex + 1) * 50
          }
        }
      }, {canvas: {width: 300, height: 200}});

      try {
        const ctrl = chart.getDatasetMeta(0).controller;

        for (const mode of ['default', 'resize']) {
          ctrl.configure();
          const a1 = ctrl.resolveDataElementOptions(undefined, mode);
          const b1 = ctrl.resolveDataElementOptions(0, mode);
          expect(a1.$shared).toBe(false);
          expect(b1.$shared).toBe(false);
          expect(Object.isFrozen(a1)).toBe(false);
          expect(Object.isFrozen(b1)).toBe(false);
          expect(a1).not.toBe(b1);
          expect(ctrl.getSharedOptions(b1)).toBeUndefined();

          ctrl.configure();
          const a2 = ctrl.resolveDataElementOptions(0, mode);
          const b2 = ctrl.resolveDataElementOptions(undefined, mode);
          expect(a2.$shared).toBe(false);
          expect(b2.$shared).toBe(false);
          expect(Object.isFrozen(a2)).toBe(false);
          expect(Object.isFrozen(b2)).toBe(false);
          expect(a2).not.toBe(b2);
          expect(ctrl.getSharedOptions(b2)).toBeUndefined();
        }
      } finally {
        chart.stop();
      }
    });
  }

  it('R3-4c (BubbleController cache poisoning): should not throw read-only radius TypeError when resolving undefined then index 0', function() {
    const chart = window.acquireChart({
      type: 'bubble',
      data: {
        datasets: [{
          label: 'BubblePoison',
          data: [{x: 10, y: 20, r: 5}, {x: 20, y: 30, r: 8}]
        }]
      },
      options: {
        animation: false,
        responsive: false
      }
    }, {canvas: {width: 300, height: 200}});

    const ctrl = chart.getDatasetMeta(0).controller;
    ctrl.configure();
    expect(function() {
      ctrl.resolveDataElementOptions(undefined, 'default');
      const opts0 = ctrl.resolveDataElementOptions(0, 'default');
      expect(opts0.radius).toBe(5);
    }).not.toThrow();
  });
});
