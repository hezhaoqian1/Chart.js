describe('Upstream issue #12312: detached/destroyed resize and observer/rAF lifecycle cleanup', function() {
  function nextFrames(count) {
    return new Promise((resolve) => {
      let remaining = count;
      function step() {
        remaining -= 1;
        if (remaining <= 0) {
          resolve();
          return;
        }
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
  }

  function waitForCondition(predicate, timeoutMs = 2000) {
    const deadline = performance.now() + timeoutMs;
    return new Promise((resolve, reject) => {
      function check() {
        if (predicate()) {
          resolve();
          return;
        }
        if (performance.now() >= deadline) {
          reject(new Error('Timed out waiting for lifecycle condition'));
          return;
        }
        requestAnimationFrame(check);
      }
      check();
    });
  }

  describe('Chart.prototype.resize() on null canvas', function() {
    it('should not throw TypeError (reading ownerDocument) when resize() is called after destroy() on DOM, invalid, or OffscreenCanvas charts', function() {
      const domChart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B'], datasets: [{data: [1, 2]}]},
        options: {responsive: true, maintainAspectRatio: false, animation: false}
      }, {
        wrapper: {style: 'width: 300px; height: 200px; position: relative;'}
      });

      domChart.destroy();
      expect(domChart.canvas).toBeNull();
      expect(() => domChart.resize()).not.toThrow();
      expect(() => domChart.resize(400, 300)).not.toThrow();

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      let invalidChart;
      try {
        invalidChart = new Chart('nonexistent-canvas-12312', {type: 'line'});
      } finally {
        errorSpy.mockRestore();
      }
      expect(invalidChart.canvas).toBeNull();
      expect(() => invalidChart.resize()).not.toThrow();

      const offscreenChart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B'], datasets: [{data: [1, 2]}]}
      }, {
        canvas: {width: 200, height: 100},
        useOffscreenCanvas: true
      });
      offscreenChart.destroy();
      expect(offscreenChart.canvas).toBeNull();
      expect(() => offscreenChart.resize()).not.toThrow();
      expect(() => offscreenChart.resize(300, 150)).not.toThrow();
    });
  });

  describe('detach and attach re-entrant destroy() safety', function() {
    it('should not throw in getComputedStyle or leak attach observer when animation onComplete destroys chart during detach', async function() {
      const errors = [];
      const onError = (event) => {
        errors.push(event.error || event.message);
      };
      window.addEventListener('error', onError);

      const chart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B', 'C'], datasets: [{data: [10, 20, 30]}]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: {
            duration: 500,
            onComplete(context) {
              if (!context.chart.attached && context.chart.canvas) {
                context.chart.destroy();
              }
            }
          }
        }
      }, {
        wrapper: {style: 'width: 320px; height: 200px; position: relative;'}
      });

      const wrapper = chart.$test.wrapper;
      const addSpy = vi.spyOn(chart.platform, 'addEventListener');
      try {
        expect(Chart.animator.running(chart)).toBe(true);
        wrapper.remove();
        await waitForCondition(() => chart.canvas === null);
        await nextFrames(2);

        const attachAdds = addSpy.mock.calls.filter((args) => args[0] === chart && args[1] === 'attach');
        expect(errors).toEqual([]);
        expect(attachAdds).toEqual([]);
        expect(chart.$proxies.attach).toBeUndefined();
        expect(chart.$proxies.detach).toBeUndefined();
        expect(chart.$proxies.resize).toBeUndefined();
      } finally {
        window.removeEventListener('error', onError);
        addSpy.mockRestore();
        if (chart.$proxies && chart.$proxies.attach) {
          chart.$proxies.attach.disconnect();
        }
        if (wrapper.parentNode) {
          wrapper.remove();
        }
      }
    });

    it('should not leak attach observer when onResize destroys chart during detach _resize(0, 0)', async function() {
      const chart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B'], datasets: [{data: [1, 2]}]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          onResize(resizedChart, size) {
            if (size.width === 0 && size.height === 0 && resizedChart.canvas) {
              resizedChart.destroy();
            }
          }
        }
      }, {
        wrapper: {style: 'width: 300px; height: 200px; position: relative;'}
      });

      const wrapper = chart.$test.wrapper;
      try {
        wrapper.remove();
        await waitForCondition(() => chart.canvas === null);
        await nextFrames(2);

        expect(chart._responsiveListeners).toBeUndefined();
        expect(chart.$proxies.attach).toBeUndefined();
        expect(chart.$proxies.detach).toBeUndefined();
        expect(chart.$proxies.resize).toBeUndefined();
      } finally {
        if (chart.$proxies && chart.$proxies.attach) {
          chart.$proxies.attach.disconnect();
        }
        if (wrapper.parentNode) {
          wrapper.remove();
        }
      }
    });

    it('should not leak detach or resize observers when onResize destroys chart during attach', async function() {
      const wrapper = document.createElement('div');
      const canvas = document.createElement('canvas');
      wrapper.style.cssText = 'width: 320px; height: 200px; position: relative;';

      const chart = new Chart(canvas, {
        type: 'line',
        data: {labels: ['A', 'B'], datasets: [{data: [1, 2]}]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          onResize(resizedChart, size) {
            if (size.width > 0 && resizedChart.canvas) {
              resizedChart.destroy();
            }
          }
        }
      });

      try {
        expect(chart.attached).toBe(false);
        wrapper.appendChild(canvas);
        document.body.appendChild(wrapper);

        await waitForCondition(() => chart.canvas === null);
        await nextFrames(2);

        expect(chart._responsiveListeners).toBeUndefined();
        expect(chart.$proxies.attach).toBeUndefined();
        expect(chart.$proxies.detach).toBeUndefined();
        expect(chart.$proxies.resize).toBeUndefined();
      } finally {
        if (chart.canvas) {
          chart.destroy();
        }
        if (chart.$proxies && chart.$proxies.detach) {
          chart.$proxies.detach.disconnect();
        }
        if (chart.$proxies && chart.$proxies.resize) {
          chart.$proxies.resize.disconnect();
        }
        if (wrapper.parentNode) {
          wrapper.remove();
        }
      }
    });

    it('should not draw or throw when onResize destroys chart while draw() flushes _resizeBeforeDraw', function() {
      let destroyNext = false;
      const chart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B'], datasets: [{data: [10, 20]}]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: {duration: 500},
          onResize(resizedChart) {
            if (destroyNext && resizedChart.canvas) {
              destroyNext = false;
              resizedChart.destroy();
            }
          }
        }
      }, {
        wrapper: {style: 'width: 300px; height: 200px; position: relative;'}
      });

      expect(Chart.animator.running(chart)).toBe(true);
      chart.$test.wrapper.style.width = '200px';
      chart.resize();
      expect(chart._resizeBeforeDraw).toEqual({width: undefined, height: undefined});
      expect(chart._layers.length).toBeGreaterThan(0);

      const drawDatasetsSpy = vi.spyOn(chart, '_drawDatasets');
      const layerDrawSpies = chart._layers.map((layer) => vi.spyOn(layer, 'draw'));
      try {
        destroyNext = true;
        expect(() => chart.draw()).not.toThrow();
        expect(chart.canvas).toBeNull();
        expect(drawDatasetsSpy).not.toHaveBeenCalled();
        layerDrawSpies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
      } finally {
        drawDatasetsSpy.mockRestore();
        layerDrawSpies.forEach((spy) => spy.mockRestore());
      }
    });

    it('should ignore addEventListener/removeEventListener for attach/detach when chart.canvas is null', function() {
      const platform = new Chart.platforms.DomPlatform();
      const fakeChart = {canvas: null, $proxies: {}};
      try {
        expect(() => platform.addEventListener(fakeChart, 'attach', () => {})).not.toThrow();
        expect(fakeChart.$proxies.attach).toBeUndefined();
        expect(() => platform.removeEventListener(fakeChart, 'attach')).not.toThrow();

        expect(() => platform.addEventListener(fakeChart, 'detach', () => {})).not.toThrow();
        expect(fakeChart.$proxies.detach).toBeUndefined();
        expect(() => platform.removeEventListener(fakeChart, 'detach')).not.toThrow();
      } finally {
        if (fakeChart.$proxies.attach) {
          fakeChart.$proxies.attach.disconnect();
        }
        if (fakeChart.$proxies.detach) {
          fakeChart.$proxies.detach.disconnect();
        }
      }
    });
  });

  describe('_stop() pending resizeDelay and _resizeBeforeDraw cleanup', function() {
    it('should cancel a pending debounced resizeDelay update when detached from DOM', async function() {
      vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
      const chart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B'], datasets: [{data: [1, 2]}]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          resizeDelay: 50
        }
      }, {
        wrapper: {style: 'width: 300px; height: 200px; position: relative;'}
      });

      const wrapper = chart.$test.wrapper;
      const updateSpy = vi.spyOn(chart, 'update');
      try {
        chart.resize(400, 200);
        expect(updateSpy).not.toHaveBeenCalled();

        wrapper.remove();
        await waitForCondition(() => chart.attached === false);

        vi.advanceTimersByTime(100);
        expect(updateSpy).not.toHaveBeenCalled();
        expect(chart._sortedMetasets).toEqual([]);
        expect(chart.width).toBe(0);
        expect(chart.height).toBe(0);
      } finally {
        vi.useRealTimers();
        updateSpy.mockRestore();
        if (wrapper.parentNode) {
          wrapper.remove();
        }
      }
    });

    it('should clear pending _resizeBeforeDraw on destroy() and prevent stale resize after detach/re-attach', async function() {
      const destroyChart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B'], datasets: [{data: [10, 20]}]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: {duration: 500}
        }
      }, {
        wrapper: {style: 'width: 300px; height: 200px; position: relative;'}
      });

      expect(Chart.animator.running(destroyChart)).toBe(true);
      destroyChart.resize(420, 260);
      expect(destroyChart._resizeBeforeDraw).toEqual({width: 420, height: 260});
      destroyChart.destroy();
      expect(destroyChart._resizeBeforeDraw).toBeNull();

      const chart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B'], datasets: [{data: [10, 20]}]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: {duration: 500}
        }
      }, {
        wrapper: {style: 'width: 300px; height: 200px; position: relative;'}
      });

      const wrapper = chart.$test.wrapper;
      try {
        expect(Chart.animator.running(chart)).toBe(true);
        chart.resize(420, 260);
        expect(chart._resizeBeforeDraw).toEqual({width: 420, height: 260});

        wrapper.remove();
        await waitForCondition(() => chart.attached === false);
        expect(chart._resizeBeforeDraw).toBeNull();

        wrapper.style.width = '250px';
        wrapper.style.height = '180px';
        document.body.appendChild(wrapper);

        await waitForCondition(() => chart.attached === true && chart.width > 0);
        await nextFrames(3);

        expect(chart.width).toBe(250);
        expect(chart.height).toBe(180);
      } finally {
        if (wrapper.parentNode) {
          wrapper.remove();
        }
      }
    });
  });

  describe('throttled().cancel() and rAF teardown on detach/destroy/unbind', function() {
    it('should cancel pending rAF, allow re-arming, and handle idle cancel and re-entrancy', async function() {
      const ctx = {tag: 'ctx'};
      const calls = [];
      const wrapped = Chart.helpers.throttled(function(label, value) {
        calls.push([this, label, value]);
        if (label === 'reentrant') {
          wrapped('followup', 99);
        }
      }, ctx);

      const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');
      try {
        wrapped.cancel();
        expect(cancelSpy).not.toHaveBeenCalled();

        wrapped('first', 1);
        wrapped('second', 2);
        wrapped.cancel();
        expect(cancelSpy).toHaveBeenCalledTimes(1);
        await nextFrames(2);
        expect(calls).toEqual([]);

        wrapped('reentrant', 3);
        await nextFrames(3);
        expect(calls).toEqual([[ctx, 'reentrant', 3], [ctx, 'followup', 99]]);
      } finally {
        cancelSpy.mockRestore();
      }
    });

    it('should cancel pending DPR/resize throttled rAF on detach and destroy and ignore stale resize listener while detached', async function() {
      const origDpr = window.devicePixelRatio;
      const chart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B'], datasets: [{data: [1, 2]}]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false
        }
      }, {
        wrapper: {style: 'width: 300px; height: 200px; position: relative;'}
      });

      const wrapper = chart.$test.wrapper;
      await nextFrames(2);

      const staleResizeListener = chart._responsiveListeners.resize;
      const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');
      const resizeSpy = vi.spyOn(chart, 'resize');

      try {
        window.devicePixelRatio = 2.25;
        window.dispatchEvent(new Event('resize'));
        wrapper.remove();

        await waitForCondition(() => chart.attached === false);
        await nextFrames(2);

        expect(cancelSpy).toHaveBeenCalled();
        expect(resizeSpy).not.toHaveBeenCalled();
        expect(chart.width).toBe(0);
        expect(chart.height).toBe(0);

        staleResizeListener(450, 200);
        expect(resizeSpy).not.toHaveBeenCalled();
        expect(chart.width).toBe(0);
        expect(chart.height).toBe(0);
      } finally {
        window.devicePixelRatio = origDpr;
        cancelSpy.mockRestore();
        resizeSpy.mockRestore();
        if (wrapper.parentNode) {
          wrapper.remove();
        }
      }

      const chart2 = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B'], datasets: [{data: [1, 2]}]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false
        }
      }, {
        wrapper: {style: 'width: 300px; height: 200px; position: relative;'}
      });

      await nextFrames(2);
      const cancelSpy2 = vi.spyOn(window, 'cancelAnimationFrame');
      try {
        window.devicePixelRatio = 2.75;
        window.dispatchEvent(new Event('resize'));
        chart2.destroy();
        expect(cancelSpy2).toHaveBeenCalled();
        await nextFrames(2);
      } finally {
        window.devicePixelRatio = origDpr;
        cancelSpy2.mockRestore();
      }
    });

    it('should cancel pending throttled DOM mousemove rAF on destroy() and when removed from options.events', async function() {
      const hoverSpy1 = vi.fn();
      const chart1 = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B', 'C'], datasets: [{data: [10, 20, 30]}]},
        options: {animation: false, events: ['mousemove'], onHover: hoverSpy1}
      });

      const point1 = chart1.getDatasetMeta(0).data[1];
      const rect1 = chart1.canvas.getBoundingClientRect();
      const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');
      try {
        chart1.canvas.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true,
          cancelable: true,
          clientX: rect1.left + point1.x,
          clientY: rect1.top + point1.y,
          view: window
        }));
        chart1.destroy();

        expect(cancelSpy).toHaveBeenCalled();
        await nextFrames(2);
        expect(hoverSpy1).not.toHaveBeenCalled();
      } finally {
        cancelSpy.mockRestore();
      }

      const hoverSpy2 = vi.fn();
      const chart2 = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B', 'C'], datasets: [{data: [10, 20, 30]}]},
        options: {animation: false, events: ['mousemove'], onHover: hoverSpy2}
      });

      const point2 = chart2.getDatasetMeta(0).data[1];
      const rect2 = chart2.canvas.getBoundingClientRect();
      chart2.canvas.dispatchEvent(new MouseEvent('mousemove', {
        bubbles: true,
        cancelable: true,
        clientX: rect2.left + point2.x,
        clientY: rect2.top + point2.y,
        view: window
      }));
      chart2.options.events = ['click'];
      chart2.update();

      await nextFrames(2);
      expect(hoverSpy2).not.toHaveBeenCalled();
      expect(chart2.getActiveElements()).toEqual([]);
    });

    it('should not invoke throttled callback with null args or corrupt re-armed call when cancelAnimationFrame is unavailable or faked', async function() {
      const ctx = {tag: 'ctx'};
      const calls = [];
      const wrapped = Chart.helpers.throttled(function(label, value) {
        calls.push([this, label, value]);
      }, ctx);

      const cancelStub = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
      try {
        wrapped('first', 1);
        wrapped.cancel();
        await nextFrames(2);
        expect(calls).toEqual([]);

        wrapped('stale', 1);
        wrapped.cancel();
        wrapped('fresh', 2);
        await nextFrames(3);
        expect(calls).toEqual([[ctx, 'fresh', 2]]);
      } finally {
        cancelStub.mockRestore();
      }
    });

    it('should not throw in fromNativeEvent when a DOM listener is removed while cancelAnimationFrame is faked', async function() {
      const hoverSpy = vi.fn();
      const errors = [];
      const onError = (e) => {
        errors.push(e.error || e.message);
        e.preventDefault();
      };
      const chart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B', 'C'], datasets: [{data: [10, 20, 30]}]},
        options: {animation: false, events: ['mousemove'], onHover: hoverSpy}
      });

      const point = chart.getDatasetMeta(0).data[1];
      const rect = chart.canvas.getBoundingClientRect();
      const cancelStub = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
      window.addEventListener('error', onError);
      try {
        chart.canvas.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + point.x,
          clientY: rect.top + point.y,
          view: window
        }));
        chart.options.events = ['click'];
        chart.update();

        await nextFrames(3);
        expect(errors).toEqual([]);
        expect(hoverSpy).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener('error', onError);
        cancelStub.mockRestore();
      }
    });

    it('should ignore stale resize callbacks after responsive is toggled off or rebound', async function() {
      const origDpr = window.devicePixelRatio;
      const chart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B'], datasets: [{data: [1, 2]}]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false
        }
      }, {
        wrapper: {style: 'width: 300px; height: 200px; position: relative;'}
      });

      const wrapper = chart.$test.wrapper;
      await nextFrames(2);

      const staleResizeListener = chart._responsiveListeners.resize;
      const resizeSpy = vi.spyOn(chart, 'resize');
      const cancelStub = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
      try {
        window.devicePixelRatio = 2.5;
        window.dispatchEvent(new Event('resize'));

        chart.options.responsive = false;
        chart.update();
        await nextFrames(3);
        expect(resizeSpy).not.toHaveBeenCalled();

        staleResizeListener(450, 220);
        expect(resizeSpy).not.toHaveBeenCalled();

        chart.options.responsive = true;
        chart.update();
        resizeSpy.mockClear();

        staleResizeListener(480, 240);
        expect(resizeSpy).not.toHaveBeenCalled();
      } finally {
        window.devicePixelRatio = origDpr;
        cancelStub.mockRestore();
        resizeSpy.mockRestore();
        if (wrapper.parentNode) {
          wrapper.remove();
        }
      }
    });
  });

  describe('responsive toggle and full attach/detach/re-attach/resize/destroy lifecycle', function() {
    it('should cleanly survive responsive true -> false -> true and detach -> re-attach -> resize -> destroy', async function() {
      const chart = acquireChart({
        type: 'line',
        data: {labels: ['A', 'B', 'C'], datasets: [{data: [10, 20, 30]}]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false
        }
      }, {
        wrapper: {style: 'width: 300px; height: 200px; position: relative;'}
      });

      const wrapper = chart.$test.wrapper;
      try {
        expect(chart.width).toBe(300);
        expect(chart.$proxies.resize).toBeDefined();
        expect(chart.$proxies.detach).toBeDefined();

        chart.options.responsive = false;
        chart.update();
        expect(chart._responsiveListeners).toBeUndefined();
        expect(chart.$proxies.resize).toBeUndefined();
        expect(chart.$proxies.detach).toBeUndefined();

        chart.options.responsive = true;
        chart.update();
        expect(chart._responsiveListeners).toBeDefined();
        expect(chart.$proxies.resize).toBeDefined();
        expect(chart.$proxies.detach).toBeDefined();

        wrapper.remove();
        await waitForCondition(() => chart.attached === false);
        expect(chart.$proxies.resize).toBeUndefined();
        expect(chart.$proxies.detach).toBeUndefined();
        expect(chart.$proxies.attach).toBeDefined();

        document.body.appendChild(wrapper);
        await waitForCondition(() => chart.attached === true && chart.width === 300);
        await nextFrames(2);
        expect(chart.$proxies.attach).toBeUndefined();
        expect(chart.$proxies.resize).toBeDefined();
        expect(chart.$proxies.detach).toBeDefined();

        const resized = new Promise((resolve) => waitForResize(chart, resolve));
        wrapper.style.width = '420px';
        await resized;
        expect(chart.width).toBe(420);

        chart.destroy();
        expect(chart.canvas).toBeNull();
        expect(chart.$proxies.attach).toBeUndefined();
        expect(chart.$proxies.detach).toBeUndefined();
        expect(chart.$proxies.resize).toBeUndefined();
        expect(() => chart.resize(500, 300)).not.toThrow();
      } finally {
        if (wrapper.parentNode) {
          wrapper.remove();
        }
      }
    });
  });
});
