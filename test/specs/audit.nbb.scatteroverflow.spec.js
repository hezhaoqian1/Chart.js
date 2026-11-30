describe('Audit New Bug B (P1): ScatterController.getMaxOverflow() PointElement.size override guards', function() {
  it('should scan all elements when a PointElement subclass overrides size(opts) under shared options', function() {
    const customSizes = [6, 6, 40];
    let created = 0;

    class CustomSizePointElement extends Chart.elements.PointElement {
      constructor(cfg) {
        super(cfg);
        this._customSize = customSizes[created++];
      }

      size(options) {
        return this._customSize !== undefined ? this._customSize : super.size(options);
      }
    }
    CustomSizePointElement.id = 'point';

    class CustomSizeScatterController extends Chart.ScatterController {
      initialize() {
        super.initialize();
        this.dataElementType = CustomSizePointElement;
      }
    }
    CustomSizeScatterController.id = 'auditNbbCustomSizeScatter';
    CustomSizeScatterController.defaults = Object.assign({}, Chart.ScatterController.defaults);
    CustomSizeScatterController.overrides = Object.assign({}, Chart.ScatterController.overrides);

    Chart.register(CustomSizeScatterController);
    try {
      const chart = window.acquireChart({
        type: 'auditNbbCustomSizeScatter',
        data: {
          datasets: [{
            label: 'CustomSizeOverride',
            data: [{x: 1, y: 1}, {x: 2, y: 2}, {x: 3, y: 3}],
            pointRadius: 3
          }]
        },
        options: {
          animation: false,
          responsive: false
        }
      }, {canvas: {width: 300, height: 200}});

      const meta = chart.getDatasetMeta(0);
      const controller = meta.controller;

      expect(Chart.registry.getElement('point')).toBe(Chart.elements.PointElement);
      expect(meta.data.length).toBe(3);
      expect(meta.data[0] instanceof CustomSizePointElement).toBe(true);
      expect(meta.data.map(pt => pt._customSize)).toEqual([6, 6, 40]);
      expect(controller.options.showLine).toBe(false);
      expect(controller.resolveDataElementOptions(0).$shared).toBe(true);
      expect(controller.getMaxOverflow()).toBe(20);
      expect(meta._clip).toEqual({top: 20, right: 20, bottom: 20, left: 20, disabled: false});
    } finally {
      Chart.unregister(CustomSizeScatterController);
    }
  });

  it('should call size() for all elements when PointElement.prototype.size is temporarily spied or monkey-patched', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'PatchedProtoSize',
          data: [{x: 1, y: 1}, {x: 2, y: 2}, {x: 3, y: 3}, {x: 4, y: 4}],
          pointRadius: 3
        }]
      },
      options: {
        animation: false,
        responsive: false
      }
    }, {canvas: {width: 300, height: 200}});

    const meta = chart.getDatasetMeta(0);
    const controller = meta.controller;
    const origSize = Chart.elements.PointElement.prototype.size;
    const perElementSizes = [6, 6, 30, 10];
    const seen = [];

    meta.data.forEach((pt, idx) => {
      pt._patchedSize = perElementSizes[idx];
    });
    expect(controller.resolveDataElementOptions(0).$shared).toBe(true);

    const sizeSpy = vi.spyOn(Chart.elements.PointElement.prototype, 'size').mockImplementation(function(opts) {
      seen.push(this);
      return this._patchedSize !== undefined ? this._patchedSize : origSize.call(this, opts);
    });
    try {
      expect(controller.getMaxOverflow()).toBe(15);
      expect(sizeSpy).toHaveBeenCalledTimes(4);
      expect(seen).toEqual(meta.data);
    } finally {
      sizeSpy.mockRestore();
    }

    expect(Chart.elements.PointElement.prototype.size).toBe(origSize);
  });

  it('should return 6 and keep O(1) early break for default PointElement with static shared options', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'DefaultSharedOverflow',
          data: [
            {x: 1, y: 1},
            {x: 2, y: 2},
            {x: 3, y: 3},
            {x: 4, y: 4},
            {x: 5, y: 5}
          ],
          pointRadius: 4,
          pointBorderWidth: 2
        }]
      },
      options: {
        animation: false,
        responsive: false
      }
    }, {canvas: {width: 300, height: 200}});

    const meta = chart.getDatasetMeta(0);
    const controller = meta.controller;

    expect(controller.options.showLine).toBe(false);
    expect(controller.resolveDataElementOptions(0).$shared).toBe(true);

    const resolveSpy = vi.spyOn(controller, 'resolveDataElementOptions');
    try {
      expect(controller.getMaxOverflow()).toBe(6);
      expect(resolveSpy).toHaveBeenCalledTimes(1);
    } finally {
      resolveSpy.mockRestore();
    }
  });
});
