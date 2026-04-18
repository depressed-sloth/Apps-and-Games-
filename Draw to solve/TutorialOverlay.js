/**
 * TutorialOverlay.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Multi-step interactive tutorial shown on first launch.
 *
 * STEPS  (6 cards, swipeable left/right or tapped through)
 *   1. WELCOME   — intro to the game concept, animated ball
 *   2. DRAW      — tap-drag to draw lines (animated finger hint)
 *   3. PHYSICS   — drawn lines fall and move with gravity
 *   4. GOAL      — guide the ball into the green circle
 *   5. TOOLS     — erase tool, rewind, material picker
 *   6. GLITCHES  — reality glitches will challenge you
 *
 * PERSISTENCE
 *   localStorage key 'dr_tutorial_seen'
 *   Set to '1' after the tutorial is dismissed.
 *
 * PUBLIC API
 *   _hasSeen()          → bool    (called from main.js _startLevel)
 *   show(onClose, force) → void   (pause physics before calling)
 *
 * INTEGRATION (main.js already has this wired)
 *   if (levelConfig.id === 1 && !G.tutorial._hasSeen()) {
 *     _goState(GameState.PLAYING);
 *     G.loop.pause();
 *     G.tutorial.show(() => G.loop.resume());
 *   }
 *
 *   From pause menu:
 *   G.tutorial.show(callback, true ← force re-show)
 * ─────────────────────────────────────────────────────────────────
 */
window.TutorialOverlay = class TutorialOverlay {

  static SAVE_KEY = 'dr_tutorial_seen';

  // ── Step definitions ─────────────────────────────────────────
  static STEPS = [
    {
      icon: '🎮',
      title: 'WELCOME TO\nDRAWN REALITY',
      body:  'A physics puzzle game where YOUR DRAWINGS are the solution. Draw lines, ramps, and walls to guide the ball.',
      hint:  null,
      anim:  'ball',
    },
    {
      icon: '✏️',
      title: 'DRAW LINES',
      body:  'TAP AND DRAG on the game canvas to draw. Your lines become real physics objects that fall, stack, and roll.',
      hint:  'Try swiping your finger across the screen now',
      anim:  'draw',
    },
    {
      icon: '🎯',
      title: 'REACH THE GOAL',
      body:  'Guide the cyan ball into the glowing GREEN CIRCLE. Build ramps, funnels, or anything that works!',
      hint:  'The goal pulses green — you can\'t miss it',
      anim:  'goal',
    },
    {
      icon: '🧰',
      title: 'YOUR TOOLS',
      body:  'ERASE — remove lines you\'ve drawn.\nREWIND — roll back time.\nMATERIAL — change line properties (bouncy, sticky, heavy…)',
      hint:  'Check the toolbar at the bottom',
      anim:  'tools',
    },
    {
      icon: '⚡',
      title: 'REALITY GLITCHES',
      body:  'Physics won\'t always behave. GLITCHES will flip gravity, delete your work, or change time. Adapt.',
      hint:  'The AI is not your friend',
      anim:  'glitch',
    },
    {
      icon: '🚀',
      title: 'YOU\'RE READY',
      body:  'Bend reality. Complete all 20 levels. Earn stars. Unlock skins. Good luck — you\'ll need it.',
      hint:  null,
      anim:  'ready',
    },
  ];

  constructor(bus) {
    this.bus        = bus;
    this._step      = 0;
    this._onClose   = null;
    this._animFrame = null;
    this._el        = null;

    this._injectCSS();
    this._buildDOM();
  }

  // ─── Persistence ─────────────────────────────────────────────
  _hasSeen()  { return localStorage.getItem(TutorialOverlay.SAVE_KEY) === '1'; }
  _markSeen() { try { localStorage.setItem(TutorialOverlay.SAVE_KEY, '1'); } catch {} }

  // ─── Public API ──────────────────────────────────────────────
  /**
   * @param {Function} onClose — called when tutorial dismisses
   * @param {boolean}  force   — show even if already seen (pause menu replay)
   */
  show(onClose = null, force = false) {
    if (this._hasSeen() && !force) { onClose?.(); return; }
    this._onClose = onClose;
    this._step    = 0;
    this._render();
    this._el.classList.remove('hidden');
    // Animate in
    requestAnimationFrame(() => this._el.classList.add('visible'));
    this._startAnim();
  }

  // ─── DOM ─────────────────────────────────────────────────────
  _buildDOM() {
    if (document.getElementById('tutorial-overlay')) return;

    const el = document.createElement('div');
    el.id    = 'tutorial-overlay';
    el.className = 'hidden';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Tutorial');
    el.innerHTML = `
      <div class="tut-backdrop"></div>
      <div class="tut-card" id="tut-card">

        <!-- Animated canvas (step illustration) -->
        <canvas id="tut-canvas" width="280" height="120" aria-hidden="true"></canvas>

        <!-- Step icon -->
        <div class="tut-icon" id="tut-icon" aria-hidden="true"></div>

        <!-- Content -->
        <div class="tut-title" id="tut-title"></div>
        <div class="tut-body"  id="tut-body"></div>
        <div class="tut-hint"  id="tut-hint"></div>

        <!-- Dot indicators -->
        <div class="tut-dots" id="tut-dots" aria-hidden="true"></div>

        <!-- Navigation -->
        <div class="tut-nav">
          <button class="tut-btn tut-back"  id="tut-back" aria-label="Previous step">◀</button>
          <button class="tut-btn tut-next"  id="tut-next" aria-label="Next step">NEXT ▶</button>
          <button class="tut-btn tut-skip"  id="tut-skip" aria-label="Skip tutorial">SKIP</button>
        </div>
      </div>
    `;

    const container = document.getElementById('game-container') ?? document.body;
    container.appendChild(el);
    this._el     = el;
    this._canvas = document.getElementById('tut-canvas');
    this._ctx    = this._canvas?.getContext('2d');

    this._bindNav();
  }

  _bindNav() {
    document.getElementById('tut-next')?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      this._advance(1);
    });
    document.getElementById('tut-back')?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      this._advance(-1);
    });
    document.getElementById('tut-skip')?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      this._dismiss();
    });

    // Swipe support
    let startX = 0;
    this._el.addEventListener('pointerdown', (e) => { startX = e.clientX; }, { passive: true });
    this._el.addEventListener('pointerup',   (e) => {
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 50) this._advance(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  _advance(dir) {
    const next = this._step + dir;
    if (next < 0) return;
    if (next >= TutorialOverlay.STEPS.length) { this._dismiss(); return; }
    this._step = next;
    this._animCard();
    this._render();
    this._startAnim();
  }

  // ── Card flip animation ───────────────────────────────────────
  _animCard() {
    const card = document.getElementById('tut-card');
    if (!card) return;
    card.classList.add('flip');
    setTimeout(() => card.classList.remove('flip'), 300);
  }

  // ── Populate DOM for current step ────────────────────────────
  _render() {
    const step   = TutorialOverlay.STEPS[this._step];
    const total  = TutorialOverlay.STEPS.length;
    const isLast = this._step === total - 1;

    const set = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text ?? '';
    };

    set('tut-icon',  step.icon);
    set('tut-title', step.title);
    set('tut-body',  step.body);
    set('tut-hint',  step.hint ?? '');

    // Dots
    const dotsEl = document.getElementById('tut-dots');
    if (dotsEl) {
      dotsEl.innerHTML = Array.from({ length: total }, (_, i) =>
        `<span class="tut-dot${i === this._step ? ' active' : ''}"></span>`
      ).join('');
    }

    // Back button visibility
    const back = document.getElementById('tut-back');
    if (back) back.style.visibility = this._step === 0 ? 'hidden' : 'visible';

    // Next button label
    const next = document.getElementById('tut-next');
    if (next) next.textContent = isLast ? 'PLAY ▶' : 'NEXT ▶';

    // Hint visibility
    const hint = document.getElementById('tut-hint');
    if (hint) hint.style.opacity = step.hint ? '1' : '0';
  }

  // ── Dismiss ──────────────────────────────────────────────────
  _dismiss() {
    this._markSeen();
    cancelAnimationFrame(this._animFrame);
    this._el.classList.remove('visible');
    setTimeout(() => {
      this._el.classList.add('hidden');
      this._onClose?.();
      this._onClose = null;
    }, 350);
  }

  // ─── Step illustrations (canvas animations) ───────────────────
  _startAnim() {
    cancelAnimationFrame(this._animFrame);
    if (!this._ctx) return;
    const step = TutorialOverlay.STEPS[this._step];
    this._animT = 0;
    const tick  = () => {
      this._animT += 0.016;
      this._drawAnim(step.anim, this._animT);
      this._animFrame = requestAnimationFrame(tick);
    };
    tick();
  }

  _drawAnim(type, t) {
    const ctx = this._ctx;
    const W   = this._canvas.width;
    const H   = this._canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Shared dark background
    ctx.fillStyle = 'rgba(8,12,20,0.7)';
    ctx.fillRect(0, 0, W, H);

    switch (type) {
      case 'ball':   this._animBall(ctx, W, H, t);   break;
      case 'draw':   this._animDraw(ctx, W, H, t);   break;
      case 'goal':   this._animGoal(ctx, W, H, t);   break;
      case 'tools':  this._animTools(ctx, W, H, t);  break;
      case 'glitch': this._animGlitch(ctx, W, H, t); break;
      case 'ready':  this._animReady(ctx, W, H, t);  break;
    }
  }

  // Ball bouncing across a ramp
  _animBall(ctx, W, H, t) {
    // Ramp
    ctx.strokeStyle = '#00d4ff'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(30, H*0.75); ctx.lineTo(W*0.6, H*0.45); ctx.stroke();
    // Floor
    ctx.strokeStyle = 'rgba(0,212,255,0.3)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, H*0.85); ctx.lineTo(W, H*0.85); ctx.stroke();
    // Goal
    ctx.strokeStyle = '#39ff14'; ctx.lineWidth = 2;
    ctx.shadowBlur = 10; ctx.shadowColor = '#39ff14';
    ctx.beginPath(); ctx.arc(W*0.82, H*0.65, 18, 0, Math.PI*2); ctx.stroke();
    ctx.shadowBlur = 0;
    // Ball rolling down ramp
    const progress = (Math.sin(t * 1.2) + 1) / 2;   // 0→1 oscillating
    const bx = 30 + (W*0.6 - 30) * progress + (W*0.82 - W*0.6) * Math.max(0, progress*2 - 1);
    const by = H*0.75 - (H*0.75 - H*0.45) * Math.min(1, progress*2);
    ctx.fillStyle   = '#006699';
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth   = 2;
    ctx.shadowBlur  = 12; ctx.shadowColor = '#00d4ff';
    ctx.beginPath(); ctx.arc(bx, by - 10, 10, 0, Math.PI*2);
    ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Animated finger drawing a line
  _animDraw(ctx, W, H, t) {
    const cycle = t % 2.8;   // 0→2.8s per loop
    const prog  = Math.min(1, cycle / 1.8);   // line grows
    const x0 = W*0.15, y0 = H*0.6;
    const x1 = W*0.80, y1 = H*0.35;
    // Drawn line so far
    ctx.strokeStyle = '#00d4ffa0'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.shadowBlur = 12; ctx.shadowColor = '#00d4ff';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + (x1-x0)*prog, y0 + (y1-y0)*prog);
    ctx.stroke();
    ctx.shadowBlur = 0;
    // Finger cursor
    const fx = x0 + (x1-x0)*prog;
    const fy = y0 + (y1-y0)*prog;
    if (cycle < 1.8) {
      ctx.font = '22px serif';
      ctx.textAlign = 'center';
      ctx.globalAlpha = 0.9;
      ctx.fillText('👆', fx + 14, fy - 8);
      ctx.globalAlpha = 1;
    }
    // Ripple start
    if (cycle < 0.3) {
      const r = cycle * 80;
      ctx.strokeStyle = `rgba(0,212,255,${1-cycle/0.3})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x0, y0, r, 0, Math.PI*2); ctx.stroke();
    }
    // Label
    this._label(ctx, W/2, H*0.18, 'DRAG TO DRAW');
  }

  // Ball rolling into goal
  _animGoal(ctx, W, H, t) {
    // Platform
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(20, H*0.65, W*0.45, 8);
    // Goal pulse
    const pulse = Math.abs(Math.sin(t * 2));
    const gr = 22 + pulse * 5;
    ctx.strokeStyle = `rgba(57,255,20,${0.7 + pulse * 0.3})`;
    ctx.lineWidth = 2;
    ctx.shadowBlur = 16; ctx.shadowColor = '#39ff14';
    ctx.beginPath(); ctx.arc(W*0.78, H*0.52, gr, 0, Math.PI*2); ctx.stroke();
    ctx.fillStyle = `rgba(57,255,20,${0.15 + pulse * 0.12})`;
    ctx.beginPath(); ctx.arc(W*0.78, H*0.52, gr, 0, Math.PI*2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#39ff14'; ctx.font = 'bold 9px Orbitron,monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('GOAL', W*0.78, H*0.52);
    // Ball approaching
    const bx = 40 + (W*0.72 - 40) * ((Math.sin(t * 0.8 - Math.PI/2) + 1) / 2);
    const by = H*0.58;
    ctx.fillStyle = '#006699'; ctx.strokeStyle = '#00d4ff'; ctx.lineWidth = 2;
    ctx.shadowBlur = 12; ctx.shadowColor = '#00d4ff';
    ctx.beginPath(); ctx.arc(bx, by, 11, 0, Math.PI*2); ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Toolbar icons
  _animTools(ctx, W, H, t) {
    const tools = [
      { icon: '✏️', label: 'DRAW',    x: W*0.18, col: '#00d4ff' },
      { icon: '✕',  label: 'ERASE',   x: W*0.40, col: '#ff6b35' },
      { icon: '↩️', label: 'REWIND',  x: W*0.62, col: '#a855f7' },
      { icon: '⬛', label: 'MATERIAL',x: W*0.84, col: '#ffe600' },
    ];
    tools.forEach((tool, i) => {
      const highlight = Math.floor(t * 0.8) % tools.length === i;
      const alpha     = highlight ? 1 : 0.5;
      // Button bg
      ctx.fillStyle   = highlight ? tool.col + '30' : 'rgba(255,255,255,0.04)';
      ctx.strokeStyle = highlight ? tool.col : 'rgba(255,255,255,0.12)';
      ctx.lineWidth   = highlight ? 1.5 : 1;
      if (highlight) { ctx.shadowBlur = 10; ctx.shadowColor = tool.col; }
      const bw = 44, bh = 50;
      ctx.beginPath();
      ctx.roundRect(tool.x - bw/2, H*0.25, bw, bh, 4);
      ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 0;
      // Icon
      ctx.globalAlpha = alpha;
      ctx.font = '18px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(tool.icon, tool.x, H*0.25 + 18);
      // Label
      ctx.font = '7px Orbitron,monospace';
      ctx.fillStyle = tool.col;
      ctx.fillText(tool.label, tool.x, H*0.25 + 40);
      ctx.globalAlpha = 1;
    });
  }

  // Glitch overlay effect
  _animGlitch(ctx, W, H, t) {
    // Base ball
    ctx.fillStyle = '#006699'; ctx.strokeStyle = '#00d4ff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(W/2, H/2, 16, 0, Math.PI*2); ctx.fill(); ctx.stroke();
    // Chromatic aberration pulse (every ~1.5s)
    const phase = t % 1.5;
    if (phase < 0.4) {
      const ji = (Math.random() - 0.5) * 6 * (1 - phase/0.4);
      const drawChan = (ox, col, a) => {
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = a;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(W/2 + ox + ji, H/2, 16, 0, Math.PI*2); ctx.fill();
      };
      drawChan(-4, '#ff0044', 0.65);
      drawChan( 4, '#00ffcc', 0.65);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    // Scanlines
    for (let ly = 0; ly < H; ly += 3) {
      ctx.fillStyle = 'rgba(0,0,0,0.15)';
      ctx.fillRect(0, ly, W, 1);
    }
    // Glitch lines
    const numLines = Math.floor(Math.sin(t * 7) * 3 + 3);
    for (let i = 0; i < numLines; i++) {
      const ly = Math.random() * H;
      ctx.fillStyle = `rgba(0,212,255,${Math.random() * 0.2})`;
      ctx.fillRect(0, ly, W, Math.random() * 3 + 1);
    }
    // Warning text
    if (Math.sin(t * 4) > 0) {
      this._label(ctx, W/2, H*0.14, '⚡ REALITY UNSTABLE ⚡', '#ff2d55');
    }
  }

  // Stars flying out on ready screen
  _animReady(ctx, W, H, t) {
    // Central glow
    const grad = ctx.createRadialGradient(W/2, H/2, 0, W/2, H/2, 55);
    grad.addColorStop(0,   `rgba(0,212,255,${0.3 + 0.1*Math.sin(t*2)})`);
    grad.addColorStop(1,   'rgba(0,212,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    // Stars orbiting
    const starCount = 8;
    for (let i = 0; i < starCount; i++) {
      const angle  = (i / starCount) * Math.PI * 2 + t * 0.9;
      const orbit  = 38 + Math.sin(t * 1.5 + i) * 6;
      const sx     = W/2 + Math.cos(angle) * orbit;
      const sy     = H/2 + Math.sin(angle) * orbit * 0.55;
      const bright = 0.5 + 0.5 * Math.sin(t * 2 + i * 0.8);
      ctx.fillStyle = i % 2 === 0
        ? `rgba(255,230,0,${bright})`
        : `rgba(57,255,20,${bright})`;
      ctx.font = '14px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('★', sx, sy);
    }
    // Central ball
    ctx.fillStyle = '#006699'; ctx.strokeStyle = '#00d4ff'; ctx.lineWidth = 2;
    ctx.shadowBlur = 18; ctx.shadowColor = '#00d4ff';
    ctx.beginPath(); ctx.arc(W/2, H/2, 18, 0, Math.PI*2); ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0;
    this._label(ctx, W/2, H*0.12, 'LET\'S GO!');
  }

  // Helper: centred label text
  _label(ctx, x, y, text, color = '#00d4ff') {
    ctx.save();
    ctx.font        = '8px Orbitron,monospace';
    ctx.textAlign   = 'center';
    ctx.textBaseline= 'middle';
    ctx.fillStyle   = color;
    ctx.globalAlpha = 0.85;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  // ─── CSS ─────────────────────────────────────────────────────
  _injectCSS() {
    if (document.getElementById('tut-css')) return;
    const s = document.createElement('style');
    s.id = 'tut-css';
    s.textContent = `
/* ── Tutorial overlay ────────────────────────────────── */
#tutorial-overlay {
  position: absolute;
  inset: 0;
  z-index: 400;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(8, 12, 20, 0.88);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  opacity: 0;
  transition: opacity 0.35s ease;
  touch-action: none;
}
#tutorial-overlay.visible { opacity: 1; }
#tutorial-overlay.hidden  { display: none !important; }

/* ── Card ─────────────────────────────────────────────── */
.tut-card {
  background: rgba(13, 18, 32, 0.98);
  border: 1px solid rgba(0, 212, 255, 0.35);
  border-top: 2px solid #00d4ff;
  width: min(320px, 92vw);
  padding: 0 0 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0;
  position: relative;
  overflow: hidden;
  box-shadow: 0 0 40px rgba(0, 212, 255, 0.12);
  transition: transform 0.28s ease, opacity 0.28s ease;
}
.tut-card.flip {
  transform: scale(0.94) rotateY(6deg);
  opacity: 0.6;
}

/* ── Illustration canvas ──────────────────────────────── */
#tut-canvas {
  width: 100%;
  height: 120px;
  display: block;
  border-bottom: 1px solid rgba(0, 212, 255, 0.15);
  flex-shrink: 0;
}

/* ── Icon ─────────────────────────────────────────────── */
.tut-icon {
  font-size: 32px;
  margin: 18px 0 6px;
  filter: drop-shadow(0 0 8px rgba(0, 212, 255, 0.5));
  line-height: 1;
}

/* ── Title ────────────────────────────────────────────── */
.tut-title {
  font-family: 'Orbitron', monospace;
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 2px;
  color: #00d4ff;
  text-align: center;
  padding: 0 20px;
  white-space: pre-line;
  text-shadow: 0 0 14px rgba(0, 212, 255, 0.4);
  line-height: 1.4;
}

/* ── Body ─────────────────────────────────────────────── */
.tut-body {
  font-family: 'Share Tech Mono', monospace;
  font-size: 12px;
  color: #a0aec0;
  text-align: center;
  padding: 10px 24px 0;
  line-height: 1.65;
  white-space: pre-line;
  min-height: 54px;
}

/* ── Hint ─────────────────────────────────────────────── */
.tut-hint {
  font-family: 'Share Tech Mono', monospace;
  font-size: 10px;
  color: rgba(168, 85, 247, 0.8);
  text-align: center;
  padding: 6px 24px 0;
  min-height: 18px;
  transition: opacity 0.3s;
}

/* ── Dots ─────────────────────────────────────────────── */
.tut-dots {
  display: flex;
  gap: 6px;
  margin: 14px 0 0;
}
.tut-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: rgba(0, 212, 255, 0.25);
  transition: background 0.25s;
}
.tut-dot.active {
  background: #00d4ff;
  box-shadow: 0 0 6px #00d4ff;
}

/* ── Nav ──────────────────────────────────────────────── */
.tut-nav {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 16px;
  padding: 0 20px;
  width: 100%;
  box-sizing: border-box;
}
.tut-btn {
  font-family: 'Orbitron', monospace;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 2px;
  padding: 10px 16px;
  border: 1.5px solid rgba(0, 212, 255, 0.4);
  background: none;
  color: #00d4ff;
  cursor: pointer;
  border-radius: 3px;
  transition: all 0.18s;
  outline: none;
  -webkit-appearance: none;
}
.tut-btn:hover, .tut-btn:active {
  background: rgba(0, 212, 255, 0.1);
  box-shadow: 0 0 10px rgba(0, 212, 255, 0.25);
}
.tut-next { flex: 1; }
.tut-back {
  border-color: rgba(0, 212, 255, 0.2);
  color: rgba(0, 212, 255, 0.5);
  padding: 10px 12px;
}
.tut-skip {
  border-color: rgba(74, 85, 104, 0.5);
  color: #4a5568;
  font-size: 9px;
  padding: 10px 12px;
}
.tut-skip:hover { border-color: #4a5568; color: #718096; }
    `;
    document.head.appendChild(s);
  }
};
