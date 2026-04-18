/**
 * InputManager.js
 * ─────────────────────────────────────────────────────────────────
 * Unified input handler for mouse, touch, and PointerEvents.
 *
 * RESPONSIBILITIES
 *   • Normalise pointer/touch/mouse into a single Point stream.
 *   • Compute canvas-space coordinates accounting for DPR scaling.
 *   • Provide isDown, lastPoint, velocity helpers.
 *   • Attach listeners with correct passive/active flags for perf.
 *   • Emit DOWN, MOVE, UP events via a lightweight mini-emitter
 *     (the DrawingManager listens to these).
 *
 * Why not use EVENTS bus directly?
 *   Input events fire at ~60-120 Hz. Routing them through the
 *   global EventEmitter would add unnecessary overhead and make
 *   the collision events harder to filter.
 * ─────────────────────────────────────────────────────────────────
 */
window.InputManager = class InputManager {

  constructor(canvas) {
    this.canvas  = canvas;
    this.isDown  = false;
    this.lastPt  = { x: 0, y: 0 };

    // Simple 3-slot mini-emitter for input events
    this._handlers = { down: [], move: [], up: [] };

    // Velocity estimation (pixels/ms)
    this._prevPt  = { x: 0, y: 0 };
    this._prevMs  = 0;
    this.velocity = { x: 0, y: 0 };

    // Whether to use the unified PointerEvents API
    this._usePointer = !!window.PointerEvent;

    this._bindEvents();
  }

  // ─── Event registration ──────────────────────────────────────
  on(type, fn) {
    if (!this._handlers[type]) return;
    this._handlers[type].push(fn);
    return () => {
      this._handlers[type] = this._handlers[type].filter(h => h !== fn);
    };
  }

  _fire(type, pt) {
    for (const fn of this._handlers[type]) {
      try { fn(pt); } catch (e) {}
    }
  }

  // ─── Bind raw events ─────────────────────────────────────────
  _bindEvents() {
    const c  = this.canvas;
    const po = { passive: false };   // must be active to call preventDefault
    const pa = { passive: true  };   // safe to be passive

    if (this._usePointer) {
      // PointerEvents — handles mouse + touch + stylus uniformly
      c.addEventListener('pointerdown',   this._pd.bind(this), po);
      c.addEventListener('pointermove',   this._pm.bind(this), pa);
      c.addEventListener('pointerup',     this._pu.bind(this), po);
      c.addEventListener('pointercancel', this._pu.bind(this), po);
    } else {
      // Legacy fallback
      c.addEventListener('mousedown',  this._md.bind(this), po);
      c.addEventListener('mousemove',  this._mm.bind(this), pa);
      c.addEventListener('mouseup',    this._mu.bind(this), po);
      c.addEventListener('mouseleave', this._mu.bind(this), po);
      c.addEventListener('touchstart', this._td.bind(this), po);
      c.addEventListener('touchmove',  this._tm.bind(this), po);
      c.addEventListener('touchend',   this._te.bind(this), po);
      c.addEventListener('touchcancel',this._te.bind(this), po);
    }
  }

  // ─── PointerEvent handlers ───────────────────────────────────
  _pd(e) { e.preventDefault(); this._down(e.clientX, e.clientY, e.timeStamp); }
  _pm(e) { if (this.isDown) this._move(e.clientX, e.clientY, e.timeStamp); }
  _pu(e) { e.preventDefault(); this._up(); }

  // ─── Mouse handlers ──────────────────────────────────────────
  _md(e) { e.preventDefault(); this._down(e.clientX, e.clientY, e.timeStamp); }
  _mm(e) { if (this.isDown) this._move(e.clientX, e.clientY, e.timeStamp); }
  _mu(e) { e.preventDefault(); this._up(); }

  // ─── Touch handlers ──────────────────────────────────────────
  _td(e) {
    e.preventDefault();
    const t = e.changedTouches[0];
    this._down(t.clientX, t.clientY, e.timeStamp);
  }
  _tm(e) {
    e.preventDefault();
    const t = e.changedTouches[0];
    if (this.isDown) this._move(t.clientX, t.clientY, e.timeStamp);
  }
  _te(e) { e.preventDefault(); this._up(); }

  // ─── Unified state transitions ───────────────────────────────
  _down(cx, cy, ts) {
    this.isDown   = true;
    const pt      = this._toCanvas(cx, cy);
    this.lastPt   = pt;
    this._prevPt  = { ...pt };
    this._prevMs  = ts;
    this.velocity = { x: 0, y: 0 };
    this._fire('down', { ...pt });
  }

  _move(cx, cy, ts) {
    const pt = this._toCanvas(cx, cy);
    // Velocity (px/ms, smoothed)
    const dtMs = Math.max(ts - this._prevMs, 1);
    this.velocity.x = (this.velocity.x * 0.6) + ((pt.x - this._prevPt.x) / dtMs * 0.4);
    this.velocity.y = (this.velocity.y * 0.6) + ((pt.y - this._prevPt.y) / dtMs * 0.4);
    this._prevPt = { ...pt };
    this._prevMs = ts;
    this.lastPt  = pt;
    this._fire('move', { ...pt });
  }

  _up() {
    if (!this.isDown) return;
    this.isDown  = false;
    this._fire('up', { ...this.lastPt });
  }

  // ─── Coordinate transform ─────────────────────────────────────
  /**
   * Convert client coords → canvas-space coords.
   * Accounts for canvas CSS vs logical size and device pixel ratio.
   */
  // AFTER — correct, returns CSS-pixel coords matching physics world
  _toCanvas(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();

    // Renderer caps DPR at MAX_DPR=2. Undo that scaling so the
    // returned coordinates match the physics world (CSS-pixel space).
    const dpr = Math.min(window.devicePixelRatio || 1, 2); // must match Renderer.MAX_DPR
    const sx  = this.canvas.width  / rect.width  / dpr;   // = 1.0 in normal layout
    const sy  = this.canvas.height / rect.height / dpr;   // = 1.0 in normal layout

    return {
      x: (clientX - rect.left) * sx,
      y: (clientY - rect.top)  * sy,
    };
  }

  /** Point from current lastPt transformed for a different canvas. */
  // AFTER
  transformTo(canvas) {
    const dpr  = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const sx   = canvas.width  / rect.width  / dpr;
    const sy   = canvas.height / rect.height / dpr;
    return {
      x: (this.lastPt.x / (this.canvas.width  / Math.min(window.devicePixelRatio||1,2))) * rect.width  * sx,
      y: (this.lastPt.y / (this.canvas.height / Math.min(window.devicePixelRatio||1,2))) * rect.height * sy,
    };
  }
};
