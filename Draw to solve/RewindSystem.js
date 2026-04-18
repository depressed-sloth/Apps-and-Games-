/**
 * RewindSystem.js  v2.3
 * Records physics snapshots and restores a past state on demand.
 *
 * UPDATED IN v2.3
 *   snapshot now delegates to PhysicsManager.snapshot() which
 *   includes gravityX and gravityY — wind state is correctly restored.
 */
window.RewindSystem = class RewindSystem {

  static MAX_SNAPS  = 64;
  static RECORD_MS  = 80;   // ≈ 12 Hz
  static STEPS_BACK = 32;   // ≈ 2.6 s

  constructor(bus, physicsManager) {
    this.bus     = bus;
    this.physics = physicsManager;

    this._buf        = [];
    this._lastRecMs  = 0;
    this.isRewinding = false;

    this.bus.on(EVENTS.REWIND_END, () => { this.isRewinding = false; });
  }

  reset() {
    this._buf        = [];
    this._lastRecMs  = 0;
    this.isRewinding = false;
  }

  record(nowMs) {
    if (this.isRewinding) return;
    if (nowMs - this._lastRecMs < RewindSystem.RECORD_MS) return;
    this._lastRecMs = nowMs;

    // PhysicsManager.snapshot() now returns { bodies, gravityX, gravityY }
    const snap = {
      physics: this.physics.snapshot(),
      drawn: this.physics.drawnBodies.map(d => ({
        id:       d.id,
        points:   d.points,
        material: d.material,
      })),
    };

    this._buf.push(snap);
    if (this._buf.length > RewindSystem.MAX_SNAPS) this._buf.shift();
  }

  canRewind() { return !this.isRewinding && this._buf.length >= 2; }

  rewind() {
    if (!this.canRewind()) return false;
    this.isRewinding = true;
    this.bus.emit(EVENTS.REWIND_START, {});

    const stepsBack = Math.min(RewindSystem.STEPS_BACK, this._buf.length - 1);
    const targetIdx = this._buf.length - 1 - stepsBack;
    const snap      = this._buf[Math.max(0, targetIdx)];

    // PhysicsManager.restore() now handles gravityX/Y from snapshot
    this.physics.restore(snap.physics);

    // Restore drawn bodies
    this._restoreDrawn(snap);

    this._buf = this._buf.slice(0, targetIdx + 1);

    setTimeout(() => {
      this.bus.emit(EVENTS.REWIND_END, {});
    }, 350);

    return true;
  }

  _restoreDrawn(snap) {
    const snapIds    = new Set(snap.drawn.map(d => d.id));
    const currentIds = new Set(this.physics.drawnBodies.map(d => d.id));

    for (const id of currentIds) {
      if (!snapIds.has(id)) this.physics.removeDrawnById(id);
    }

    for (const dp of snap.drawn) {
      if (!currentIds.has(dp.id)) {
        // Pass the original ID so future snapshots can match it
        this.physics.addDrawnPath(dp.points, dp.material, dp.id);
      }
    }
  }
};
