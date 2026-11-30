describe('Audit Finding 5 (P2): PointElement & interaction fast paths must respect getProps overrides', function() {
  function shiftPropsX(baseProps, props, dx) {
    const out = {};
    for (let i = 0; i < props.length; ++i) {
      const prop = props[i];
      out[prop] = prop === 'x' ? baseProps[prop] + dx : baseProps[prop];
    }
    return out;
  }

  function buildSortedPoints(count, targetIndex, targetY, defaultY) {
    const data = [];
    for (let i = 0; i < count; ++i) {
      data.push({x: 4 + i * 2, y: i === targetIndex ? targetY : defaultY});
    }
    return data;
  }

  it('should match tooltipPosition() across getCenterPoint, inRange, inXRange, and inYRange for a PointElement subclass overriding getProps()', function() {
    class ShiftedXPointElement extends Chart.elements.PointElement {
      getProps(props, final) {
        return shiftPropsX(super.getProps(props, final), props, 100);
      }
    }

    const pt = new ShiftedXPointElement({
      x: 50,
      y: 50,
      options: {
        radius: 4,
        hitRadius: 1
      }
    });

    const tip = pt.tooltipPosition(false);
    expect(tip).toEqual({x: 150, y: 50});
    expect(pt.getCenterPoint(false)).toEqual(tip);
    expect(pt.inRange(150, 50, false)).toBe(true);
    expect(pt.inRange(50, 50, false)).toBe(false);
    expect(pt.inXRange(150, false)).toBe(true);
    expect(pt.inXRange(50, false)).toBe(false);
    expect(pt.inYRange(50, false)).toBe(true);
    expect(pt.inYRange(100, false)).toBe(false);

    class ShiftedYPointElement extends Chart.elements.PointElement {
      getProps(props, final) {
        const res = super.getProps(props, final);
        const out = {};
        for (let i = 0; i < props.length; ++i) {
          const prop = props[i];
          out[prop] = prop === 'y' ? res[prop] + 40 : res[prop];
        }
        return out;
      }
    }

    const ptY = new ShiftedYPointElement({
      x: 50,
      y: 50,
      options: {
        radius: 4,
        hitRadius: 1
      }
    });
    expect(ptY.tooltipPosition(false)).toEqual({x: 50, y: 90});
    expect(ptY.inYRange(90, false)).toBe(true);
    expect(ptY.inYRange(50, false)).toBe(false);
  });

  it('should hit the shifted point at pt.x + 100 under mode: point, nearest, and x for a PointElement subclass overriding getProps()', function() {
    class ShiftedGetPropsPoint extends Chart.elements.PointElement {
      getProps(props, final) {
        return shiftPropsX(super.getProps(props, final), props, 100);
      }
    }
    ShiftedGetPropsPoint.id = 'point';

    class ShiftedGetPropsController extends Chart.ScatterController {
      initialize() {
        super.initialize();
        this.dataElementType = ShiftedGetPropsPoint;
      }
    }
    ShiftedGetPropsController.id = 'auditF5ShiftedGetPropsScatter';
    ShiftedGetPropsController.defaults = Object.assign({}, Chart.ScatterController.defaults);
    ShiftedGetPropsController.overrides = Object.assign({}, Chart.ScatterController.overrides);

    Chart.register(ShiftedGetPropsController);
    try {
      const targetIndex = 10;
      const chart = window.acquireChart({
        type: 'auditF5ShiftedGetPropsScatter',
        data: {
          datasets: [{
            label: 'ShiftedGetProps',
            data: buildSortedPoints(25, targetIndex, 80, 20),
            pointRadius: 2,
            pointHitRadius: 1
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
      const pt = meta.data[targetIndex];
      expect(Chart.registry.getElement('point')).toBe(Chart.elements.PointElement);
      expect(pt instanceof ShiftedGetPropsPoint).toBe(true);

      const shiftedPos = {native: null, x: pt.x + 100, y: pt.y};
      expect(chart.isPointInArea(shiftedPos)).toBe(true);

      const pointHits = chart.getElementsAtEventForMode(shiftedPos, 'point', {axis: 'xy', intersect: true}, false);
      expect(pointHits.length).toBe(1);
      expect(pointHits[0].datasetIndex).toBe(0);
      expect(pointHits[0].index).toBe(targetIndex);

      const nearestHits = chart.getElementsAtEventForMode(shiftedPos, 'nearest', {axis: 'xy', intersect: false}, false);
      expect(nearestHits.length).toBe(1);
      expect(nearestHits[0].datasetIndex).toBe(0);
      expect(nearestHits[0].index).toBe(targetIndex);

      const xHits = chart.getElementsAtEventForMode(shiftedPos, 'x', {intersect: true}, false);
      expect(xHits.length).toBe(1);
      expect(xHits[0].datasetIndex).toBe(0);
      expect(xHits[0].index).toBe(targetIndex);
    } finally {
      Chart.unregister(ShiftedGetPropsController);
    }
  });

  it('should respect temporarily monkey-patched Element.prototype.getProps in PointElement.prototype.inRange and getCenterPoint and restore cleanly', function() {
    const pt = new Chart.elements.PointElement({
      x: 50,
      y: 50,
      options: {
        radius: 4,
        hitRadius: 1
      }
    });

    const origGetProps = Chart.Element.prototype.getProps;
    try {
      Chart.Element.prototype.getProps = function(props, final) {
        return shiftPropsX(origGetProps.call(this, props, final), props, 100);
      };

      expect(pt.tooltipPosition(false)).toEqual({x: 150, y: 50});
      expect(pt.getCenterPoint(false)).toEqual({x: 150, y: 50});
      expect(pt.inRange(150, 50, false)).toBe(true);
      expect(pt.inRange(50, 50, false)).toBe(false);
      expect(pt.inXRange(150, false)).toBe(true);
      expect(pt.inXRange(50, false)).toBe(false);
    } finally {
      Chart.Element.prototype.getProps = origGetProps;
    }

    expect(Chart.Element.prototype.getProps).toBe(origGetProps);
    expect(pt.tooltipPosition(false)).toEqual({x: 50, y: 50});
    expect(pt.getCenterPoint(false)).toEqual({x: 50, y: 50});
    expect(pt.inRange(50, 50, false)).toBe(true);
    expect(pt.inRange(150, 50, false)).toBe(false);
  });
});
