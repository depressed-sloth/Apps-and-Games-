/**
 * BallSkinSystem.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Cosmetic ball skins — unlocked by achievements.
 *
 * SKIN CATALOGUE (8 skins)
 *   default     — always unlocked.  Solid cyan sphere.
 *   fire        — unlocked: first_clear.    Animated flame gradient.
 *   void        — unlocked: ch1_clear.      Black hole / dark matter.
 *   neon        — unlocked: star_15.        Multi-colour neon ring.
 *   ghost       — unlocked: no_rewind_5.    Semi-transparent phased.
 *   electric    — unlocked: used_electric.  Yellow lightning corona.
 *   galaxy      — unlocked: star_30.        Rotating starfield inside.
 *   glitch      — unlocked: all_glitches.   Chromatic aberration effect.
 *
 * PERSISTENCE
 *   Selected skin stored in SettingsManager under key 'ballSkin'.
 *   Falls back to 'default' if skin is not yet unlocked.
 *
 * RENDERING
 *   BallSkinSystem.drawBall(ctx, x, y, r, angle, nowMs, skinId)
 *   Renderer calls this instead of its own _drawBall when a skin is set.
 *   Each skin is a pure canvas 2D draw function — no DOM, no images.
 * ─────────────────────────────────────────────────────────────────
 */
window.BallSkinSystem = class BallSkinSystem {

  // ─── Skin definitions ─────────────────────────────────────────
  static SKINS = [
    {
      id:           'default',
      name:         'CYAN CORE',
      desc:         'The original.',
      unlockAch:    null,   // always available
      previewColor: '#00d4ff',
    },
    {
      id:           'fire',
      name:         'INFERNO',
      desc:         'Unlocked: Complete your first level.',
      unlockAch:    'first_clear',
      previewColor: '#ff6b35',
    },
    {
      id:           'void',
      name:         'VOID SPHERE',
      desc:         'Unlocked: Complete Chapter 1.',
      unlockAch:    'ch1_clear',
      previewColor: '#2d1b69',
    },
    {
      id:           'neon',
      name:         'NEON RING',
      desc:         'Unlocked: Earn 15 stars.',
      unlockAch:    'star_15',
      previewColor: '#a855f7',
    },
    {
      id:           'ghost',
      name:         'GHOST BALL',
      desc:         'Unlocked: Clear 5 levels without rewinding.',
      unlockAch:    'no_rewind_5',
      previewColor: '#4dffee',
    },
    {
      id:           'electric',
      name:         'TESLA',
      desc:         'Unlocked: Use the Electric material.',
      unlockAch:    'used_electric',
      previewColor: '#ffe600',
    },
    {
      id:           'galaxy',
      name:         'GALAXY',
      desc:         'Unlocked: Earn 30 stars.',
      unlockAch:    'star_30',
      previewColor: '#b5ff4d',
    },
    {
      id:           'glitch',
      name:         'GLITCH FORM',
      desc:         'Unlocked: Trigger every glitch type.',
      unlockAch:    'all_glitches',
      previewColor: '#ff2d55',
    },
  ];

  constructor(bus, achievements, settings) {
    this.bus          = bus;
    this.achievements = achievements;
    this.settings     = settings;

    // Current active skin id
    this._active = settings?.get('ballSkin') ?? 'default';

    // Animation time accumulator (ms)
    this._animT = 0;

    // Unlock new skins when achievements fire
    this.bus.on('achievement:unlock', ({ id }) => {
      const skin = BallSkinSystem.SKINS.find(s => s.unlockAch === id);
      if (skin) {
        this.bus.emit('skin:unlocked', { skin });
      }
    });
  }

  // ─── Queries ──────────────────────────────────────────────────
  isUnlocked(skinId) {
    const def = BallSkinSystem.SKINS.find(s => s.id === skinId);
    if (!def) return false;
    if (!def.unlockAch) return true;    // always unlocked
    return this.achievements?.isUnlocked(def.unlockAch) ?? false;
  }

  getActive() { return this._active; }

  setActive(id) {
    if (!this.isUnlocked(id)) return false;
    this._active = id;
    this.settings?.set('ballSkin', id);
    return true;
  }

  getAllWithStatus() {
    return BallSkinSystem.SKINS.map(s => ({
      ...s,
      unlocked: this.isUnlocked(s.id),
      active:   this._active === s.id,
    }));
  }

  // ─── Animation tick (call from _update or renderDynamic) ──────
  tick(dtMs) {
    this._animT += dtMs;
  }

  // ─── Master draw dispatcher ──────────────────────────────────
  /**
   * Draw the ball using the currently active skin.
   * Called by Renderer._drawBall() instead of its default code.
   *
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} x      — ball centre x (canvas space)
   * @param {number} y      — ball centre y
   * @param {number} r      — ball radius (px)
   * @param {number} angle  — rotation angle (radians)
   * @param {boolean} hiQ   — high quality flag from Renderer
   */
  draw(ctx, x, y, r, angle, hiQ) {
    const t = this._animT * 0.001;  // seconds
    const fn = BallSkinSystem._DRAW_FNS[this._active]
            ?? BallSkinSystem._DRAW_FNS['default'];
    ctx.save();
    fn(ctx, x, y, r, angle, t, hiQ);
    ctx.restore();
  }

  // ─── Skin draw functions ──────────────────────────────────────
  static _DRAW_FNS = {

    // ── DEFAULT — solid cyan sphere ───────────────────────────
    default(ctx, x, y, r, angle, t, hi) {
      ctx.translate(x, y);
      ctx.rotate(angle);
      if (hi) { ctx.shadowBlur = 20; ctx.shadowColor = 'rgba(0,212,255,0.7)'; }
      ctx.fillStyle   = '#006699';
      ctx.strokeStyle = '#00d4ff';
      ctx.lineWidth   = 2;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI*2);
      ctx.fill(); ctx.stroke();
      // Specular
      ctx.shadowBlur = 0;
      ctx.fillStyle  = 'rgba(255,255,255,0.30)';
      ctx.beginPath(); ctx.arc(-r*0.27, -r*0.27, r*0.32, 0, Math.PI*2); ctx.fill();
      // Spin line
      ctx.strokeStyle = 'rgba(0,212,255,0.4)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r*0.8, 0); ctx.stroke();
    },

    // ── FIRE — flame gradient with animated shimmer ───────────
    fire(ctx, x, y, r, angle, t, hi) {
      const flicker = 1 + 0.08 * Math.sin(t * 12);
      const grad = ctx.createRadialGradient(x, y-r*0.2, r*0.1, x, y, r*flicker);
      grad.addColorStop(0,   '#fff8f0');
      grad.addColorStop(0.3, '#ffcc00');
      grad.addColorStop(0.6, '#ff6b35');
      grad.addColorStop(1,   '#8b0000');
      if (hi) { ctx.shadowBlur = 22; ctx.shadowColor = '#ff4400'; }
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(x, y, r*flicker, 0, Math.PI*2); ctx.fill();
      // Inner spin for depth
      ctx.strokeStyle = 'rgba(255,200,0,0.5)'; ctx.lineWidth = 1.5;
      ctx.translate(x, y); ctx.rotate(angle);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r*0.75, 0); ctx.stroke();
    },

    // ── VOID — dark sphere with particle accretion ring ────────
    void(ctx, x, y, r, angle, t, hi) {
      // Dark core
      const grad = ctx.createRadialGradient(x-r*0.2, y-r*0.2, 0, x, y, r);
      grad.addColorStop(0,   '#2d1b69');
      grad.addColorStop(0.5, '#1a0d3a');
      grad.addColorStop(1,   '#000008');
      if (hi) { ctx.shadowBlur = 28; ctx.shadowColor = 'rgba(80,0,180,0.7)'; }
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.fill();
      // Accretion ring
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t * 0.8);
      ctx.strokeStyle = 'rgba(168,85,247,0.7)';
      ctx.lineWidth   = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, r*1.35, r*0.35, 0, 0, Math.PI*2);
      ctx.stroke();
      ctx.restore();
      // Stars inside
      if (hi) {
        ctx.save();
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.clip();
        for (let i = 0; i < 6; i++) {
          const sx = x + Math.cos(t*0.3 + i*1.05) * r*0.6;
          const sy = y + Math.sin(t*0.4 + i*0.9)  * r*0.5;
          ctx.fillStyle = `rgba(200,180,255,${0.4 + 0.3*Math.sin(t+i)})`;
          ctx.beginPath(); ctx.arc(sx, sy, 1.2, 0, Math.PI*2); ctx.fill();
        }
        ctx.restore();
      }
    },

    // ── NEON — pulsing multicolour rings ──────────────────────
    neon(ctx, x, y, r, angle, t, hi) {
      const hue = (t * 60) % 360;
      // Outer ring glow
      if (hi) { ctx.shadowBlur = 24; ctx.shadowColor = `hsl(${hue},100%,60%)`; }
      // Core
      ctx.fillStyle = `hsl(${hue},80%,20%)`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.fill();
      // Animated rings
      for (let i = 0; i < 3; i++) {
        const rr   = r * (0.55 + i*0.22);
        const hh   = (hue + i*40) % 360;
        const a    = 0.5 + 0.3 * Math.sin(t*2 + i);
        ctx.strokeStyle = `hsla(${hh},100%,65%,${a})`;
        ctx.lineWidth   = hi ? 2 : 1.5;
        ctx.shadowColor = `hsl(${hh},100%,60%)`;
        ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI*2); ctx.stroke();
      }
      // Rotation marker
      ctx.translate(x, y); ctx.rotate(angle);
      ctx.strokeStyle = `hsl(${hue},100%,75%)`; ctx.lineWidth = 1.5;
      ctx.shadowBlur  = 0;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r*0.7, 0); ctx.stroke();
    },

    // ── GHOST — translucent sphere, hollow core ───────────────
    ghost(ctx, x, y, r, angle, t, hi) {
      const pulse = 0.65 + 0.15 * Math.sin(t * 2.5);
      const grad = ctx.createRadialGradient(x, y, r*0.2, x, y, r);
      grad.addColorStop(0,   `rgba(200,255,255,${pulse*0.2})`);
      grad.addColorStop(0.5, `rgba(77,255,238,${pulse*0.25})`);
      grad.addColorStop(1,   `rgba(0,180,200,${pulse*0.15})`);
      if (hi) { ctx.shadowBlur = 18; ctx.shadowColor = 'rgba(77,255,238,0.5)'; }
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.fill();
      // Hollow ring
      ctx.strokeStyle = `rgba(77,255,238,${pulse})`;
      ctx.lineWidth   = 2;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.stroke();
      // Phase symbols (X lines)
      ctx.translate(x, y); ctx.rotate(angle + t * 0.5);
      ctx.strokeStyle = `rgba(200,255,255,${pulse*0.5})`;
      ctx.lineWidth   = 1;
      for (const a of [0, Math.PI/2]) {
        ctx.beginPath();
        ctx.moveTo(-r*0.55*Math.cos(a), -r*0.55*Math.sin(a));
        ctx.lineTo( r*0.55*Math.cos(a),  r*0.55*Math.sin(a));
        ctx.stroke();
      }
    },

    // ── ELECTRIC — lightning corona ────────────────────────────
    electric(ctx, x, y, r, angle, t, hi) {
      if (hi) { ctx.shadowBlur = 26; ctx.shadowColor = 'rgba(255,230,0,0.8)'; }
      // Core
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0,   '#fffde0');
      grad.addColorStop(0.4, '#ffe600');
      grad.addColorStop(1,   '#cc8800');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.fill();
      // Lightning bolts radiating outward
      ctx.save();
      ctx.translate(x, y);
      const bolts = hi ? 6 : 4;
      for (let i = 0; i < bolts; i++) {
        const bAngle = (i / bolts) * Math.PI*2 + t * 3.5;
        const jagged = r + 4 + 5*Math.sin(t*8 + i*2.1);
        ctx.strokeStyle = `rgba(255,240,80,${0.5 + 0.4*Math.sin(t*5+i)})`;
        ctx.lineWidth   = 1.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(bAngle)*r*0.7, Math.sin(bAngle)*r*0.7);
        ctx.lineTo(Math.cos(bAngle)*jagged, Math.sin(bAngle)*jagged);
        ctx.stroke();
      }
      ctx.restore();
    },

    // ── GALAXY — rotating starfield inside sphere ─────────────
    galaxy(ctx, x, y, r, angle, t, hi) {
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.clip();
      // Deep space bg
      ctx.fillStyle = '#010308'; ctx.fillRect(x-r, y-r, r*2, r*2);
      // Star particles
      const numStars = hi ? 28 : 14;
      for (let i = 0; i < numStars; i++) {
        const orbit  = (i / numStars) * r * 0.88;
        const starA  = (i * 2.399) + t * (0.2 + i * 0.008);
        const sx     = x + Math.cos(starA) * orbit;
        const sy     = y + Math.sin(starA) * orbit * 0.6;
        const bright = 0.4 + 0.5 * Math.sin(t * 1.5 + i);
        const sz     = i % 4 === 0 ? 2 : 1;
        ctx.fillStyle = `rgba(200,220,255,${bright})`;
        ctx.beginPath(); ctx.arc(sx, sy, sz, 0, Math.PI*2); ctx.fill();
      }
      // Nebula core
      const nb = ctx.createRadialGradient(x, y, 0, x, y, r*0.5);
      nb.addColorStop(0,   'rgba(100,80,200,0.3)');
      nb.addColorStop(1,   'rgba(0,0,50,0)');
      ctx.fillStyle = nb; ctx.fillRect(x-r, y-r, r*2, r*2);
      ctx.restore();
      // Outer rim
      if (hi) { ctx.shadowBlur = 18; ctx.shadowColor = 'rgba(120,180,255,0.5)'; }
      ctx.strokeStyle = 'rgba(120,180,255,0.7)';
      ctx.lineWidth   = 2;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.stroke();
    },

    // ── GLITCH — chromatic aberration + digital noise ─────────
    glitch(ctx, x, y, r, angle, t, hi) {
      const jitter  = Math.sin(t * 22) > 0.7 ? (Math.random()-0.5)*4 : 0;
      const jitter2 = Math.sin(t * 17) > 0.6 ? (Math.random()-0.5)*3 : 0;

      const drawChannel = (ox, oy, color, alpha) => {
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = alpha;
        ctx.fillStyle   = color;
        ctx.beginPath();
        ctx.arc(x+ox, y+oy, r, 0, Math.PI*2);
        ctx.fill();
      };

      if (hi) { ctx.shadowBlur = 20; ctx.shadowColor = 'rgba(255,45,85,0.6)'; }
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#1a001a';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.fill();

      drawChannel(-jitter*2.5,  0,          '#ff0044', 0.7);
      drawChannel( jitter2*2.5, 0,          '#00ffcc', 0.7);
      drawChannel( 0,           jitter*1.5, '#4444ff', 0.5);

      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;

      // Scanlines
      if (hi) {
        ctx.save();
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.clip();
        for (let ly = y-r; ly < y+r; ly += 3) {
          ctx.fillStyle = 'rgba(0,0,0,0.18)';
          ctx.fillRect(x-r, ly, r*2, 1);
        }
        ctx.restore();
      }

      // Glitch border
      ctx.strokeStyle = Math.sin(t*15) > 0 ? '#ff2d55' : '#00d4ff';
      ctx.lineWidth   = 2;
      ctx.shadowBlur  = 0;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.stroke();
    },
  };
};

// Expose for Renderer to use
window.BallSkinSystem = window.BallSkinSystem;
