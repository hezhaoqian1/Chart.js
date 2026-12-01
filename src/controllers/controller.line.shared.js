import animator, {_cancelAnims} from '../core/core.animator.js';
import DatasetController, {_isDirect} from '../core/core.datasetController.js';
import {_fn} from '../core/core.fast.js';
import {isNullOrUndef} from '../helpers/index.js';
import {_int16Range, _limitValue, isNumber} from '../helpers/helpers.math.js';
import {_getStartAndCountOfVisiblePoints, _scaleRangesChanged} from '../helpers/helpers.extras.js';

function isFastLinear(scale) {
  return scale.getPixelForValue === _fn[0] && scale.getPixelForDecimal === _fn[1] && !scale._alignToPixels;
}

function getPixel(scale, fast, val, index) {
  if (!fast) {
    return scale.getPixelForValue(val, index);
  }
  const d = val === null ? NaN : (val - scale._startValue) / scale._valueRange;
  return _int16Range(scale._startPixel + (scale._reversePixels ? 1 - d : d) * scale._length);
}

const isDirectXY = (direct, iAxis, vAxis) => direct && iAxis === 'x' && vAxis === 'y';

function getPrevParsed(ctrl, parsedArr, checkGap, s) {
  return checkGap && s > 0 && (parsedArr ? parsedArr[s - 1] : ctrl.getParsed(s - 1));
}

function setXYSkip(properties, xy, iAxis, vAxis, iPixel, vPixel, nullData) {
  if (xy) {
    properties.x = iPixel;
    properties.y = vPixel;
  } else {
    properties[iAxis] = iPixel;
    properties[vAxis] = vPixel;
  }
  properties.skip = isNaN(iPixel) || isNaN(vPixel) || nullData;
}

function finishPoint(ctrl, properties, point, parsed, i, mode, segment, _dataset, includeOptions, sharedOptions) {
  if (segment) {
    properties.parsed = parsed;
    properties.raw = _dataset.data[i];
  }
  if (includeOptions) {
    if (!sharedOptions) {
      properties.options = ctrl.resolveDataElementOptions(i, point.active ? 'active' : mode);
    } else if (properties.options !== sharedOptions) {
      properties.options = sharedOptions;
    }
  }
  if (properties !== point) {
    ctrl.updateElement(point, i, properties, mode);
  }
}

function updatePoints(ctrl, meta, points, s, e, mode, direct, parsedArr, sharedOptions, includeOptions) {
  const {iScale, vScale, _stacked, _dataset} = meta;
  const iAxis = iScale.axis;
  const vAxis = vScale.axis;
  const {spanGaps, segment} = ctrl.options;
  const checkGap = isNumber(spanGaps);
  const reset = mode === 'reset';
  const iFast = isFastLinear(iScale);
  const vFast = isFastLinear(vScale);
  const xy = isDirectXY(direct, iAxis, vAxis);
  let prevParsed = getPrevParsed(ctrl, parsedArr, checkGap, s);
  let basePixel;

  for (let i = s; i < e; ++i) {
    const point = points[i];
    const properties = direct ? point : {};
    const parsed = parsedArr ? parsedArr[i] : ctrl.getParsed(i);
    const nullData = isNullOrUndef(parsed[vAxis]);
    const iPixel = getPixel(iScale, iFast, parsed[iAxis], i);
    const vPixel = reset || nullData
      ? (basePixel === undefined ? (basePixel = vScale.getBasePixel()) : basePixel)
      : getPixel(vScale, vFast, _stacked ? ctrl.applyStack(vScale, parsed, _stacked) : parsed[vAxis], i);
    setXYSkip(properties, xy, iAxis, vAxis, iPixel, vPixel, nullData);
    properties.stop = checkGap && i > 0 && Math.abs(parsed[iAxis] - prevParsed[iAxis]) > spanGaps;
    finishPoint(ctrl, properties, point, parsed, i, mode, segment, _dataset, includeOptions, sharedOptions);
    prevParsed = parsed;
  }
}

export function updateLineDataset(ctrl, mode, keepLine) {
  const meta = ctrl._cachedMeta;
  const points = meta.data || [];
  const {chart, options: ctrlOptions} = ctrl;
  // @ts-ignore
  const animationsDisabled = chart._animationsDisabled;
  const showLine = ctrlOptions.showLine;
  const hasEl = ctrl.datasetElementType;
  if (keepLine || showLine) {
    if (!keepLine && !hasEl) {
      ctrl.addElements();
    }
    const {dataset: line, _dataset} = meta;
    line._chart = chart;
    line._datasetIndex = ctrl.index;
    line._decimated = !!_dataset._decimated;
    line.points = points;
    const options = ctrl.resolveDatasetElementOptions(mode);
    if (!showLine) {
      options.borderWidth = 0;
    }
    options.segment = ctrlOptions.segment;
    ctrl.updateElement(line, undefined, {animated: !animationsDisabled, options}, mode);
  } else if (hasEl) {
    _cancelAnims(chart, meta.dataset);
    delete meta.dataset;
    ctrl.datasetElementType = false;
  }
  let {start, count} = _getStartAndCountOfVisiblePoints(meta, points, animationsDisabled);
  ctrl._drawStart = start;
  ctrl._drawCount = count;
  if (_scaleRangesChanged(meta)) {
    start = 0;
    count = points.length;
  }
  meta._pr = count < points.length;
  ctrl.updateElements(points, start, count, mode);
}

function clearPoint(chart, pt, skip, cancel, shared) {
  if (skip) {
    pt.skip = true;
  }
  if (shared && pt.options !== shared) {
    _cancelAnims(chart, pt.options);
    pt.options = shared;
  }
  if (cancel) {
    _cancelAnims(chart, pt);
  }
}

function clearOutside(chart, meta, points, s, e, skip, cancel, sharedOptions) {
  const shared = (meta._fs || cancel) && sharedOptions;
  if (skip || cancel || shared) {
    for (let i = 0, len = points.length; i < len; ++i) {
      if (i === s && (i = e) >= len) {
        break;
      }
      clearPoint(chart, points[i], skip, cancel, shared);
    }
  }
}

/**
 * @param {boolean} [skipOut]
 */
export function updateLineElements(ctrl, points, start, count, mode, skipOut) {
  const meta = ctrl._cachedMeta;
  const {sharedOptions, includeOptions} = ctrl._getSharedOptions(start, mode);
  const pointsCount = points.length;
  const s = _limitValue(start, 0, pointsCount);
  const e = _limitValue(start + count, s, pointsCount);
  // @ts-ignore
  const direct = _isDirect(ctrl, mode);
  const hasAnims = animator.has(ctrl.chart);
  if (e - s !== pointsCount && !meta._ins) {
    clearOutside(ctrl.chart, meta, points, s, e, skipOut && direct, hasAnims && (direct || meta._na), sharedOptions);
  }
  if (s < e) {
    // @ts-ignore
    const parsedArr = ctrl.getParsed === DatasetController.prototype.getParsed && meta._parsed;
    updatePoints(ctrl, meta, points, s, e, mode, direct && !hasAnims, parsedArr, sharedOptions, includeOptions);
  }
}

export function getLineMaxOverflow(ctrl) {
  const meta = ctrl._cachedMeta;
  const dataset = meta.dataset;
  const border = dataset.options && dataset.options.borderWidth || 0;
  const data = meta.data || [];
  if (!data.length) {
    return border;
  }
  const firstPoint = data[0].size(ctrl.resolveDataElementOptions(0));
  const lastPoint = data[data.length - 1].size(ctrl.resolveDataElementOptions(data.length - 1));
  return Math.max(border, firstPoint, lastPoint) / 2;
}
