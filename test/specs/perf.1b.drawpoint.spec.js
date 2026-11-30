describe('Perf 1B-max: helpers.canvas drawPoint circle fast path and drawPointLegend parity', function() {
  function makeMockCtx() {
    const calls = [];
    const record = (name) => function() {
      calls.push([name].concat(Array.prototype.slice.call(arguments)));
    };
    return {
      calls,
      ctx: {
        save: record('save'),
        restore: record('restore'),
        translate: record('translate'),
        rotate: record('rotate'),
        drawImage: record('drawImage'),
        beginPath: record('beginPath'),
        closePath: record('closePath'),
        arc: record('arc'),
        ellipse: record('ellipse'),
        rect: record('rect'),
        moveTo: record('moveTo'),
        lineTo: record('lineTo'),
        fill: record('fill'),
        stroke: record('stroke')
      }
    };
  }

  it('should match drawPointLegend call-for-call for circle, undefined, false, non-positive radius, and borderWidth edge cases', function() {
    const styles = ['circle', undefined, false, null, '', 'triangle', 'rect', 'rectRot', 'rectRounded', 'cross', 'crossRot', 'star', 'line', 'dash'];
    const radii = [5, 0, -2, NaN, undefined];
    const rotations = [0, 30];
    const borderWidths = [0, 2, -1, undefined];

    for (const pointStyle of styles) {
      for (const radius of radii) {
        for (const rotation of rotations) {
          for (const borderWidth of borderWidths) {
            const opts = {pointStyle, radius, rotation, borderWidth};
            const a = makeMockCtx();
            const b = makeMockCtx();
            Chart.helpers.drawPoint(a.ctx, opts, 12, 34);
            Chart.helpers.drawPointLegend(b.ctx, opts, 12, 34, null);
            expect(a.calls).toEqual(b.calls);
          }
        }
      }
    }
  });

  it('should preserve pointStyle: false (no arc drawn) and canvas image drawing with radius <= 0', function() {
    const f = makeMockCtx();
    Chart.helpers.drawPoint(f.ctx, {pointStyle: false, radius: 6, borderWidth: 2}, 10, 20);
    expect(f.calls.map(c => c[0])).toEqual(['beginPath', 'closePath', 'fill', 'stroke']);

    const c = makeMockCtx();
    Chart.helpers.drawPoint(c.ctx, {pointStyle: 'circle', radius: 6, borderWidth: 0}, 10, 20);
    expect(c.calls.map(c2 => c2[0])).toEqual(['beginPath', 'arc', 'closePath', 'fill']);

    const imgCanvas = document.createElement('canvas');
    imgCanvas.width = 16;
    imgCanvas.height = 12;
    const im = makeMockCtx();
    Chart.helpers.drawPoint(im.ctx, {pointStyle: imgCanvas, radius: 0, rotation: 45, borderWidth: 1}, 50, 60);
    expect(im.calls.map(c2 => c2[0])).toEqual(['save', 'translate', 'rotate', 'drawImage', 'restore']);
  });

  it('should preserve exact drawPointLegend coordinates for refactored shapes with both w = null and w = 20', function() {
    const r = 10;
    const x = 100;
    const y = 200;
    const rad30 = 30 * Math.PI / 180;
    const rad75 = rad30 + Math.PI / 4;
    const checkCalls = (opts, w, expected) => {
      const m = makeMockCtx();
      Chart.helpers.drawPointLegend(m.ctx, opts, x, y, w);
      expect(m.calls.length).toBe(expected.length);
      for (let i = 0; i < expected.length; i++) {
        expect(m.calls[i][0]).toBe(expected[i][0]);
        expect(m.calls[i].length).toBe(expected[i].length);
        for (let j = 1; j < expected[i].length; j++) {
          expect(m.calls[i][j]).toBeCloseTo(expected[i][j], 10);
        }
      }
    };

    // rect unrotated: w=null uses SQRT1_2*r, w=20 uses w/2 = 10
    const s = Math.SQRT1_2 * r;
    checkCalls({pointStyle: 'rect', radius: r, rotation: 0, borderWidth: 1}, null, [
      ['beginPath'], ['rect', x - s, y - s, 2 * s, 2 * s], ['fill'], ['stroke']
    ]);
    checkCalls({pointStyle: 'rect', radius: r, rotation: 0, borderWidth: 1}, 20, [
      ['beginPath'], ['rect', x - 10, y - s, 20, 2 * s], ['fill'], ['stroke']
    ]);

    // rect rotated 30 deg with w=30 (width=15 !== radius=10)
    const w30 = 30;
    const hw = 15;
    const c75 = Math.cos(rad75);
    const s75 = Math.sin(rad75);
    checkCalls({pointStyle: 'rect', radius: r, rotation: 30, borderWidth: 0}, w30, [
      ['beginPath'],
      ['moveTo', x - c75 * hw, y - s75 * r],
      ['lineTo', x + s75 * hw, y - c75 * r],
      ['lineTo', x + c75 * hw, y + s75 * r],
      ['lineTo', x - s75 * hw, y + c75 * r],
      ['closePath'],
      ['fill']
    ]);

    // crossRot 30 deg with w=30
    checkCalls({pointStyle: 'crossRot', radius: r, rotation: 30, borderWidth: 1}, w30, [
      ['beginPath'],
      ['moveTo', x - c75 * hw, y - s75 * r],
      ['lineTo', x + c75 * hw, y + s75 * r],
      ['moveTo', x + s75 * hw, y - c75 * r],
      ['lineTo', x - s75 * hw, y + c75 * r],
      ['fill'], ['stroke']
    ]);

    // star 30 deg with w=30 (cross @ 30 deg + cross @ 75 deg)
    const c30 = Math.cos(rad30);
    const s30 = Math.sin(rad30);
    checkCalls({pointStyle: 'star', radius: r, rotation: 30, borderWidth: 0}, w30, [
      ['beginPath'],
      ['moveTo', x - c30 * hw, y - s30 * r],
      ['lineTo', x + c30 * hw, y + s30 * r],
      ['moveTo', x + s30 * hw, y - c30 * r],
      ['lineTo', x - s30 * hw, y + c30 * r],
      ['moveTo', x - c75 * hw, y - s75 * r],
      ['lineTo', x + c75 * hw, y + s75 * r],
      ['moveTo', x + s75 * hw, y - c75 * r],
      ['lineTo', x - s75 * hw, y + c75 * r],
      ['fill']
    ]);

    // rectRounded 30 deg with w=30
    const cr = r * 0.516;
    const sz = r - cr;
    const ox = c75 * sz;
    const oy = s75 * sz;
    const oxw = c75 * (hw - cr);
    const oyw = s75 * (hw - cr);
    checkCalls({pointStyle: 'rectRounded', radius: r, rotation: 30, borderWidth: 0}, w30, [
      ['beginPath'],
      ['arc', x - oxw, y - oy, cr, rad30 - Math.PI, rad30 - Math.PI / 2],
      ['arc', x + oyw, y - ox, cr, rad30 - Math.PI / 2, rad30],
      ['arc', x + oxw, y + oy, cr, rad30, rad30 + Math.PI / 2],
      ['arc', x - oyw, y + ox, cr, rad30 + Math.PI / 2, rad30 + Math.PI],
      ['closePath'],
      ['fill']
    ]);

    // line and dash with w=30
    checkCalls({pointStyle: 'line', radius: r, rotation: 30, borderWidth: 0}, w30, [
      ['beginPath'],
      ['moveTo', x - hw, y - s30 * r],
      ['lineTo', x + hw, y + s30 * r],
      ['fill']
    ]);
    checkCalls({pointStyle: 'dash', radius: r, rotation: 30, borderWidth: 0}, w30, [
      ['beginPath'],
      ['moveTo', x, y],
      ['lineTo', x + c30 * hw, y + s30 * r],
      ['fill']
    ]);
  });
});
