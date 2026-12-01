const {_boundSegment} = Chart.helpers;

describe('helpers.segments sub-epsilon _boundSegment fixes', function() {
  it('should emit a single segment when queried within +5e-7 of an interior point', function() {
    const points = [{x: 0, y: 1}, {x: 100, y: 2}, {x: 200, y: 3}];
    const segment = {start: 0, end: 2, loop: false};
    expect(_boundSegment(segment, points, {property: 'x', start: 100 + 5e-7, end: 100 + 5e-7}))
      .toEqual([{start: 1, end: 2, loop: false, style: undefined}]);
  });

  it('should emit a single segment when queried within -5e-7 of an interior point', function() {
    const points = [{x: 0, y: 1}, {x: 100, y: 2}, {x: 200, y: 3}];
    const segment = {start: 0, end: 2, loop: false};
    expect(_boundSegment(segment, points, {property: 'x', start: 100 - 5e-7, end: 100 - 5e-7}))
      .toEqual([{start: 0, end: 1, loop: false, style: undefined}]);
  });

  it('should emit a single segment when consecutive points are <= 1e-6 apart', function() {
    const points = [{x: 0, y: 1}, {x: 100, y: 2}, {x: 100 + 5e-7, y: 2}, {x: 200, y: 3}];
    const segment = {start: 0, end: 3, loop: false};
    expect(_boundSegment(segment, points, {property: 'x', start: 100, end: 100}))
      .toEqual([{start: 1, end: 1, loop: false, style: undefined}]);
  });

  it('should emit a single segment at the midpoint between points 1.2e-6 apart', function() {
    const points = [{x: 100, y: 1}, {x: 100 + 1.2e-6, y: 2}, {x: 200, y: 3}];
    const segment = {start: 0, end: 2, loop: false};
    expect(_boundSegment(segment, points, {property: 'x', start: 100 + 6e-7, end: 100 + 6e-7}))
      .toEqual([{start: 0, end: 1, loop: false, style: undefined}]);
  });

  it('should return empty array for ranges strictly outside bounds within 1e-6', function() {
    const points = [{x: 10, y: 1}, {x: 20, y: 2}, {x: 30, y: 3}];
    const segment = {start: 0, end: 2, loop: false};
    expect(_boundSegment(segment, points, {property: 'x', start: 5, end: 10 - 5e-7})).toEqual([]);
    expect(_boundSegment(segment, points, {property: 'x', start: 30 + 5e-7, end: 50})).toEqual([]);
  });
});
