/**
 * SaveSystem.js
 * ─────────────────────────────────────────────────────────────────
 * Persistent save/load using localStorage.
 *
 * SAVE STRUCTURE (per slot keyed by "dr_v2_save"):
 * {
 *   version: 2,
 *   levels: {
 *     [id]: {
 *       completed: bool,
 *       stars:     0-3,
 *       bestTime:  seconds,
 *       bestInk:   % used  (lower = better),
 *       rewinds:   count,
 *     }
 *   },
 *   customLevels: [ levelConfig, ... ]   // user-created levels
 * }
 *
 * STAR RUBRIC (compared against level.par):
 *   ★★★  — beat par on time AND ink AND rewinds ≤ par.rewinds
 *   ★★   — beat par on at least two criteria
 *   ★    — completed
 *
 * No external dependencies.
 * ─────────────────────────────────────────────────────────────────
 */
window.SaveSystem = class SaveSystem {

  static KEY = 'dr_v2_save';
  static VER = 2;

  constructor() {
    this._data = this._load();
  }

  // ─── Load / persist ──────────────────────────────────────────
  _load() {
    try {
      const raw = localStorage.getItem(SaveSystem.KEY);
      if (!raw) return this._fresh();
      const d = JSON.parse(raw);
      if (d.version !== SaveSystem.VER) return this._fresh();
      return d;
    } catch { return this._fresh(); }
  }

  _fresh() {
    return { version: SaveSystem.VER, levels: {}, customLevels: [] };
  }

  _persist() {
    try { localStorage.setItem(SaveSystem.KEY, JSON.stringify(this._data)); } catch {}
  }

  // ─── Level record ────────────────────────────────────────────
  /**
   * Record a level completion.
   * @param {object} levelConfig — the level config with .par
   * @param {{ timeS:number, inkPct:number, rewinds:number }} stats
   */
  recordCompletion(levelConfig, stats) {
    const id  = levelConfig.id;
    const par = levelConfig.par ?? {};
    const rec = this._data.levels[id] ?? {};

    // Always mark completed
    rec.completed = true;

    // Best time (lower = better)
    if (rec.bestTime === undefined || stats.timeS < rec.bestTime) {
      rec.bestTime = stats.timeS;
    }
    // Best ink (lower % used = better)
    if (rec.bestInk === undefined || stats.inkPct < rec.bestInk) {
      rec.bestInk = stats.inkPct;
    }
    // Best rewind count (lower = better)
    if (rec.rewinds === undefined || stats.rewinds < rec.rewinds) {
      rec.rewinds = stats.rewinds;
    }

    // Stars — use best-ever stats, not just this run
    rec.stars = this._calcStars(par, {
      timeS:   rec.bestTime,
      inkPct:  rec.bestInk,
      rewinds: rec.rewinds,
    });

    this._data.levels[id] = rec;
    this._persist();
    return rec.stars;
  }

  _calcStars(par, stats) {
    if (!par || !par.time) return 1;
    let hits = 0;
    if (stats.timeS   <= par.time)    hits++;
    if (stats.inkPct  <= par.ink)     hits++;
    if (stats.rewinds <= par.rewinds) hits++;
    return hits === 3 ? 3 : hits >= 2 ? 2 : 1;
  }

  // ─── Queries ─────────────────────────────────────────────────
  getRecord(id)       { return this._data.levels[id] ?? null; }
  isCompleted(id)     { return this._data.levels[id]?.completed ?? false; }
  getStars(id)        { return this._data.levels[id]?.stars ?? 0; }
  getCompletedIds()   { return Object.keys(this._data.levels).map(Number).filter(id => this._data.levels[id].completed); }
  getTotalStars()     { return Object.values(this._data.levels).reduce((s, r) => s + (r.stars ?? 0), 0); }

  // ─── Custom levels (Level Editor) ────────────────────────────
  saveCustomLevel(levelConfig) {
    const existing = this._data.customLevels.findIndex(l => l.id === levelConfig.id);
    if (existing >= 0) {
      this._data.customLevels[existing] = levelConfig;
    } else {
      this._data.customLevels.push(levelConfig);
    }
    this._persist();
  }

  getCustomLevels()       { return this._data.customLevels; }

  deleteCustomLevel(id) {
    this._data.customLevels = this._data.customLevels.filter(l => l.id !== id);
    this._persist();
  }

  // ─── Full reset ───────────────────────────────────────────────
  reset() {
    this._data = this._fresh();
    this._persist();
  }
};

// Global singleton
window.Save = new SaveSystem();
