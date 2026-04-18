/**
 * Renderer.js  v2.4
 * ─────────────────────────────────────────────────────────────────
 * CHANGES FROM v2.3
 *   • _drawBall() now delegates to BallSkinSystem.draw() so all
 *     unlocked skins actually render instead of the hardcoded cyan.
 *   • Trail colour adapts to the active skin's previewColor.
 *   • Added _hexToRgba() helper used by the skin-tinted trail.
 *   • Hardcoded default ball kept as a fallback (skin system absent).
 * ─────────────────────────────────────────────────────────────────
 * Owns ALL canvas drawing.
 *
 * TWO-LAYER STRATEGY
 *   staticCanvas  — background + grid (redrawn on level load / resize)
 *   dynamicCanvas — everything moving (every frame)
 *
 * ADAPTIVE QUALITY
 *   HIGH → full shadows, ball trail, RGB glitch shift
 *   MID  → reduced shadows
 *   LOW  → shadows off, minimal glitch
 *
 * ╔══════════════════════════════════════════════════════════════╗
 * ║  KEY CHANGE v2.3 — COMPOUND BODY RENDERING                  ║
 * ╠══════════════════════════════════════════════════════════════╣
 * ║                                                              ║
 * ║  v2.2: drawnBodies entry → array of many segment bodies     ║
 * ║    entry.bodies = [segBody1, segBody2, segBody3, ...]       ║
 * ║    each segBody.vertices → draw directly                    ║
 * ║                                                              ║
 * ║  v2.3: drawnBodies entry → ONE compound body                ║
 * ║    entry.bodies = [compoundBody]                            ║
 * ║    compoundBody.parts[0]   = compound itself  ← SKIP THIS  ║
 * ║    compoundBody.parts[1..n]= segment sub-parts ← DRAW THESE║
 * ║                                                              ║
 * ║  For a SIMPLE (single-segment) body:                        ║
 * ║    body.parts.length === 1                                   ║
 * ║    body.parts[0] === body (the body itself)                  ║
 * ║    → draw body.parts[0].vertices normally                   ║
 * ║                                                              ║
 * ║  The pattern used throughout:                                ║
 * ║    const parts = body.parts.length > 1                      ║
 * ║      ? body.parts.slice(1)   // compound: skip parent       ║
 * ║      : body.parts;           // simple: just the body       ║
 * ║                                                              ║
 * ║  BONUS: shadow intensity scales with the body's velocity,   ║
 * ║  giving a subtle motion blur feel for fast-moving strokes.  ║
 * ╚══════════════════════════════════════════════════════════════╝
 *
 * DPR capped at 2.
 * ─────────────────────────────────────────────────────────────────
 */
window.Renderer = class Renderer {

  static Quality = Object.freeze({ HIGH: 'high', MID: 'mid', LOW: 'low' });
  static MAX_DPR = 2;

  constructor(staticCanvas, dynamicCanvas) {
    this._sCanvas = staticCanvas;
    this._dCanvas = dynamicCanvas;
    this._sCtx    = staticCanvas.getContext('2d');
    this._dCtx    = dynamicCanvas.getContext('2d');

    this._cssW = 0; this._cssH = 0; this._dpr = 1;
    this._quality = this._detectQuality();

    // Glitch / rewind
    this._glitch      = 0;
    this._rewindFlash = 0;

    // Goal pulse (monotonically increasing radians)
    this._goalPulse = 0;

    // Ball trail (HIGH only)
    this._trail = [];

    // Particle pool draw list
    this._particles = [];

    // Skin system (set by main.js per frame)
    this._activeSkins   = null;
    // Minimap reference (set by main.js per frame)
    this._minimap       = null;
    this._isDrawing     = false;
    // Motion sensitivity (set by SettingsManager)
    this._reducedGlitch = false;

    // Screen shake state
    this._shakeX        = 0;
    this._shakeY        = 0;
    this._shakeMagnitude= 0;
    this._shakeDuration = 0;
    this._shakeDecay    = 0.85;   // multiplied per frame
  }

  // ═══════════════════════════════════════════════════════════════
  //  QUALITY DETECTION
  // ═══════════════════════════════════════════════════════════════

  _detectQuality() {
    const cores = navigator.hardwareConcurrency || 2;
    const mem   = navigator.deviceMemory       || 2;
    if (cores >= 6 && mem >= 4) return Renderer.Quality.HIGH;
    if (cores >= 3)              return Renderer.Quality.MID;
    return Renderer.Quality.LOW;
  }

  setQuality(q) { this._quality = q; }
  get _hi() { return this._quality === Renderer.Quality.HIGH; }
  get _lo() { return this._quality === Renderer.Quality.LOW;  }

  // ═══════════════════════════════════════════════════════════════
  //  RESIZE
  // ═══════════════════════════════════════════════════════════════

  resize(w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, Renderer.MAX_DPR);
    for (const c of [this._sCanvas, this._dCanvas]) {
      c.width        = Math.round(w * dpr);
      c.height       = Math.round(h * dpr);
      c.style.width  = w + 'px';
      c.style.height = h + 'px';
      const ctx = c.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.scale(dpr, dpr);
    }
    this._cssW = w; this._cssH = h; this._dpr = dpr;
  }

  get W() { return this._cssW; }
  get H() { return this._cssH; }

  setGlitchIntensity(v) { this._glitch = Math.max(0, Math.min(1, v)); }
  triggerRewindFlash()  { this._rewindFlash = 1; }

  /**
   * triggerShake — applies a canvas translation shake effect.
   * @param {number} magnitude  — max pixel offset per axis (1–12 typical)
   * @param {number} durationMs — how long (ms) before shake fully decays
   */
  triggerShake(magnitude = 6, durationMs = 400) {
    this._shakeMagnitude = magnitude;
    this._shakeDuration  = durationMs;
    this._shakeX         = 0;
    this._shakeY         = 0;
  }

  // ═══════════════════════════════════════════════════════════════
  //  STATIC LAYER — call on level load / resize
  // ═══════════════════════════════════════════════════════════════

  renderStatic(levelConfig) {
    const ctx = this._sCtx;
    const W = this.W, H = this.H;
    ctx.clearRect(0, 0, W, H);

    // Background
    ctx.fillStyle = '#080c14';
    ctx.fillRect(0, 0, W, H);

    // Level tint
    if (levelConfig?.bgTint) {
      ctx.fillStyle = levelConfig.bgTint;
      ctx.fillRect(0, 0, W, H);
    }

    // Faint dot-grid
    ctx.save();
    ctx.strokeStyle = 'rgba(0,212,255,0.045)';
    ctx.lineWidth   = 0.5;
    ctx.beginPath();
    const sp = 44;
    for (let x = 0; x <= W; x += sp) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = 0; y <= H; y += sp) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    ctx.restore();
  }

  // ═══════════════════════════════════════════════════════════════
  //  DYNAMIC LAYER — call every frame
  // ═══════════════════════════════════════════════════════════════

  renderDynamic(physics, drawing, _alpha, nowMs) {
    const ctx = this._dCtx;
    const W = this.W, H = this.H;
    ctx.clearRect(0, 0, W, H);

    // ── Screen shake ───────────────────────────────────────────
    if (this._shakeMagnitude > 0.2) {
      this._shakeX = (Math.random() - 0.5) * this._shakeMagnitude * 2;
      this._shakeY = (Math.random() - 0.5) * this._shakeMagnitude * 2;
      this._shakeMagnitude *= this._shakeDecay;
      ctx.save();
      ctx.translate(this._shakeX, this._shakeY);
    }

    this._goalPulse = (this._goalPulse + 0.004) % (Math.PI * 2);

    // Rewind flash decay
    if (this._rewindFlash > 0) this._rewindFlash = Math.max(0, this._rewindFlash - 0.055);

    // ── Level bodies (static — respects hidden state) ──────────
    this._drawLevelBodies(ctx, physics);

    // ── Goal ──────────────────────────────────────────────────
    if (physics.goalBody && physics.levelConfig) {
      this._drawGoal(ctx, physics);
    }

    // ── Drawn bodies (DYNAMIC compound bodies v2.3) ────────────
    this._drawDrawnBodies(ctx, physics);

    // ── Ball trail (HIGH quality only) ─────────────────────────
    if (this._hi && physics.ballBody) this._updateTrail(physics.ballBody);

    // ── Ball ──────────────────────────────────────────────────
    if (physics.ballBody && physics.levelConfig) {
      this._drawBall(ctx, physics);
    }

    // ── Active stroke preview (before physics commit) ──────────
    const stroke = drawing.getActiveStroke();
    if (stroke.length > 1) this._drawStroke(ctx, stroke, drawing.getActiveMaterial());

    // ── Glitch / rewind overlay ────────────────────────────────
    const gi = Math.max(this._glitch, this._rewindFlash);
    if (gi > 0.02) this._drawGlitch(ctx, W, H, gi);

    // ── Minimap overlay ───────────────────────────────────────
    if (this._minimap) {
      this._minimap.draw(ctx, physics, this._isDrawing);
    }

    // ── Particles ─────────────────────────────────────────────
    this._stepParticles(ctx);

    // ── Close screen shake transform ───────────────────────────
    if (this._shakeX !== 0 || this._shakeY !== 0) {
      ctx.restore();
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  LEVEL GEOMETRY
  // ═══════════════════════════════════════════════════════════════

  _drawLevelBodies(ctx, physics) {
    for (const body of physics.levelBodies) {
      if (body._hidden) continue;
      const color = body._levelObj?.color || '#1a2a4a';
      const verts = body.vertices;
      if (!verts?.length) continue;

      ctx.save();
      if (!this._lo) { ctx.shadowBlur = 8; ctx.shadowColor = 'rgba(0,100,200,0.4)'; }
      ctx.fillStyle   = color;
      ctx.strokeStyle = 'rgba(0,150,255,0.3)';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  GOAL
  // ═══════════════════════════════════════════════════════════════

  _drawGoal(ctx, physics) {
    const { x, y } = physics.goalBody.position;
    const r         = physics.levelConfig.goal.radius;
    const pulse     = Math.abs(Math.sin(this._goalPulse));
    const outerR    = r + 6 + pulse * 8;

    ctx.save();
    const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, outerR);
    g.addColorStop(0,   `rgba(57,255,20,${0.44 + pulse * 0.24})`);
    g.addColorStop(0.6, `rgba(57,255,20,${0.11 + pulse * 0.08})`);
    g.addColorStop(1,   'rgba(57,255,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, outerR, 0, Math.PI * 2); ctx.fill();

    if (!this._lo) { ctx.shadowBlur = 16; ctx.shadowColor = '#39ff14'; }
    ctx.fillStyle   = `rgba(57,255,20,${0.24 + pulse * 0.14})`;
    ctx.strokeStyle = '#39ff14';
    ctx.lineWidth   = 2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();

    ctx.shadowBlur   = 0;
    ctx.fillStyle    = '#39ff14';
    ctx.font         = 'bold 10px Orbitron,monospace';
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('GOAL', x, y);
    ctx.restore();
  }

  // ═══════════════════════════════════════════════════════════════
  //  DRAWN BODIES  ← UPDATED FOR COMPOUND BODIES v2.3
  // ═══════════════════════════════════════════════════════════════

  /**
   * Render all player-drawn physics bodies.
   *
   * COMPOUND BODY RENDERING PATTERN
   * ─────────────────────────────────
   * In Matter.js, a compound body's .parts array is structured as:
   *
   *   body.parts[0]    = the compound body itself (avoid rendering this;
   *                      its .vertices is the convex hull of all parts,
   *                      which would draw an inaccurate bounding shape)
   *   body.parts[1..n] = the individual segment rectangles (draw these;
   *                      their .vertices are in WORLD SPACE, updated
   *                      every physics tick as the compound rotates)
   *
   * For SIMPLE bodies (single-segment stroke):
   *   body.parts.length === 1  →  body.parts[0] === body
   *   Draw body.parts[0].vertices directly.
   *
   * VELOCITY-BASED SHADOW
   * ─────────────────────
   * Shadow blur is proportional to the body's speed. Fast-moving
   * strokes glow brighter, giving a sense of kinetic energy.
   * This is a subtle effect that degrades gracefully on LOW quality.
   */
  _drawDrawnBodies(ctx, physics) {
    const mats = window.MATERIAL_DEFS || {};

    for (const entry of physics.drawnBodies) {
      const mat  = mats[entry.material] || mats.default || {};
      const body = entry.bodies[0];   // always the compound (or simple) body

      // ── Determine which parts to render ──────────────────────
      //
      // body.parts.length > 1: compound body
      //   parts[0] = compound parent (convex hull, SKIP IT)
      //   parts[1..n] = actual segment rectangles (RENDER THESE)
      //
      // body.parts.length === 1: simple body
      //   parts[0] = the body itself (RENDER IT)
      const renderParts = body.parts.length > 1
        ? body.parts.slice(1)   // compound → skip parent
        : body.parts;           // simple → just the body

      // ── Velocity-based shadow (HIGH/MID only) ──────────────────
      // speed in px/tick (physics units), capped for shadow blur
      const speed = Math.hypot(
        body.velocity?.x ?? 0,
        body.velocity?.y ?? 0,
      );
      const shadowBlur = this._lo
        ? 0
        : this._hi
          ? Math.min(18, 6 + speed * 1.2)  // HIGH: 6–18
          : Math.min(10, 4 + speed * 0.8); // MID:  4–10

      ctx.save();

      if (!this._lo) {
        ctx.shadowBlur  = shadowBlur;
        ctx.shadowColor = mat.glow ?? 'rgba(0,212,255,0.5)';
      }
      ctx.fillStyle   = (mat.color ?? '#00d4ff') + 'bb';
      ctx.strokeStyle = mat.glow ?? 'rgba(0,212,255,0.5)';
      ctx.lineWidth   = 1.5;

      // ── Draw each segment part ────────────────────────────────
      //
      // part.vertices are maintained by Matter.js in WORLD SPACE.
      // As the compound body rotates and moves, Matter.js updates
      // every sub-part's vertices on each physics tick.
      // So we can always render part.vertices directly — no manual
      // rotation math needed.
      for (const part of renderParts) {
        const verts = part.vertices;
        if (!verts?.length) continue;

        ctx.beginPath();
        ctx.moveTo(verts[0].x, verts[0].y);
        for (let j = 1; j < verts.length; j++) ctx.lineTo(verts[j].x, verts[j].y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  BALL TRAIL
  // ═══════════════════════════════════════════════════════════════

  _updateTrail(ball) {
    this._trail.push({ x: ball.position.x, y: ball.position.y });
    if (this._trail.length > 14) this._trail.shift();
  }

  // ═══════════════════════════════════════════════════════════════
  //  BALL
  // ═══════════════════════════════════════════════════════════════

  _drawBall(ctx, physics) {
    const { x, y } = physics.ballBody.position;
    const angle     = physics.ballBody.angle;
    const r         = physics.levelConfig.ball.radius;

    // ── Trail (HIGH quality only) ──────────────────────────────
    // Trail colour matches the active skin's preview colour so it
    // always looks correct regardless of which skin is equipped.
    if (this._hi && this._trail.length > 1) {
      // Look up the current skin's previewColor from the static catalogue.
      // Falls back to default cyan if no skin system is attached yet.
      const skinDef = this._activeSkins
        ? window.BallSkinSystem?.SKINS?.find(
            s => s.id === this._activeSkins.getActive()
          )
        : null;
      const trailHex = skinDef?.previewColor ?? '#00d4ff';

      ctx.save();
      for (let i = 0; i < this._trail.length - 1; i++) {
        const pt   = this._trail[i];
        const frac = i / this._trail.length;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r * frac * 0.65, 0, Math.PI * 2);
        ctx.fillStyle = this._hexToRgba(trailHex, frac * 0.16);
        ctx.fill();
      }
      ctx.restore();
    }

    // ── Delegate to BallSkinSystem ─────────────────────────────
    // BallSkinSystem.draw() handles ALL rendering (translate, rotate,
    // glow, animation) for every skin — including 'default'.
    // We only fall through to the hardcoded block below when the skin
    // system has not been attached (e.g. during early boot or tests).
    if (this._activeSkins) {
      this._activeSkins.draw(ctx, x, y, r, angle, this._hi);
      return;
    }

    // ── Fallback default ball (skin system absent) ─────────────
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    if (!this._lo) {
      ctx.shadowBlur  = this._hi ? 20 : 10;
      ctx.shadowColor = 'rgba(0,212,255,0.7)';
    }

    ctx.fillStyle   = '#006699';
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth   = 2;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle  = 'rgba(255,255,255,0.3)';
    ctx.beginPath(); ctx.arc(-r * 0.27, -r * 0.27, r * 0.32, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(0,212,255,0.4)';
    ctx.lineWidth   = 1.5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r * 0.82, 0);
    ctx.stroke();

    ctx.restore();
  }

  // ─── Hex colour → rgba(r,g,b,a) string ───────────────────────
  // Accepts #rrggbb or #rgb. Used for skin-tinted trail rendering.
  _hexToRgba(hex, alpha) {
    let r = 0, g = 0, b = 0;
    if (hex.length === 7) {
      r = parseInt(hex.slice(1, 3), 16);
      g = parseInt(hex.slice(3, 5), 16);
      b = parseInt(hex.slice(5, 7), 16);
    } else if (hex.length === 4) {
      r = parseInt(hex[1] + hex[1], 16);
      g = parseInt(hex[2] + hex[2], 16);
      b = parseInt(hex[3] + hex[3], 16);
    }
    return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
  }

  // ═══════════════════════════════════════════════════════════════
  //  LIVE STROKE PREVIEW  (before commit to physics)
  // ═══════════════════════════════════════════════════════════════

  _drawStroke(ctx, pts, material) {
    const mat = (window.MATERIAL_DEFS || {})[material]
      ?? window.MATERIAL_DEFS?.default;
    if (!mat) return;

    ctx.save();
    ctx.lineCap    = 'round';
    ctx.lineJoin   = 'round';
    ctx.lineWidth  = 10;
    ctx.strokeStyle = mat.color + 'a0';
    if (!this._lo) { ctx.shadowBlur = 14; ctx.shadowColor = mat.glow; }
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    ctx.restore();
  }

  // ═══════════════════════════════════════════════════════════════
  //  GLITCH OVERLAY
  // ═══════════════════════════════════════════════════════════════

  _drawGlitch(ctx, W, H, intensity) {
    // Reduce glitch intensity for motion-sensitive players
    if (this._reducedGlitch) intensity = Math.min(intensity, 0.2);
    if (this._lo && intensity < 0.3) return;
    ctx.save();

    const lines = Math.floor(intensity * (this._hi ? 10 : 5));
    for (let i = 0; i < lines; i++) {
      const ly = Math.random() * H;
      const lh = Math.random() * 4 + 1;
      const ch = Math.random() > 0.5 ? '0,212,255' : '255,45,85';
      ctx.fillStyle = `rgba(${ch},${intensity * 0.22})`;
      ctx.fillRect(0, ly, W, lh);

      if (this._hi && Math.random() > 0.55) {
        try {
          const sw  = Math.random() * W * 0.32 + W * 0.05;
          const sx  = Math.random() * (W - sw);
          const img = ctx.getImageData(sx, ly, sw, lh);
          ctx.putImageData(img, sx + (Math.random() - 0.5) * 20, ly);
        } catch {}
      }
    }

    if (this._hi && intensity > 0.4) {
      ctx.globalAlpha = intensity * 0.07;
      ctx.fillStyle   = '#ff0000'; ctx.fillRect( 3, 0, W, H);
      ctx.fillStyle   = '#0000ff'; ctx.fillRect(-3, 0, W, H);
      ctx.globalAlpha = 1;
    }

    if (this._rewindFlash > 0.05) {
      ctx.fillStyle = `rgba(0,80,255,${this._rewindFlash * 0.18})`;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.restore();
  }

  // ═══════════════════════════════════════════════════════════════
  //  PARTICLES  (win celebration)
  // ═══════════════════════════════════════════════════════════════

  spawnWinParticles(cx, cy) {
    const colors = ['#00d4ff', '#39ff14', '#a855f7', '#ffe600', '#ff6b35'];
    const count  = this._hi ? 40 : 20;
    for (let i = 0; i < count; i++) {
      const p = window.ParticlePool.acquire(o => {
        o.x = cx; o.y = cy;
        o.vx = (Math.random() - 0.5) * 5;
        o.vy = -(Math.random() * 4 + 2);
        o.life = 0; o.maxLife = 60 + Math.random() * 40;
        o.r = Math.random() * 3 + 1.5;
        o.color = colors[Math.floor(Math.random() * colors.length)];
        o.active = true;
      });
      this._particles.push(p);
    }
  }

  _stepParticles(ctx) {
    for (let i = this._particles.length - 1; i >= 0; i--) {
      const p = this._particles[i];
      if (!p.active) continue;
      p.life++; p.x += p.vx; p.y += p.vy; p.vy += 0.13;
      const alpha = 1 - p.life / p.maxLife;
      if (alpha <= 0) {
        window.ParticlePool.release(p);
        this._particles.splice(i, 1);
        continue;
      }
      ctx.save();
      if (this._hi) { ctx.shadowBlur = 6; ctx.shadowColor = p.color; }
      ctx.fillStyle   = p.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.restore();
    }
  }

  clearParticles() {
    window.ParticlePool.releaseAll(this._particles);
    this._particles = [];
  }
};