/* Classic same-origin worker transport. Camera frames remain in browser memory. */
(function (global) {
  'use strict';

  class EyeKartVTOWorker {
    static isSupported() {
      return typeof global.Worker === 'function' && typeof global.createImageBitmap === 'function' &&
        typeof global.OffscreenCanvas === 'function';
    }

    constructor({ startupTimeoutMs = 20000, firstFrameTimeoutMs = 6500, frameTimeoutMs = 1500 } = {}) {
      if (!EyeKartVTOWorker.isSupported()) throw new Error('Background tracking is unavailable.');
      this.startupTimeoutMs = startupTimeoutMs;
      this.frameTimeoutMs = frameTimeoutMs;
      this.firstFrameTimeoutMs = firstFrameTimeoutMs;
      this.warmed = false;
      this.maxInputEdge = 640;
      this.sequence = 0;
      this.worker = new global.Worker('/assets/js/eyekart-vto-worker.js');
      this.worker.onmessage = event => {
        const operation = this.pending;
        const response = event.data;
        if (!operation || response?.id !== operation.id) return;
        if (!response.ok) {
          this._fail('Background tracking failed.');
          return;
        }
        this.pending = null;
        global.clearTimeout(operation.timer);
        operation.resolve(response.result);
      };
      this.worker.onerror = event => {
        event.preventDefault();
        this._fail('Background tracking failed.');
      };
      this.worker.onmessageerror = () => this._fail('Background tracking could not return a result.');
    }

    ready() {
      this.startup ||= this._request(this.startupTimeoutMs, ({ id }) => {
        this.worker.postMessage({ id, type: 'initialize' });
      });
      return this.startup;
    }

    async detect(video, timestamp) {
      if (this.framePending || !video?.videoWidth || !video.videoHeight || !Number.isFinite(timestamp)) return null;
      this.framePending = true;
      try {
        await this.ready();
        const scale = Math.min(1, this.maxInputEdge / Math.max(video.videoWidth, video.videoHeight));
        // The WASM graph can compile on the first inference. Keep the shorter
        // watchdog for subsequent frames and never queue a second capture.
        const timeout = this.warmed ? this.frameTimeoutMs : this.firstFrameTimeoutMs;
        const result = await this._request(timeout, async operation => {
          const bitmap = await global.createImageBitmap(video, {
            resizeWidth: Math.max(1, Math.round(video.videoWidth * scale)),
            resizeHeight: Math.max(1, Math.round(video.videoHeight * scale)),
            resizeQuality: 'low'
          });
          if (this.pending !== operation) {
            bitmap.close();
            return;
          }
          try {
            this.worker.postMessage({ id: operation.id, type: 'detect', timestamp, bitmap }, [bitmap]);
          } catch (error) {
            bitmap.close();
            throw error;
          }
        });
        this.warmed = true;
        return result;
      } finally {
        this.framePending = false;
      }
    }

    _request(timeout, send) {
      if (!this.worker) return Promise.reject(new Error('Background tracking is closed.'));
      return new Promise((resolve, reject) => {
        const operation = { id: ++this.sequence, resolve, reject };
        operation.timer = global.setTimeout(() => this._fail('Background tracking timed out.'), timeout);
        this.pending = operation;
        Promise.resolve().then(() => {
          if (this.pending === operation) return send(operation);
        }).catch(() => {
          if (this.pending === operation) this._fail('Background tracking failed.');
        });
      });
    }

    _fail(message) {
      const operation = this.pending;
      this.pending = null;
      if (operation) {
        global.clearTimeout(operation.timer);
        operation.reject(new Error(message));
      }
      if (this.worker) {
        this.worker.terminate();
        this.worker = null;
      }
    }

    close() {
      this._fail('Background tracking is closed.');
    }
  }

  global.EyeKartVTOWorker = EyeKartVTOWorker;
})(window);
