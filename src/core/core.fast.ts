export const _fn: unknown[] = /* #__PURE__ */ new Array(10).fill(NaN);

export function _reg(slot: number, fns: unknown[]): 0 {
  for (let i = 0; i < fns.length; ++i) {
    _fn[slot + i] = fns[i];
  }
  return 0;
}
