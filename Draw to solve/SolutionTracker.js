/**
 * SolutionTracker.js
 * ─────────────────────────────────────────────────────────────────
 * Tracks player creativity and solution quality metrics.
 * Provides a weighted 0-1 score based on efficiency, cleanliness,
 * brevity, and creative approaches used.
 * ─────────────────────────────────────────────────────────────────
 */
window.SolutionTracker = class SolutionTracker {

  constructor(bus) {
    this.bus = bus;
    this.reset();
    bus.on(EVENTS.DRAW_END,  ({ entry }) => { if (entry) this._strokes++; });
    bus.on(EVENTS.ERASE_HIT, ()           => this._erases++);
    bus.on(EVENTS.REWIND_START, ()        => this._rewinds++);
    bus.on('player:objectSpawned',  ()    => this._approaches.add('drew_object'));
    bus.on(EVENTS.LEVEL_WIN,        ()    => {});
  }

  reset() {
    this._strokes = 0; this._erases = 0; this._rewinds = 0;
    this._approaches = new Set();
  }

  trackMaterial(material) {
    if (material !== 'default') this._approaches.add('used_' + material);
  }

  /**
   * Returns a 0-1 score plus a human-readable breakdown.
   * Stars are still awarded via SaveSystem; this score is
   * an overlay that can drive bonus cosmetics or just display.
   */
  calcCreativity(timeS, par) {
    const timeScore   = par?.time   ? Math.max(0, 1 - timeS / par.time)      : 0.5;
    const cleanScore  = Math.max(0, 1 - this._rewinds * 0.12 - this._erases * 0.06);
    const brevity     = Math.max(0, 1 - this._strokes / 8);    // fewer strokes = higher
    const bonus       = Math.min(0.3, this._approaches.size * 0.10);
    const total       = ((timeScore + cleanScore + brevity) / 3) + bonus;
    return {
      total:      Math.min(1, total),
      timeScore, cleanScore, brevity, bonus,
      label: total > 0.85 ? 'ELEGANT' : total > 0.6 ? 'SOLID' : 'BRUTE FORCE',
    };
  }
};