/**
 * Level1Tutorial.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Contextual, in-level tutorial that runs DURING level 1 gameplay.
 * Distinct from TutorialOverlay (the 6-card intro slideshow that
 * runs BEFORE level 1 starts). This one teaches by doing.
 *
 * STEP SEQUENCE
 * ─────────────
 *   0  BALL SPOTLIGHT    Physics paused. Dark vignette with hole at
 *                        ball. "Meet your ball" tooltip + GOT IT.
 *
 *   1  GOAL SPOTLIGHT    Physics paused. Dark vignette shifts to goal.
 *                        "Reach the goal" tooltip + GOT IT.
 *
 *   2  DRAW HINT         Physics resumes. No vignette. Pulsing ring
 *                        on the DRAW button. Animated dashed-line
 *                        shows the optimal ramp path. Tooltip: "Draw
 *                        a ramp". Auto-advances on DRAW_BEGIN.
 *
 *   3  DRAWING BANNER    User is drawing. Small banner: "Nice!..."
 *                        Auto-advances on DRAW_END (if entry exists).
 *
 *   4  WATCH BANNER      Ball rolling. "Watch the physics! ⚡"
 *                        Auto-finishes on BALL_IN_GOAL or 14 s.
 *
 * PERSISTENCE
 *   localStorage key  'dr_l1tut_done'
 *   Set to '1' after ball reaches goal so tutorial never repeats.
 *   NOT set on fail/quit — tutorial runs again on retry.
 *
 * INTEGRATION
 *   Instantiated in main.js bootstrap:
 *     G.level1Tutorial = new Level1Tutorial(G.bus);
 *   Self-activates on LEVEL_START where level.id === 1.
 *
 * Z-INDEX STACK
 *   hint canvas  255  — sits above game canvas (z2), below tooltip
 *   overlay      250  — spotlight vignette
 *   tooltip/ring 260  — interactive cards and button ring
 *   (AchievementToast 300, TutorialOverlay 400 — both above us)
 * ─────────────────────────────────────────────────────────────────
 */
window.Level1Tutorial = class Level1Tutorial {

  static SAVE_KEY = 'dr_l1tut_done';

  // Suggested ramp for level 1 in fractional coords (0–1).
  // Starts near the ledge, clears the blocker (yF=0.52), lands
  // just above the basket opening at x=0.76.
  static RAMP_PTS = [
    { xF: 0.12, yF: 0.47 },
    { xF: 0.73, yF: 0.50 },
  ];

  constructor(bus) {
    this.bus      = bus;
    this._active  = false;
    this._step    = -1;
    this._stepTO  = null;   // clearTimeout handle
    this._hintRaf = null;   // hint canvas RAF handle
    this._hintT   = 0;      // hint animation clock (seconds)

    // DOM elements — built once, reused
    this._overlay    = null;  // spotlight vignette
    this._tooltip    = null;  // floating card (steps 0, 1, 2)
    this._ring       = null;  // pulsing ring around DRAW button
    this._banner     = null;  // small status banner (steps 3, 4)
    this._hintCanvas = null;  // draw-path animation canvas

    this._injectCSS();
    this._buildDOM();
    this._bindBus();
  }

  // ─── Persistence ─────────────────────────────────────────────
  _hasDone()  { return localStorage.getItem(Level1Tutorial.SAVE_KEY) === '1'; }
  _markDone() {
    try { localStorage.setItem(Level1Tutorial.SAVE_KEY, '1'); } catch {}
  }

  // ─── Bus wiring ───────────────────────────────────────────────
  _bindBus() {
    const E = window.EVENTS;

    // Activate on level 1 start (every time until tutorial is completed)
    this.bus.on(E.LEVEL_START, ({ level }) => {
      this._teardown();   // clean up any previous run
      if (level.id !== 1 || this._hasDone()) return;
      // Delay so TutorialOverlay intro slides can appear first.
      // By 700 ms, intro is already rendering over us — we sit
      // quietly below it (z-index 250 < 400) until slides dismiss.
      this._stepTO = setTimeout(() => this._begin(), 700);
    });

    // Impatient player draws before reaching step 2 → skip ahead
    this.bus.on(E.DRAW_BEGIN, () => {
      if (!this._active) return;
      if (this._step < 2) { this._goStep(2); return; }
      if (this._step === 2) this._goStep(3);
    });

    // Drawing finished with a real entry → watch physics
    this.bus.on(E.DRAW_END, ({ entry }) => {
      if (this._active && this._step === 3 && entry) this._goStep(4);
    });

    // Ball reached goal — tutorial complete!
    this.bus.on(E.BALL_IN_GOAL, () => {
      if (this._active) this._finish();
    });

    // Level failed / state changed while tutorial active — clean up
    // but do NOT mark done so it re-runs on next attempt.
    this.bus.on(E.LEVEL_FAIL, () => {
      if (this._active) this._teardown();
    });
    this.bus.on(E.GAME_STATE_CHANGE, ({ to }) => {
      if (this._active && to !== 'PLAYING') this._teardown();
    });
  }

  // ─── Lifecycle ────────────────────────────────────────────────
  _begin() {
    if (!window.G?.physics?.ballBody) return;
    this._active = true;
    this._show();
    this._goStep(0);
  }

  /** Central step router. Clears all previous step UI before switching. */
  _goStep(n) {
    clearTimeout(this._stepTO);
    this._step = n;

    // Reset everything cleanly
    this._clearSpotlight();
    this._clearRing();
    this._clearHint();
    this._hideBanner();
    this._tooltipEl.classList.remove('l1t-visible');

    switch (n) {
      case 0: this._stepBall();     break;
      case 1: this._stepGoal();     break;
      case 2: this._stepDraw();     break;
      case 3: this._stepDrawing();  break;
      case 4: this._stepWatching(); break;
    }
  }

  _finish() {
    this._markDone();
    this._teardown();
  }

  /** Tear down everything. Does NOT mark done — used for fail/quit. */
  _teardown() {
    clearTimeout(this._stepTO);
    this._active = false;
    this._step   = -1;
    this._clearHint();
    // Resume physics if we had paused it
    this._resumePhysics();
    this._hide();
  }

  // ─── Physics pause helpers ────────────────────────────────────
  // Steps 0 and 1 pause physics so the ball stays put while
  // the player reads. Physics resumes at step 2.
  _pausePhysics()  { window.G?.loop?.pause?.(); }
  _resumePhysics() { window.G?.loop?.resume?.(); }

  // ══════════════════════════════════════════════════════════════
  //  STEP IMPLEMENTATIONS
  // ══════════════════════════════════════════════════════════════

  // ── Step 0: Ball spotlight ────────────────────────────────────
  _stepBall() {
    this._pausePhysics();

    const pos = this._ballScreen();
    const r   = this._scaledRadius(16);

    this._setSpotlight(pos.x, pos.y, r + 8, r + 34);

    // Position tooltip below the ball, clamped to viewport
    const tx = pos.x;
    const ty = pos.y + r + 44;

    this._showTooltip(tx, ty, '🎯', 'MEET YOUR BALL',
      'This cyan sphere needs your help. Your job is to guide it into the glowing green goal.',
      'GOT IT ▶', () => this._goStep(1),
    );
  }

  // ── Step 1: Goal spotlight ────────────────────────────────────
  _stepGoal() {
    // Physics stays paused

    const pos = this._goalScreen();
    const r   = this._scaledRadius(28);

    this._setSpotlight(pos.x, pos.y, r + 6, r + 32);

    // Position tooltip above goal so it doesn't cover the basket
    const tx = pos.x;
    const ty = pos.y - r - 120;

    this._showTooltip(tx, ty, '🟢', 'THE GOAL',
      'Draw lines to create a ramp that rolls the ball into this basket.',
      'GOT IT ▶', () => this._goStep(2),
    );
  }

  // ── Step 2: Draw hint ─────────────────────────────────────────
  _stepDraw() {
    this._resumePhysics();

    // No dark overlay — keep full game visible so the ramp hint reads clearly
    this._overlay.style.background = 'transparent';

    // Pulse ring around the DRAW button
    const btn = document.getElementById('tool-draw');
    if (btn) this._setRing(btn);

    // Tooltip near top of game area, out of the ramp zone
    const gameTop = this._gameCanvasRect().top;
    const cx      = window.innerWidth / 2;
    const ty      = gameTop + 14;

    this._showTooltip(cx, ty, '✏️', 'DRAW A RAMP',
      'Tap DRAW in the toolbar, then drag across the screen to draw a ramp.\nFollow the dashed guide below.',
      null, null,   // no button — auto-advances on DRAW_BEGIN
    );

    // Animated dashed-line showing the optimal path
    this._startHintAnim();
  }

  // ── Step 3: Drawing in progress ───────────────────────────────
  _stepDrawing() {
    this._showBanner('Nice! Keep dragging to finish your line... ✏️');
  }

  // ── Step 4: Physics running ───────────────────────────────────
  _stepWatching() {
    this._showBanner('Watch the physics! ⚡');
    // Safety timeout — finish if ball never reaches goal
    this._stepTO = setTimeout(() => {
      if (this._active && this._step === 4) this._finish();
    }, 14000);
  }

  // ══════════════════════════════════════════════════════════════
  //  SPOTLIGHT  (dark vignette with circular cutout)
  // ══════════════════════════════════════════════════════════════

  /**
   * @param {number} screenX  — centre x in viewport pixels
   * @param {number} screenY  — centre y in viewport pixels
   * @param {number} inner    — transparent radius (px)
   * @param {number} outer    — fully dark radius (px)
   */
  _setSpotlight(screenX, screenY, inner, outer) {
    const cont = document.getElementById('game-container');
    const cr   = cont?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const cx   = Math.round(screenX - cr.left);
    const cy   = Math.round(screenY - cr.top);

    this._overlay.style.pointerEvents = 'none';
    this._overlay.style.background    =
      `radial-gradient(circle at ${cx}px ${cy}px, ` +
      `transparent 0%, transparent ${inner}px, ` +
      `rgba(0,0,0,0.82) ${outer}px)`;
  }

  _clearSpotlight() {
    this._overlay.style.background    = 'transparent';
    this._overlay.style.pointerEvents = 'none';
  }

  // ══════════════════════════════════════════════════════════════
  //  TOOLTIP CARD
  // ══════════════════════════════════════════════════════════════

  /**
   * @param {number}        screenX   — desired tooltip centre x
   * @param {number}        screenY   — desired tooltip top y
   * @param {string}        icon
   * @param {string}        title
   * @param {string}        body
   * @param {string|null}   btnLabel  — null = no button (hint-type step)
   * @param {Function|null} btnCb
   */
  _showTooltip(screenX, screenY, icon, title, body, btnLabel, btnCb) {
    const el  = this._tooltipEl;
    const PAD = 14;
    const TW  = Math.min(290, window.innerWidth - PAD * 2);

    el.querySelector('.l1t-tip-icon').textContent  = icon  ?? '';
    el.querySelector('.l1t-tip-title').textContent = title ?? '';
    el.querySelector('.l1t-tip-body').textContent  = body  ?? '';

    const btn = el.querySelector('.l1t-tip-btn');
    if (btnLabel && btnCb) {
      btn.textContent = btnLabel;
      btn.style.display = 'block';
      btn.onclick = (e) => { e.stopPropagation(); btnCb(); };
    } else {
      btn.style.display = 'none';
      btn.onclick = null;
    }

    // Clamp position to stay within viewport
    let left = screenX - TW / 2;
    let top  = screenY;

    left = Math.max(PAD, Math.min(left, window.innerWidth  - TW - PAD));
    top  = Math.max(PAD, Math.min(top,  window.innerHeight - 200));

    el.style.left  = left + 'px';
    el.style.top   = top  + 'px';
    el.style.width = TW   + 'px';

    requestAnimationFrame(() => el.classList.add('l1t-visible'));
  }

  // ══════════════════════════════════════════════════════════════
  //  BUTTON RING  (pulsing border around DRAW toolbar button)
  // ══════════════════════════════════════════════════════════════

  _setRing(btnEl) {
    const rect = btnEl.getBoundingClientRect();
    const r    = this._ring;
    r.style.left   = (rect.left   - 5) + 'px';
    r.style.top    = (rect.top    - 5) + 'px';
    r.style.width  = (rect.width  + 10) + 'px';
    r.style.height = (rect.height + 10) + 'px';
    r.style.display = 'block';
  }

  _clearRing() { this._ring.style.display = 'none'; }

  // ══════════════════════════════════════════════════════════════
  //  BANNER  (small floating status strip, steps 3–4)
  // ══════════════════════════════════════════════════════════════

  _showBanner(text) {
    this._banner.textContent = text;
    this._banner.style.display = 'block';
    requestAnimationFrame(() => this._banner.classList.add('l1t-visible'));
  }

  _hideBanner() {
    this._banner.classList.remove('l1t-visible');
    // Hide after transition so it doesn't flash on next show
    setTimeout(() => {
      if (!this._banner.classList.contains('l1t-visible')) {
        this._banner.style.display = 'none';
      }
    }, 320);
  }

  // ══════════════════════════════════════════════════════════════
  //  DRAW-HINT CANVAS  (step 2)
  //  Animated dashed line showing the optimal ramp path.
  // ══════════════════════════════════════════════════════════════

  _startHintAnim() {
    const gameCanvas = document.getElementById('game-canvas');
    if (!gameCanvas) return;

    const hc     = this._hintCanvas;
    const cRect  = this._gameCanvasRect();
    const contR  = document.getElementById('game-container')
                     .getBoundingClientRect();

    // Position hint canvas exactly over the game canvas
    hc.style.left   = (cRect.left - contR.left) + 'px';
    hc.style.top    = (cRect.top  - contR.top)  + 'px';
    hc.style.width  = cRect.width  + 'px';
    hc.style.height = cRect.height + 'px';
    hc.width        = Math.round(cRect.width);
    hc.height       = Math.round(cRect.height);
    hc.style.display = 'block';

    const ctx    = hc.getContext('2d');
    const W      = window.G?.renderer?.W ?? cRect.width;
    const H      = window.G?.renderer?.H ?? cRect.height;
    const scaleX = cRect.width  / W;
    const scaleY = cRect.height / H;

    // Convert fractional ramp points → canvas CSS pixels
    const pts = Level1Tutorial.RAMP_PTS.map(p => ({
      x: p.xF * W * scaleX,
      y: p.yF * H * scaleY,
    }));

    this._hintT = 0;

    const tick = () => {
      if (this._step !== 2) {
        // Step changed — stop and clear
        ctx.clearRect(0, 0, hc.width, hc.height);
        return;
      }

      this._hintT += 0.016;
      ctx.clearRect(0, 0, hc.width, hc.height);

      const x1 = pts[0].x, y1 = pts[0].y;
      const x2 = pts[1].x, y2 = pts[1].y;
      const pulse = (Math.sin(this._hintT * 1.9) + 1) * 0.5;  // 0→1

      // ── Soft glow under the dashed line ──────────────────────
      ctx.save();
      ctx.lineCap   = 'round';
      ctx.lineWidth = 22;
      ctx.strokeStyle = `rgba(0,212,255,${0.06 + pulse * 0.05})`;
      ctx.shadowBlur  = 0;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();

      // ── Marching-ants dashed ramp line ────────────────────────
      ctx.save();
      ctx.lineCap        = 'round';
      ctx.lineWidth      = 8;
      ctx.strokeStyle    = `rgba(0,212,255,${0.38 + pulse * 0.28})`;
      ctx.shadowBlur     = 18;
      ctx.shadowColor    = '#00d4ff';
      ctx.setLineDash([18, 11]);
      ctx.lineDashOffset = -(this._hintT * 38 % 29);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();

      // ── Start dot ─────────────────────────────────────────────
      ctx.save();
      const dotR = 6 + pulse * 3;
      ctx.beginPath(); ctx.arc(x1, y1, dotR, 0, Math.PI * 2);
      ctx.fillStyle   = `rgba(0,212,255,${0.55 + pulse * 0.35})`;
      ctx.shadowBlur  = 14;
      ctx.shadowColor = '#00d4ff';
      ctx.fill();
      ctx.restore();

      // ── End arrowhead ─────────────────────────────────────────
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const aLen = 14 + pulse * 4;
      ctx.save();
      ctx.translate(x2, y2);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-aLen, -aLen * 0.45);
      ctx.lineTo(-aLen * 0.6, 0);
      ctx.lineTo(-aLen, aLen * 0.45);
      ctx.closePath();
      ctx.fillStyle   = `rgba(0,212,255,${0.6 + pulse * 0.3})`;
      ctx.shadowBlur  = 12;
      ctx.shadowColor = '#00d4ff';
      ctx.fill();
      ctx.restore();

      // ── Moving finger emoji along the path ───────────────────
      const fp = (this._hintT * 0.38) % 1;   // 0→1 along path, loops
      const fx = x1 + (x2 - x1) * fp;
      const fy = y1 + (y2 - y1) * fp;
      const fontSize = Math.max(18, Math.min(28, cRect.width * 0.065));
      ctx.save();
      ctx.font         = `${fontSize}px serif`;
      ctx.textAlign    = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha  = 0.88;
      ctx.fillText('👆', fx + fontSize * 0.6, fy - fontSize * 0.55);
      ctx.restore();

      // ── "DRAW A RAMP HERE" label ──────────────────────────────
      const midX = (x1 + x2) * 0.5;
      const midY = (y1 + y2) * 0.5 - 28;
      const labelAlpha = 0.65 + pulse * 0.25;
      ctx.save();
      // Pill background
      const labelW = 160, labelH = 18;
      ctx.fillStyle = `rgba(8,12,20,${0.6 + pulse * 0.15})`;
      ctx.beginPath();
      ctx.roundRect(midX - labelW / 2, midY - labelH / 2, labelW, labelH, 4);
      ctx.fill();
      // Label text
      ctx.font         = 'bold 9px Orbitron, monospace';
      ctx.fillStyle    = `rgba(0,212,255,${labelAlpha})`;
      ctx.textAlign    = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowBlur   = 8;
      ctx.shadowColor  = 'rgba(0,212,255,0.5)';
      ctx.fillText('DRAW A RAMP HERE', midX, midY);
      ctx.restore();

      this._hintRaf = requestAnimationFrame(tick);
    };

    this._hintRaf = requestAnimationFrame(tick);
  }

  _clearHint() {
    if (this._hintRaf) {
      cancelAnimationFrame(this._hintRaf);
      this._hintRaf = null;
    }
    if (this._hintCanvas) {
      const ctx = this._hintCanvas.getContext('2d');
      ctx.clearRect(0, 0, this._hintCanvas.width, this._hintCanvas.height);
      this._hintCanvas.style.display = 'none';
    }
  }

  // ══════════════════════════════════════════════════════════════
  //  COORDINATE HELPERS
  // ══════════════════════════════════════════════════════════════

  /** Convert physics/CSS-pixel canvas coordinates → viewport screen coords */
  _canvasToScreen(physX, physY) {
    const rect = this._gameCanvasRect();
    const W    = window.G?.renderer?.W ?? rect.width;
    const H    = window.G?.renderer?.H ?? rect.height;
    return {
      x: rect.left + physX * (rect.width  / W),
      y: rect.top  + physY * (rect.height / H),
    };
  }

  /** Live ball body position → screen coords */
  _ballScreen() {
    const b = window.G?.physics?.ballBody;
    if (b) return this._canvasToScreen(b.position.x, b.position.y);
    // Fallback to level config start position
    const lv = window.G?.levelConfig;
    const W  = window.G?.renderer?.W ?? window.innerWidth;
    const H  = window.G?.renderer?.H ?? window.innerHeight;
    return this._canvasToScreen(
      (lv?.ball?.xF ?? 0.10) * W,
      (lv?.ball?.yF ?? 0.38) * H,
    );
  }

  /** Goal position (static) → screen coords */
  _goalScreen() {
    const lv = window.G?.levelConfig;
    const W  = window.G?.renderer?.W ?? window.innerWidth;
    const H  = window.G?.renderer?.H ?? window.innerHeight;
    return this._canvasToScreen(
      (lv?.goal?.xF ?? 0.83) * W,
      (lv?.goal?.yF ?? 0.60) * H,
    );
  }

  /**
   * Scale a physics-space radius to screen pixels.
   * The game canvas CSS width equals renderer.W (1:1 before DPR),
   * so we just apply the CSS scale ratio.
   */
  _scaledRadius(physR) {
    const rect = this._gameCanvasRect();
    const W    = window.G?.renderer?.W ?? rect.width;
    return physR * (rect.width / W);
  }

  _gameCanvasRect() {
    const c = document.getElementById('game-canvas');
    return c?.getBoundingClientRect() ?? { left: 0, top: 52, width: window.innerWidth, height: window.innerHeight - 122 };
  }

  // ══════════════════════════════════════════════════════════════
  //  SHOW / HIDE all tutorial DOM
  // ══════════════════════════════════════════════════════════════

  _show() {
    this._overlay.style.display = 'block';
  }

  _hide() {
    this._overlay.style.display    = 'none';
    this._overlay.style.background = 'transparent';
    this._tooltipEl.classList.remove('l1t-visible');
    this._clearRing();
    this._hideBanner();
    this._clearHint();
  }

  // ══════════════════════════════════════════════════════════════
  //  DOM BUILD
  // ══════════════════════════════════════════════════════════════

  _buildDOM() {
    if (document.getElementById('l1t-overlay')) return;  // already built

    const cont = document.getElementById('game-container') ?? document.body;

    // ── Vignette overlay (behind tooltip) ─────────────────────
    this._overlay = this._el('div', 'l1t-overlay');
    cont.appendChild(this._overlay);

    // ── Tooltip card ──────────────────────────────────────────
    this._tooltipEl = this._el('div', 'l1t-tooltip');
    this._tooltipEl.innerHTML = `
      <div class="l1t-tip-icon"></div>
      <div class="l1t-tip-title"></div>
      <div class="l1t-tip-body"></div>
      <button class="l1t-tip-btn" type="button">GOT IT ▶</button>
    `;
    cont.appendChild(this._tooltipEl);

    // ── Pulsing ring (attached to body so it overlays toolbar) ─
    this._ring = this._el('div', 'l1t-ring');
    document.body.appendChild(this._ring);

    // ── Status banner ─────────────────────────────────────────
    this._banner = this._el('div', 'l1t-banner');
    cont.appendChild(this._banner);

    // ── Draw-hint canvas ──────────────────────────────────────
    this._hintCanvas = this._el('canvas', 'l1t-hint-canvas');
    cont.appendChild(this._hintCanvas);

    this._hide();
  }

  /** Small helper — create an element with an id */
  _el(tag, id) {
    const el = document.createElement(tag);
    el.id = id;
    return el;
  }

  // ══════════════════════════════════════════════════════════════
  //  CSS
  // ══════════════════════════════════════════════════════════════

  _injectCSS() {
    if (document.getElementById('l1t-css')) return;
    const s = document.createElement('style');
    s.id = 'l1t-css';
    s.textContent = `

/* ════════════════════════════════════════════════
   LEVEL 1 TUTORIAL
════════════════════════════════════════════════ */

/* ── Spotlight vignette ──────────────────────── */
#l1t-overlay {
  position: absolute;
  inset: 0;
  z-index: 250;
  pointer-events: none;
  background: transparent;
  /* Smooth transition when spotlight shifts between ball ↔ goal */
  transition: background 0.55s cubic-bezier(0.4, 0, 0.2, 1);
}

/* ── Tooltip card ────────────────────────────── */
#l1t-tooltip {
  position: fixed;
  z-index: 260;
  pointer-events: auto;

  background: rgba(10, 14, 26, 0.97);
  border: 1px solid rgba(0, 212, 255, 0.40);
  border-top: 2px solid #00d4ff;
  padding: 14px 16px 14px;

  box-shadow:
    0 0 0 1px rgba(0,212,255,0.08),
    0 0 32px rgba(0,212,255,0.16),
    0 8px 32px rgba(0,0,0,0.60);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);

  /* Entry animation */
  opacity: 0;
  transform: translateY(8px) scale(0.98);
  transition:
    opacity  0.28s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}
#l1t-tooltip.l1t-visible {
  opacity: 1;
  transform: translateY(0) scale(1);
}

.l1t-tip-icon {
  font-size: 24px;
  margin-bottom: 6px;
  display: block;
  filter: drop-shadow(0 0 8px rgba(0,212,255,0.55));
}
.l1t-tip-title {
  font-family: 'Orbitron', monospace;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 2.5px;
  color: #00d4ff;
  text-shadow: 0 0 10px rgba(0,212,255,0.40);
  margin-bottom: 7px;
}
.l1t-tip-body {
  font-family: 'Share Tech Mono', monospace;
  font-size: 11.5px;
  color: #94a3b8;
  line-height: 1.65;
  white-space: pre-line;
  margin-bottom: 12px;
}
.l1t-tip-btn {
  display: block;
  width: 100%;
  font-family: 'Orbitron', monospace;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 2px;
  padding: 10px 14px;
  background: rgba(0, 212, 255, 0.10);
  border: 1.5px solid #00d4ff;
  color: #00d4ff;
  cursor: pointer;
  border-radius: 3px;
  transition:
    background 0.15s ease,
    box-shadow  0.15s ease;
  outline: none;
  -webkit-appearance: none;
}
.l1t-tip-btn:hover,
.l1t-tip-btn:active {
  background: rgba(0, 212, 255, 0.20);
  box-shadow: 0 0 14px rgba(0, 212, 255, 0.35);
}

/* ── Draw button ring ─────────────────────────── */
#l1t-ring {
  position: fixed;
  z-index: 260;
  pointer-events: none;
  border: 2.5px solid #00d4ff;
  border-radius: 6px;
  background: rgba(0, 212, 255, 0.06);
  /* Pulsing outward glow */
  animation: l1t-ring-pulse 1.15s ease-out infinite;
}
@keyframes l1t-ring-pulse {
  0%   {
    box-shadow: 0 0 0 0    rgba(0,212,255,0.75),
                0 0 8px 0  rgba(0,212,255,0.20);
  }
  65%  {
    box-shadow: 0 0 0 9px  rgba(0,212,255,0.10),
                0 0 8px 0  rgba(0,212,255,0.20);
  }
  100% {
    box-shadow: 0 0 0 13px rgba(0,212,255,0),
                0 0 8px 0  rgba(0,212,255,0.20);
  }
}

/* ── Status banner (steps 3–4) ───────────────── */
#l1t-banner {
  position: absolute;
  /* Centred just below the HUD */
  top: 58px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 260;
  pointer-events: none;

  font-family: 'Orbitron', monospace;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 2px;
  color: #00d4ff;
  white-space: nowrap;

  background: rgba(10, 14, 26, 0.90);
  border: 1px solid rgba(0, 212, 255, 0.30);
  border-radius: 3px;
  padding: 7px 20px;
  box-shadow: 0 0 18px rgba(0, 212, 255, 0.12);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);

  opacity: 0;
  transition: opacity 0.30s ease;
}
#l1t-banner.l1t-visible {
  opacity: 1;
}

/* ── Draw-hint canvas ────────────────────────── */
#l1t-hint-canvas {
  position: absolute;
  z-index: 255;
  pointer-events: none;
}

    `;
    document.head.appendChild(s);
  }
};
