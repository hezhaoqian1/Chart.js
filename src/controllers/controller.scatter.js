import DatasetController from '../core/core.datasetController.js';
import {_fn} from '../core/core.fast.js';
import {isFinite} from '../helpers/index.js';
import {getLineMaxOverflow, updateLineDataset, updateLineElements} from './controller.line.shared.js';

/**
 * The label of the point's own category: from the index axis when it is a category axis,
 * else from the value axis when that one is.
 */
function categoryLabel({iScale, vScale}, parsed) {
  const scale = iScale.type === 'category' ? iScale : vScale.type === 'category' ? vScale : null;
  const value = scale ? parsed[scale.axis] : null;
  return isFinite(value) ? scale.getLabelForValue(value) : '';
}

export default class ScatterController extends DatasetController {

  static id = 'scatter';

  /**
   * @type {any}
   */
  static defaults = {
    datasetElementType: false,
    dataElementType: 'point',
    showLine: false,
    fill: false
  };

  /**
   * @type {any}
   */
  static overrides = {

    interaction: {
      mode: 'point'
    },

    scales: {
      x: {
        type: 'linear'
      },
      y: {
        type: 'linear'
      }
    }
  };

  initialize() {
    this.enableOptionSharing = true;
    super.initialize();
  }

  /**
   * @protected
   */
  getLabelAndValue(index) {
    const meta = this._cachedMeta;
    const labels = this.chart.data.labels || [];
    const {xScale, yScale} = meta;
    const parsed = this.getParsed(index);
    const x = xScale.getLabelForValue(parsed.x);
    const y = yScale.getLabelForValue(parsed.y);

    return {
      label: labels[index] || categoryLabel(meta, parsed),
      value: '(' + x + ', ' + y + ')'
    };
  }

  update(mode) {
    updateLineDataset(this, mode, false);
  }

  addElements() {
    const {showLine} = this.options;

    if (!this.datasetElementType && showLine) {
      this.datasetElementType = this.chart.registry.getElement('line');
    }

    super.addElements();
  }

  updateElements(points, start, count, mode) {
    updateLineElements(this, points, start, count, mode);
  }

  /**
   * @protected
   */
  getMaxOverflow() {
    if (this.options.showLine) {
      return getLineMaxOverflow(this);
    }
    const data = this._cachedMeta.data || [];
    let max = 0;
    for (let i = 0; i < data.length; ++i) {
      const opts = this.resolveDataElementOptions(i);
      max = Math.max(max, data[i].size(opts));
      if (opts.$shared && data[0].size === _fn[10]) {
        break;
      }
    }
    return max > 0 && max / 2;
  }
}
