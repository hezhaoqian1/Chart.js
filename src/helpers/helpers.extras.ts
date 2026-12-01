import type {ChartMeta, PointElement} from '../types/index.js';

import {_limitValue} from './helpers.math.js';
import {_findDefined, _lookupAxis} from './helpers.lookup.js';
import type {LookupTable} from './helpers.lookup.js';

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
): (...args: TArgs) => void {
  let argsToUse: TArgs;
  let ticking = false;
  let id: number;
  let token = 0;

  const wrapper = function(...args: TArgs) {
    // Save the args for use later
    argsToUse = args;
    if (!ticking) {
      ticking = true;
      const cur = ++token;
      id = requestAnimFrame.call(window, () => {
        if (cur !== token) {
          return;
        }
        ticking = false;
        const callArgs = argsToUse;
        argsToUse = null;
        fn.apply(thisArg, callArgs);
      });
    }
  };
  wrapper.cancel = () => {
    if (ticking) {
      ticking = false;
      ++token;
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(id);
      }
    }
    argsToUse = null;
  };
  return wrapper;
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

type AxisScale = ChartMeta['iScale'] & {_reversePixels?: boolean};

/**
 * Return start and count of visible points.
 * @private
 */
export function _getStartAndCountOfVisiblePoints(meta: ChartMeta<'line' | 'scatter'>, points: PointElement[], animationsDisabled: boolean) {
  const pointCount = points.length;

  let start = 0;
  let count = pointCount;

  if (meta._sorted && !(meta as {_hu?: boolean})._hu && pointCount) {
    const {iScale, _parsed} = meta;
    const axis = iScale.axis;
    const reverse = (iScale as AxisScale)._reversePixels;
    const {min, max, minDefined, maxDefined} = iScale.getUserBounds();

    if (minDefined || maxDefined) {
      const lookup = (val: number, last?: boolean) =>
        Math[last ? 'max' : 'min'](
          _lookupAxis(_parsed as unknown as LookupTable, axis, false, val, last),
          animationsDisabled ? (last ? -1 : pointCount) : _lookupAxis(points as unknown as LookupTable, axis, reverse, iScale.getPixelForValue(val), last)
        );
      if (minDefined) {
        start = _limitValue(_findDefined(meta, lookup(min), -1), 0, pointCount - 1);
      }
      if (maxDefined) {
        count = _limitValue(_findDefined(meta, lookup(max, true), 1) + 1, start, pointCount) - start;
      } else {
        count = pointCount - start;
      }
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
