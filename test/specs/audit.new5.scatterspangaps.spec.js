describe('NEW-5: ScatterController showLine:false should not expand draw range via spanGaps', function() {
  function samplePixel(chart, x, y) {
    return chart.ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
  }

  it('should not draw extra out-of-bounds scatter points when showLine is false, spanGaps is true, and clip is false', function() {
    const chart = window.acquireChart({
      type: 'scatter',
      data: {
        datasets: [{
          label: 'ScatterNoLineSpanGaps',
          data: [
            {x: 3.98, y: 5},
            {x: 3.99, y: null},
            {x: 5, y: null},
            {x: 6.01, y: null},
            {x: 6.02, y: 5}
          ],
          showLine: false,
          spanGaps: true,
          clip: false,
          pointRadius: 10,
          pointBorderWidth: 0,
          backgroundColor: 'rgb(255, 0, 0)'
        }]
      },
      options: {
        animation: false,
        responsive: false,
        layout: {padding: 30, autoPadding: false},
        plugins: {
          legend: {display: false},
          title: {display: false},
          tooltip: {enabled: false}
        },
        scales: {
          x: {type: 'linear', min: 4, max: 6, display: false},
          y: {type: 'linear', min: 0, max: 10, display: false}
        }
      }
    }, {canvas: {width: 200, height: 100}});

    const meta = chart.getDatasetMeta(0);
    expect(meta.controller._drawStart).toBe(1);
    expect(meta.controller._drawCount).toBe(3);

    const pts = meta.data;
    expect(samplePixel(chart, pts[0].x, pts[0].y)[3]).toBe(0);
    expect(samplePixel(chart, pts[4].x, pts[4].y)[3]).toBe(0);
  });
});
