/**
 * UIManager.js
 * Owns ALL DOM manipulation.
 * Listens to bus events → updates DOM.
 * NO button wiring — main.js owns that.
 *
 * Element IDs match index.html exactly.
 */
window.UIManager = class UIManager {

  constructor(bus) {
    this.bus = bus;
    const q = (id) => document.getElementById(id);

    // Screens
    this.screens = {
      menu:        q('screen-menu'),
      levelselect: q('screen-levelselect'),
      game:        q('screen-game'),
    };

    // HUD
    this._inkFill   = q('ink-fill');
    this._inkSheen  = q('ink-sheen');
    this._inkNum    = q('ink-num');
    this._inkTrack  = q('ink-track');
    this._timerEl   = q('timer-val');
    this._levelName = q('hud-level-name');
    this._objText   = q('obj-text');

    // Glitch / AI
    this._glitchAlert = q('glitch-alert');
    this._glitchInner = q('glitch-inner');
    this._aiPanel     = q('ai-panel');
    this._aiBody      = q('ai-body');

    // Overlays
    this._pauseOv = q('overlay-pause');
    this._winOv   = q('overlay-win');
    this._failOv  = q('overlay-fail');
    this._winStats= q('win-stats');
    this._failRsn = q('fail-reason');
    this._winParts= q('win-particles');

    // FPS debug
    this._fpsEl = q('fps-debug');

    // Timer state
    this._timerRunning = false;
    this._timerPaused  = false;
    this._timerStart   = 0;
    this._timerElapsed = 0;
    this._timerLimit   = 0;

    // Timeout handles
    this._glitchTO = null;
    this._aiTO     = null;
    this._aiTypTO  = null;

    // Menu background animation
    this._menuCanvas = q('menu-canvas');
    this._menuCtx    = null;
    this._menuRaf    = null;
    this._menuPts    = [];

    this._initMenuCanvas();
    this._bindBus();
  }

  // ═══════════════════════════════════════════════════════
  //  SCREEN TRANSITIONS
  // ═══════════════════════════════════════════════════════

  /**
   * showScreen — show one .screen div, hide all others.
   * Works with any screen id regardless of whether it is in
   * the static this.screens map — queries DOM dynamically.
   * @param {string} name — the part after "screen-", e.g. "menu", "settings"
   */
  showScreen(name) {
    const targetId = 'screen-' + name;
    document.querySelectorAll('.screen').forEach(el => {
      const isTarget = el.id === targetId;
      if (isTarget) {
        el.style.display = 'flex';
        requestAnimationFrame(() => {
          el.classList.add('vis', 'active');
        });
      } else {
        el.classList.remove('vis', 'active');
        setTimeout(() => {
          if (!el.classList.contains('active')) el.style.display = 'none';
        }, 320);
      }
    });
    name === 'menu' ? this._startMenuAnim() : this._stopMenuAnim();
  }

  // ═══════════════════════════════════════════════════════
  //  LEVEL GRID
  // ═══════════════════════════════════════════════════════

  buildLevelGrid(levels, completedArr, onSelect) {
    const done = new Set(Array.isArray(completedArr) ? completedArr : [...completedArr]);
    const grid = document.getElementById('level-grid');
    grid.innerHTML = '';
    for (const lvl of levels) {
      const card = document.createElement('div');
      card.className = 'level-card' + (done.has(lvl.id) ? ' done' : '');
      card.setAttribute('role', 'listitem');
      card.innerHTML = `
        <div class="level-num">${String(lvl.id).padStart(2,'0')}</div>
        <div class="level-name">${lvl.name}</div>
        <div class="level-diff">${lvl.difficulty}</div>`;
      const go = () => onSelect(lvl.id);
      card.addEventListener('click', go);
      card.addEventListener('touchend', (e) => { e.preventDefault(); go(); }, { passive:false });
      grid.appendChild(card);
    }
  }

  // ═══════════════════════════════════════════════════════
  //  HUD
  // ═══════════════════════════════════════════════════════

  setLevelName(name) { if (this._levelName) this._levelName.textContent = name; }
  setObjective(text) { if (this._objText)   this._objText.textContent   = text; }

  updateInk(ink, max) {
    const pct = max > 0 ? (ink/max)*100 : 0;
    if (this._inkFill) {
      this._inkFill.style.width = pct + '%';
      this._inkFill.className   = 'ink-fill' + (pct<20?' low':pct<45?' mid':'');
    }
    if (this._inkNum)   this._inkNum.textContent = Math.ceil(pct);
    if (this._inkSheen) this._inkSheen.style.display = pct<20 ? 'none' : 'block';
    this._inkTrack?.setAttribute('aria-valuenow', Math.round(pct));
  }

  // ── Timer ──────────────────────────────────────────────
  startTimer(limitS, nowMs) {
    this._timerLimit   = limitS;
    this._timerStart   = nowMs;
    this._timerElapsed = 0;
    this._timerRunning = true;
    this._timerPaused  = false;
    this._renderTimer(0);
  }

  tickTimer(nowMs) {
    if (!this._timerRunning || this._timerPaused) return;
    const s = Math.floor((nowMs - this._timerStart) / 1000);
    if (s === this._timerElapsed) return;
    this._timerElapsed = s;
    this._renderTimer(s);
    if (this._timerLimit > 0 && s >= this._timerLimit) {
      this._timerRunning = false;
      this.bus.emit(EVENTS.TIMER_EXPIRED, {});
    }
  }

  pauseTimer()       { this._timerPaused  = true;  }
  resumeTimer(nowMs) {
    this._timerStart  = nowMs - this._timerElapsed * 1000;
    this._timerPaused = false;
  }
  stopTimer()        { this._timerRunning = false; }
  getElapsedSeconds(){ return this._timerElapsed;  }

  _renderTimer(s) {
    if (!this._timerEl) return;
    this._timerEl.textContent =
      String(Math.floor(s/60)).padStart(2,'0') + ':' + String(s%60).padStart(2,'0');
    this._timerEl.classList.toggle('urgent',
      this._timerLimit > 0 && this._timerLimit - s <= 10);
  }

  // ── Tool button state ──────────────────────────────────
  setActiveTool(tool) {
    const btnD = document.getElementById('tool-draw');
    const btnE = document.getElementById('tool-erase');
    btnD?.classList.toggle('active', tool==='draw');
    btnE?.classList.toggle('active', tool==='erase');
    btnD?.setAttribute('aria-pressed', tool==='draw'  ? 'true':'false');
    btnE?.setAttribute('aria-pressed', tool==='erase' ? 'true':'false');
  }

  // ═══════════════════════════════════════════════════════
  //  GLITCH ALERT
  // ═══════════════════════════════════════════════════════

  showGlitch(msg, durationMs=2400) {
    clearTimeout(this._glitchTO);
    if (this._glitchInner) this._glitchInner.textContent = msg;
    this._glitchAlert?.classList.remove('hidden');
    this._glitchTO = setTimeout(() => this._glitchAlert?.classList.add('hidden'), durationMs);
  }

  // ═══════════════════════════════════════════════════════
  //  AI MESSAGE — typewriter reveal
  // ═══════════════════════════════════════════════════════

  showAIMsg(text, durationMs=5500) {
    clearTimeout(this._aiTO);
    clearInterval(this._aiTypTO);
    this._aiPanel?.classList.remove('hidden');
    if (!this._aiBody) return;
    this._aiBody.textContent = '';
    let i = 0;
    this._aiTypTO = setInterval(() => {
      this._aiBody.textContent = text.slice(0, ++i);
      if (i >= text.length) clearInterval(this._aiTypTO);
    }, 26);
    this._aiTO = setTimeout(() => {
      this._aiPanel?.classList.add('hidden');
      clearInterval(this._aiTypTO);
    }, durationMs);
  }

  // ═══════════════════════════════════════════════════════
  //  OVERLAYS
  // ═══════════════════════════════════════════════════════

  showPause()  { this._pauseOv?.classList.remove('hidden'); }
  hidePause()  { this._pauseOv?.classList.add('hidden');    }
  showWin(stats={}) {
    this._winOv?.classList.remove('hidden');
    const fmt = s => String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
    if (this._winStats) {
      this._winStats.innerHTML =
        `Time: ${fmt(stats.timeS??0)}<br>Ink Used: ${Math.round(stats.inkPct??0)}%<br>Rewinds: ${stats.rewinds??0}`;
    }
    this._spawnParticles();
  }
  showFail(reason='') {
    this._failOv?.classList.remove('hidden');
    if (this._failRsn && reason) this._failRsn.textContent = reason;
  }
  hideAllOverlays() {
    this._pauseOv?.classList.add('hidden');
    this._winOv?.classList.add('hidden');
    this._failOv?.classList.add('hidden');
  }

  // ── Win particles ──────────────────────────────────────
  _spawnParticles() {
    if (!this._winParts) return;
    this._winParts.innerHTML = '';
    const colors = ['#00d4ff','#39ff14','#a855f7','#ffe600','#ff6b35'];
    for (let i=0; i<36; i++) {
      const p   = document.createElement('div');
      p.className = 'wp';
      const col = colors[i%colors.length];
      const dur = (0.7+Math.random()*1.1).toFixed(2);
      const del = (Math.random()*0.45).toFixed(2);
      p.style.cssText = `left:${Math.random()*100}%;bottom:0;background:${col};
        box-shadow:0 0 5px ${col};--wpx:${((Math.random()-.5)*110).toFixed(1)}px;
        animation-duration:${dur}s;animation-delay:${del}s;`;
      this._winParts.appendChild(p);
      setTimeout(() => p.remove(), (parseFloat(dur)+parseFloat(del))*1000+100);
    }
  }

  // ── Rewind flash ───────────────────────────────────────
  flashRewind() {
    const gs = this.screens.game;
    if (!gs) return;
    gs.style.filter = 'hue-rotate(110deg) brightness(1.4)';
    setTimeout(() => { gs.style.filter = ''; }, 300);
  }

  // ── FPS display ────────────────────────────────────────
  updateFPS(fps, ms) {
    if (!this._fpsEl || this._fpsEl.classList.contains('hidden')) return;
    this._fpsEl.textContent = `${fps} fps  ${ms} ms`;
  }

  // ═══════════════════════════════════════════════════════
  //  BUS SUBSCRIPTIONS  (reactions only — no button wiring)
  // ═══════════════════════════════════════════════════════

  _bindBus() {
    const b = this.bus;
    const E = window.EVENTS;

    // Ink
    b.on(E.INK_CHANGE, ({ ink, max }) => this.updateInk(ink, max));

    // Glitch + AI
    b.on(E.GLITCH_START, ({ message }) => { if (message) this.showGlitch(message); });
    b.on(E.AI_MESSAGE,   ({ text })    => this.showAIMsg(text));

    // Rewind
    b.on(E.REWIND_START, () => this.flashRewind());

    // Tool
    b.on(E.UI_TOOL_CHANGE, ({ tool }) => this.setActiveTool(tool));

    // Level start — populate HUD
    b.on(E.LEVEL_START, ({ level }) => {
      this.setLevelName(level.name);
      this.setObjective(level.displayObjective);
      this.updateInk(level.inkBudget, level.inkBudget);
      this.setActiveTool('draw');
      this.startTimer(level.timeLimit, performance.now());
    });

    // Pause / Resume
    b.on(E.UI_PAUSE,  ()         => { this.showPause(); this.pauseTimer(); });
    b.on(E.UI_RESUME, ({ nowMs }) => { this.hidePause(); this.resumeTimer(nowMs ?? performance.now()); });

    // Win / Fail
    b.on(E.LEVEL_WIN,  (stats)        => this.showWin(stats));
    b.on(E.LEVEL_FAIL, ({ reason })   => this.showFail(reason));
  }

  // ═══════════════════════════════════════════════════════
  //  MENU BACKGROUND ANIMATION
  // ═══════════════════════════════════════════════════════

  _initMenuCanvas() {
    if (!this._menuCanvas) return;
    this._menuCtx = this._menuCanvas.getContext('2d');
    this._resizeMenuCanvas();
    window.addEventListener('resize', () => this._resizeMenuCanvas(), { passive:true });
  }

  _resizeMenuCanvas() {
    if (!this._menuCanvas) return;
    this._menuCanvas.width  = this._menuCanvas.offsetWidth  || window.innerWidth;
    this._menuCanvas.height = this._menuCanvas.offsetHeight || window.innerHeight;
    this._seedMenu();
  }

  _seedMenu() {
    const W = this._menuCanvas?.width  || 400;
    const H = this._menuCanvas?.height || 700;
    this._menuPts = Array.from({ length:55 }, () => ({
      x:  Math.random()*W, y: Math.random()*H,
      vx: (Math.random()-.5)*.35, vy: (Math.random()-.5)*.35,
      a:  Math.random(), r: Math.random()*1.8+.5,
    }));
  }

  _startMenuAnim() {
    if (this._menuRaf) return;
    const tick = () => { this._drawMenu(); this._menuRaf = requestAnimationFrame(tick); };
    this._menuRaf = requestAnimationFrame(tick);
  }

  _stopMenuAnim() {
    if (this._menuRaf) cancelAnimationFrame(this._menuRaf);
    this._menuRaf = null;
  }

  _drawMenu() {
    const ctx = this._menuCtx;
    const mc  = this._menuCanvas;
    if (!ctx || !mc) return;
    const W = mc.width, H = mc.height;

    ctx.fillStyle = 'rgba(8,12,20,0.22)';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(0,212,255,0.035)';
    ctx.lineWidth   = 0.5;
    ctx.beginPath();
    for (let x=0; x<=W; x+=60) { ctx.moveTo(x,0); ctx.lineTo(x,H); }
    for (let y=0; y<=H; y+=60) { ctx.moveTo(0,y); ctx.lineTo(W,y); }
    ctx.stroke();

    for (const p of this._menuPts) {
      p.x+=p.vx; p.y+=p.vy;
      if (p.x<0) p.x=W; if (p.x>W) p.x=0;
      if (p.y<0) p.y=H; if (p.y>H) p.y=0;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI*2);
      ctx.fillStyle   = `rgba(0,212,255,${p.a*.65})`;
      ctx.shadowBlur  = 6; ctx.shadowColor = '#00d4ff';
      ctx.fill();
      ctx.shadowBlur  = 0;
    }

    ctx.lineWidth = 0.4;
    for (let i=0; i<this._menuPts.length; i++) {
      for (let j=i+1; j<this._menuPts.length; j++) {
        const a=this._menuPts[i], b=this._menuPts[j];
        const d = Math.hypot(a.x-b.x, a.y-b.y);
        if (d < 115) {
          ctx.globalAlpha = (1-d/115)*.2;
          ctx.strokeStyle = '#00d4ff';
          ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
  }
};
