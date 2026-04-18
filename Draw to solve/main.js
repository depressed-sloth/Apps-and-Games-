/**
 * main.js — Game Orchestrator  v2.3
 * ─────────────────────────────────────────────────────────────────
 * CHANGES FROM v2.2
 *   • Handles 'glitch:ink_restore' event → G.draw.restoreInk()
 *   • Syncs GlitchSystem.drawingDisabled → G.draw.setEnabled()
 *     each physics step so drawing_disabled glitch works
 *   • Wind indicator passed to Renderer on render
 *   • Level star count updated for 20 levels
 * ─────────────────────────────────────────────────────────────────
 */

const GameState = Object.freeze({
  MENU: 'MENU', LEVEL_SELECT: 'LEVEL_SELECT',
  PLAYING: 'PLAYING', PAUSED: 'PAUSED', WIN: 'WIN', FAIL: 'FAIL',
  EDITOR: 'EDITOR',
  ACHIEVEMENTS: 'ACHIEVEMENTS',
  SETTINGS:     'SETTINGS',
  SKINS:        'SKINS',
});

const G = window.G = {
  state: GameState.MENU,
  levelId: 1,
  levelConfig: null,
  rewindCount: 0,

  bus: null, audio: null, music: null, physics: null, input: null,
  draw: null, glitch: null, rewind: null, renderer: null,
  ui: null, loop: null, editor: null,

  staticCanvas: null, dynamicCanvas: null,

  _testingLevel: false,
  _preTestState: null,

  // Sentinel to prevent double setEnabled calls after rewind
  _rewindEndThisTick: false,

  // Systems v2.4+
  achievements: null,
  haptics:      null,
  tutorial:     null,
  settings:     null,
  skins:        null,
  replay:       null,
  debug:        null,
  cap:          null,
  goalSystem:   null,
  solutionTracker: null,
};

// ─── Bootstrap ────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  G.staticCanvas  = document.getElementById('game-canvas-static');
  G.dynamicCanvas = document.getElementById('game-canvas');

  G.bus     = new EventEmitter();
  G.audio   = new AudioSystem(G.bus);
  G.music   = window.Music;
  G.renderer= new Renderer(G.staticCanvas, G.dynamicCanvas);

  G.physics = new PhysicsManager(G.bus);
  G.input   = new InputManager(G.dynamicCanvas);
  G.draw    = new DrawingManager(G.bus, G.input, G.physics);
  G.goalSystem = new GoalSystem(G.bus, G.physics);
  G.solutionTracker = new SolutionTracker(G.bus);
  G.glitch  = new GlitchSystem(G.bus, G.physics);
  G.rewind  = new RewindSystem(G.bus, G.physics);

  G.ui      = new UIManager(G.bus);
  G.editor  = new LevelEditor(G.bus, G.dynamicCanvas);

  // v2.4 systems
  G.achievements   = new AchievementSystem(G.bus);
  G.haptics        = new HapticManager(G.bus);
  G.tutorial       = new TutorialOverlay(G.bus);
  G.level1Tutorial = new Level1Tutorial(G.bus);  // in-level contextual tutorial
  new AchievementToast(G.bus);   // self-contained, no ref needed

  G.settings  = new SettingsManager(G.bus);
  G.replay    = new SolutionReplay(G.bus);
  // BallSkinSystem needs achievements + settings — both ready now
  G.skins     = new BallSkinSystem(G.bus, G.achievements, G.settings);
  G.debug     = new DebugConsole(G.bus);
  G.cap       = new CapacitorBridge(G.bus);
  // Minimap is a global singleton (window.minimap)

  G.loop = new GameLoop({
    onUpdate:  _update,
    onRender:  _render,
    onMeasure: ({ fps, ms }) => G.ui.updateFPS(fps, ms),
  });

  _wireBusEvents();
  _wireButtons();
  _resizeCanvas();
  window.addEventListener('resize', _debounce(_resizeCanvas, 180), { passive: true });
  document.addEventListener('pointerdown', _unlockAudio, { once: true, passive: true });
  _goState(GameState.MENU);
});

function _unlockAudio() {
  G.audio.bootstrap();
  if (G.audio.ctx && G.audio.master && !G.music.ctx) {
    G.music.attach(G.audio.ctx, G.audio.master);
    // Apply persisted audio volumes now that AudioContext exists
    G.settings.applyAll();
    // Native init (safe to call multiple times)
    G.cap?.init?.();
    G.cap?.applySafeAreaInsets?.();
  }
}

// ─── State machine ────────────────────────────────────────────────
function _goState(next) {
  const prev = G.state;
  G.state    = next;
  G.bus.emit(EVENTS.GAME_STATE_CHANGE, { from: prev, to: next });

  switch (next) {
    case GameState.MENU:
      G.loop.stop();
      G.draw.setEnabled(false);
      G.ui.hideAllOverlays();
      G.replay?.stopPlayback?.();
      G.ui.showScreen('menu');
      _updateMenuStars();
      if (G.music.ctx) G.music.crossfadeTo('calm');
      break;

    case GameState.LEVEL_SELECT:
      G.loop.stop();
      G.ui.showScreen('levelselect');
      _buildFullLevelGrid();
      break;

    case GameState.PLAYING:
      G.draw.setEnabled(true);
      G.ui.hideAllOverlays();
      G.replay?.stopPlayback?.();
      G.ui.showScreen('game');
      G.loop.start();
      break;

    case GameState.PAUSED:
      G.loop.stop();
      G.draw.setEnabled(false);
      if (G.levelConfig) _renderFrame(0);
      G.bus.emit(EVENTS.UI_PAUSE, {});
      if (G.music.ctx) G.music.setMuted(true);
      break;

    case GameState.WIN:
      G.loop.stop();
      G.draw.setEnabled(false);
      G.ui.stopTimer();
      _handleWin();
      break;

    case GameState.FAIL:
      G.loop.stop();
      G.draw.setEnabled(false);
      G.ui.stopTimer();
      G.bus.emit(EVENTS.LEVEL_FAIL, { reason: 'The reality collapsed. Try again.' });
      break;

    case GameState.EDITOR:
      G.loop.stop();
      G.draw.setEnabled(false);
      G.ui.showScreen('game');
      G.editor.open(null);
      break;

    case 'ACHIEVEMENTS':
      G.loop.stop();
      _buildAchievementsScreen();
      G.ui.showScreen('achievements');
      break;

    case 'SETTINGS':
      G.loop.stop();
      if (!document.getElementById('settings-body').children.length) {
        G.settings.buildScreen(document.getElementById('settings-body'));
      }
      G.ui.showScreen('settings');
      break;

    case 'SKINS':
      G.loop.stop();
      _buildSkinsScreen();
      G.ui.showScreen('skins');
      break;
  }
}

// ─── Win handler ──────────────────────────────────────────────────
function _handleWin() {
  const stats = {
    timeS:   G.ui.getElapsedSeconds(),
    inkPct:  Math.round((1 - G.draw.getInkFrac()) * 100),
    rewinds: G.rewindCount,
  };

  // Snapshot BEFORE recordCompletion changes the flag
  const wasFirstClear = !window.Save.isCompleted(G.levelId);

  let stars = 1;
  if (G.levelConfig?.par) {
    stars = window.Save.recordCompletion(G.levelConfig, stats);
  } else {
    window.Save.recordCompletion({ id: G.levelId, par: null }, stats);
  }
  G.bus.emit(EVENTS.LEVEL_WIN, { ...stats, stars, wasFirstClear });
  _showWinStars(stars);

  // Play back the successful solution
  setTimeout(() => G.replay.play(), 800);
  // Maybe prompt for a native app review (level 5 milestone)
  G.cap?.maybeRequestReview?.();
}

function _showWinStars(stars) {
  const el = document.getElementById('win-stars');
  if (!el) return;
  el.innerHTML = '';
  for (let i = 1; i <= 3; i++) {
    const s = document.createElement('span');
    s.textContent = '★';
    s.className   = i <= stars ? 'star-on' : 'star-off';
    if (i <= stars) s.style.animationDelay = ((i-1) * 0.18) + 's';
    el.appendChild(s);
  }
}

function _updateMenuStars() {
  const el    = document.getElementById('menu-stars');
  const total = window.Save.getTotalStars();
  const max   = window.LEVELS.length * 3;
  if (el) el.textContent = `⭐ ${total} / ${max}`;
}

// ─── Level start ──────────────────────────────────────────────────
function _startLevel(levelConfig) {
  if (!levelConfig) { console.warn('[main] Invalid level config'); return; }

  G.levelId     = levelConfig.id;
  G.levelConfig = levelConfig;
  G.rewindCount = 0;

  _resizeCanvas();
  _unlockAudio();

  G.physics.clearAll();
  G.physics.init(levelConfig, G.renderer.W, G.renderer.H);
  G.goalSystem.init(levelConfig, G.renderer.W, G.renderer.H);
  G.solutionTracker.reset();
  G.renderer.renderStatic(levelConfig);
  G.renderer.clearParticles();

  G.draw.setEnabled(true);
  G.draw.resetInk(levelConfig.inkBudget);
  G.draw.setTool('draw');

  const now = performance.now();
  G.glitch.start(levelConfig, now);
  G.rewind.reset();
  G.loop.resume();

  if (G.music.ctx) {
    G.music.setMuted(false);
    G.music.crossfadeTo(levelConfig.id);
  }

  // Start solution recording
  G.replay.start(levelConfig, G.renderer.W, G.renderer.H);
  // Prepare minimap level geometry
  window.minimap?.prepareLevel?.(levelConfig, G.renderer.W, G.renderer.H);

  G.bus.emit(EVENTS.LEVEL_START, { level: levelConfig });

  // Show tutorial on very first play (level 1 only, first time)
  if (levelConfig.id === 1 && !G.tutorial._hasSeen()) {
    // Start playing but pause physics while tutorial shows
    _goState(GameState.PLAYING);
    G.loop.pause();
    G.tutorial.show(() => G.loop.resume());
  } else {
    _goState(GameState.PLAYING);
  }
}

// ─── Level grid ───────────────────────────────────────────────────
function _buildFullLevelGrid() {
  const grid = document.getElementById('level-grid');
  grid.innerHTML = '';

  // Chapter 1 header
  const ch1Header = document.createElement('div');
  ch1Header.className = 'ls-chapter-header';
  ch1Header.textContent = 'CHAPTER 1 — THE AWAKENING';
  grid.appendChild(ch1Header);

  let ch2Added = false;

  for (const lvl of window.LEVELS) {
    // Insert Chapter 2 header before level 11
    if (lvl.id === 11 && !ch2Added) {
      ch2Added = true;
      const ch2Header = document.createElement('div');
      ch2Header.className = 'ls-chapter-header ch2';
      ch2Header.textContent = 'CHAPTER 2 — THE COLLAPSE';
      grid.appendChild(ch2Header);
    }
    const rec   = window.Save.getRecord(lvl.id);
    const stars = rec?.stars ?? 0;
    const card  = document.createElement('div');
    card.className = 'level-card' + (rec?.completed ? ' done' : '');
    card.setAttribute('role', 'listitem');

    const starsHtml = [1,2,3].map(i =>
      `<span class="${i<=stars?'lc-star-on':'lc-star-off'}">★</span>`
    ).join('');
    const bestStr = rec?.bestTime != null
      ? `<div class="lc-best${rec.bestTime <= (lvl.par?.time ?? 9999) ? ' good' : ''}">⏱ ${_fmtTime(rec.bestTime)}</div>`
      : '';

    // Highlight Chapter 2 levels
    const ch2 = lvl.id >= 11 ? ' level-card-ch2' : '';
    card.className += ch2;

    card.innerHTML = `
      <div class="level-num">${String(lvl.id).padStart(2,'0')}</div>
      <div class="level-name">${lvl.name}</div>
      <div class="level-diff">${lvl.difficulty}</div>
      <div class="lc-stars">${starsHtml}</div>
      ${rec?.completed ? '<span class="lc-check">✓</span>' : ''}
    `;
    card.addEventListener('click', () => _startLevel(lvl));
    card.addEventListener('touchend', (e) => { e.preventDefault(); _startLevel(lvl); }, { passive: false });
    grid.appendChild(card);
  }

  const custom = window.Save.getCustomLevels();
  if (custom.length) {
    const sep = document.createElement('div');
    sep.className   = 'ls-section-title';
    sep.textContent = '— MY LEVELS —';
    grid.appendChild(sep);

    for (const lvl of custom) {
      const card = document.createElement('div');
      card.className = 'level-card';
      card.setAttribute('role', 'listitem');
      card.innerHTML = `
        <div class="level-num">✏</div>
        <div class="level-name">${lvl.name}</div>
        <div class="level-diff">CUSTOM</div>
        <div class="lc-stars" style="color:var(--purple)">EDIT ▸</div>
      `;
      card.addEventListener('click', () => _startLevel(lvl));
      grid.appendChild(card);
    }
  }
}

// ─── Game loop callbacks ──────────────────────────────────────────
function _update(dt) {
  if (G.state !== GameState.PLAYING) return;

  const scaledDt = G.glitch.scaleDt(dt);

  // ── NEW v2.3: sync drawing_disabled glitch ────────────────
  if (!G.rewind.isRewinding) {
    const shouldDraw = !G.glitch.drawingDisabled;
    // Only call setEnabled when state actually needs to change
    // and not in the same tick that REWIND_END set it
    if (G.draw.enabled !== shouldDraw && !G._rewindEndThisTick) {
      G.draw.setEnabled(shouldDraw);
    }
    G._rewindEndThisTick = false;
  }

  if (!G.rewind.isRewinding) G.physics.step(scaledDt);

  const now = performance.now();
  G.glitch.update(now);
  G.goalSystem.update(G.physics, scaledDt);
  G.skins?.tick?.(GameLoop.STEP_MS);
  if (!G.rewind.isRewinding) G.rewind.record(now);

  G.ui.tickTimer(now);

  // Record replay frame for win playback
  if (!G.rewind.isRewinding) G.replay.record(G.physics, now);
  G.renderer.setGlitchIntensity(
    G.glitch.overlayIntensity + (G.rewind.isRewinding ? 0.5 : 0)
  );
}

function _render(alpha)      { _renderFrame(alpha); }
function _renderFrame(alpha) {
  if (!G.levelConfig) return;
  // Pass skin system to renderer for custom ball drawing
  G.renderer._activeSkins  = G.skins;
  // Pass minimap and drawing state to renderer
  G.renderer._minimap      = window.minimap;
  G.renderer._isDrawing    = G.draw?._drawing ?? false;
  G.renderer.renderDynamic(G.physics, G.draw, alpha, performance.now());
}

// ─── Bus event subscriptions ──────────────────────────────────────
function _wireBusEvents() {
  const E  = EVENTS;
  const EE = window.EVENTS_EDITOR;

  G.bus.on(E.BALL_IN_GOAL,       () => { if (G.state === GameState.PLAYING) _goState(GameState.WIN); });
  G.bus.on(E.BALL_OUT_OF_BOUNDS, () => { if (G.state === GameState.PLAYING) _goState(GameState.FAIL); });
  G.bus.on(E.TIMER_EXPIRED,      () => { if (G.state === GameState.PLAYING) _goState(GameState.FAIL); });

  G.bus.on(E.REWIND_START, () => {
    G.draw.setEnabled(false);
    G.rewindCount++;
    G.renderer.triggerRewindFlash();
  });
  G.bus.on(E.REWIND_END, () => {
    G._rewindEndThisTick = true;  // suppress sync for one tick
    if (G.state === GameState.PLAYING && !G.glitch.drawingDisabled) {
      G.draw.setEnabled(true);
    }
  });

  G.bus.on(E.GLITCH_START, ({ type }) => {
    if (G.music.ctx) G.music.playGlitchStinger(0.5);
    // Screen shake on impactful glitches
    const shakeMag = { gravity_flip:10, time_fast:6, wind_oscillate:7,
                       ai_delete_oldest:8, collision_off:5 }[type] ?? 4;
    G.renderer.triggerShake(shakeMag, 350);
  });

  G.bus.on(E.UI_RESUME, ({ nowMs }) => {
    if (G.state !== GameState.PAUSED) return;
    const now = nowMs ?? performance.now();
    G.ui.resumeTimer(now);
    G.draw.setEnabled(!G.glitch.drawingDisabled);
    G.loop.resume();
    if (G.music.ctx) G.music.setMuted(false);
    _goState(GameState.PLAYING);
  });

  // ── NEW v2.3: ink_restore glitch ─────────────────────────────
  G.bus.on('glitch:ink_restore', ({ amount }) => {
    G.draw?.restoreInk(amount ?? 30);
    // Brief visual flash on ink bar
    const fill = document.getElementById('ink-fill');
    if (fill) {
      fill.style.transition = 'background 0.1s, width 0.18s';
      fill.style.background = 'linear-gradient(90deg,#39ff14,#b5ff4d)';
      setTimeout(() => { fill.style.background = ''; }, 600);
    }
  });

  // Level editor events
  G.bus.on(EE.EDITOR_TEST_LEVEL, ({ level }) => {
    G.editor.active = false;
    G.editor._showUI(false);
    _startLevel(level);
  });
  G.bus.on(EE.EDITOR_CLOSE, () => _goState(GameState.MENU));
  G.bus.on(EE.EDITOR_SAVE_LEVEL, ({ level }) => {
    console.log('[main] Custom level saved:', level.name);
  });
}

// ─── DOM button wiring ────────────────────────────────────────────
function _wireButtons() {
  const E = EVENTS;

  _btn('btn-play',      () => { const l = window.getLevelById(1); l && _startLevel(l); });
  _btn('btn-levels',    () => _goState(GameState.LEVEL_SELECT));
  _btn('btn-editor',    () => { _unlockAudio(); _goState(GameState.EDITOR); });
  // Minimap toggle (M key + optional button)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'm' || e.key === 'M') {
      if (G.state === 'PLAYING') window.minimap?.toggle?.();
    }
  });

  _btn('btn-achievements',    () => _goState('ACHIEVEMENTS'));
  _btn('btn-skins',           () => _goState('SKINS'));
  _btn('btn-settings',        () => _goState('SETTINGS'));
  _btn('btn-back-settings',   () => _goState(GameState.MENU));
  _btn('btn-back-skins',      () => _goState(GameState.MENU));
  _btn('btn-back-ach',        () => _goState(GameState.MENU));
  _btn('btn-pause-settings',  () => {
    // Close pause overlay and open settings
    document.getElementById('overlay-pause')?.classList.add('hidden');
    _goState('SETTINGS');
  });

  _btn('btn-back-ach',    () => _goState(GameState.MENU));

  _btn('btn-tutorial',    () => {
    // Replay tutorial from pause menu
    if (G.state === GameState.PAUSED) {
      G.ui.hidePause?.() || document.getElementById('overlay-pause')?.classList.add('hidden');
      G.tutorial.show(() => {
        document.getElementById('overlay-pause')?.classList.remove('hidden');
      }, true /* force */);
    }
  });

  _btn('btn-my-levels', () => {
    _goState(GameState.LEVEL_SELECT);
    const t = document.getElementById('ls-title');
    if (t) t.textContent = 'MY LEVELS';
  });

  _btn('btn-back-ls', () => _goState(GameState.MENU));

  _btn('tool-draw', () => {
    G.draw.setTool('draw');
    G.bus.emit(E.UI_TOOL_CHANGE, { tool: 'draw' });
    _unlockAudio();
  });
  _btn('tool-erase', () => {
    G.draw.setTool('erase');
    G.bus.emit(E.UI_TOOL_CHANGE, { tool: 'erase' });
  });

  const matSel = document.getElementById('mat-select');
  matSel?.addEventListener('change', (e) => {
    G.draw.setMaterial(e.target.value);
    G.bus.emit(E.UI_MATERIAL_CHANGE, { material: e.target.value });
  });

  _btn('btn-rewind', () => {
    if (G.state !== GameState.PLAYING) return;
    _unlockAudio();
    if (G.rewind.canRewind()) G.rewind.rewind();
  });

  _btn('btn-pause',  () => { if (G.state === GameState.PLAYING) _goState(GameState.PAUSED); });
  _btn('btn-resume', () => {
    if (G.state !== GameState.PAUSED) return;
    G.bus.emit(E.UI_RESUME, { nowMs: performance.now() });
  });
  _btn('btn-restart', () => { if (G.levelConfig) _startLevel(G.levelConfig); });
  _btn('btn-quit',    () => {
    G.bus.emit(E.UI_RESUME, {});
    _goState(GameState.MENU);
  });

  _btn('btn-next', () => {
    const nextLvl = window.getLevelById(G.levelId + 1);
    nextLvl ? _startLevel(nextLvl) : _goState(GameState.MENU);
  });
  _btn('btn-menu-win',  () => _goState(GameState.MENU));
  _btn('btn-retry',     () => { if (G.levelConfig) _startLevel(G.levelConfig); });
  _btn('btn-menu-fail', () => _goState(GameState.MENU));

  _btn('btn-sound-toggle', () => {
    _unlockAudio();
    const icon  = document.getElementById('sound-icon');
    const muted = icon?.textContent === '🔇';
    G.audio.setMuted(!muted);
    G.music.setMuted(!muted);
    if (icon) icon.textContent = muted ? '🔊' : '🔇';
    G.bus.emit(E.UI_SOUND_TOGGLE, { muted: !muted });
  });

  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'SELECT') return;
    if (G.state === GameState.EDITOR) return;

    switch (e.key) {
      case 'Escape':
        if (G.state === GameState.PLAYING)      _goState(GameState.PAUSED);
        else if (G.state === GameState.PAUSED)  G.bus.emit(EVENTS.UI_RESUME, { nowMs: performance.now() });
        break;
      case 'r': case 'R':
        if (G.state === GameState.PLAYING && G.rewind.canRewind()) {
          _unlockAudio(); G.rewind.rewind();
        }
        break;
      case 'd': case 'D':
        if (G.state === GameState.PLAYING) {
          G.draw.setTool('draw');
          G.bus.emit(EVENTS.UI_TOOL_CHANGE, { tool: 'draw' });
        }
        break;
      case 'e': case 'E':
        if (G.state === GameState.PLAYING) {
          G.draw.setTool('erase');
          G.bus.emit(EVENTS.UI_TOOL_CHANGE, { tool: 'erase' });
        }
        break;
      case 'f': case 'F':
        document.getElementById('fps-debug')?.classList.toggle('hidden');
        break;
      case 'ArrowRight':
        if (G.state === GameState.WIN) {
          const next = window.getLevelById(G.levelId + 1);
          if (next) _startLevel(next);
        }
        break;
    }
  });
}

// ─── Canvas resize ────────────────────────────────────────────────
function _resizeCanvas() {
  const topH = document.getElementById('hud-top')?.offsetHeight   || 52;
  const botH = document.getElementById('hud-bottom')?.offsetHeight || 70;
  const W    = window.innerWidth;
  const H    = window.innerHeight - topH - botH;

  G.renderer.resize(W, H);

  const stack = document.getElementById('canvas-stack');
  if (stack) {
    stack.style.width  = W + 'px';
    stack.style.height = H + 'px';
  }

  if (G.levelConfig && (G.state === GameState.PLAYING || G.state === GameState.PAUSED)) {
    G.physics.reinit(G.levelConfig, W, H);
    G.renderer.renderStatic(G.levelConfig);
    G.glitch.start(G.levelConfig, performance.now());
    G.rewind.reset();
  }
}

// ─── Utils ────────────────────────────────────────────────────────
function _btn(id, fn) {
  const el = document.getElementById(id);
  if (!el) { console.warn('[main] Missing button:', id); return; }
  el.addEventListener('pointerup', (e) => { e.preventDefault(); fn(); });
}

function _debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

// ─── Skins screen builder ────────────────────────────────────────
function _buildSkinsScreen() {
  const grid   = document.getElementById('skins-grid');
  const footer = document.getElementById('skins-footer');
  if (!grid || !G.skins) return;
  grid.innerHTML = '';

  const all = G.skins.getAllWithStatus();

  for (const skin of all) {
    const card = document.createElement('div');
    card.className = `skin-card${skin.unlocked ? ' unlocked' : ' locked'}${skin.active ? ' active' : ''}`;
    card.setAttribute('role', 'listitem');
    card.setAttribute('aria-label', skin.name);

    // Mini canvas preview
    const previewCanvas = document.createElement('canvas');
    previewCanvas.width  = 70;
    previewCanvas.height = 70;
    previewCanvas.className = 'skin-preview';
    const pctx = previewCanvas.getContext('2d');
    if (skin.unlocked) {
      BallSkinSystem._DRAW_FNS[skin.id]?.(pctx, 35, 35, 22, 0, 0, true);
    } else {
      pctx.fillStyle = '#2d3748';
      pctx.beginPath(); pctx.arc(35, 35, 22, 0, Math.PI*2); pctx.fill();
      pctx.fillStyle = '#4a5568';
      pctx.font = '22px serif';
      pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
      pctx.fillText('🔒', 35, 35);
    }
    card.appendChild(previewCanvas);

    const name = document.createElement('div');
    name.className   = 'skin-name';
    name.textContent = skin.active ? skin.name + ' ✓' : skin.name;
    card.appendChild(name);

    const hint = document.createElement('div');
    hint.className   = 'skin-hint';
    hint.textContent = skin.unlocked
      ? (skin.active ? 'EQUIPPED' : 'tap to equip')
      : skin.desc;
    card.appendChild(hint);

    if (skin.unlocked) {
      card.addEventListener('pointerup', (e) => {
        e.preventDefault();
        if (G.skins.setActive(skin.id)) {
          _buildSkinsScreen(); // rebuild to reflect change
          if (footer) footer.textContent = `${skin.name} equipped!`;
        }
      });
    }
    grid.appendChild(card);
  }
}

// ─── Format seconds as MM:SS ──────────────────────────────────
function _fmtTime(s) {
  return String(Math.floor(s/60)).padStart(2,'0') + ':' + String(Math.round(s)%60).padStart(2,'0');
}

// ─── Achievements screen builder ──────────────────────────────
function _buildAchievementsScreen() {
  const grid = document.getElementById('ach-grid');
  const prog = document.getElementById('ach-progress');
  if (!grid || !G.achievements) return;

  grid.innerHTML = '';
  const all      = G.achievements.getAll();
  const unlocked = new Set(G.achievements.getUnlocked().map(a => a.id));

  for (const ach of all) {
    const card = document.createElement('div');
    const isOn = unlocked.has(ach.id);
    card.className = `ach-card ${isOn ? 'unlocked' : 'locked'} ${ach.secret && !isOn ? 'secret' : ''}`;
    card.setAttribute('role', 'listitem');
    card.innerHTML = `
      <span class="ach-icon">${isOn ? ach.icon : (ach.secret ? '🔒' : ach.icon)}</span>
      <div class="ach-title">${isOn || !ach.secret ? ach.title : '???'}</div>
      <div class="ach-desc">${isOn || !ach.secret ? ach.desc : 'Hidden achievement'}</div>
    `;
    grid.appendChild(card);
  }

  if (prog) {
    const p = G.achievements.getProgress();
    prog.textContent = `${p.unlocked} / ${p.total} unlocked  (${p.pct}%)`;
  }
}