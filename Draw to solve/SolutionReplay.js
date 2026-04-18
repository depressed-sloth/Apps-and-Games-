/**
 * SolutionReplay.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Records a successful level playthrough and plays it back on
 * the win screen so the player can watch their solution animate.
 *
 * RECORDING STRATEGY
 *   • Captures a compact frame every RECORD_INTERVAL_MS (default 50ms = 20fps).
 *   • Each frame stores: ball {x,y,angle,vx,vy}, list of drawn-body
 *     positions, gravity, and timestamp.
 *   • Uses a circular buffer capped at MAX_FRAMES. On win, the buffer
 *     contains the entire solution (levels rarely exceed 120s).
 *   • Frame data is POD — no Matter.js objects, just numbers.
 *     Memory: 120s × 20fps × ~80 bytes ≈ 192 KB max.
 *
 * PLAYBACK STRATEGY
 *   • SolutionReplay owns a separate offscreen canvas for replay rendering.
 *   • On playback, frames are replayed at the recorded delta-times.
 *   • The ball and drawn paths are re-drawn from frame data without
 *     running any physics — purely visual interpolation.
 *   • A ghost trail is rendered behind the ball path.
 *   • Loops automatically; stopped when the win overlay is dismissed.
 *
 * INTEGRATION
 *   • main.js starts recording when level starts.
 *   • main.js calls replay.win() on level complete.
 *   • Win overlay shows replay canvas inside it.
 * ─────────────────────────────────────────────────────────────────
 */
window.SolutionReplay = class SolutionReplay {

  static RECORD_INTERVAL_MS = 50;   // 20 fps recording
  static MAX_FRAMES         = 2500; // ~125 seconds at 20fps

  constructor(bus) {
    this.bus       = bus;
    this._frames   = [];
    this._lastRecMs = 0;
    this._recording = false;
    this._playing   = false;

    // Playback canvas (injected into win overlay)
    this._canvas  = null;
    this._ctx     = null;
    this._rafId   = null;

    // Playback state
    this._playIdx     = 0;
    this._playStart   = 0;
    this._ballPath    = [];   // [{x,y}] — accumulated trail for ghost

    // Level config snapshot (needed to replay level geometry)
    this._levelConfig = null;
    this._levelW      = 0;
    this._levelH      = 0;

    this._buildCanvas();
  }

  // ─── Canvas setup ─────────────────────────────────────────────
  _buildCanvas() {
    const c  = document.createElement('canvas');
    c.id     = 'replay-canvas';
    c.style.cssText = `
      display:block; width:100%; height:100%;
      position:absolute; inset:0; z-index:0;
      border-radius:inherit;
      opacity:0; transition:opacity 0.6s ease;
    `;
    this._canvas = c;
    this._ctx    = c.getContext('2d');
  }

  /** Attach replay canvas inside the win overlay box. */
  attachToWinOverlay() {
    const box = document.querySelector('#overlay-win .win-box');
    if (!box || box.querySelector('#replay-canvas')) return;
    box.style.position = 'relative';
    box.insertBefore(this._canvas, box.firstChild);
    // Fade in after a moment
    setTimeout(() => { this._canvas.style.opacity = '0.22'; }, 500);
  }

  // ─── Recording API ────────────────────────────────────────────
  start(levelConfig, W, H) {
    this._frames      = [];
    this._lastRecMs   = 0;
    this._recording   = true;
    this._levelConfig = levelConfig;
    this._levelW      = W;
    this._levelH      = H;
  }

  stop() {
    this._recording = false;
  }

  /**
   * Record a frame — call from _update() when playing.
   * @param {PhysicsManager} physics
   * @param {number}         nowMs
   */
  record(physics, nowMs) {
    if (!this._recording || !physics.ballBody) return;
    if (nowMs - this._lastRecMs < SolutionReplay.RECORD_INTERVAL_MS) return;
    this._lastRecMs = nowMs;

    const ball = physics.ballBody;
    const frame = {
      t:     nowMs,
      bx:    ball.position.x,
      by:    ball.position.y,
      ba:    ball.angle,
      bvx:   ball.velocity.x,
      bvy:   ball.velocity.y,
      grav:  physics.engine.gravity.y,
      drawn: physics.drawnBodies.map(d => ({
        id:  d.id,
        pts: d.points,
        mat: d.material,
      })),
    };

    this._frames.push(frame);
    if (this._frames.length > SolutionReplay.MAX_FRAMES) {
      this._frames.shift();
    }
  }

  // ─── Playback API ─────────────────────────────────────────────
  /**
   * Begin replay loop.
   * Called when win overlay is shown.
   */
  play() {
    if (this._frames.length < 2) return;
    this.stop();  // stop recording
    this._playing   = true;
    this._playIdx   = 0;
    this._playStart = performance.now();
    this._ballPath  = [];

    // Size canvas to match level dimensions
    this._canvas.width  = this._levelW;
    this._canvas.height = this._levelH;

    this.attachToWinOverlay();
    this._tick();
  }

  stopPlayback() {
    this._playing = false;
    if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = null; }
    if (this._canvas) this._canvas.style.opacity = '0';
  }

  _tick() {
    if (!this._playing) return;
    this._rafId = requestAnimationFrame(() => this._tick());

    const now     = performance.now();
    const elapsed = now - this._playStart;
    const startT  = this._frames[0].t;

    // Find current frame index by elapsed time
    while (
      this._playIdx < this._frames.length - 1 &&
      (this._frames[this._playIdx + 1].t - startT) <= elapsed
    ) {
      this._playIdx++;
    }

    // Loop
    if (this._playIdx >= this._frames.length - 1) {
      this._playStart = now;
      this._playIdx   = 0;
      this._ballPath  = [];
      return;
    }

    this._drawFrame(this._frames[this._playIdx]);
  }

  _drawFrame(frame) {
    const ctx  = this._ctx;
    const W    = this._canvas.width;
    const H    = this._canvas.height;

    ctx.clearRect(0, 0, W, H);

    // ── Level geometry (static, from config) ─────────────────
    if (this._levelConfig) {
      ctx.fillStyle = 'rgba(8,12,20,0.6)';
      ctx.fillRect(0, 0, W, H);

      for (const obj of this._levelConfig.objects) {
        if (obj.type !== 'rect') continue;
        ctx.save();
        ctx.fillStyle   = obj.color || '#1a2a4a';
        ctx.strokeStyle = 'rgba(0,150,255,0.3)';
        ctx.lineWidth   = 1;
        const ox = obj.xF*W, oy = obj.yF*H, ow = obj.wF*W, oh = obj.hF*H;
        ctx.fillRect(ox-ow/2, oy-oh/2, ow, oh);
        ctx.strokeRect(ox-ow/2, oy-oh/2, ow, oh);
        ctx.restore();
      }

      // Goal
      const g   = this._levelConfig.goal;
      const gx  = g.xF*W, gy = g.yF*H, gr = g.radius;
      ctx.save();
      ctx.strokeStyle = '#39ff14';
      ctx.lineWidth   = 1.5;
      ctx.beginPath(); ctx.arc(gx, gy, gr, 0, Math.PI*2); ctx.stroke();
      ctx.restore();
    }

    // ── Drawn paths (from recorded points, not live bodies) ───
    for (const d of frame.drawn) {
      const mat = window.MATERIAL_DEFS?.[d.mat] ?? window.MATERIAL_DEFS?.default;
      if (!mat || !d.pts?.length) continue;
      ctx.save();
      ctx.strokeStyle = mat.color + '99';
      ctx.lineWidth   = 10;
      ctx.lineCap     = 'round';
      ctx.lineJoin    = 'round';
      ctx.beginPath();
      ctx.moveTo(d.pts[0].x, d.pts[0].y);
      for (let i = 1; i < d.pts.length; i++) ctx.lineTo(d.pts[i].x, d.pts[i].y);
      ctx.stroke();
      ctx.restore();
    }

    // ── Ball ghost trail ──────────────────────────────────────
    this._ballPath.push({ x: frame.bx, y: frame.by });
    if (this._ballPath.length > 30) this._ballPath.shift();

    if (this._ballPath.length > 1) {
      for (let i = 1; i < this._ballPath.length; i++) {
        const a = i / this._ballPath.length;
        ctx.strokeStyle = `rgba(0,212,255,${a*0.35})`;
        ctx.lineWidth   = (i / this._ballPath.length) * 6;
        ctx.lineCap     = 'round';
        ctx.beginPath();
        ctx.moveTo(this._ballPath[i-1].x, this._ballPath[i-1].y);
        ctx.lineTo(this._ballPath[i].x,   this._ballPath[i].y);
        ctx.stroke();
      }
    }

    // ── Ball ─────────────────────────────────────────────────
    const r = this._levelConfig?.ball?.radius ?? 16;
    ctx.save();
    ctx.translate(frame.bx, frame.by);
    ctx.rotate(frame.ba);
    ctx.fillStyle   = '#006699';
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth   = 2;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI*2);
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
};
