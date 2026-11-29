import DatasetController from '../core/core.datasetController.js';
import {getLineMaxOverflow, updateLineDataset, updateLineElements} from './controller.line.shared.js';

export default class LineController extends DatasetController {

  static id = 'line';

  /**
   * @type {any}
   */
  static defaults = {
    datasetElementType: 'line',
    dataElementType: 'point',

    showLine: true,
    spanGaps: false,
  };

  /**
   * @type {any}
   */
  static overrides = {
    scales: {
      _index_: {
        type: 'category',
      },
      _value_: {
        type: 'linear',
      },
    }
  };

  initialize() {
    this.enableOptionSharing = true;
    this.supportsDecimation = true;
    super.initialize();
  }

  update(mode) {
    updateLineDataset(this, mode, true);
  }

  updateElements(points, start, count, mode) {
    updateLineElements(this, points, start, count, mode, true);
  }

  /**
   * @protected
   */
  getMaxOverflow() {
    return getLineMaxOverflow(this);
  }

  draw() {
    const meta = this._cachedMeta;
    meta.dataset.updateControlPoints(this.chart.chartArea, meta.iScale.axis);
    super.draw();
  }
}
