export const _fn: unknown[] = /* #__PURE__ */ new Array(10).fill(NaN);

export function _reg(slot: number, fns: unknown[]): 0 {
  _fn.splice(slot, fns.length, ...fns);
  return 0;
}
