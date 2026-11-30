describe('Audit NB3 (P1): BarElement method-override identity guards in getSharedRange', function() {
  function buildSortedBarData(count, horizontal) {
    const data = [];
    for (let i = 0; i < count; ++i) {
      data.push(horizontal ? {x: 50, y: i * 10} : {x: i * 10, y: 50});
    }
    return data;
  }

  function makeBarController(id, elementType) {
    class CustomBarController extends Chart.BarController {
      initialize() {
        super.initialize();
        this.dataElementType = elementType;
      }
    }
    CustomBarController.id = id;
    CustomBarController.defaults = Object.assign({}, Chart.BarController.defaults);
    CustomBarController.overrides = Object.assign({}, Chart.BarController.overrides);
    return CustomBarController;
  }

  function acquireBarChart(type, horizontal) {
    return window.acquireChart({
      type,
      data: {
        datasets: [{
          label: type,
          data: buildSortedBarData(30, horizontal),
          barThickness: 4
        }]
      },
      options: {
        indexAxis: horizontal ? 'y' : 'x',
        animation: false,
        responsive: false,
        scales: {
          x: {type: 'linear', min: 0, max: horizontal ? 100 : 300},
          y: {type: 'linear', min: 0, max: horizontal ? 300 : 100}
        }
      }
    }, {canvas: {width: horizontal ? 200 : 400, height: horizontal ? 400 : 200}});
  }

  it('NB3-1: should respect overridden inXRange() and inRange() on a BarElement subclass with id === "bar"', function() {
    class WideXBarElement extends Chart.elements.BarElement {
      inXRange(mouseX) {
        return Math.abs(mouseX - this.x) <= 40;
      }

      inRange(mouseX, mouseY) {
        return this.inXRange(mouseX) && mouseY >= this.y && mouseY <= this.base;
      }
    }
    WideXBarElement.id = 'bar';
    const Controller = makeBarController('auditNb3WideXBar', WideXBarElement);

    Chart.register(Controller);
    try {
      const chart = acquireBarChart('auditNb3WideXBar', false);
      const bars = chart.getDatasetMeta(0).data;
      const queryX = bars[15].x + 30;
      const queryY = (bars[15].y + bars[15].base) / 2;

      expect(bars[15].inXRange(queryX)).toBe(true);
      expect(bars[15].inRange(queryX, queryY)).toBe(true);

      const xHits = chart.getElementsAtEventForMode({x: queryX, y: queryY, native: null}, 'x', {intersect: false}, false);
      const xIntersectHits = chart.getElementsAtEventForMode({x: queryX, y: queryY, native: null}, 'x', {intersect: true}, false);

      expect(xHits.some(item => item.index === 15)).toBe(true);
      expect(xIntersectHits.some(item => item.index === 15)).toBe(true);
    } finally {
      Chart.unregister(Controller);
    }
  });

  it('NB3-2: should respect overridden getProps() on a BarElement subclass with id === "bar"', function() {
    class WidePropsBarElement extends Chart.elements.BarElement {
      getProps(props, useFinalPosition) {
        const res = super.getProps(props, useFinalPosition);
        return Object.assign({}, res, {width: 80});
      }
    }
    WidePropsBarElement.id = 'bar';
    const Controller = makeBarController('auditNb3WidePropsBar', WidePropsBarElement);

    Chart.register(Controller);
    try {
      const chart = acquireBarChart('auditNb3WidePropsBar', false);
      const bars = chart.getDatasetMeta(0).data;
      const queryX = bars[15].x + 30;
      const queryY = (bars[15].y + bars[15].base) / 2;

      expect(bars[15].inXRange(queryX)).toBe(true);
      const hits = chart.getElementsAtEventForMode({x: queryX, y: queryY, native: null}, 'x', {intersect: true}, false);
      expect(hits.some(item => item.index === 15)).toBe(true);
    } finally {
      Chart.unregister(Controller);
    }
  });

  it('NB3-3: should respect overridden inYRange() on a horizontal (indexAxis: y) BarElement subclass', function() {
    class WideYBarElement extends Chart.elements.BarElement {
      inYRange(mouseY) {
        return Math.abs(mouseY - this.y) <= 40;
      }

      inRange(mouseX, mouseY) {
        return this.inYRange(mouseY) && mouseX >= this.base && mouseX <= this.x;
      }
    }
    WideYBarElement.id = 'bar';
    const Controller = makeBarController('auditNb3WideYBar', WideYBarElement);

    Chart.register(Controller);
    try {
      const chart = acquireBarChart('auditNb3WideYBar', true);
      const bars = chart.getDatasetMeta(0).data;
      const queryX = (bars[15].x + bars[15].base) / 2;
      const queryY = bars[15].y + 30;

      expect(bars[15].inYRange(queryY)).toBe(true);
      const hits = chart.getElementsAtEventForMode({x: queryX, y: queryY, native: null}, 'y', {intersect: true}, false);
      expect(hits.some(item => item.index === 15)).toBe(true);
    } finally {
      Chart.unregister(Controller);
    }
  });

  it('NB3-4: should bail out of BarElement shared-range fast path when a non-Bar element declares id === "bar"', function() {
    class FakeBarElement extends Chart.Element {
      inXRange(mouseX) {
        return Math.abs(mouseX - this.x) <= 40;
      }

      inYRange(mouseY) {
        return Math.abs(mouseY - this.y) <= 20;
      }

      inRange(mouseX, mouseY) {
        return this.inXRange(mouseX) && this.inYRange(mouseY);
      }

      getRange() {
        return 2;
      }

      getCenterPoint() {
        return {x: this.x, y: this.y};
      }

      draw() {}
    }
    FakeBarElement.id = 'bar';
    const Controller = makeBarController('auditNb3FakeBar', FakeBarElement);

    Chart.register(Controller);
    try {
      const chart = acquireBarChart('auditNb3FakeBar', false);
      const bars = chart.getDatasetMeta(0).data;
      const queryX = bars[15].x + 25;
      const queryY = bars[15].y;

      expect(bars[15].inXRange(queryX)).toBe(true);
      const hits = chart.getElementsAtEventForMode({x: queryX, y: queryY, native: null}, 'x', {intersect: true}, false);
      expect(hits.some(item => item.index === 15)).toBe(true);
    } finally {
      Chart.unregister(Controller);
    }
  });
});
