export const _fn: unknown[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
export const _ctxCache = Symbol();

export function _reg(slot: number, fns: unknown[]): 0 {
  _fn.splice(slot, fns.length, ...fns);
  return 0;
}
