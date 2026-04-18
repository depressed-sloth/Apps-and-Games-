/**
 * EventEmitter.js
 * ─────────────────────────────────────────────────────────────────
 * Lightweight typed publish/subscribe event bus.
 *
 * ALL cross-system communication flows through this bus.
 * Systems never hold direct references to each other — they
 * only subscribe to and emit named events. This keeps each
 * module independently testable and replaceable.
 * ─────────────────────────────────────────────────────────────────
 */
window.EventEmitter = class EventEmitter {
  constructor() {
    /** @type {Map<string, Set<Function>>} */
    this._map = new Map();
    /** @type {boolean} Enable verbose logging in dev */
    this._debug = false;
  }

  /**
   * Subscribe to an event.
   * @returns {Function} Unsubscribe — call to detach.
   */
  on(event, fn) {
    if (!this._map.has(event)) this._map.set(event, new Set());
    this._map.get(event).add(fn);
    return () => this.off(event, fn);
  }

  /** Subscribe once — auto-removes after first dispatch. */
  once(event, fn) {
    const w = (data) => { fn(data); this.off(event, w); };
    return this.on(event, w);
  }

  off(event, fn) { this._map.get(event)?.delete(fn); }

  /**
   * Emit synchronously. Errors in individual handlers are
   * caught so one bad listener never stops the game loop.
   */
  emit(event, data) {
    if (this._debug) console.log(`[bus] ${event}`, data);
    const set = this._map.get(event);
    if (!set || set.size === 0) return;
    for (const fn of set) {
      try { fn(data); }
      catch (e) { console.error(`[EventEmitter] "${event}" handler threw:`, e); }
    }
  }

  /** Remove all handlers for one event, or ALL events if none given. */
  clear(event) {
    if (event) this._map.delete(event);
    else this._map.clear();
  }

  enableDebug() { this._debug = true; }
};

/* ─── Canonical event catalogue ─────────────────────────────────
   Always use these constants instead of raw strings.
   Type annotations in comments document payload shapes.
───────────────────────────────────────────────────────────────── */
window.EVENTS = Object.freeze({

  // Game flow ────────────────────────────────────────────────────
  GAME_STATE_CHANGE:  'game:stateChange',   // { from:string, to:string }
  LEVEL_START:        'level:start',         // { level:LevelConfig }
  LEVEL_WIN:          'level:win',           // { timeS:number, inkPct:number, rewinds:number }
  LEVEL_FAIL:         'level:fail',          // { reason:string }

  // Drawing ──────────────────────────────────────────────────────
  DRAW_BEGIN:         'draw:begin',          // { x,y }
  DRAW_MOVE:          'draw:move',           // { pts:Point[] }
  DRAW_END:           'draw:end',            // { entry:DrawnEntry|null }
  ERASE_HIT:          'erase:hit',           // { id:number }
  INK_CHANGE:         'ink:change',          // { ink:number, max:number, frac:number }
  INK_EMPTY:          'ink:empty',           // {}

  // Physics ──────────────────────────────────────────────────────
  PHYSICS_COLLISION:  'physics:collision',   // { speed:number, labelA:string, labelB:string }
  BALL_OUT_OF_BOUNDS: 'ball:oob',            // {}
  BALL_IN_GOAL:       'ball:inGoal',         // {}

  // Glitches ─────────────────────────────────────────────────────
  GLITCH_START:       'glitch:start',        // { type:string, duration:number, message:string }
  GLITCH_END:         'glitch:end',          // { type:string }
  AI_MESSAGE:         'ai:message',          // { text:string }

  // Rewind ───────────────────────────────────────────────────────
  REWIND_START:       'rewind:start',        // {}
  REWIND_END:         'rewind:end',          // {}

  // Timer ────────────────────────────────────────────────────────
  TIMER_TICK:         'timer:tick',          // { elapsed:number, remaining:number }
  TIMER_EXPIRED:      'timer:expired',       // {}

  // UI actions ───────────────────────────────────────────────────
  UI_TOOL_CHANGE:     'ui:toolChange',       // { tool:'draw'|'erase' }
  UI_MATERIAL_CHANGE: 'ui:materialChange',   // { material:string }
  UI_PAUSE:           'ui:pause',            // {}
  UI_RESUME:          'ui:resume',           // {}
  UI_SOUND_TOGGLE:    'ui:soundToggle',      // { muted:boolean }
});
