/**
 * DrawingManager.js  v2.4
 * ─────────────────────────────────────────────────────────────────
 * Converts raw InputManager events into physics bodies.
 *
 * FOUR-STAGE PIPELINE
 * ┌──────────────────────────────────────────────────────────────┐
 * │  STAGE 1  captureInput()                                     │
 * │           InputManager raw events → this._rawPts[]           │
 * ├──────────────────────────────────────────────────────────────┤
 * │  STAGE 2  simplifyStroke(rawPts)                             │
 * │           RDP + nearby-merge + Chaikin smooth                │
 * ├──────────────────────────────────────────────────────────────┤
 * │  STAGE 3  buildPhysicsBody(simplePts)                        │
 * │           Points → compound Matter.js body (delegates)       │
 * ├──────────────────────────────────────────────────────────────┤
 * │  STAGE 4  addToWorld(body)                                   │
 * │           Body → Matter.js world + drawnBodies registry      │
 * └──────────────────────────────────────────────────────────────┘
 *
 * PHYSICS NOTE (v2.4)
 *   Drawn lines are DYNAMIC compound bodies — they fall under
 *   gravity, rotate, stack, and collide with the ball and level
 *   geometry. buildPhysicsBody() delegates to PhysicsManager which
 *   performs the actual Matter.js body construction.
 *   PHYSICS_DEFAULTS (restitution, friction, frictionAir, density)
 *   are passed as a third argument to PhysicsManager.addDrawnPath()
 *   to give shapes a satisfying, "alive" feel.
 *
 * CHANGELOG v2.3 → v2.4
 *   - Tap vs drag detection: short+stationary pointer-up spawns a dot
 *     via physics.spawnDot?() instead of a degenerate line body.
 *   - Minimum stroke length guard (MIN_STROKE_PX): discards accidental
 *     micro-strokes before body creation.
 *   - Chaikin corner-cutting smoothing pass after RDP: rounds sharp
 *     corners, reduces jitter artefacts, produces more stable bodies.
 *   - PHYSICS_DEFAULTS: slight restitution + lower frictionAir keeps
 *     bodies bouncy and "alive" rather than dead on impact.
 *   - Loosened RDP_EPSILON (5.0 → 6.5) and MIN_MERGE_PX (8 → 10):
 *     fewer vertices per body = better simulation stability.
 *
 * Emits:  DRAW_BEGIN, DRAW_END, ERASE_HIT,
 *         INK_CHANGE, INK_EMPTY
 * ─────────────────────────────────────────────────────────────────
 */
window.DrawingManager = class DrawingManager {

  // ── Tuning constants ─────────────────────────────────────────

  /** Minimum pixel movement before a new raw point is recorded. */
  static MIN_MOVE_PX  = 4;

  /**
   * RDP simplification epsilon (px).
   * Slightly larger than v2.3 (was 5.0) — produces fewer vertices
   * per body which improves simulation stability and performance.
   */
  static RDP_EPSILON  = 6.5;

  /**
   * After RDP, merge adjacent points closer than this (px).
   * Slightly larger than v2.3 (was 8) for the same reason.
   */
  static MIN_MERGE_PX = 10;

  /** Ink consumed per pixel of stroke length. */
  static INK_PER_PX   = 0.04;

  /** Maximum raw points before in-place simplification. */
  static MAX_RAW_PTS  = 300;

  // ── Tap detection ────────────────────────────────────────────

  /**
   * Maximum pointer-travel (px) from down→up to count as a tap.
   * Exceeding this means the user intended a stroke, not a dot.
   */
  static TAP_MAX_DIST_PX = 12;

  /**
   * Maximum pointer-down duration (ms) to count as a tap.
   * A slow press-and-release is treated as an aborted stroke.
   */
  static TAP_MAX_MS = 220;

  // ── Stroke quality ───────────────────────────────────────────

  /**
   * Discard completed strokes whose arc-length is below this (px).
   * Prevents accidental micro-shapes from hesitant mouse-downs.
   */
  static MIN_STROKE_PX = 28;

  /**
   * Number of Chaikin corner-cutting passes applied after RDP.
   * 2 passes produce gently rounded lines that form stable bodies.
   * 0 disables smoothing entirely (not recommended).
   */
  static SMOOTH_PASSES = 2;

  // ── Physics feel ─────────────────────────────────────────────

  /**
   * Default physics properties passed to PhysicsManager.addDrawnPath()
   * as an optional third argument.  PhysicsManager may use or ignore
   * individual fields — there is no breaking risk.
   *
   *  restitution  0.38 → light bounce, satisfying without chaos
   *  friction     0.12 → slides a little before stopping
   *  frictionAir  0.016 → bodies stay "alive" longer (less damping)
   *  density      0.002 → light enough to be moved by the ball
   */
  static PHYSICS_DEFAULTS = {
    restitution : 0.38,
    friction    : 0.12,
    frictionAir : 0.016,
    density     : 0.002,
  };

  // ─────────────────────────────────────────────────────────────

  constructor(bus, inputManager, physicsManager) {
    this.bus     = bus;
    this.input   = inputManager;
    this.physics = physicsManager;

    this.tool     = 'draw';   // 'draw' | 'erase' | 'spawn'
    this.material = 'default';
    this.enabled  = true;

    this.ink    = 100;
    this.maxInk = 100;

    // Throttling for ink updates
    this._inkDirty = false;
    this._inkRafId = null;

    // Deduplication for INK_EMPTY events
    this._inkWasEmpty = false;

    // Stage-1 state: raw points accumulated while pointer is down
    this._rawPts  = [];
    this._drawing = false;

    // Tap-detection state (set on every pointer-down)
    this._tapStartTime = 0;
    this._tapStartPt   = null;

    this._bindInput();
  }

  // ═══════════════════════════════════════════════════════════════
  //  STAGE 1 — CAPTURE INPUT
  // ═══════════════════════════════════════════════════════════════

  /**
   * Public read accessor for the current live stroke.
   * Renderer uses this to draw the stroke preview before commit.
   * @returns {Point[]} current raw points (shallow copy)
   */
  captureInput() {
    return this._drawing ? [...this._rawPts] : [];
  }

  _bindInput() {
    this.input.on('down', (pt) => this._onDown(pt));
    this.input.on('move', (pt) => this._onMove(pt));
    this.input.on('up',   ()   => this._onUp());
  }

  _onDown(pt) {
    if (!this.enabled) return;

    if (this.tool === 'erase') {
      const n = this.physics.eraseAtPoint(pt.x, pt.y);
      if (n > 0) this.bus.emit(EVENTS.ERASE_HIT, { count: n });
      return;
    }

    if (this.ink <= 0) {
      // Use the same dedup guard as _emitInk
      if (!this._inkWasEmpty) {
        this._inkWasEmpty = true;
        this.bus.emit(EVENTS.INK_EMPTY, {});
      }
      return;
    }

    // Snapshot for tap detection — measured on pointer-up
    this._tapStartTime = performance.now();
    this._tapStartPt   = { ...pt };

    this._drawing = true;
    this._rawPts  = [{ ...pt }];

    // ── Freeze physics while drawing ──────────────────────────────
    // Disable ball collisions and freeze its velocity so the ball
    // cannot interact with anything (level, drawn bodies, goal)
    // while the player is mid-stroke. Restored in _onUp().
    this._freezePhysics();
    // ─────────────────────────────────────────────────────────────

    this.bus.emit(EVENTS.DRAW_BEGIN, { ...pt });
  }

  _onMove(pt) {
    if (!this.enabled || !this._drawing) return;

    if (this.tool === 'erase') {
      const n = this.physics.eraseAtPoint(pt.x, pt.y);
      if (n > 0) this.bus.emit(EVENTS.ERASE_HIT, { count: n });
      return;
    }

    if (this.ink <= 0) { this._onUp(); return; }

    const last = this._rawPts[this._rawPts.length - 1];
    const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
    if (dist < DrawingManager.MIN_MOVE_PX) return;   // threshold filter

    // Consume ink proportional to stroke distance
    this.ink = Math.max(0, this.ink - dist * DrawingManager.INK_PER_PX);
    this._emitInk();

    // Cap raw points to prevent pathological strokes
    if (this._rawPts.length >= DrawingManager.MAX_RAW_PTS) {
      // Simplify in-place to keep the tail of the stroke usable
      this._rawPts = this.simplifyStroke(this._rawPts);
    }
    this._rawPts.push({ ...pt });
    // DRAW_MOVE event removed — no consumers, pure overhead
  }

  _onUp() {
    if (!this._drawing) return;
    this._drawing = false;

    // ── Restore physics after drawing ─────────────────────────────
    // Re-enable ball collisions and unfreeze it so normal simulation
    // resumes the moment the stroke is committed.
    this._unfreezePhysics();
    // ─────────────────────────────────────────────────────────────

    if (this.tool === 'spawn') {
      if (this._rawPts.length < 3) { this._rawPts = []; return; }
      const pts = this.simplifyStroke(this._rawPts);
      if (pts.length >= 2) {
        const body = this.physics.spawnPlayerObject(pts, this.material);
        if (body) this.bus.emit('player:objectSpawned', { body });
      }
      this._rawPts = [];
      this.bus.emit(EVENTS.DRAW_END, { entry: null });
      return;
    }

    if (this.tool !== 'draw') {
      this._rawPts = [];
      this.bus.emit(EVENTS.DRAW_END, { entry: null });
      return;
    }

    // ── Tap detection ─────────────────────────────────────────
    // A quick, stationary pointer-down+up spawns a dot object
    // instead of trying to build a degenerate line body.
    const elapsed = performance.now() - this._tapStartTime;
    const lastPt  = this._rawPts[this._rawPts.length - 1] ?? this._tapStartPt;
    const tapDist = this._tapStartPt
      ? Math.hypot(lastPt.x - this._tapStartPt.x, lastPt.y - this._tapStartPt.y)
      : Infinity;

    if (elapsed < DrawingManager.TAP_MAX_MS && tapDist < DrawingManager.TAP_MAX_DIST_PX) {
      // physics.spawnDot is optional — graceful no-op if not yet implemented
      const dot = this.physics.spawnDot?.(this._tapStartPt, this.material) ?? null;
      this._rawPts = [];
      this.bus.emit(EVENTS.DRAW_END, { entry: dot });
      return;
    }
    // ──────────────────────────────────────────────────────────

    if (this._rawPts.length < 2) {
      this._rawPts = [];
      this.bus.emit(EVENTS.DRAW_END, { entry: null });
      return;
    }

    // STAGE 2 — simplify (RDP + merge + Chaikin smooth)
    const simplified = this.simplifyStroke(this._rawPts);

    // ── Minimum stroke length guard ───────────────────────────
    // Discard accidental micro-shapes before wasting physics budget.
    if (this._strokeLength(simplified) < DrawingManager.MIN_STROKE_PX) {
      this._rawPts = [];
      this.bus.emit(EVENTS.DRAW_END, { entry: null });
      return;
    }
    // ──────────────────────────────────────────────────────────

    // STAGE 3 → 4
    const entry = simplified.length >= 2
      ? this.buildPhysicsBody(simplified)
      : null;

    this._rawPts = [];
    this.bus.emit(EVENTS.DRAW_END, { entry });
  }

  // ═══════════════════════════════════════════════════════════════
  //  PHYSICS FREEZE / UNFREEZE  (during drawing)
  // ═══════════════════════════════════════════════════════════════

  /**
   * _freezePhysics — called on pointer-down (draw/spawn tool).
   *
   * Prevents any physics interaction while the player is mid-stroke:
   *   1. Disables the ball's collision mask so it passes through
   *      everything (level geometry, drawn bodies, goal sensor).
   *   2. Zeroes the ball's linear and angular velocity so it hangs
   *      motionless — no drifting, no gravity accumulation.
   *   3. Sets isSleeping-equivalent by making the ball static for
   *      the duration, then restoring it on unfreeze.
   *
   * Uses the existing PhysicsManager.setCollisionEnabled() API for
   * the collision mask, and directly accesses the Matter.js Body API
   * for velocity zeroing and static toggling.
   *
   * Safe to call even if ballBody is null (spawnMode:'player' levels).
   */
  _freezePhysics() {
    // Disable ball collisions (existing API)
    this.physics.setCollisionEnabled(false);

    const ball = this.physics.ballBody;
    if (!ball) return;

    // Save current velocity so we can restore it on unfreeze
    this._frozenVelocity = {
      vx: ball.velocity.x,
      vy: ball.velocity.y,
      av: ball.angularVelocity,
    };

    // Zero velocity and make static so gravity/forces don't accumulate
    const { Body } = Matter;
    Body.setVelocity(ball, { x: 0, y: 0 });
    Body.setAngularVelocity(ball, 0);
    Body.setStatic(ball, true);
  }

  /**
   * _unfreezePhysics — called on pointer-up (any tool, after _freezePhysics).
   *
   * Reverses _freezePhysics:
   *   1. Re-enables the ball's collision mask.
   *   2. Restores the ball to dynamic (non-static).
   *   3. Restores the pre-draw velocity so the ball continues its
   *      trajectory naturally rather than dropping from rest.
   *
   * Safe to call even if ballBody is null.
   */
  _unfreezePhysics() {
    // Re-enable ball collisions (existing API)
    this.physics.setCollisionEnabled(true);

    const ball = this.physics.ballBody;
    if (!ball) { this._frozenVelocity = null; return; }

    const { Body } = Matter;

    // Restore dynamic body
    Body.setStatic(ball, false);

    // Restore pre-draw velocity (or zero if nothing was saved)
    const v = this._frozenVelocity ?? { vx: 0, vy: 0, av: 0 };
    Body.setVelocity(ball, { x: v.vx, y: v.vy });
    Body.setAngularVelocity(ball, v.av);

    this._frozenVelocity = null;
  }

  // ═══════════════════════════════════════════════════════════════
  //  STAGE 2 — SIMPLIFY STROKE
  //  Reduces raw point count while preserving visual shape.
  //  Fewer points = fewer compound body parts = better performance.
  // ═══════════════════════════════════════════════════════════════

  /**
   * Simplify raw captured points using three passes:
   *   Pass 1 — Ramer-Douglas-Peucker: removes near-collinear points.
   *   Pass 2 — Nearby-merge: removes points < MIN_MERGE_PX apart.
   *   Pass 3 — Chaikin smoothing: rounds corners, reduces jitter.
   *
   * @param {Point[]} rawPts — raw captured points
   * @returns {Point[]} reduced, smoothed point set
   */
  simplifyStroke(rawPts) {
    if (rawPts.length <= 2) return rawPts.slice();
    let pts = this._rdp(rawPts, DrawingManager.RDP_EPSILON);
    pts = this._mergeNearby(pts, DrawingManager.MIN_MERGE_PX);
    pts = this._smoothChaikin(pts, DrawingManager.SMOOTH_PASSES);
    return pts;
  }

  /**
   * Merge consecutive points closer than minDist (px).
   * Always preserves the first and last point.
   */
  _mergeNearby(pts, minDist) {
    if (pts.length <= 2) return pts;
    const result = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = result[result.length - 1];
      if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) >= minDist) {
        result.push(pts[i]);
      }
    }
    result.push(pts[pts.length - 1]);
    return result;
  }

  /** Ramer–Douglas–Peucker recursive simplification. */
  _rdp(pts, eps) {
    if (pts.length <= 2) return pts.slice();
    const end = pts.length - 1;
    let maxD = 0, idx = 0;
    for (let i = 1; i < end; i++) {
      const d = this._perpDist(pts[i], pts[0], pts[end]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps) {
      const left  = this._rdp(pts.slice(0, idx + 1), eps);
      const right = this._rdp(pts.slice(idx), eps);
      return [...left.slice(0, -1), ...right];
    }
    return [pts[0], pts[end]];
  }

  /** Perpendicular distance from pt to line segment a→b. */
  _perpDist(pt, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return Math.hypot(pt.x - a.x, pt.y - a.y);
    return Math.abs(dy * pt.x - dx * pt.y + b.x * a.y - b.y * a.x) / len;
  }

  /**
   * Chaikin corner-cutting smoothing.
   *
   * Each pass replaces every segment AB with two new points:
   *   Q = A*0.75 + B*0.25   (¼ way from A toward B)
   *   R = A*0.25 + B*0.75   (¾ way from A toward B)
   * This naturally rounds sharp corners without inflating vertex
   * count significantly (each pass roughly doubles points, but
   * only applied after RDP has already reduced them heavily).
   *
   * The first and last points are always preserved so the drawn
   * line still starts and ends exactly where the player intended.
   *
   * @param {Point[]} pts
   * @param {number}  passes — 1–3; 2 is the sweet spot
   * @returns {Point[]}
   */
  _smoothChaikin(pts, passes = 1) {
    if (pts.length <= 2 || passes <= 0) return pts;
    let out = pts;
    for (let p = 0; p < passes; p++) {
      const next = [out[0]];                       // preserve start anchor
      for (let i = 0; i < out.length - 1; i++) {
        const a = out[i], b = out[i + 1];
        next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
        next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
      }
      next.push(out[out.length - 1]);              // preserve end anchor
      out = next;
    }
    return out;
  }

  /**
   * Total arc-length of a point path (px).
   * Used by the minimum stroke length guard in _onUp().
   *
   * @param {Point[]} pts
   * @returns {number} length in pixels
   */
  _strokeLength(pts) {
    let len = 0;
    for (let i = 1; i < pts.length; i++)
      len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return len;
  }

  // ═══════════════════════════════════════════════════════════════
  //  STAGE 3 — BUILD PHYSICS BODY
  //  Delegates geometry + world insertion to PhysicsManager.
  // ═══════════════════════════════════════════════════════════════

  /**
   * Convert simplified stroke points into a dynamic physics body.
   *
   * Delegates to PhysicsManager.addDrawnPath() which:
   *   - Creates one thin rectangular part per stroke segment.
   *   - Combines all parts into a single rigid compound body.
   *   - Applies material properties merged with PHYSICS_DEFAULTS.
   *   - Adds the body to the Matter.js world (= Stage 4).
   *
   * PHYSICS_DEFAULTS is passed as an optional third argument.
   * PhysicsManager can use, partially use, or ignore it without
   * any breaking change to the existing API contract.
   *
   * @param {Point[]} pts — simplified + smoothed points from Stage 2
   * @returns {{ id, bodies, points, material }|null} drawn entry
   */
  buildPhysicsBody(pts) {
    return this.physics.addDrawnPath(pts, this.material, DrawingManager.PHYSICS_DEFAULTS);
  }

  // ═══════════════════════════════════════════════════════════════
  //  STAGE 4 — ADD TO WORLD (handled inside buildPhysicsBody)
  // ═══════════════════════════════════════════════════════════════

  /**
   * No-op — world insertion is done by PhysicsManager.addDrawnPath.
   * Exists to complete the public pipeline API surface.
   */
  addToWorld(_entry) { /* delegated to PhysicsManager */ }

  // ═══════════════════════════════════════════════════════════════
  //  INK MANAGEMENT
  // ═══════════════════════════════════════════════════════════════

  resetInk(max) {
    this.maxInk = max;
    this.ink    = max;
    this._emitInk();
  }

  /** Restore ink by amount (used by ink_restore glitch). */
  restoreInk(amount) {
    this.ink = Math.min(this.maxInk, this.ink + amount);
    this._emitInk();
  }

  /** Refill ink to maximum (convenience for full refills). */
  refillInk() {
    this.ink = this.maxInk;
    this._emitInk();
  }

  /** Set ink to a specific value (clamped to 0..maxInk). */
  setInk(value) {
    this.ink = Math.max(0, Math.min(this.maxInk, value));
    this._emitInk();
  }

  _emitInk() {
    const frac = this.maxInk > 0 ? this.ink / this.maxInk : 0;
    // Emit INK_EMPTY only once per empty period
    if (this.ink <= 0) {
      if (!this._inkWasEmpty) {
        this._inkWasEmpty = true;
        this.bus.emit(EVENTS.INK_EMPTY, {});
      }
    } else {
      this._inkWasEmpty = false;  // reset so it fires again next time they run out
    }

    // Defer the visual update to next rAF, coalescing rapid changes
    if (!this._inkDirty) {
      this._inkDirty = true;
      this._inkRafId = requestAnimationFrame(() => {
        this._inkDirty = false;
        this.bus.emit(EVENTS.INK_CHANGE, {
          ink: this.ink,
          max: this.maxInk,
          frac,
        });
      });
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  TOOL / MATERIAL
  // ═══════════════════════════════════════════════════════════════

  setTool(t) {
    this.tool = t;
    this.bus.emit(EVENTS.UI_TOOL_CHANGE, { tool: t });
  }

  setMaterial(m) {
    this.material = m;
    window.G?.solutionTracker?.trackMaterial(m);
    this.bus.emit(EVENTS.UI_MATERIAL_CHANGE, { material: m });
  }

  setEnabled(v) {
    this.enabled = v;
    if (!v && this._drawing) {
      // Cleanly terminate any active stroke — also unfreeze physics
      // so the ball is never left permanently static/collision-less.
      this._drawing = false;
      this._rawPts  = [];
      this._unfreezePhysics();
      this.bus.emit(EVENTS.DRAW_END, { entry: null });
    } else if (!v) {
      this._drawing = false;
      this._rawPts  = [];
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  READ-ONLY GETTERS  (used by Renderer)
  // ═══════════════════════════════════════════════════════════════

  getActiveStroke()   { return this._rawPts; }
  getActiveMaterial() { return this.material; }
  getInkFrac()        { return this.maxInk > 0 ? this.ink / this.maxInk : 0; }
};