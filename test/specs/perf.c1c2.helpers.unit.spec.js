import vm from 'node:vm';

describe('Perf C1-Core & C2-v3: isArray/isObject fast paths and lazy _attachContext', function() {
  const helpers = Chart.helpers;
  const {_createResolver, _attachContext} = helpers;

  describe('isArray edge cases', function() {
    it('should return true for arrays, TypedArrays, array proxies, and cross-realm arrays', function() {
      expect(helpers.isArray([])).toBe(true);
      expect(helpers.isArray(Array.prototype)).toBe(true);
      expect(helpers.isArray(new Proxy([], {}))).toBe(true);
      expect(helpers.isArray(new Int8Array(2))).toBe(true);
      expect(helpers.isArray(new Uint8Array(2))).toBe(true);
      expect(helpers.isArray(new Uint8ClampedArray(2))).toBe(true);
      expect(helpers.isArray(new Int16Array(2))).toBe(true);
      expect(helpers.isArray(new Uint16Array(2))).toBe(true);
      expect(helpers.isArray(new Int32Array(2))).toBe(true);
      expect(helpers.isArray(new Uint32Array(2))).toBe(true);
      expect(helpers.isArray(new Float32Array(2))).toBe(true);
      expect(helpers.isArray(new Float64Array(2))).toBe(true);
      expect(helpers.isArray(vm.runInNewContext('[1, 2]'))).toBe(true);
      expect(helpers.isArray(vm.runInNewContext('new Float32Array(2)'))).toBe(true);
      expect(helpers.isArray(vm.runInNewContext('typeof BigInt64Array !== "undefined" ? new BigInt64Array(2) : []'))).toBe(true);
    });

    it('should return false for DataView, cross-realm DataView, ArrayBuffer, plain objects, and spoofed toStringTag', function() {
      const buf = new ArrayBuffer(8);
      expect(helpers.isArray(new DataView(buf))).toBe(false);
      expect(helpers.isArray(vm.runInNewContext('new DataView(new ArrayBuffer(8))'))).toBe(false);
      expect(helpers.isArray(buf)).toBe(false);
      expect(helpers.isArray({BYTES_PER_ELEMENT: 4})).toBe(false);
      expect(helpers.isArray({__proto__: Array.prototype})).toBe(false);
      expect(helpers.isArray({[Symbol.toStringTag]: 'Int32Array'})).toBe(false);
      expect(helpers.isArray(null)).toBe(false);
      expect(helpers.isArray(undefined)).toBe(false);
      expect(helpers.isArray(123)).toBe(false);
      expect(helpers.isArray('abc')).toBe(false);
      expect(helpers.isArray(new Map())).toBe(false);
      expect(helpers.isArray(new Set())).toBe(false);
    });
  });

  describe('isObject edge cases', function() {
    it('should preserve object classification across plain, null-proto, proxies, functions, and primitives', function() {
      class CustomClass {}
      const resolver = _createResolver([{a: 1}]);
      const ctxProxy = _attachContext(resolver, {});
      const taggedFn = Object.assign(function() {}, {[Symbol.toStringTag]: 'Object'});

      expect(helpers.isObject({})).toBe(true);
      expect(helpers.isObject(Object.create(null))).toBe(true);
      expect(helpers.isObject(new CustomClass())).toBe(true);
      expect(helpers.isObject(resolver)).toBe(true);
      expect(helpers.isObject(ctxProxy)).toBe(true);
      expect(helpers.isObject(new Proxy({}, {}))).toBe(true);

      expect(helpers.isObject(null)).toBe(false);
      expect(helpers.isObject(undefined)).toBe(false);
      expect(helpers.isObject(true)).toBe(false);
      expect(helpers.isObject(0)).toBe(false);
      expect(helpers.isObject('str')).toBe(false);
      expect(helpers.isObject(Symbol('s'))).toBe(false);
      expect(helpers.isObject(function() {})).toBe(false);
      expect(helpers.isObject(taggedFn)).toBe(false);
      expect(helpers.isObject([])).toBe(false);
      expect(helpers.isObject(new Float32Array(1))).toBe(false);
      expect(helpers.isObject(new DataView(new ArrayBuffer(4)))).toBe(false);
      expect(helpers.isObject(new Date())).toBe(false);
      expect(helpers.isObject(/a/)).toBe(false);
      expect(helpers.isObject(new Map())).toBe(false);
      expect(helpers.isObject(new Set())).toBe(false);
      expect(helpers.isObject({[Symbol.toStringTag]: 'Custom'})).toBe(false);
    });
  });

  describe('_attachContext lazy _stack and shared descriptors', function() {
    it('should allocate _stack lazily only on scriptable reads and detect recursion before and after setContext', function() {
      const scope = {
        plain: 42,
        arr: [10, 20, 30],
        doubled: (ctx) => ctx.v * 2,
        foo: (ctx, opts) => opts.bar,
        bar: (ctx, opts) => opts.xyz,
        xyz: (ctx, opts) => opts.foo
      };
      const resolver = _createResolver([scope]);
      const o0 = _attachContext(resolver, {index: 1, v: 3});

      expect(o0.plain).toBe(42);
      expect(o0.arr).toBe(20);
      expect(o0._stack).toBeUndefined();

      expect(o0.doubled).toBe(6);
      expect(o0._stack instanceof Set).toBe(true);
      expect(o0._stack.size).toBe(0);

      expect(function() {
        return o0.foo;
      }).toThrow('Recursion detected: foo->bar->xyz->foo');

      const o1 = o0.setContext({index: 2, v: 5});
      expect(o1._descriptors).toBe(o0._descriptors);
      expect(o1._stack).toBeUndefined();
      expect(o1.arr).toBe(30);
      expect(o1.doubled).toBe(10);
      expect(o1._stack).not.toBe(o0._stack);
      expect(function() {
        return o1.foo;
      }).toThrow('Recursion detected: foo->bar->xyz->foo');
    });

    it('should propagate subProxy on setContext, recompute descriptors on override, and support set/delete traps', function() {
      const baseScope = {
        color: (ctx) => ctx.baseColor,
        hoverColor: (ctx, opts) => 'hover-' + opts.color,
        fnVal: () => 'evaluated',
        listVal: ['a', 'b']
      };
      const hoverResolver = _createResolver([baseScope], ['hover', '']);
      const subResolver = _createResolver([baseScope], ['']);
      const sub0 = _attachContext(subResolver, {baseColor: 'red', index: 0});
      const o0 = _attachContext(hoverResolver, {baseColor: 'red', index: 0}, sub0);

      expect(o0.color).toBe('hover-red');

      const o1 = o0.setContext({baseColor: 'blue', index: 1});
      expect(o1._descriptors).toBe(o0._descriptors);
      expect(o1.color).toBe('hover-blue');

      const ov = o1.override({_scriptable: false, _indexable: false});
      expect(ov._descriptors).not.toBe(o1._descriptors);
      expect(typeof ov.fnVal).toBe('function');
      expect(Array.isArray(ov.listVal)).toBe(true);

      const ovNext = ov.setContext({baseColor: 'green', index: 0});
      expect(ovNext._descriptors).toBe(ov._descriptors);
      expect(typeof ovNext.fnVal).toBe('function');

      o1.extraProp = 99;
      expect(baseScope.extraProp).toBe(99);
      expect(o1.extraProp).toBe(99);
      delete o1.extraProp;
      expect('extraProp' in baseScope).toBe(false);
    });
  });
});
