describe('Upstream issue #12165: LinearScaleBase dimensionless tick step tolerance', function() {
  it('should respect stepSize when max - min is not a whole multiple of stepSize for large spacing (0..3333, step 500)', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b'],
        datasets: [{data: [0, 3333]}]
      },
      options: {
        scales: {
          y: {
            type: 'linear',
            min: 0,
            max: 3333,
            ticks: {
              stepSize: 500
            }
          }
        }
      }
    });

    expect(chart.scales.y.ticks.map(t => t.value)).toEqual([0, 500, 1000, 1500, 2000, 2500, 3000, 3333]);
  });

  it('should respect stepSize when max - min is not a whole multiple of stepSize (0..10000, step 3000)', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b'],
        datasets: [{data: [0, 10000]}]
      },
      options: {
        scales: {
          y: {
            type: 'linear',
            min: 0,
            max: 10000,
            ticks: {
              stepSize: 3000
            }
          }
        }
      }
    });

    expect(chart.scales.y.ticks.map(t => t.value)).toEqual([0, 3000, 6000, 9000, 10000]);
  });

  it('should not drop the last interior tick with bounds "data" and large positive spacing (0..3200)', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b'],
        datasets: [{data: [0, 3200]}]
      },
      options: {
        scales: {
          y: {
            type: 'linear',
            bounds: 'data'
          }
        }
      }
    });

    expect(chart.scales.y.ticks.map(t => t.value)).toEqual([0, 500, 1000, 1500, 2000, 2500, 3000, 3200]);
  });

  it('should not drop interior ticks with bounds "data" and large negative spacing (-3200..0)', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b'],
        datasets: [{data: [-3200, 0]}]
      },
      options: {
        scales: {
          y: {
            type: 'linear',
            bounds: 'data'
          }
        }
      }
    });

    expect(chart.scales.y.ticks.map(t => t.value)).toEqual([-3200, -2700, -2200, -1700, -1200, -700, -200, 0]);
  });

  it('should treat exact large stepSize multiples cleanly (0..3000, step 500)', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b'],
        datasets: [{data: [0, 3000]}]
      },
      options: {
        scales: {
          y: {
            type: 'linear',
            min: 0,
            max: 3000,
            ticks: {
              stepSize: 500
            }
          }
        }
      }
    });

    expect(chart.scales.y.ticks.map(t => t.value)).toEqual([0, 500, 1000, 1500, 2000, 2500, 3000]);
  });

  it('should treat decimal stepSize multiples as exact steps within floating-point precision (0..0.3, step 0.1)', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b'],
        datasets: [{data: [0, 0.3]}]
      },
      options: {
        scales: {
          y: {
            type: 'linear',
            min: 0,
            max: 0.3,
            ticks: {
              stepSize: 0.1
            }
          }
        }
      }
    });

    expect(chart.scales.y.ticks.map(t => t.label)).toEqual(['0', '0.1', '0.2', '0.3']);
  });

  it('should not duplicate the last tick on large-offset small-step ranges (1e6+0.1..1e6+0.4, step 0.1)', function() {
    const chart = window.acquireChart({
      type: 'line',
      data: {
        labels: ['a', 'b'],
        datasets: [{data: [1000000.1, 1000000.4]}]
      },
      options: {
        scales: {
          y: {
            type: 'linear',
            min: 1000000.1,
            max: 1000000.4,
            ticks: {
              stepSize: 0.1
            }
          }
        }
      }
    });

    expect(chart.scales.y.ticks.length).toBe(4);
    expect(chart.scales.y.ticks.map(t => t.label)).toEqual(['1,000,000.1', '1,000,000.2', '1,000,000.3', '1,000,000.4']);
  });

  it('should respect stepSize for large spacing on RadialLinearScale (0..3333, step 500)', function() {
    const chart = window.acquireChart({
      type: 'radar',
      data: {
        labels: ['a', 'b', 'c'],
        datasets: [{data: [0, 1500, 3333]}]
      },
      options: {
        scales: {
          r: {
            min: 0,
            max: 3333,
            ticks: {
              stepSize: 500
            }
          }
        }
      }
    });

    expect(chart.scales.r.ticks.map(t => t.value)).toEqual([0, 500, 1000, 1500, 2000, 2500, 3000, 3333]);
  });

  it('should not falsely enter Case 1 for degenerate stepSize or inverted/equal bounds', function() {
    const negStepCount = window.acquireChart({
      type: 'line',
      data: {labels: ['a', 'b'], datasets: [{data: [0, 3000]}]},
      options: {scales: {y: {type: 'linear', min: 0, max: 3000, ticks: {stepSize: -500, count: 5}}}}
    });
    expect(negStepCount.scales.y.ticks.map(t => t.value)).toEqual([0, 750, 1500, 2250, 3000]);

    const negStepPrec = window.acquireChart({
      type: 'line',
      data: {labels: ['a', 'b'], datasets: [{data: [0, 3000]}]},
      options: {scales: {y: {type: 'linear', min: 0, max: 3000, ticks: {stepSize: -500, precision: 0}}}}
    });
    expect(negStepPrec.scales.y.ticks.map(t => t.value)).toEqual([0, 3000]);

    const infStep = window.acquireChart({
      type: 'line',
      data: {labels: ['a', 'b'], datasets: [{data: [0, 3000]}]},
      options: {scales: {y: {type: 'linear', min: 0, max: 3000, ticks: {stepSize: Infinity, count: 5}}}}
    });
    expect(infStep.scales.y.ticks.map(t => t.value)).toEqual([0, 750, 1500, 2250, 3000]);

    const invBounds = window.acquireChart({
      type: 'line',
      data: {labels: ['a', 'b'], datasets: [{data: [0, 3000]}]},
      options: {scales: {y: {type: 'linear', min: 3000, max: 0, ticks: {stepSize: 500, precision: 0}}}}
    });
    expect(invBounds.scales.y.ticks.map(t => t.value)).toEqual([3000, 0]);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const tinyStep = window.acquireChart({
        type: 'line',
        data: {labels: ['a', 'b'], datasets: [{data: [0, 100]}]},
        options: {scales: {y: {type: 'linear', min: 0, max: 100, ticks: {stepSize: 1e-308, count: 5}}}}
      });
      expect(tinyStep.scales.y.ticks.map(t => t.value)).toEqual([0, 25, 50, 75, 100]);
    } finally {
      warnSpy.mockRestore();
    }

    const equalBounds = window.acquireChart({
      type: 'line',
      data: {labels: ['a', 'b'], datasets: [{data: [5, 5]}]},
      options: {scales: {y: {type: 'linear', min: 5, max: 5, ticks: {stepSize: 1, precision: 0}}}}
    });
    expect(equalBounds.scales.y.ticks.map(t => t.value)).toEqual([5, 5]);
  });
});
