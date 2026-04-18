/**
 * HapticManager.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Haptic (vibration) feedback for game events.
 *
 * LAYERS (tried in priority order)
 *   1. Capacitor Haptics plugin   — native iOS/Android haptics
 *      Rich feedback: impact styles (light/medium/heavy),
 *      notification types (success/warning/error), selection ticks.
 *
 *   2. navigator.vibrate()        — Web Vibration API (Android Chrome)
 *      Pattern arrays for multi-pulse rhythms.
 *      No iOS support in browser mode — fails silently.
 *
 *   3. Silent no-op               — desktop / unsupported browsers.
 *
 * EVENTS CONSUMED
 *   BALL_IN_GOAL       → success notification
 *   LEVEL_FAIL         → error notification  (+ long buzz)
 *   PHYSICS_COLLISION  → light impact        (speed-gated)
 *   GLITCH_START       → heavy impact        (type-scaled)
 *   REWIND_START       → medium impact
 *   DRAW_BEGIN         → selection tick
 *   INK_EMPTY          → warning notification
 *   ERASE_HIT          → light impact
 *
 * SETTINGS
 *   setEnabled(bool)   — wired from SettingsManager 'haptics' key
 * ─────────────────────────────────────────────────────────────────
 */
window.HapticManager = class HapticManager {

  constructor(bus) {
    this.bus      = bus;
    this._enabled = true;

    // Grab Capacitor Haptics plugin if available
    this._native  = window.Capacitor?.Plugins?.Haptics ?? null;

    this._bind();
  }

  // ─── Public control ──────────────────────────────────────────
  setEnabled(v) { this._enabled = !!v; }

  // ─── Primitive feedback calls ─────────────────────────────────

  /**
   * Impact — sharp tap.
   * @param {'light'|'medium'|'heavy'} style
   */
  impact(style = 'medium') {
    if (!this._enabled) return;
    if (this._native?.impact) {
      try { this._native.impact({ style }); return; } catch {}
    }
    const dur = { light: 10, medium: 25, heavy: 45 }[style] ?? 25;
    this._vibe(dur);
  }

  /**
   * Notification — success, warning, or error pattern.
   * @param {'success'|'warning'|'error'} type
   */
  notification(type = 'success') {
    if (!this._enabled) return;
    if (this._native?.notification) {
      try { this._native.notification({ type }); return; } catch {}
    }
    const patterns = {
      success: [10, 60, 15],
      warning: [25, 40, 25],
      error:   [40, 30, 40, 30, 60],
    };
    this._vibe(patterns[type] ?? [20]);
  }

  /**
   * Selection — very brief tick, used for UI interactions.
   */
  selectionTick() {
    if (!this._enabled) return;
    if (this._native?.selectionStart) {
      try { this._native.selectionStart(); return; } catch {}
    }
    this._vibe(6);
  }

  // ─── Web Vibration API fallback ───────────────────────────────
  _vibe(pattern) {
    try { navigator.vibrate?.(pattern); } catch {}
  }

  // ─── Bus event wiring ─────────────────────────────────────────
  _bind() {
    const b = this.bus;
    const E = window.EVENTS;

    // Ball reaches goal — celebratory success pulse
    b.on(E.BALL_IN_GOAL, () => {
      this.notification('success');
    });

    // Level failed — strong error feedback
    b.on(E.LEVEL_FAIL, () => {
      this.notification('error');
    });

    // Physical collisions — light impact, speed-gated to avoid spam
    b.on(E.PHYSICS_COLLISION, ({ speed }) => {
      if (speed > 10)      this.impact('medium');
      else if (speed > 6)  this.impact('light');
      // Below 6 px/tick — no haptic (small bounces feel spammy)
    });

    // Glitch events — scale intensity by type
    b.on(E.GLITCH_START, ({ type }) => {
      const heavy = new Set([
        'gravity_flip', 'ai_delete_oldest', 'wind_oscillate', 'time_fast',
      ]);
      const medium = new Set([
        'time_slow', 'collision_off', 'wind_left', 'wind_right', 'time_pause',
      ]);
      if (heavy.has(type))       this.impact('heavy');
      else if (medium.has(type)) this.impact('medium');
      else                       this.impact('light');
    });

    // Rewind — distinctive double-tap pattern
    b.on(E.REWIND_START, () => {
      if (!this._enabled) return;
      if (this._native?.impact) {
        try {
          this._native.impact({ style: 'medium' });
          setTimeout(() => { try { this._native.impact({ style: 'light' }); } catch {} }, 120);
          return;
        } catch {}
      }
      this._vibe([25, 80, 12]);
    });

    // Pen down — minimal selection tick so drawing feels tactile
    b.on(E.DRAW_BEGIN, () => {
      this.selectionTick();
    });

    // Ink empty — warning buzz
    b.on(E.INK_EMPTY, () => {
      this.notification('warning');
    });

    // Erase hit — light confirmation
    b.on(E.ERASE_HIT, () => {
      this.impact('light');
    });
  }
};
