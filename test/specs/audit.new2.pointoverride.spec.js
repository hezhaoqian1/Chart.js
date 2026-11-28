describe('NEW-2: PointElement subclass override interaction regression guards', function() {
  function buildSortedPoints(count, specialIndex, specialY, defaultY) {
    const data = [];
    for (let i = 0; i < count; ++i) {
      data.push({x: i * 2, y: i === specialIndex ? specialY : defaultY});
    }
    return data;
  }

  it('should respect overridden inRange() and getRange() on a PointElement subclass with id === "point"', function() {
    class WidePointElement extends Chart.elements.PointElement {
      inRange(mx, my) {
        return Math.abs(mx - this.x) <= 40 && Math.abs(my - this.y) <= 40;
      }

      getRange() {
        return 40;
      }
    }
    WidePointElement.id = 'point';

    class WidePointController extends Chart.ScatterController {
      initialize() {
        super.initialize();
        this.dataElementType = WidePointElement;
      }
    }
    WidePointController.id = 'auditNew2WidePointScatter';
    WidePointController.defaults = Object.assign({}, Chart.ScatterController.defaults);
    WidePointController.overrides = Object.assign({}, Chart.ScatterController.overrides);

    Chart.register(WidePointController);
    try {
      const chart = window.acquireChart({
        type: 'auditNew2WidePointScatter',
        data: {
          datasets: [{
            label: 'WidePointOverride',
            data: buildSortedPoints(50, 25, 90, 10),
            pointRadius: 2,
            pointHitRadius: 0
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 400, height: 200}});

      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;
      expect(Chart.registry.getElement('point')).toBe(Chart.elements.PointElement);
      expect(meta.controller.dataElementType).toBe(WidePointElement);
      expect(pts[25] instanceof WidePointElement).toBe(true);
      expect(meta.controller._sharedOptions).toBeDefined();

      const queryX = pts[25].x + 25;
      const queryY = pts[25].y;
      expect(pts[25].inRange(queryX, queryY)).toBe(true);

      const evt = {native: null, x: queryX, y: queryY};
      const pointHits = chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false);
      const nearestHits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: true}, false);

      expect(pointHits.length).toBe(1);
      expect(pointHits[0].datasetIndex).toBe(0);
      expect(pointHits[0].index).toBe(25);
      expect(nearestHits.length).toBe(1);
      expect(nearestHits[0].datasetIndex).toBe(0);
      expect(nearestHits[0].index).toBe(25);
    } finally {
      Chart.unregister(WidePointController);
    }
  });

  it('should respect overridden getCenterPoint() in nearest (axis: xy, intersect: false) on a PointElement subclass with id === "point"', function() {
    class ShiftedPointElement extends Chart.elements.PointElement {
      getCenterPoint(useFinalPosition) {
        const center = super.getCenterPoint(useFinalPosition);
        return {x: center.x + 30, y: center.y};
      }
    }
    ShiftedPointElement.id = 'point';

    class ShiftedPointController extends Chart.ScatterController {
      initialize() {
        super.initialize();
        this.dataElementType = ShiftedPointElement;
      }
    }
    ShiftedPointController.id = 'auditNew2ShiftedPointScatter';
    ShiftedPointController.defaults = Object.assign({}, Chart.ScatterController.defaults);
    ShiftedPointController.overrides = Object.assign({}, Chart.ScatterController.overrides);

    Chart.register(ShiftedPointController);
    try {
      const chart = window.acquireChart({
        type: 'auditNew2ShiftedPointScatter',
        data: {
          datasets: [{
            label: 'ShiftedCenterOverride',
            data: buildSortedPoints(50, -1, 50, 50),
            pointRadius: 2,
            pointHitRadius: 0
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 400, height: 200}});

      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;
      expect(Chart.registry.getElement('point')).toBe(Chart.elements.PointElement);
      expect(meta.controller.dataElementType).toBe(ShiftedPointElement);
      expect(pts[20] instanceof ShiftedPointElement).toBe(true);

      const center20 = pts[20].getCenterPoint();
      expect(center20.x).toBeCloseTo(pts[20].x + 30, 5);

      const evt = {native: null, x: center20.x, y: center20.y};
      const nearestHits = chart.getElementsAtEventForMode(evt, 'nearest', {axis: 'xy', intersect: false}, false);

      expect(nearestHits.length).toBe(1);
      expect(nearestHits[0].datasetIndex).toBe(0);
      expect(nearestHits[0].index).toBe(20);
    } finally {
      Chart.unregister(ShiftedPointController);
    }
  });

  it('should respect active hover range on a custom-id PointElement subclass under mode: x (intersect: true)', function() {
    class CustomIdHoverPoint extends Chart.elements.PointElement {}
    CustomIdHoverPoint.id = 'auditNew2CustomIdPoint';
    CustomIdHoverPoint.defaults = Object.assign({}, Chart.elements.PointElement.defaults, {
      radius: 2,
      hitRadius: 0,
      hoverRadius: 20,
      hoverHitRadius: 5
    });

    class CustomIdHoverController extends Chart.ScatterController {
      initialize() {
        super.initialize();
        this.dataElementType = CustomIdHoverPoint;
      }
    }
    CustomIdHoverController.id = 'auditNew2CustomIdHoverScatter';
    CustomIdHoverController.defaults = Object.assign({}, Chart.ScatterController.defaults, {
      dataElementType: CustomIdHoverPoint.id
    });
    CustomIdHoverController.overrides = Object.assign({}, Chart.ScatterController.overrides);

    Chart.register(CustomIdHoverPoint, CustomIdHoverController);
    try {
      const chart = window.acquireChart({
        type: 'auditNew2CustomIdHoverScatter',
        data: {
          datasets: [{
            label: 'CustomIdHoverPoint',
            data: buildSortedPoints(50, -1, 50, 50)
          }]
        },
        options: {
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 400, height: 200}});

      const meta = chart.getDatasetMeta(0);
      const pts = meta.data;
      expect(meta.controller.dataElementType).toBe(CustomIdHoverPoint);
      expect(pts[25] instanceof CustomIdHoverPoint).toBe(true);
      expect(meta.controller._sharedOptions).toBeDefined();

      chart.setActiveElements([{datasetIndex: 0, index: 25}]);

      const queryX = pts[25].x + 15;
      const queryY = pts[25].y;
      expect(pts[25].inXRange(queryX)).toBe(true);

      const evt = {native: null, x: queryX, y: queryY};
      const hits = chart.getElementsAtEventForMode(evt, 'x', {intersect: true}, false);

      expect(hits.some(item => item.datasetIndex === 0 && item.index === 25)).toBe(true);

      const hoverHitX = pts[25].x + 22;
      expect(pts[25].inXRange(hoverHitX)).toBe(true);
      const hoverHits = chart.getElementsAtEventForMode({native: null, x: hoverHitX, y: queryY}, 'x', {intersect: true}, false);
      expect(hoverHits.some(item => item.datasetIndex === 0 && item.index === 25)).toBe(true);
    } finally {
      Chart.unregister(CustomIdHoverController, CustomIdHoverPoint);
    }
  });

  function acquireScatter(type, dataset) {
    return window.acquireChart({
      type,
      data: {datasets: [dataset]},
      options: {
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: 100},
          y: {type: 'linear', min: 0, max: 100}
        }
      }
    }, {canvas: {width: 400, height: 200}});
  }

  function makeScatterController(id, elementType, extraDefaults) {
    class CustomController extends Chart.ScatterController {
      initialize() {
        super.initialize();
        this.dataElementType = elementType;
      }
    }
    CustomController.id = id;
    CustomController.defaults = Object.assign({}, Chart.ScatterController.defaults, extraDefaults);
    CustomController.overrides = Object.assign({}, Chart.ScatterController.overrides);
    return CustomController;
  }

  it('should respect overridden inRange() alone (without getRange()) on a PointElement subclass', function() {
    class InRangeOnlyPoint extends Chart.elements.PointElement {
      inRange(mx, my) {
        return Math.abs(mx - this.x) <= 40 && Math.abs(my - this.y) <= 40;
      }
    }
    InRangeOnlyPoint.id = 'point';
    const Controller = makeScatterController('auditNew2InRangeOnly', InRangeOnlyPoint);

    Chart.register(Controller);
    try {
      const chart = acquireScatter('auditNew2InRangeOnly', {
        data: buildSortedPoints(50, 25, 90, 10),
        pointRadius: 2,
        pointHitRadius: 0
      });
      const pts = chart.getDatasetMeta(0).data;
      const evt = {native: null, x: pts[25].x + 25, y: pts[25].y};
      const hits = chart.getElementsAtEventForMode(evt, 'point', {axis: 'xy', intersect: true}, false);
      expect(hits.length).toBe(1);
      expect(hits[0].index).toBe(25);
    } finally {
      Chart.unregister(Controller);
    }
  });

  it('should respect overridden getRange() + inXRange() (without inRange()) under mode: x', function() {
    class GetRangeXPoint extends Chart.elements.PointElement {
      inXRange(mx) {
        return Math.abs(mx - this.x) <= 40;
      }

      getRange() {
        return 40;
      }
    }
    GetRangeXPoint.id = 'point';
    const Controller = makeScatterController('auditNew2GetRangeOnly', GetRangeXPoint);

    Chart.register(Controller);
    try {
      const chart = acquireScatter('auditNew2GetRangeOnly', {
        data: buildSortedPoints(50, 25, 90, 10),
        pointRadius: 2,
        pointHitRadius: 0
      });
      const pts = chart.getDatasetMeta(0).data;
      const hits = chart.getElementsAtEventForMode({native: null, x: pts[25].x + 25, y: pts[25].y}, 'x', {intersect: false}, false);
      expect(hits.some(item => item.index === 25)).toBe(true);
    } finally {
      Chart.unregister(Controller);
    }
  });

  it('should not assume uniform getRange() for non-Point non-Bar custom elements under mode: x', function() {
    class VariableWidthElement extends Chart.Element {
      inRange(mx, my) {
        return this.inXRange(mx) && Math.abs(my - this.y) <= 20;
      }

      inXRange(mx) {
        return Math.abs(mx - this.x) <= this.getRange('x');
      }

      inYRange(my) {
        return Math.abs(my - this.y) <= 20;
      }

      getRange() {
        return this.y > 100 ? 2 : 30;
      }

      getCenterPoint() {
        return {x: this.x, y: this.y};
      }

      size() {
        return 4;
      }

      draw() {}
    }
    VariableWidthElement.id = 'auditNew2VarWidth';
    VariableWidthElement.defaults = {radius: 2};
    const Controller = makeScatterController('auditNew2VarWidthScatter', VariableWidthElement, {
      dataElementType: VariableWidthElement.id
    });

    Chart.register(VariableWidthElement, Controller);
    try {
      const chart = acquireScatter('auditNew2VarWidthScatter', {
        data: buildSortedPoints(50, 25, 90, 10)
      });
      const pts = chart.getDatasetMeta(0).data;
      expect(pts[0].getRange('x')).toBe(2);
      expect(pts[25].getRange('x')).toBe(30);
      const hits = chart.getElementsAtEventForMode({native: null, x: pts[25].x + 20, y: pts[25].y}, 'x', {intersect: true}, false);
      expect(hits.some(item => item.index === 25)).toBe(true);
    } finally {
      Chart.unregister(Controller, VariableWidthElement);
    }
  });

  it('should fall back safely when a PointElement subclass has id = undefined', function() {
    class NoIdPoint extends Chart.elements.PointElement {}
    NoIdPoint.id = undefined;

    class NoIdController extends Chart.ScatterController {
      initialize() {
        super.initialize();
        this.dataElementType = NoIdPoint;
      }

      resolveDataElementOptions(index, mode) {
        return this._resolveElementOptions('point', mode, index);
      }
    }
    NoIdController.id = 'auditNew2NoIdScatter';
    NoIdController.defaults = Object.assign({}, Chart.ScatterController.defaults);
    NoIdController.overrides = Object.assign({}, Chart.ScatterController.overrides);

    Chart.register(NoIdController);
    try {
      const chart = acquireScatter('auditNew2NoIdScatter', {
        data: buildSortedPoints(50, -1, 50, 50),
        pointRadius: 2,
        pointHitRadius: 0,
        pointHoverRadius: 20,
        pointHoverHitRadius: 5
      });
      const pts = chart.getDatasetMeta(0).data;
      chart.setActiveElements([{datasetIndex: 0, index: 25}]);
      const hits = chart.getElementsAtEventForMode({native: null, x: pts[25].x + 22, y: pts[25].y}, 'x', {intersect: true}, false);
      expect(hits.some(item => item.index === 25)).toBe(true);
    } finally {
      Chart.unregister(NoIdController);
    }
  });

  it('should bypass _fn[0..3] fast paths independently when spied on', function() {
    const LinearScale = Chart.registry.getScale('linear');
    const LinearScaleBaseProto = Object.getPrototypeOf(LinearScale.prototype);
    const makeLine = () => window.acquireChart({
      type: 'line',
      data: {datasets: [{data: [{x: 13, y: 17}, {x: 47, y: 53}, {x: 83, y: 89}], pointRadius: 0}]},
      options: {
        animation: false,
        responsive: false,
        scales: {x: {type: 'linear', min: 0, max: 100}, y: {type: 'linear', min: 0, max: 100}}
      }
    }, {canvas: {width: 200, height: 100}});

    const chart = makeLine();
    const ctrl = chart.getDatasetMeta(0).controller;
    const pxSpy = vi.spyOn(LinearScale.prototype, 'getPixelForValue');
    try {
      ctrl.update('none');
      expect(pxSpy).toHaveBeenCalledTimes(6);
    } finally {
      pxSpy.mockRestore();
    }

    const decSpy = vi.spyOn(Chart.Scale.prototype, 'getPixelForDecimal');
    try {
      ctrl.update('none');
      expect(decSpy).toHaveBeenCalledTimes(6);
    } finally {
      decSpy.mockRestore();
    }

    const parseSpy = vi.spyOn(LinearScaleBaseProto, 'parse');
    try {
      chart.data.datasets[0].data = [{x: 10, y: 20}, {x: 40, y: 60}, {x: 90, y: 80}];
      chart.update('none');
      expect(parseSpy.mock.calls.length).toBeGreaterThanOrEqual(6);
    } finally {
      parseSpy.mockRestore();
    }

    const drawSpy = vi.spyOn(Chart.elements.PointElement.prototype, 'draw');
    try {
      chart.draw();
      expect(drawSpy).toHaveBeenCalledTimes(3);
    } finally {
      drawSpy.mockRestore();
    }
  });

  it('should respect an inXRange()-only override without overriding inRange() or getRange()', function() {
    class WideXOnlyPoint extends Chart.elements.PointElement {
      inXRange(mx) {
        return Math.abs(mx - this.x) <= 40;
      }
    }
    WideXOnlyPoint.id = 'point';

    class WideXOnlyController extends Chart.ScatterController {
      initialize() {
        super.initialize();
        this.dataElementType = WideXOnlyPoint;
      }
    }
    WideXOnlyController.id = 'auditNew2WideXOnly';
    WideXOnlyController.defaults = Object.assign({}, Chart.ScatterController.defaults);
    WideXOnlyController.overrides = Object.assign({}, Chart.ScatterController.overrides);

    Chart.register(WideXOnlyController);
    try {
      const chart = acquireScatter('auditNew2WideXOnly', {
        data: buildSortedPoints(50, -1, 50, 50),
        pointRadius: 2,
        pointHitRadius: 0
      });
      const pts = chart.getDatasetMeta(0).data;
      const queryX = pts[25].x + 25;
      expect(pts[25].inXRange(queryX)).toBe(true);
      const hits = chart.getElementsAtEventForMode({native: null, x: queryX, y: pts[25].y}, 'x', {intersect: false}, false);
      expect(hits.some(item => item.index === 25)).toBe(true);

      const intersectHits = chart.getElementsAtEventForMode({native: null, x: pts[29].x, y: pts[29].y}, 'x', {intersect: true}, false);
      expect(intersectHits.some(item => item.index === 25)).toBe(true);
    } finally {
      Chart.unregister(WideXOnlyController);
    }
  });

  it('should respect an inYRange()-only override on an indexAxis: y chart without overriding inRange() or getRange()', function() {
    class WideYOnlyPoint extends Chart.elements.PointElement {
      inYRange(my) {
        return Math.abs(my - this.y) <= 40;
      }
    }
    WideYOnlyPoint.id = 'point';

    class WideYOnlyController extends Chart.ScatterController {
      initialize() {
        super.initialize();
        this.dataElementType = WideYOnlyPoint;
      }
    }
    WideYOnlyController.id = 'auditNew2WideYOnly';
    WideYOnlyController.defaults = Object.assign({}, Chart.ScatterController.defaults);
    WideYOnlyController.overrides = Object.assign({}, Chart.ScatterController.overrides);

    Chart.register(WideYOnlyController);
    try {
      const data = [];
      for (let i = 0; i < 50; ++i) {
        data.push({x: 50, y: i * 2});
      }
      const chart = window.acquireChart({
        type: 'auditNew2WideYOnly',
        data: {
          datasets: [{
            label: 'WideYOnly',
            data,
            pointRadius: 2,
            pointHitRadius: 0
          }]
        },
        options: {
          indexAxis: 'y',
          animation: false,
          responsive: false,
          scales: {
            x: {type: 'linear', min: 0, max: 100},
            y: {type: 'linear', min: 0, max: 100}
          }
        }
      }, {canvas: {width: 200, height: 400}});

      const pts = chart.getDatasetMeta(0).data;
      const queryY = pts[25].y + 25;
      expect(pts[25].inYRange(queryY)).toBe(true);
      const hits = chart.getElementsAtEventForMode({native: null, x: pts[25].x, y: queryY}, 'y', {intersect: false}, false);
      expect(hits.some(item => item.index === 25)).toBe(true);

      const intersectHits = chart.getElementsAtEventForMode({native: null, x: pts[21].x, y: pts[21].y}, 'y', {intersect: true}, false);
      expect(intersectHits.some(item => item.index === 25)).toBe(true);
    } finally {
      Chart.unregister(WideYOnlyController);
    }
  });
});
