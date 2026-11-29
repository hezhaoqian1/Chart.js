import {_lookupByKey, _rlookupByKey} from './helpers.collection.js';
import {isNullOrUndef} from './helpers.core.js';
import type {ChartMeta} from '../types/index.js';

export type LookupTable = Record<string, number>[];

export function _expand(data: LookupTable, key: string, idx: number, step: -1 | 1): number {
  const end = step < 0 ? 0 : data.length - 1;
  while (idx !== end && data[idx + step][key] === data[idx][key]) {
    idx += step;
  }
  return idx;
}

export function _findDefined(meta: ChartMeta, start: number, step: -1 | 1): number {
  const ds = meta.dataset;
  const opts = ds && ds.options;
  if (opts && opts.spanGaps) {
    const parsed = meta._parsed as Record<string, unknown>[];
    const vAxis = meta.vScale.axis;
    for (let i = start; i >= 0 && i < parsed.length; i += step) {
      if (!isNullOrUndef(parsed[i][vAxis])) {
        return i;
      }
    }
  }
  return start;
}

export function _lookupAxis(data: LookupTable, axis: string, reverse: boolean | undefined, value: number, end?: boolean): number {
  const res = (reverse ? _rlookupByKey : _lookupByKey)(data, axis, value, end);
  return end ? res.hi : (reverse ? _expand(data, axis, res.lo, -1) : res.lo);
}
