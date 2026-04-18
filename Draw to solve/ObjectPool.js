/**
 * ObjectPool.js
 * ─────────────────────────────────────────────────────────────────
 * Generic object pool — dramatically reduces GC pressure on mobile
 * by reusing object instances instead of allocating new ones.
 *
 * Usage:
 *   const ptPool = new ObjectPool(() => ({ x:0, y:0 }), 512);
 *   const pt = ptPool.acquire();
 *   pt.x = 10; pt.y = 20;
 *   // ...
 *   ptPool.release(pt);   // returns to pool for reuse
 *
 * The reset function (optional 2nd arg to acquire) clears state
 * before the object is handed out.
 * ─────────────────────────────────────────────────────────────────
 */
window.ObjectPool = class ObjectPool {

  /**
   * @param {Function} factory   — creates a new instance
   * @param {number}   [prealloc=64] — warm the pool on construction
   */
  constructor(factory, prealloc = 64) {
    this._factory = factory;
    this._pool    = [];
    this._active  = 0;

    // Pre-allocate to avoid cold-start spikes
    for (let i = 0; i < prealloc; i++) {
      this._pool.push(factory());
    }
  }

  /**
   * Acquire an object from the pool (or create a new one).
   * @param {Function} [resetFn] — optional fn(obj) called before return
   */
  acquire(resetFn) {
    const obj = this._pool.length > 0
      ? this._pool.pop()
      : this._factory();
    if (resetFn) resetFn(obj);
    this._active++;
    return obj;
  }

  /** Return an object to the pool for reuse. */
  release(obj) {
    if (!obj) return;
    this._pool.push(obj);
    this._active = Math.max(0, this._active - 1);
  }

  /** Release an entire array at once. Clears the array in-place. */
  releaseAll(arr) {
    for (const obj of arr) this.release(obj);
    arr.length = 0;
  }

  get size()   { return this._pool.length; }
  get active() { return this._active; }
};

/* ─── Shared pools (global singletons) ────────────────────────── */

/** 2-D point pool — used heavily in DrawingManager */
window.PointPool = new ObjectPool(() => ({ x: 0, y: 0 }), 256);

/** Particle pool — used by Renderer for visual effects */
window.ParticlePool = new ObjectPool(() => ({
  x: 0, y: 0, vx: 0, vy: 0,
  life: 0, maxLife: 1,
  r: 2, color: '#fff',
  active: false,
}), 128);
