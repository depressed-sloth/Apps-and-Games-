/**
 * GoalSystem.js
 * ─────────────────────────────────────────────────────────────────
 * Win-condition evaluation system. Supports multiple goal types:
 *   • 'touch'   — ball touches goal sensor (default, Matter.js collision)
 *   • 'balance' — ball stays on platform for duration
 *   • 'zone'    — visit all zones in order
 *   • 'survive' — survive for duration without dying
 *   • 'destroy' — knock down target object
 * ─────────────────────────────────────────────────────────────────
 */
window.GoalSystem = class GoalSystem {

  constructor(bus, physics) {
    this.bus     = bus;
    this.physics = physics;
  }

  init(levelConfig, W, H) {
    this.type   = levelConfig.goalType ?? 'touch';
    this._cfg   = levelConfig.goalConfig ?? {};
    this._zones = [];
    this._timer = 0;
    this._done  = false;

    if (this.type === 'zone') {
      const defs = levelConfig.goalZones ?? [levelConfig.goal];
      this._zones = defs.map((z, i) => ({
        x: z.xF * W, y: z.yF * H, r: z.radius ?? 28,
        activated: false, order: i,
      }));
    }
  }

  update(physics, dt) {
    if (this._done) return;
    const ball = physics.ballBody;
    if (!ball) return;

    switch (this.type) {
      case 'touch':   break;   // Matter.js collision handles this

      case 'balance': {
        const plat = physics.levelBodies.find(b => b._levelObj?.label === 'balance_platform');
        if (!plat) break;
        const above   = ball.position.y < plat.position.y - 5;
        const settled = Math.hypot(ball.velocity.x, ball.velocity.y) < 1.2;
        if (above && settled) {
          this._timer += dt;
          const needed = this._cfg.duration ?? 3000;
          this.bus.emit('goal:progress', { pct: this._timer / needed });
          if (this._timer >= needed) this._win();
        } else {
          this._timer = 0;
        }
        break;
      }

      case 'zone': {
        const { x, y } = ball.position;
        const next = this._zones.find(z => !z.activated);
        if (!next) break;
        if (Math.hypot(x - next.x, y - next.y) <= next.r) {
          next.activated = true;
          const left = this._zones.filter(z => !z.activated).length;
          this.bus.emit('goal:zoneActivated', { remaining: left });
          if (left === 0) this._win();
        }
        break;
      }

      case 'survive': {
        this._timer += dt;
        const needed = this._cfg.duration ?? 8000;
        this.bus.emit('goal:progress', { pct: this._timer / needed });
        if (this._timer >= needed) this._win();
        break;
      }

      case 'destroy': {
        const target = physics.levelBodies.find(b => b._levelObj?.label === 'destroy_target');
        if (!target) { this._win(); break; }   // already erased
        const toppled = Math.abs(target.angularVelocity) > 0.4
                     || Math.abs(target.velocity.x) > 4;
        if (toppled) this._win();
        break;
      }
    }
  }

  _win() {
    this._done = true;
    this.bus.emit(window.EVENTS.BALL_IN_GOAL, {});
  }
};