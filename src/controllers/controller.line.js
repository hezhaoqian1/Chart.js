import DatasetController from '../core/core.datasetController.js';
import {isNullOrUndef} from '../helpers/index.js';
import {_int16Range, _limitValue, isNumber} from '../helpers/helpers.math.js';
import {_getStartAndCountOfVisiblePoints, _scaleRangesChanged} from '../helpers/helpers.extras.js';

function isFastLinear(scale) {
  const px = scale.getPixelForValue;
  const dec = scale.getPixelForDecimal;
  return !!(px && px._lin === px && dec && dec._dec === dec && !scale._alignToPixels);
}

function getPixel(scale, fast, val, index) {
  if (!fast) {
    return scale.getPixelForValue(val, index);
  }
  if (val === null) {
    return NaN;
  }
  let d = (val - scale._startValue) / scale._valueRange;
  if (scale._reversePixels) {
    d = 1 - d;
  }
  return _int16Range(scale._startPixel + d * scale._length);
}

function skipRange(points, start, end) {
  for (let i = start; i < end; ++i) {
    points[i].skip = true;
  }
}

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
    const meta = this._cachedMeta;
    const {dataset: line, data: points = [], _dataset} = meta;
    // @ts-ignore
    const animationsDisabled = this.chart._animationsDisabled;

    // Update Line
    line._chart = this.chart;
    line._datasetIndex = this.index;
    line._decimated = !!_dataset._decimated;
    line.points = points;

    const options = this.resolveDatasetElementOptions(mode);
    if (!this.options.showLine) {
      options.borderWidth = 0;
    }
    options.segment = this.options.segment;
    this.updateElement(line, undefined, {
      animated: !animationsDisabled,
      options
    }, mode);

    let {start, count} = _getStartAndCountOfVisiblePoints(meta, points, animationsDisabled);

    this._drawStart = start;
    this._drawCount = count;

    if (_scaleRangesChanged(meta)) {
      start = 0;
      count = points.length;
    }

    // Update Points
    this.updateElements(points, start, count, mode);
  }

  updateElements(points, start, count, mode) {
    const reset = mode === 'reset';
    const meta = this._cachedMeta;
    const {iScale, vScale, _stacked, _dataset, _parsed} = meta;
    const {sharedOptions, includeOptions} = this._getSharedOptions(start, mode);
    if (meta._fs) {
      start = 0;
      count = points.length;
    }
    const iAxis = iScale.axis;
    const vAxis = vScale.axis;
    const {spanGaps, segment} = this.options;
    const checkGap = isNumber(spanGaps);
    const directUpdate = this.chart._animationsDisabled || reset || mode === 'none';
    const pointsCount = points.length;
    const s = _limitValue(start, 0, pointsCount);
    const e = _limitValue(start + count, s, pointsCount);
    const parsedArr = this.getParsed === super.getParsed && _parsed;
    const iFast = isFastLinear(iScale);
    const vFast = isFastLinear(vScale);
    let prevParsed = checkGap && s > 0 && this.getParsed(s - 1);
    let basePixel;

    if (directUpdate) {
      skipRange(points, 0, s);
      skipRange(points, e, pointsCount);
    }

    for (let i = s; i < e; ++i) {
      const point = points[i];
      const properties = directUpdate ? point : {};
      const parsed = parsedArr ? parsedArr[i] : this.getParsed(i);
      const nullData = isNullOrUndef(parsed[vAxis]);
      const iPixel = properties[iAxis] = getPixel(iScale, iFast, parsed[iAxis], i);
      const vPixel = properties[vAxis] = reset || nullData
        ? (basePixel === undefined ? (basePixel = vScale.getBasePixel()) : basePixel)
        : getPixel(vScale, vFast, _stacked ? this.applyStack(vScale, parsed, _stacked) : parsed[vAxis], i);

      properties.skip = isNaN(iPixel) || isNaN(vPixel) || nullData;
      properties.stop = checkGap && i > 0 && Math.abs(parsed[iAxis] - prevParsed[iAxis]) > spanGaps;
      if (segment) {
        properties.parsed = parsed;
        properties.raw = _dataset.data[i];
      }

      if (includeOptions) {
        properties.options = sharedOptions || this.resolveDataElementOptions(i, point.active ? 'active' : mode);
      }

      if (!directUpdate) {
        this.updateElement(point, i, properties, mode);
      }

      prevParsed = parsed;
    }
  }

  /**
	 * @protected
	 */
  getMaxOverflow() {
    const meta = this._cachedMeta;
    const dataset = meta.dataset;
    const border = dataset.options && dataset.options.borderWidth || 0;
    const data = meta.data || [];
    if (!data.length) {
      return border;
    }
    const firstPoint = data[0].size(this.resolveDataElementOptions(0));
    const lastPoint = data[data.length - 1].size(this.resolveDataElementOptions(data.length - 1));
    return Math.max(border, firstPoint, lastPoint) / 2;
  }

  draw() {
    const meta = this._cachedMeta;
    meta.dataset.updateControlPoints(this.chart.chartArea, meta.iScale.axis);
    super.draw();
  }
}
