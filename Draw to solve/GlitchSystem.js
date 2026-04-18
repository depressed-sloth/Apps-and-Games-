/**
 * GlitchSystem.js  v2.3
 * Schedules both glitchEvents and aiMessages from a level config.
 * Constructor: (bus, physicsManager)
 *
 * NEW GLITCH TYPES IN v2.3
 *   wind_left       — sets gravity.x = -0.9 (ball drifts left)
 *   wind_right      — sets gravity.x = +0.9 (ball drifts right)
 *   time_pause      — freezes physics (timeScale ≈ 0), player can draw freely
 *   drawing_disabled— temporarily blocks new strokes
 *   ink_restore     — one-shot: emits INK_RESTORE event (handled in main.js)
 *   gravity_partial — sets gravity to 0.4 (low-grav, not full flip)
 */
window.GlitchSystem = class GlitchSystem {

  constructor(bus, physics) {
    this.bus     = bus;
    this.physics = physics;

    this.queue    = [];
    this.msgQueue = [];
    this.active   = [];
    this.startMs  = 0;

    this.timeScale        = 1.0;
    this.overlayIntensity = 0;
    this._overlayTarget   = 0;

    // Drawing-disabled flag (read by main.js / DrawingManager)
    this.drawingDisabled  = false;
  }

  // ── Lifecycle ────────────────────────────────────────
  start(level, nowMs) {
    this.reset();
    this.startMs  = nowMs;
    const variance = level.glitchVariance ?? 0;
    this.queue    = [...(level.glitchEvents || [])]
      .map(evt => ({
        ...evt,
        time: evt.time + (Math.random() - 0.5) * variance,
      }))
      .sort((a, b) => a.time - b.time);
    this.msgQueue = [...(level.aiMessages   || [])].sort((a, b) => a.time - b.time);
    this._reactions = [...(level.reactions || [])];
  }

  reset() {
    for (const ag of this.active) ag.revertFn?.();
    this.active   = [];
    this.queue    = [];
    this.msgQueue = [];
    this._reactions = [];
    this.timeScale        = 1.0;
    this.overlayIntensity = 0;
    this._overlayTarget   = 0;
    this.drawingDisabled  = false;
    // Restore physics defaults
    this.physics.setGravityY(1);
    this.physics.setGravityX(0);
    this.physics.setCollisionEnabled(true);
  }

  // ── Update (once per physics step) ──────────────────
  update(nowMs) {
    const elapsed = nowMs - this.startMs;

    while (this.queue.length && this.queue[0].time <= elapsed) {
      this._execute(this.queue.shift(), nowMs);
    }

    while (this.msgQueue.length && this.msgQueue[0].time <= elapsed) {
      const msg = this.msgQueue.shift();
      this.bus.emit(EVENTS.AI_MESSAGE, { text: msg.text });
    }

    // Process reaction chains
    for (const rx of this._reactions) {
      if (rx._fired) continue;
      if (this._evalCondition(rx, nowMs)) {
        rx._fired = true;
        this._execute(rx, nowMs);
      }
    }

    for (let i = this.active.length-1; i >= 0; i--) {
      const ag = this.active[i];
      if (ag.endTime > 0 && nowMs >= ag.endTime) {
        ag.revertFn?.();
        this.bus.emit(EVENTS.GLITCH_END, { type: ag.type });
        this.active.splice(i, 1);
      }
    }

    this._overlayTarget   = this.active.length > 0 ? 0.45 : 0;
    this.overlayIntensity += (this._overlayTarget - this.overlayIntensity) * 0.10;
  }

  // ── Execute one glitch event ─────────────────────────
  _execute(evt, nowMs) {
    const dur     = evt.duration ?? 0;
    const endTime = dur > 0 ? nowMs + dur : -1;
    let revertFn  = null;

    this.bus.emit(EVENTS.GLITCH_START, {
      type:     evt.type,
      duration: dur,
      message:  evt.message || '',
    });

    switch (evt.type) {

      // ── ORIGINAL GLITCHES ───────────────────────────

      case 'gravity_flip': {
        const prev = this.physics.getGravityY();
        this.physics.setGravityY(prev > 0 ? -1 : 1);
        revertFn = () => this.physics.setGravityY(prev);
        break;
      }

      case 'time_slow': {
        this.timeScale = 0.35;
        revertFn = () => { this.timeScale = 1.0; };
        break;
      }

      case 'time_fast': {
        this.timeScale = 2.4;
        revertFn = () => { this.timeScale = 1.0; };
        break;
      }

      case 'object_vanish': {
        const lbl = evt.targetLabel;
        if (lbl) {
          this.physics.hideLevelBody(lbl);
          revertFn = () => this.physics.showLevelBody(lbl);
        }
        break;
      }

      case 'collision_off': {
        this.physics.setCollisionEnabled(false);
        revertFn = () => this.physics.setCollisionEnabled(true);
        break;
      }

      case 'ai_delete_oldest': {
        const removed = this.physics.removeOldestDrawn();
        if (!removed) {
          this.bus.emit(EVENTS.AI_MESSAGE, { text: 'Nothing to delete... yet.' });
        }
        break;
      }

      // ── NEW GLITCHES v2.3 ────────────────────────────

      /**
       * wind_left / wind_right
       * Applies a horizontal gravity component (simulates wind).
       * The ball continuously drifts in the wind direction.
       * Player must draw angled ramps or walls to compensate.
       */
      case 'wind_left': {
        const prevX = this.physics.getGravityX();
        this.physics.setGravityX(-(evt.strength ?? 0.9));
        revertFn = () => this.physics.setGravityX(prevX);
        break;
      }

      case 'wind_right': {
        const prevX = this.physics.getGravityX();
        this.physics.setGravityX(evt.strength ?? 0.9);
        revertFn = () => this.physics.setGravityX(prevX);
        break;
      }

      /**
       * time_pause
       * Sets timeScale to near-zero — physics freezes.
       * Player can draw freely for the duration, then physics resumes.
       * Great for "planning windows" in hard levels.
       */
      case 'time_pause': {
        this.timeScale = 0.005;
        revertFn = () => { this.timeScale = 1.0; };
        break;
      }

      /**
       * drawing_disabled
       * Blocks the player from making new strokes.
       * Works via the drawingDisabled flag read by DrawingManager
       * through main.js's update loop.
       */
      case 'drawing_disabled': {
        this.drawingDisabled = true;
        revertFn = () => { this.drawingDisabled = false; };
        break;
      }

      /**
       * ink_restore
       * One-shot helpful glitch — gives the player extra ink.
       * Amount is configurable via evt.amount (default 30).
       */
      case 'ink_restore': {
        this.bus.emit('glitch:ink_restore', { amount: evt.amount ?? 30 });
        // no revert — it's a one-shot gift
        break;
      }

      /**
       * gravity_partial
       * Sets gravity to a low but positive value (moon-like).
       * Balls float slowly, player must build longer paths.
       */
      case 'gravity_partial': {
        const prevY = this.physics.getGravityY();
        this.physics.setGravityY(evt.strength ?? 0.35);
        revertFn = () => this.physics.setGravityY(prevY);
        break;
      }

      /**
       * wind_oscillate
       * Rapidly alternates wind left/right, creating turbulence.
       * Runs its own internal interval — cleaned up on revert.
       */
      case 'wind_oscillate': {
        const strength = evt.strength ?? 0.7;
        const period   = evt.period   ?? 1200; // ms
        let   dir      = 1;
        this.physics.setGravityX(strength);
        const iv = setInterval(() => {
          dir *= -1;
          this.physics.setGravityX(strength * dir);
        }, period);
        revertFn = () => {
          clearInterval(iv);
          this.physics.setGravityX(0);
        };
        break;
      }

      default:
        console.warn('[GlitchSystem] Unknown glitch type:', evt.type);
    }

    if (endTime > 0 || revertFn) {
      this.active.push({ type: evt.type, endTime, revertFn });
    }
  }

  _evalCondition(rx, nowMs) {
    const G = window.G;
    switch (rx.condition) {
      case 'stroke_count':
        return G?.physics?.drawnBodies?.length >= (rx.threshold ?? 3);
      case 'ball_speed': {
        const b = G?.physics?.ballBody;
        return b && Math.hypot(b.velocity.x, b.velocity.y) >= (rx.threshold ?? 8);
      }
      case 'time_elapsed':
        return (nowMs - this.startMs) >= (rx.after ?? 0);
      default: return false;
    }
  }

  scaleDt(rawDt) { return rawDt * this.timeScale; }
  isActive()     { return this.active.length > 0; }

  /** Active wind value — read by Renderer for the wind indicator */
  get currentWind() { return this.physics.getGravityX(); }
};
