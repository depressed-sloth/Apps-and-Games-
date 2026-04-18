/**
 * PhysicsManager.js  v2.3
 * ─────────────────────────────────────────────────────────────────
 * Pure physics simulation. Owns Matter.js engine + world.
 *
 * ╔══════════════════════════════════════════════════════════════╗
 * ║  KEY CHANGE v2.3 — DYNAMIC DRAWN BODIES                     ║
 * ╠══════════════════════════════════════════════════════════════╣
 * ║                                                              ║
 * ║  v2.2: drawn strokes → many STATIC segment bodies           ║
 * ║    isStatic: true  — fixed in place, no gravity, no rotate  ║
 * ║                                                              ║
 * ║  v2.3: drawn strokes → ONE DYNAMIC compound body            ║
 * ║    isStatic: false — falls, rotates, stacks, deflects ball  ║
 * ║                                                              ║
 * ║  HOW MATTER.JS COMPOUND BODIES WORK                         ║
 * ║  ─────────────────────────────────────────────────────────  ║
 * ║  Given stroke points [A, B, C, D]:                          ║
 * ║                                                              ║
 * ║    part1 = Bodies.rectangle(mid(A,B), len(AB), T, θAB)     ║
 * ║    part2 = Bodies.rectangle(mid(B,C), len(BC), T, θBC)     ║
 * ║    part3 = Bodies.rectangle(mid(C,D), len(CD), T, θCD)     ║
 * ║                                                              ║
 * ║    compound = Body.create({ parts:[p1,p2,p3], ...mat })     ║
 * ║                                                              ║
 * ║  Matter.js then:                                             ║
 * ║    1. Computes centroid of all parts → compound.position    ║
 * ║    2. Stores each part's offset FROM the centroid           ║
 * ║    3. compound.parts[0]   = the compound body itself        ║
 * ║       compound.parts[1..n]= the individual segment parts    ║
 * ║    4. All parts collide independently with other bodies      ║
 * ║    5. The whole compound moves / rotates as ONE rigid unit   ║
 * ║                                                              ║
 * ║  RENDERING: iterate body.parts.slice(1) for part vertices   ║
 * ║  SNAPSHOT:  Body.setPosition moves all parts automatically  ║
 * ╚══════════════════════════════════════════════════════════════╝
 *
 * Public API
 *   init(level,W,H)  reinit(level,W,H)  clearAll()
 *   addDrawnPath(pts,mat) → entry
 *   removeDrawnById(id)   removeOldestDrawn()  eraseAtPoint(x,y)
 *   hideLevelBody(lbl)    showLevelBody(lbl)
 *   snapshot()  restore(snap)
 *   setGravityX/Y()  getGravityX/Y()  windStrength (getter)
 *   setCollisionEnabled(bool)
 * ─────────────────────────────────────────────────────────────────
 */
window.PhysicsManager = class PhysicsManager {

  // ── Tuning constants ─────────────────────────────────────────

  /** Rectangle height (px) for each drawn-segment physics part. */
  static SEG_THICKNESS = 10;

  /**
   * Air drag on dynamic drawn bodies.
   * Prevents them sliding / spinning indefinitely.
   * 0.0 = frictionless air (bodies fall fast, slide far)
   * 0.02 = gentle damping (realistic feel)
   * 0.05 = sluggish (heavy mud feel)
   */
  static DRAWN_AIR_FRICTION = 0.018;

  /**
   * Maximum simultaneously active drawn bodies.
   * Auto-removes oldest when exceeded.
   * Keeps physics budget bounded on low-end mobile.
   */
  static MAX_DRAWN_BODIES = 14;

  /** Skip segment parts shorter than this (px). Avoids degenerate shapes. */
  static MIN_SEG_LEN = 4;

  // ─────────────────────────────────────────────────────────────
  constructor(bus) {
    this.bus = bus;

    // ── Matter.js API surface ─────────────────────────────────
    // Destructure everything we use so calls are always this._M.X,
    // never relying on the global Matter namespace after init.
    const {
      Engine, World, Events, Bodies, Body,
      Composite, Bounds, Vertices,
    } = Matter;
    this._M = { Engine, World, Events, Bodies, Body, Composite, Bounds, Vertices };

    // ── Engine ────────────────────────────────────────────────
    this.engine = Engine.create({
      gravity:              { x: 0, y: 1, scale: 0.001 },
      positionIterations:   10,
      velocityIterations:   8,
      constraintIterations: 4,
    });
    this.world = this.engine.world;

    // ── Body registries ───────────────────────────────────────
    this.boundaryBodies = [];
    this.levelBodies    = [];

    /**
     * drawnBodies — every player-created physics body.
     *
     * Entry shape: { id:number, bodies:[Body], points:Point[], material:string }
     *
     * `bodies` is always a 1-element array containing the
     * compound (or simple) body. The array wrapper keeps the
     * shape consistent with what RewindSystem expects.
     */
    this.drawnBodies = [];

    this.ballBody = null;
    this.goalBody = null;

    // ── State ─────────────────────────────────────────────────
    this.levelConfig = null;
    this._W = 0;
    this._H = 0;
    this.winFired  = false;
    this._oobTimer = null;

    // Moving goal
    this.goalMoving = false;
    this.goalAngle  = 0;
    this.goalOrigin = { x: 0, y: 0 };

    this._idCtr = 0;
    this._setupCollision();
  }

  // ═══════════════════════════════════════════════════════════════
  //  LIFECYCLE
  // ═══════════════════════════════════════════════════════════════

  init(level, W, H) {
    this.clearAll();
    this.levelConfig = level;
    this._W = W;
    this._H = H;
    this._buildBoundaries(W, H);
    this._buildLevel(level, W, H);
    this.goalMoving = level.goal.moving || false;
    this.goalOrigin = { ...this.goalBody.position };
    this.goalAngle  = 0;
  }

  reinit(level, W, H) { this.init(level, W, H); }

  clearAll() {
    clearTimeout(this._oobTimer);
    this._M.World.clear(this.world, false);
    this._M.Engine.clear(this.engine);
    this._setupCollision();   // re-attach after Engine.clear wipes listeners
    this.boundaryBodies = [];
    this.levelBodies    = [];
    this.drawnBodies    = [];
    this.ballBody = this.goalBody = null;
    this.winFired  = false;
    this._oobTimer = null;
    this.engine.gravity.x = 0;
    this.engine.gravity.y = 1;
  }

  // ═══════════════════════════════════════════════════════════════
  //  WORLD CONSTRUCTION
  // ═══════════════════════════════════════════════════════════════

  _buildBoundaries(W, H) {
    const T = 40;
    const o = {
      isStatic: true, label: 'boundary',
      friction: 0.3, restitution: 0.2,
      collisionFilter: { category: 0x01 },
    };
    this.boundaryBodies = [
      this._M.Bodies.rectangle(W/2,   H+T/2, W+T*2, T,     o),
      this._M.Bodies.rectangle(W/2,  -T/2,   W+T*2, T,     o),
      this._M.Bodies.rectangle(-T/2,  H/2,   T,     H+T*2, o),
      this._M.Bodies.rectangle(W+T/2, H/2,   T,     H+T*2, o),
    ];
    this._M.World.add(this.world, this.boundaryBodies);
  }

  _buildLevel(level, W, H) {
    for (const obj of level.objects) {
      if (obj.type !== 'rect') continue;
      const body = this._M.Bodies.rectangle(
        obj.xF*W, obj.yF*H, obj.wF*W, obj.hF*H,
        {
          isStatic: obj.isStatic !== false,
          label:    obj.label || 'level',
          friction: 0.5, restitution: 0.2,
          collisionFilter: { category: 0x01, mask: 0xFFFF },
        }
      );
      body._levelObj = obj;
      this.levelBodies.push(body);
    }
    this._M.World.add(this.world, this.levelBodies);

    // Ball — dynamic sphere
    const { xF: bx, yF: by, radius: br } = level.ball;
    this.ballBody = this._M.Bodies.circle(bx*W, by*H, br, {
      density: 0.002, friction: 0.4, restitution: 0.4, frictionAir: 0.008,
      label: 'ball',
      collisionFilter: { category: 0x02, mask: 0xFFFF },
    });
    this._M.World.add(this.world, this.ballBody);

    // Goal — static sensor (triggers win event, no physical response)
    const { xF: gx, yF: gy, radius: gr } = level.goal;
    this.goalBody = this._M.Bodies.circle(gx*W, gy*H, gr, {
      isStatic: true, isSensor: true, label: 'goal',
      collisionFilter: { category: 0x04, mask: 0x02 },
    });
    this._M.World.add(this.world, this.goalBody);
  }

  // ═══════════════════════════════════════════════════════════════
  //  COLLISION SETUP
  // ═══════════════════════════════════════════════════════════════

  _setupCollision() {
    this._M.Events.on(this.engine, 'collisionStart', (e) => {
      for (const pair of e.pairs) {

        // Use parentBody for compound parts — collisionStart fires
        // with the PART body not the compound, so we walk up.
        const bodyA = pair.bodyA.parent ?? pair.bodyA;
        const bodyB = pair.bodyB.parent ?? pair.bodyB;
        const la = bodyA.label;
        const lb = bodyB.label;

        // ── Win condition ─────────────────────────────────────
        if (!this.winFired &&
            ((la==='ball'&&lb==='goal')||(la==='goal'&&lb==='ball'))) {
          this.winFired = true;
          this.bus.emit(EVENTS.BALL_IN_GOAL, {});
        }

        // ── Collision sound (speed-weighted) ──────────────────
        if (la==='ball' || lb==='ball') {
          const spd = Math.hypot(
            bodyA.velocity.x - bodyB.velocity.x,
            bodyA.velocity.y - bodyB.velocity.y,
          );
          if (spd > 1.5) {
            this.bus.emit(EVENTS.PHYSICS_COLLISION, { speed: spd, labelA: la, labelB: lb });
          }
        }
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════
  //  STEP
  // ═══════════════════════════════════════════════════════════════

  step(dt) {
    this._M.Engine.update(this.engine, dt);

    if (this.goalMoving && this.goalBody) {
      this.goalAngle += dt * 0.001;
      this._M.Body.setPosition(this.goalBody, {
        x: this.goalOrigin.x + Math.cos(this.goalAngle)       * (this._W * 0.12),
        y: this.goalOrigin.y + Math.sin(this.goalAngle * 0.7) * (this._H * 0.08),
      });
    }

    this._checkOOB();
  }

  _checkOOB() {
    if (!this.ballBody || this.winFired) return;
    const { x, y } = this.ballBody.position;
    const gy = this.engine.gravity.y;
    const gone = (gy >= 0 ? y > this._H+250 : y < -250) || x < -250 || x > this._W+250;
    if (gone && !this._oobTimer) {
      this._oobTimer = setTimeout(() => {
        this._oobTimer = null;
        this.bus.emit(EVENTS.BALL_OUT_OF_BOUNDS, {});
      }, 600);
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  DRAWN BODIES  ← CORE CHANGE IN v2.3
  // ═══════════════════════════════════════════════════════════════

  /**
   * addDrawnPath — convert a simplified stroke into a DYNAMIC body.
   *
   * STEP-BY-STEP
   * ─────────────
   * 1. PARTS CONSTRUCTION
   *    For each consecutive point pair (p1→p2):
   *      • Compute center, length, and angle of that segment.
   *      • Create a thin rectangle at that WORLD position with that angle.
   *      • Add to `parts[]`.
   *
   * 2. COMPOUND BODY
   *    Pass `parts[]` to Body.create({ parts, isStatic:false, ...mat }):
   *      • Matter.js computes the centroid of all parts.
   *      • Each part's position is converted to a centroid-relative offset.
   *      • The result is a SINGLE rigid body that falls, rotates, and
   *        collides at every individual segment — not just at its AABB.
   *
   *    Special case: if only one segment, skip the compound wrapper
   *    and use Body.set() on the rectangle directly (saves overhead).
   *
   * 3. COLLISION FILTERS
   *    category 0x01 — same as level geometry and boundaries.
   *    mask     0xFFFF — collides with everything (ball, other drawn, level).
   *
   * 4. BODY LIMIT
   *    If drawnBodies.length >= MAX_DRAWN_BODIES, remove the oldest
   *    before adding the new one.
   *
   * 5. WORLD ADD + REGISTRY
   *    World.add(body) → physics simulation.
   *    drawnBodies.push(entry) → rendering + rewind tracking.
   *
   * @param {Point[]} points   simplified stroke points (from DrawingManager)
   * @param {string}  material key in MATERIAL_DEFS
   * @param {number|null} forcedId optional ID to use instead of auto-increment
   * @returns {{ id, bodies:[Body], points, material }|null}
   */
  addDrawnPath(points, material, forcedId = null) {
    if (!points || points.length < 2) return null;

    const mat = window.MATERIAL_DEFS[material] ?? window.MATERIAL_DEFS.default;
    const id  = forcedId ?? ++this._idCtr;
    const T   = PhysicsManager.SEG_THICKNESS;

    // ── 1. BUILD SEGMENT PARTS ───────────────────────────────────
    //
    // Create each part as a plain rectangle at its world position.
    // No physics properties here — those go on the compound body.
    // Matter.js converts world positions → centroid-relative offsets
    // inside Body.create({ parts }).
    const parts = [];

    for (let i = 0; i < points.length - 1; i++) {
      const p1 = points[i];
      const p2 = points[i + 1];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy);

      // Skip degenerate segments — they produce zero-area shapes
      // that break Matter.js vertex winding order checks.
      if (len < PhysicsManager.MIN_SEG_LEN) continue;

      const cx    = (p1.x + p2.x) / 2;   // segment midpoint (world x)
      const cy    = (p1.y + p2.y) / 2;   // segment midpoint (world y)
      const angle = Math.atan2(dy, dx);   // segment orientation (rad)

      const part = this._M.Bodies.rectangle(cx, cy, len, T, { angle });
      parts.push(part);
    }

    if (parts.length === 0) return null;

    // ── 2. CREATE COMPOUND (OR SIMPLE) BODY ─────────────────────
    //
    // COMPOUND — Body.create({ parts }) for multi-segment strokes:
    //   body.parts[0]   → the compound body itself (skip when rendering)
    //   body.parts[1..n]→ the actual segment parts (use for rendering)
    //   Setting isStatic:false makes the whole compound fall + rotate.
    //
    // SIMPLE — Body.set on the existing rectangle for single-segment.
    //   body.parts[0] → the body itself (render body.parts normally)
    let body;

    const commonProps = {
      label:           `drawn_${id}`,
      isStatic:        false,                          // ← DYNAMIC
      density:         mat.density,
      friction:        mat.friction,
      frictionStatic:  mat.frictionStatic,
      restitution:     mat.restitution,
      frictionAir:     PhysicsManager.DRAWN_AIR_FRICTION,
      collisionFilter: { category: 0x01, mask: 0xFFFF },
    };

    if (parts.length === 1) {
      // Single segment — Body.set is cheaper than Body.create({ parts })
      // because it skips the centroid recalculation pass.
      this._M.Body.set(parts[0], commonProps);
      body = parts[0];
    } else {
      // Multi-segment — rigid compound body.
      // After Body.create, body.parts = [body, part1, part2, ...].
      // part positions are now centroid-relative (not world).
      body = this._M.Body.create({ parts, ...commonProps });
    }

    // Metadata tags for identification and rendering lookups
    body._drawId   = id;
    body._material = material;

    // ── 3. ENFORCE BODY LIMIT ─────────────────────────────────────
    if (this.drawnBodies.length >= PhysicsManager.MAX_DRAWN_BODIES) {
      this.removeOldestDrawn();
    }

    // ── 4. ADD TO WORLD + REGISTER ────────────────────────────────
    this._M.World.add(this.world, body);

    const entry = { id, bodies: [body], points, material };
    this.drawnBodies.push(entry);
    return entry;
  }

  /**
   * Remove a drawn body from the world by its entry id.
   *
   * World.remove(body, true) — the `true` flag tells Matter.js to
   * deep-remove the body AND all its compound parts, cleaning up
   * the broad-phase grid, sleeping buckets, and pair registry.
   * Without it, stale references cause memory accumulation.
   *
   * @param {number} id — entry id
   * @returns {boolean} true if found and removed
   */
  removeDrawnById(id) {
    const i = this.drawnBodies.findIndex(d => d.id === id);
    if (i < 0) return false;

    const entry = this.drawnBodies[i];
    this._M.World.remove(this.world, entry.bodies[0], true);
    this.drawnBodies.splice(i, 1);
    return true;
  }

  removeOldestDrawn() {
    return this.drawnBodies.length
      ? this.removeDrawnById(this.drawnBodies[0].id)
      : false;
  }

  /**
   * eraseAtPoint — hit-test a canvas point against drawn bodies.
   *
   * TWO-PHASE COLLISION TEST
   * ───────────────────────
   * Phase 1: AABB broadphase  (O(1) per part, very cheap)
   *   Bounds.contains(part.bounds, point)
   *
   * Phase 2: Vertex containment (separating-axis, only if phase 1 passes)
   *   Vertices.contains(part.vertices, point)
   *
   * For compound bodies we check each sub-part (parts.slice(1)).
   * For simple bodies we check the body itself (parts === [body]).
   *
   * @param {number} x — canvas x in physics space
   * @param {number} y — canvas y in physics space
   * @returns {number} count of bodies erased (0 or 1)
   */
  eraseAtPoint(x, y) {
    const point = { x, y };
    let removed = 0;

    // Newest → oldest: most recently drawn bodies are hit first
    for (let i = this.drawnBodies.length - 1; i >= 0; i--) {
      const entry = this.drawnBodies[i];
      const body  = entry.bodies[0];

      // Determine which parts to test:
      //   Compound: parts[0] is the compound itself (bounding hull),
      //             parts[1..n] are the individual rectangle parts.
      //   Simple:   parts[0] is the body — test it directly.
      const testParts = body.parts.length > 1
        ? body.parts.slice(1)   // compound: skip parent wrapper
        : body.parts;           // simple body

      let hit = false;
      for (const part of testParts) {
        if (!this._M.Bounds.contains(part.bounds, point)) continue;        // cheap
        if (this._M.Vertices.contains(part.vertices, point)) { hit = true; break; } // precise
      }

      if (hit) {
        this.removeDrawnById(entry.id);
        removed++;
        break;  // erase one body per call
      }
    }

    return removed;
  }

  // ═══════════════════════════════════════════════════════════════
  //  GLITCH HELPERS
  // ═══════════════════════════════════════════════════════════════

  setGravityY(y) { this.engine.gravity.y = y; }
  getGravityY()  { return this.engine.gravity.y; }

  /** Horizontal wind force. Dynamic drawn bodies drift with this. */
  setGravityX(x) { this.engine.gravity.x = x; }
  getGravityX()  { return this.engine.gravity.x; }

  /** Current wind strength — read by the HUD wind badge. */
  get windStrength() { return this.engine.gravity.x; }

  /**
   * setCollisionEnabled — used by the collision_off glitch.
   *
   * Only the BALL's collision mask is changed — drawn bodies
   * continue to collide with each other and with level geometry,
   * which makes for an interesting phase-ghost effect where you
   * can still see the ball interact with your drawn lines
   * when the glitch ends.
   */
  setCollisionEnabled(on) {
    if (!this.ballBody) return;
    this._M.Body.set(this.ballBody, 'collisionFilter', {
      category: 0x02,
      mask:     on ? 0xFFFF : 0x0000,
    });
  }

  hideLevelBody(label) {
    for (const b of this.levelBodies) {
      if ((b._levelObj?.label ?? b.label) !== label || b._hidden) continue;
      b._savedPos    = { ...b.position };
      b._savedFilter = { ...b.collisionFilter };
      this._M.Body.setPosition(b, { x: -9999, y: -9999 });
      this._M.Body.set(b, 'collisionFilter', { category: 0, mask: 0 });
      b._hidden = true;
    }
  }

  showLevelBody(label) {
    for (const b of this.levelBodies) {
      if ((b._levelObj?.label ?? b.label) !== label || !b._savedPos) continue;
      this._M.Body.setPosition(b, b._savedPos);
      this._M.Body.set(b, 'collisionFilter', b._savedFilter);
      b._savedPos = null;
      b._hidden   = false;
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  SNAPSHOT / RESTORE  ← works correctly with dynamic bodies
  // ═══════════════════════════════════════════════════════════════

  /**
   * snapshot — capture state of all non-static bodies.
   *
   * Composite.allBodies() returns TOP-LEVEL bodies, which means
   * compound bodies are returned as a single entity (not their parts).
   * snapshot() captures the compound's position + angle.
   *
   * restore() calls Body.setPosition/setAngle on the compound, which
   * automatically repositions all sub-parts — no manual part iteration.
   *
   * Also captures gravity.x (wind) so rewinds restore wind state.
   */
  snapshot() {
    return {
      bodies: this._M.Composite.allBodies(this.world)
        .filter(b => !b.isStatic)
        .map(b => ({
          id:    b.id,
          x:     b.position.x,
          y:     b.position.y,
          angle: b.angle,
          vx:    b.velocity.x,
          vy:    b.velocity.y,
          av:    b.angularVelocity,
        })),
      gravityX: this.engine.gravity.x,
      gravityY: this.engine.gravity.y,
    };
  }

  /**
   * restore — apply a snapshot back to the world.
   *
   * For compound bodies: setPosition(compoundBody, pos) moves the
   * parent AND all child parts to their correct relative positions.
   * setAngle does the same for rotation. ✓
   *
   * Backward compatible: accepts old plain-array snapshots.
   */
  restore(snap) {
    const bodies   = Array.isArray(snap) ? snap : (snap.bodies ?? []);
    const gravityX = snap.gravityX ?? 0;
    const gravityY = snap.gravityY ?? 1;

    // Build id → body map (includes compound bodies, not their parts)
    const map = {};
    for (const b of this._M.Composite.allBodies(this.world)) map[b.id] = b;

    for (const s of bodies) {
      const b = map[s.id];
      if (!b || b.isStatic) continue;
      this._M.Body.setPosition(b,       { x: s.x, y: s.y });
      this._M.Body.setAngle(b,           s.angle);
      this._M.Body.setVelocity(b,       { x: s.vx, y: s.vy });
      this._M.Body.setAngularVelocity(b, s.av);
    }

    this.engine.gravity.x = gravityX;
    this.engine.gravity.y = gravityY;
  }
};