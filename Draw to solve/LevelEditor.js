/**
 * LevelEditor.js
 * ─────────────────────────────────────────────────────────────────
 * In-game level editor.
 *
 * TOOLS
 *   platform — click-drag to place a rect obstacle
 *   ball     — click to place ball start position
 *   goal     — click to place goal position
 *   erase    — click to remove a placed object
 *
 * WORKFLOW
 *   LevelEditor.open(canvas)  — enters edit mode
 *   LevelEditor.close()       — exits edit mode
 *   LevelEditor.export()      — returns a level config object
 *   LevelEditor.import(cfg)   — loads an existing level for editing
 *   LevelEditor.test()        — passes built config to game to play-test
 *
 * The editor draws its own overlay on top of the game canvas.
 * It does NOT use PhysicsManager — it stores raw fractional
 * object definitions identical to the LEVELS array format.
 *
 * Communicates with main.js via the EVENTS bus:
 *   EDITOR_TEST_LEVEL  — carries { level } for play-test
 *   EDITOR_SAVE_LEVEL  — carries { level } for persistence
 *   EDITOR_CLOSE       — signal to return to previous screen
 * ─────────────────────────────────────────────────────────────────
 */

// Register editor-specific events
if (window.EVENTS) {
  const E = window.EVENTS;
  // Extend the frozen object using a mutable alias trick:
  // We define these on EVENTS_EDITOR, merged in main.js
}
window.EVENTS_EDITOR = Object.freeze({
  EDITOR_TEST_LEVEL: 'editor:test',
  EDITOR_SAVE_LEVEL: 'editor:save',
  EDITOR_CLOSE:      'editor:close',
});

window.LevelEditor = class LevelEditor {

  constructor(bus, dynamicCanvas) {
    this.bus    = bus;
    this.canvas = dynamicCanvas;
    this.ctx    = dynamicCanvas.getContext('2d');

    // Editor state
    this.active = false;
    this.tool   = 'platform';  // 'platform' | 'ball' | 'goal' | 'erase'
    this.color  = '#1e3a5f';

    // Working level data (fractional)
    this._objects  = [];
    this._ball     = { xF:0.10, yF:0.50, radius:16 };
    this._goal     = { xF:0.85, yF:0.50, radius:28 };
    this._meta     = {
      id:         Date.now(),
      name:       'CUSTOM LEVEL',
      difficulty: 'CUSTOM',
      inkBudget:  200,
      timeLimit:  60,
      displayObjective: 'Reach the goal',
      glitchEvents: [],
      aiMessages:   [],
      bgTint:       null,
      par: { time:60, ink:60, rewinds:2 },
    };

    // Drag tracking (for platform placement)
    this._dragStart = null;
    this._dragCur   = null;
    this._objIdCtr  = 1;

    // Undo stack (up to 20 actions)
    this._undoStack = [];

    this._bindInput();
    this._buildUI();
  }

  // ═══════════════════════════════════════════════════════════════
  //  LIFECYCLE
  // ═══════════════════════════════════════════════════════════════

  open(levelConfig = null) {
    this.active = true;
    if (levelConfig) this.importLevel(levelConfig);
    this._showUI(true);
    requestAnimationFrame(() => this._renderLoop());
  }

  close() {
    this.active = false;
    this._showUI(false);
    this.bus.emit(EVENTS_EDITOR.EDITOR_CLOSE, {});
  }

  // ═══════════════════════════════════════════════════════════════
  //  IMPORT / EXPORT
  // ═══════════════════════════════════════════════════════════════

  importLevel(cfg) {
    this._objects = (cfg.objects || []).map((o, i) => ({ ...o, _id: i + 1 }));
    this._ball    = { ...cfg.ball };
    this._goal    = { ...cfg.goal };
    this._meta    = {
      id: cfg.id, name: cfg.name, difficulty: cfg.difficulty,
      inkBudget: cfg.inkBudget, timeLimit: cfg.timeLimit,
      displayObjective: cfg.displayObjective,
      glitchEvents: [...(cfg.glitchEvents || [])],
      aiMessages:   [...(cfg.aiMessages   || [])],
      bgTint:       cfg.bgTint,
      par:          { ...(cfg.par || { time:60, ink:60, rewinds:2 }) },
    };
    this._objIdCtr = this._objects.length + 1;
  }

  exportLevel() {
    return {
      ...this._meta,
      objects:  this._objects.map(o => { const c = { ...o }; delete c._id; return c; }),
      ball:     { ...this._ball },
      goal:     { ...this._goal },
    };
  }

  // ═══════════════════════════════════════════════════════════════
  //  INPUT (pointer events on the canvas)
  // ═══════════════════════════════════════════════════════════════

  _bindInput() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => { if (this.active) this._onDown(e); }, { passive:false });
    c.addEventListener('pointermove', (e) => { if (this.active && this._dragStart) this._onMove(e); }, { passive:true });
    c.addEventListener('pointerup',   (e) => { if (this.active) this._onUp(e); },   { passive:false });
  }

  _pt(e) {
    const r  = this.canvas.getBoundingClientRect();
    const sx = this.canvas.width  / r.width;
    const sy = this.canvas.height / r.height;
    return { x:(e.clientX - r.left)*sx, y:(e.clientY - r.top)*sy };
  }

  _toFrac(px, py) {
    return {
      xF: px / this.canvas.width,
      yF: py / this.canvas.height,
    };
  }

  _onDown(e) {
    e.preventDefault();
    const pt = this._pt(e);
    if (this.tool === 'erase') {
      this._eraseAt(pt.x, pt.y);
    } else if (this.tool === 'ball') {
      this._pushUndo();
      const f = this._toFrac(pt.x, pt.y);
      this._ball = { ...this._ball, xF:f.xF, yF:f.yF };
    } else if (this.tool === 'goal') {
      this._pushUndo();
      const f = this._toFrac(pt.x, pt.y);
      this._goal = { ...this._goal, xF:f.xF, yF:f.yF };
    } else {
      // platform drag start
      this._dragStart = pt;
      this._dragCur   = pt;
    }
  }

  _onMove(e) {
    const pt = this._pt(e);
    this._dragCur = pt;
  }

  _onUp(e) {
    if (this.tool === 'platform' && this._dragStart) {
      const pt = this._pt(e);
      this._placePlatform(this._dragStart, pt);
      this._dragStart = null;
      this._dragCur   = null;
    }
  }

  _placePlatform(a, b) {
    const W = this.canvas.width, H = this.canvas.height;
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const w  = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    if (w < 10 && h < 10) return; // too small
    const pxW = Math.max(w, 12), pxH = Math.max(h, 10);
    this._pushUndo();
    this._objects.push({
      type:'rect',
      xF: cx / W,  yF: cy / H,
      wF: pxW / W, hF: Math.max(pxH, 12) / H,
      isStatic: true,
      label: `obj_${this._objIdCtr++}`,
      color: this.color,
      _id: this._objIdCtr,
    });
  }

  _eraseAt(x, y) {
    const W = this.canvas.width, H = this.canvas.height;
    for (let i = this._objects.length - 1; i >= 0; i--) {
      const o = this._objects[i];
      if (o.type !== 'rect') continue;
      const ox = o.xF * W, oy = o.yF * H;
      const ow = o.wF * W, oh = o.hF * H;
      if (x >= ox - ow/2 && x <= ox + ow/2 &&
          y >= oy - oh/2 && y <= oy + oh/2) {
        this._pushUndo();
        this._objects.splice(i, 1);
        return;
      }
    }
    // Check ball / goal markers
    const bf = this._ball, gf = this._goal;
    const bx = bf.xF*W, by = bf.yF*H;
    const gx = gf.xF*W, gy = gf.yF*H;
    if (Math.hypot(x-bx, y-by) < bf.radius + 12) { /* leave ball */ }
    if (Math.hypot(x-gx, y-gy) < gf.radius + 12) { /* leave goal */ }
  }

  // ── Undo ────────────────────────────────────────────────────────
  _pushUndo() {
    this._undoStack.push({
      objects: JSON.parse(JSON.stringify(this._objects)),
      ball:    { ...this._ball },
      goal:    { ...this._goal },
    });
    if (this._undoStack.length > 20) this._undoStack.shift();
  }

  undo() {
    if (!this._undoStack.length) return;
    const s = this._undoStack.pop();
    this._objects = s.objects;
    this._ball    = s.ball;
    this._goal    = s.goal;
  }

  // ═══════════════════════════════════════════════════════════════
  //  RENDER LOOP
  // ═══════════════════════════════════════════════════════════════

  _renderLoop() {
    if (!this.active) return;
    this._draw();
    requestAnimationFrame(() => this._renderLoop());
  }

  _draw() {
    const ctx = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;

    ctx.clearRect(0, 0, W, H);

    // Background
    ctx.fillStyle = '#080c14';
    ctx.fillRect(0, 0, W, H);

    // Grid
    ctx.strokeStyle = 'rgba(0,212,255,0.07)';
    ctx.lineWidth   = 1;
    ctx.beginPath();
    for (let x=0; x<=W; x+=40) { ctx.moveTo(x,0); ctx.lineTo(x,H); }
    for (let y=0; y<=H; y+=40) { ctx.moveTo(0,y); ctx.lineTo(W,y); }
    ctx.stroke();

    // Placed objects
    for (const o of this._objects) {
      const ox = o.xF*W, oy = o.yF*H, ow = o.wF*W, oh = o.hF*H;
      ctx.save();
      ctx.fillStyle   = o.color || '#1e3a5f';
      ctx.strokeStyle = 'rgba(0,150,255,0.6)';
      ctx.lineWidth   = 1.5;
      ctx.shadowBlur  = 6;
      ctx.shadowColor = 'rgba(0,150,255,0.4)';
      ctx.fillRect(ox-ow/2, oy-oh/2, ow, oh);
      ctx.strokeRect(ox-ow/2, oy-oh/2, ow, oh);
      ctx.restore();
    }

    // Drag preview
    if (this._dragStart && this._dragCur && this.tool === 'platform') {
      const ax = this._dragStart.x, ay = this._dragStart.y;
      const bx = this._dragCur.x,  by = this._dragCur.y;
      ctx.save();
      ctx.fillStyle   = this.color + '55';
      ctx.strokeStyle = this.color;
      ctx.lineWidth   = 2;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(Math.min(ax,bx), Math.min(ay,by),
                   Math.abs(bx-ax), Math.abs(by-ay));
      ctx.strokeRect(Math.min(ax,bx), Math.min(ay,by),
                     Math.abs(bx-ax), Math.abs(by-ay));
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Ball marker
    const bx = this._ball.xF*W, by2 = this._ball.yF*H, br = this._ball.radius;
    ctx.save();
    ctx.shadowBlur  = 14; ctx.shadowColor = 'rgba(0,212,255,0.6)';
    ctx.fillStyle   = '#006699';
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth   = 2;
    ctx.beginPath(); ctx.arc(bx, by2, br, 0, Math.PI*2);
    ctx.fill(); ctx.stroke();
    ctx.shadowBlur  = 0;
    ctx.fillStyle   = '#00d4ff';
    ctx.font        = 'bold 9px Orbitron, monospace';
    ctx.textAlign   = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('START', bx, by2);
    ctx.restore();

    // Goal marker
    const gx = this._goal.xF*W, gy2 = this._goal.yF*H, gr = this._goal.radius;
    ctx.save();
    ctx.shadowBlur  = 16; ctx.shadowColor = '#39ff14';
    ctx.fillStyle   = 'rgba(57,255,20,0.25)';
    ctx.strokeStyle = '#39ff14';
    ctx.lineWidth   = 2;
    ctx.beginPath(); ctx.arc(gx, gy2, gr, 0, Math.PI*2);
    ctx.fill(); ctx.stroke();
    ctx.shadowBlur  = 0;
    ctx.fillStyle   = '#39ff14';
    ctx.font        = 'bold 9px Orbitron, monospace';
    ctx.textAlign   = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('GOAL', gx, gy2);
    ctx.restore();
  }

  // ═══════════════════════════════════════════════════════════════
  //  EDITOR UI (DOM panel injected into #game-container)
  // ═══════════════════════════════════════════════════════════════

  _buildUI() {
    if (document.getElementById('editor-panel')) return; // already built

    const panel = document.createElement('div');
    panel.id    = 'editor-panel';
    panel.innerHTML = `
      <div class="ed-header">
        <span class="ed-title">LEVEL EDITOR</span>
        <button class="ed-btn" id="ed-close" title="Close Editor">✕</button>
      </div>

      <div class="ed-tools">
        <button class="ed-tool active" data-tool="platform" title="Draw Platform">⬛ PLATFORM</button>
        <button class="ed-tool"        data-tool="ball"     title="Place Ball Start">● BALL</button>
        <button class="ed-tool"        data-tool="goal"     title="Place Goal">◎ GOAL</button>
        <button class="ed-tool"        data-tool="erase"    title="Erase">✕ ERASE</button>
      </div>

      <div class="ed-colors">
        <span class="ed-sect">COLOR</span>
        <div class="ed-swatch active" data-color="#1e3a5f" style="background:#1e3a5f" title="Default"></div>
        <div class="ed-swatch"        data-color="#ff6b35" style="background:#ff6b35" title="Orange"></div>
        <div class="ed-swatch"        data-color="#2d1b69" style="background:#2d1b69" title="Purple"></div>
        <div class="ed-swatch"        data-color="#1a4a1a" style="background:#1a4a1a" title="Green"></div>
        <div class="ed-swatch"        data-color="#4a1a1a" style="background:#4a1a1a" title="Red"></div>
      </div>

      <div class="ed-meta">
        <span class="ed-sect">PROPERTIES</span>
        <input class="ed-input" id="ed-name"       placeholder="Level Name" value="CUSTOM LEVEL"/>
        <input class="ed-input" id="ed-ink"        placeholder="Ink Budget"  type="number" value="200" min="50" max="1000"/>
        <input class="ed-input" id="ed-time"       placeholder="Time Limit (0=∞)" type="number" value="60" min="0"/>
        <input class="ed-input" id="ed-objective"  placeholder="Objective Text" value="Reach the goal"/>
      </div>

      <div class="ed-actions">
        <button class="ed-btn secondary" id="ed-undo"   title="Undo (Z)">↩ UNDO</button>
        <button class="ed-btn secondary" id="ed-clear"  title="Clear all">⊗ CLEAR</button>
        <button class="ed-btn accent"    id="ed-test"   title="Play-test this level">▶ TEST</button>
        <button class="ed-btn primary"   id="ed-save"   title="Save to My Levels">💾 SAVE</button>
        <button class="ed-btn secondary" id="ed-export" title="Copy JSON to clipboard">⎘ EXPORT</button>
        <button class="ed-btn secondary" id="ed-import" title="Paste JSON to import">⊕ IMPORT</button>
      </div>
      <div class="ed-status" id="ed-status"></div>`;

    document.getElementById('game-container').appendChild(panel);
    this._panel = panel;
    this._status = document.getElementById('ed-status');
    this._showUI(false);
    this._bindUI();
  }

  _bindUI() {
    // Tool buttons
    this._panel.querySelectorAll('.ed-tool').forEach(btn => {
      btn.addEventListener('click', () => {
        this._panel.querySelectorAll('.ed-tool').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.tool = btn.dataset.tool;
        this.canvas.style.cursor = this.tool === 'erase' ? 'cell' : 'crosshair';
      });
    });

    // Color swatches
    this._panel.querySelectorAll('.ed-swatch').forEach(sw => {
      sw.addEventListener('click', () => {
        this._panel.querySelectorAll('.ed-swatch').forEach(s => s.classList.remove('active'));
        sw.classList.add('active');
        this.color = sw.dataset.color;
      });
    });

    // Action buttons
    const ctl = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);

    ctl('ed-close',  () => this.close());
    ctl('ed-undo',   () => this.undo());
    ctl('ed-clear',  () => { this._pushUndo(); this._objects = []; });
    ctl('ed-test',   () => this._test());
    ctl('ed-save',   () => this._save());
    ctl('ed-export', () => this._exportToClipboard());
    ctl('ed-import', () => this._importFromClipboard());

    // Keyboard shortcut: Z = undo
    document.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault(); this.undo();
      }
    });
  }

  _syncMeta() {
    this._meta.name             = document.getElementById('ed-name')?.value      || 'CUSTOM LEVEL';
    this._meta.inkBudget        = parseInt(document.getElementById('ed-ink')?.value)   || 200;
    this._meta.timeLimit        = parseInt(document.getElementById('ed-time')?.value)  || 0;
    this._meta.displayObjective = document.getElementById('ed-objective')?.value || 'Reach the goal';
  }

  _test() {
    this._syncMeta();
    const level = this.exportLevel();
    this.bus.emit(EVENTS_EDITOR.EDITOR_TEST_LEVEL, { level });
    this._setStatus('Play-testing... Press ESC to return.', 'ok');
  }

  _save() {
    this._syncMeta();
    const level = this.exportLevel();
    window.Save.saveCustomLevel(level);
    this.bus.emit(EVENTS_EDITOR.EDITOR_SAVE_LEVEL, { level });
    this._setStatus('Level saved to My Levels!', 'ok');
  }

  async _exportToClipboard() {
    this._syncMeta();
    const json = window.serializeLevel(this.exportLevel());
    try {
      await navigator.clipboard.writeText(json);
      this._setStatus('JSON copied to clipboard!', 'ok');
    } catch {
      this._setStatus('Copy failed — see console.', 'err');
      console.log(json);
    }
  }

  async _importFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      const level = window.deserializeLevel(text);
      this.importLevel(level);
      this._setStatus('Level imported successfully!', 'ok');
    } catch (e) {
      this._setStatus('Import failed: ' + e.message, 'err');
    }
  }

  _setStatus(msg, type) {
    if (!this._status) return;
    this._status.textContent = msg;
    this._status.className   = 'ed-status ' + (type || '');
    clearTimeout(this._statusTO);
    this._statusTO = setTimeout(() => {
      if (this._status) this._status.textContent = '';
    }, 3500);
  }

  _showUI(visible) {
    if (this._panel) this._panel.style.display = visible ? 'flex' : 'none';
  }
};

// ── Editor CSS (injected dynamically — no separate file needed) ───
const _edCss = document.createElement('style');
_edCss.textContent = `
#editor-panel {
  position:absolute; inset:0; z-index:200;
  background:rgba(8,12,20,0.97);
  display:flex; flex-direction:column; gap:0;
  font-family:'Share Tech Mono','Courier New',monospace;
  overflow:hidden;
}
.ed-header {
  display:flex; align-items:center; justify-content:space-between;
  padding:10px 16px; border-bottom:1px solid #1e2d4a;
  background:#0d1220;
}
.ed-title {
  font-family:'Orbitron',monospace; font-size:13px; letter-spacing:3px; color:#00d4ff;
}
.ed-tools {
  display:flex; gap:6px; padding:10px 14px; background:#0d1220;
  border-bottom:1px solid #1e2d4a; flex-wrap:wrap;
}
.ed-tool {
  background:none; border:1px solid #1e2d4a; color:#4a5568;
  padding:6px 11px; cursor:pointer; font-size:11px;
  font-family:'Share Tech Mono',monospace; letter-spacing:1px;
  border-radius:3px; transition:all .15s;
}
.ed-tool.active, .ed-tool:hover {
  border-color:#00d4ff; color:#00d4ff; background:rgba(0,212,255,.08);
}
.ed-colors {
  display:flex; align-items:center; gap:8px; padding:8px 14px;
  border-bottom:1px solid #1e2d4a;
}
.ed-sect { font-size:9px; letter-spacing:2px; color:#4a5568; margin-right:4px; }
.ed-swatch {
  width:22px; height:22px; border-radius:2px; cursor:pointer;
  border:2px solid transparent; transition:border-color .15s;
}
.ed-swatch.active, .ed-swatch:hover { border-color:#00d4ff; }
.ed-meta {
  display:flex; flex-direction:column; gap:6px; padding:10px 14px;
  border-bottom:1px solid #1e2d4a;
}
.ed-input {
  background:#111827; border:1px solid #1e2d4a; color:#e2e8f0;
  padding:7px 10px; font-family:'Share Tech Mono',monospace; font-size:12px;
  border-radius:3px; outline:none; width:100%;
}
.ed-input:focus { border-color:#00d4ff; }
.ed-actions {
  display:grid; grid-template-columns:1fr 1fr; gap:7px; padding:10px 14px;
}
.ed-btn {
  background:none; border:1px solid #1e2d4a; color:#4a5568;
  padding:8px; cursor:pointer; font-size:11px;
  font-family:'Share Tech Mono',monospace; letter-spacing:1px;
  border-radius:3px; transition:all .15s; text-align:center;
}
.ed-btn:hover         { border-color:#00d4ff; color:#00d4ff; }
.ed-btn.primary       { border-color:#00d4ff; color:#00d4ff; background:rgba(0,212,255,.1); }
.ed-btn.primary:hover { background:rgba(0,212,255,.18); }
.ed-btn.accent        { border-color:#39ff14; color:#39ff14; }
.ed-btn.accent:hover  { background:rgba(57,255,20,.1); }
.ed-btn.secondary     { border-color:#2d1b69; color:#a855f7; }
.ed-btn.secondary:hover { border-color:#a855f7; }
.ed-status {
  padding:6px 14px; font-size:11px; color:#4a5568; min-height:24px;
  border-top:1px solid #1e2d4a; text-align:center;
}
.ed-status.ok  { color:#39ff14; }
.ed-status.err { color:#ff2d55; }
/* Canvas area below the editor panel */
#canvas-stack { flex:1; position:relative; }
`;
document.head.appendChild(_edCss);
