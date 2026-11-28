import type {ChartMeta, PointElement} from '../types/index.js';

import {_limitValue} from './helpers.math.js';
import {_lookupByKey, _rlookupByKey} from './helpers.collection.js';
import {isNullOrUndef} from './helpers.core.js';

export function fontString(pixelSize: number, fontStyle: string, fontFamily: string) {
  return fontStyle + ' ' + pixelSize + 'px ' + fontFamily;
}

/**
* Request animation polyfill
*/
export const requestAnimFrame = (function() {
  if (typeof window === 'undefined') {
    return function(callback) {
      return callback();
    };
  }
  return window.requestAnimationFrame;
}());

/**
 * Throttles calling `fn` once per animation frame
 * Latest arguments are used on the actual call
 */
export function throttled<TArgs extends Array<any>>(
  fn: (...args: TArgs) => void,
  thisArg: any,
) {
  let argsToUse = [] as TArgs;
  let ticking = false;

  return function(...args: TArgs) {
    // Save the args for use later
    argsToUse = args;
    if (!ticking) {
      ticking = true;
      requestAnimFrame.call(window, () => {
        ticking = false;
        fn.apply(thisArg, argsToUse);
      });
    }
  };
}

/**
 * Debounces calling `fn` for `delay` ms
 */
export function debounce<TArgs extends Array<any>>(fn: (...args: TArgs) => void, delay: number) {
  let timeout;
  const debounced = function(...args: TArgs) {
    if (delay) {
      clearTimeout(timeout);
      timeout = setTimeout(fn, delay, ...args);
    } else {
      fn.apply(this, args);
    }
    return delay;
  };

  debounced.cancel = () => clearTimeout(timeout);
  return debounced;
}

/**
 * Converts 'start' to 'left', 'end' to 'right' and others to 'center'
 * @private
 */
export const _toLeftRightCenter = (align: 'start' | 'end' | 'center') => align === 'start' ? 'left' : align === 'end' ? 'right' : 'center';

/**
 * Returns `start`, `end` or `(start + end) / 2` depending on `align`. Defaults to `center`
 * @private
 */
export const _alignStartEnd = (align: 'start' | 'end' | 'center', start: number, end: number) => align === 'start' ? start : align === 'end' ? end : (start + end) / 2;

/**
 * Returns `left`, `right` or `(left + right) / 2` depending on `align`. Defaults to `left`
 * @private
 */
export const _textX = (align: 'left' | 'right' | 'center', left: number, right: number, rtl: boolean) => {
  const check = rtl ? 'left' : 'right';
  return align === check ? right : align === 'center' ? (left + right) / 2 : left;
};

type LookupTable = Record<string, number>[];

function findDefined(parsed: LookupTable, vAxis: string, start: number, step: -1 | 1, spanGaps: unknown): number {
  if (spanGaps) {
    for (let i = start, ilen = parsed.length; i >= 0 && i < ilen; i += step) {
      if (!isNullOrUndef(parsed[i][vAxis])) {
        return i;
      }
    }
  }
  return start;
}

type AxisScale = ChartMeta['iScale'] & {_reversePixels?: boolean};

function lookupPoint(points: LookupTable, iScale: AxisScale, value: number, end?: boolean): number {
  const axis = iScale.axis;
  const reverse = iScale._reversePixels;
  const pixel = iScale.getPixelForValue(value);
  const res = reverse ? _rlookupByKey(points, axis, pixel) : _lookupByKey(points, axis, pixel, end);
  if (end) {
    return res.hi + 1;
  }
  let lo = res.lo;
  while (reverse && lo > 0 && points[lo - 1][axis] === points[lo][axis]) {
    lo--;
  }
  return lo;
}

const isBinarySorted = (meta: ChartMeta<'line' | 'scatter'> & {_hu?: boolean}) => meta._sorted && !meta._hu;

/**
 * Return start and count of visible points.
 * @private
 */
export function _getStartAndCountOfVisiblePoints(meta: ChartMeta<'line' | 'scatter'>, points: PointElement[], animationsDisabled: boolean) {
  const pointCount = points.length;

  let start = 0;
  let count = pointCount;

  if (isBinarySorted(meta) && pointCount) {
    const {iScale, vScale, _parsed} = meta;
    const opts = (meta.dataset && meta.dataset.options)
      || (meta.controller as {options?: {spanGaps?: boolean | number}}).options;
    const spanGaps = opts && opts.spanGaps;
    const axis = iScale.axis;
    const vAxis = vScale.axis;
    const {min, max, minDefined, maxDefined} = iScale.getUserBounds();

    if (minDefined) {
      start = Math.min(
        _lookupByKey(_parsed as unknown as LookupTable, axis, min).lo,
        animationsDisabled ? pointCount : lookupPoint(points as unknown as LookupTable, iScale as AxisScale, min));
      start = _limitValue(findDefined(_parsed as unknown as LookupTable, vAxis, start, -1, spanGaps), 0, pointCount - 1);
    }
    if (maxDefined) {
      let end = Math.max(
        _lookupByKey(_parsed as unknown as LookupTable, axis, max, true).hi + 1,
        animationsDisabled ? 0 : lookupPoint(points as unknown as LookupTable, iScale as AxisScale, max, true));
      end = findDefined(_parsed as unknown as LookupTable, vAxis, end - 1, 1, spanGaps) + 1;
      count = _limitValue(end, start, pointCount) - start;
    } else {
      count = pointCount - start;
    }
  }

  return {start, count};
}

/**
 * Checks if the scale ranges have changed.
 * @param {object} meta - dataset meta.
 * @returns {boolean}
 * @private
 */
export function _scaleRangesChanged(meta) {
  const {xScale, yScale, _scaleRanges} = meta;
  const newRanges = {
    xmin: xScale.min,
    xmax: xScale.max,
    ymin: yScale.min,
    ymax: yScale.max
  };
  if (!_scaleRanges) {
    meta._scaleRanges = newRanges;
    return true;
  }
  const changed = _scaleRanges.xmin !== xScale.min
		|| _scaleRanges.xmax !== xScale.max
		|| _scaleRanges.ymin !== yScale.min
		|| _scaleRanges.ymax !== yScale.max;

  Object.assign(_scaleRanges, newRanges);
  return changed;
}
