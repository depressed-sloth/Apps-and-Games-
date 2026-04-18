/**
 * GameLoop.js
 * ─────────────────────────────────────────────────────────────────
 * Fixed-timestep game loop with render interpolation.
 *
 * ARCHITECTURE
 *   Physics runs at a fixed STEP_MS rate (120 Hz = 8.33 ms).
 *   Rendering runs at the display refresh rate via rAF.
 *
 * WHY FIXED TIMESTEP?
 *   On mobile, rAF can vary wildly (30 → 60 → 30 fps).
 *   If physics dt varies, simulation is non-deterministic.
 *   The accumulator pattern decouples physics from rendering:
 *   physics always advances in equal-sized steps; the renderer
 *   interpolates between the last two physics frames.
 *
 * Based on "Fix Your Timestep" — Gaffer on Games.
 * ─────────────────────────────────────────────────────────────────
 */
window.GameLoop = class GameLoop {

  /** Physics step in ms (120 Hz). Tune down to 60 Hz for lower-end. */
  static STEP_MS           = 1000 / 120;
  /** Hard cap per rAF to prevent spiral-of-death after tab-focus. */
  static MAX_FRAME_MS      = 200;
  /** Physics steps allowed per rAF frame. */
  static MAX_STEPS         = 8;

  /**
   * @param {{
   *   onUpdate  : (dt:number, total:number) => void,
   *   onRender  : (alpha:number) => void,
   *   onMeasure : ({fps:number, ms:number}) => void
   * }} opts
   */
  constructor({ onUpdate, onRender, onMeasure } = {}) {
    this.onUpdate  = onUpdate  || (() => {});
    this.onRender  = onRender  || (() => {});
    this.onMeasure = onMeasure || null;

    this._raf       = null;
    this._running   = false;
    this._paused    = false;
    this._prev      = 0;
    this._accum     = 0;
    this._total     = 0;

    // FPS metering
    this._fpsCount  = 0;
    this._fpsAccum  = 0;
    this._avgMs     = 0;

    this._tick = this._tick.bind(this);
  }

  // ─── Lifecycle ───────────────────────────────────────────────
  start() {
    if (this._running) return;
    this._running = true;
    this._paused  = false;
    this._prev    = performance.now();
    this._accum   = 0;
    this._raf     = requestAnimationFrame(this._tick);
  }

  stop() {
    this._running = false;
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = null; }
  }

  /**
   * Pause physics accumulation; rAF keeps ticking so the
   * last frame is always visible (no frozen screen).
   */
  pause() {
    this._paused = true;
  }

  /** Resume and reset the prev timestamp to prevent a huge dt spike. */
  resume() {
    this._prev   = performance.now();
    this._accum  = 0;
    this._paused = false;
  }

  // ─── Main tick ───────────────────────────────────────────────
  _tick(now) {
    if (!this._running) return;
    this._raf = requestAnimationFrame(this._tick);

    const frameStart = performance.now();

    if (!this._paused) {
      const frameMs = Math.min(now - this._prev, GameLoop.MAX_FRAME_MS);
      this._prev    = now;
      this._accum  += frameMs;

      let steps = 0;
      while (this._accum >= GameLoop.STEP_MS && steps < GameLoop.MAX_STEPS) {
        this.onUpdate(GameLoop.STEP_MS, this._total);
        this._accum -= GameLoop.STEP_MS;
        this._total += GameLoop.STEP_MS;
        steps++;
      }
    } else {
      this._prev = now; // keep advancing so resume has accurate base
    }

    // alpha: 0 = start of step, 1 = end; used for interpolation
    const alpha = this._paused ? 0 : Math.min(this._accum / GameLoop.STEP_MS, 1);
    this.onRender(alpha);

    // FPS measurement (once per 60 rAF frames)
    if (this.onMeasure) {
      const elapsed = performance.now() - frameStart;
      this._avgMs   = this._avgMs * 0.88 + elapsed * 0.12;
      this._fpsAccum += elapsed;
      this._fpsCount++;
      if (this._fpsCount >= 60) {
        const fps = Math.round(60000 / this._fpsAccum);
        this.onMeasure({ fps, ms: +this._avgMs.toFixed(2) });
        this._fpsCount = 0;
        this._fpsAccum = 0;
      }
    }
  }

  get isRunning() { return this._running && !this._paused; }
  get totalMs()   { return this._total; }
};
