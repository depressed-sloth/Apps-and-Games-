/**
 * DebugConsole.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * In-game developer console overlay.
 *
 * FEATURES
 *   • Live stats panel: FPS, physics bodies, drawn count, ink,
 *     ball velocity, gravity, memory (if available)
 *   • Command input: type commands and get results
 *   • Bus event log: last 20 events shown in real-time
 *   • Toggled by pressing ` (backtick) or via G.debug.toggle()
 *
 * COMMANDS
 *   help              — list all commands
 *   level <id>        — jump to level
 *   win               — force win current level
 *   fail              — force fail current level
 *   ink <n>           — set ink amount (0-100)
 *   gravity <y>       — set gravity Y
 *   wind <x>          — set wind (gravity X)
 *   quality <h|m|l>   — set render quality
 *   skin <id>         — equip a ball skin
 *   shake <n>         — trigger screen shake magnitude n
 *   glitch <type>     — trigger a glitch by name
 *   save.reset        — reset all save data
 *   bus.debug         — toggle bus event logging
 *   fps.target <n>    — set physics step Hz (60 or 120)
 *
 * INTEGRATION
 *   Created in main.js: G.debug = new DebugConsole(G.bus);
 *   Console reads window.G directly for live stats.
 * ─────────────────────────────────────────────────────────────────
 */
window.DebugConsole = class DebugConsole {

  constructor(bus) {
    this.bus     = bus;
    this.visible = false;
    this._log    = [];       // event log entries
    this._maxLog = 22;
    this._rafId  = null;

    this._el     = null;     // root DOM element
    this._statsEl = null;
    this._logEl   = null;
    this._inputEl = null;

    this._buildDOM();
    this._bindKeys();
    this._tapBus();
  }

  // ─── DOM ─────────────────────────────────────────────────────
  _buildDOM() {
    if (document.getElementById('debug-console')) return;

    const el = document.createElement('div');
    el.id    = 'debug-console';
    el.innerHTML = `
      <div class="dbg-header">
        <span class="dbg-title">DRAWN REALITY DEBUG</span>
        <span class="dbg-close" id="dbg-close">✕</span>
      </div>
      <div class="dbg-body">
        <div class="dbg-stats" id="dbg-stats">Loading...</div>
        <div class="dbg-divider">─── EVENT LOG ───────────────────</div>
        <div class="dbg-log"   id="dbg-log"></div>
        <div class="dbg-divider">─── COMMAND ──────────────────────</div>
        <div class="dbg-input-row">
          <span class="dbg-prompt">&gt;</span>
          <input class="dbg-input" id="dbg-input" type="text"
                 placeholder="type 'help'" autocomplete="off" autocorrect="off"
                 autocapitalize="off" spellcheck="false"/>
        </div>
        <div class="dbg-result" id="dbg-result"></div>
      </div>`;

    document.getElementById('game-container').appendChild(el);
    this._el      = el;
    this._statsEl = document.getElementById('dbg-stats');
    this._logEl   = document.getElementById('dbg-log');
    this._inputEl = document.getElementById('dbg-input');

    document.getElementById('dbg-close')
      ?.addEventListener('click', () => this.hide());

    this._inputEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { this._runCmd(this._inputEl.value); this._inputEl.value = ''; }
      e.stopPropagation();  // don't trigger game hotkeys
    });

    this._injectCSS();
    el.style.display = 'none';
  }

  _injectCSS() {
    if (document.getElementById('dbg-css')) return;
    const s = document.createElement('style');
    s.id = 'dbg-css';
    s.textContent = `
#debug-console {
  position:absolute; top:50px; right:10px;
  width:min(340px, 92vw);
  max-height:70vh;
  background:rgba(8,12,20,0.96);
  border:1px solid rgba(0,212,255,0.3);
  border-top:2px solid #00d4ff;
  z-index:500;
  display:flex; flex-direction:column;
  font-family:'Share Tech Mono','Courier New',monospace;
  font-size:11px;
  overflow:hidden;
}
.dbg-header {
  display:flex; justify-content:space-between; align-items:center;
  padding:6px 12px; background:rgba(0,212,255,0.08);
  border-bottom:1px solid rgba(0,212,255,0.2);
}
.dbg-title { color:#00d4ff; font-family:'Orbitron',monospace; font-size:10px; letter-spacing:2px; }
.dbg-close { color:#ff2d55; cursor:pointer; font-size:14px; }
.dbg-close:hover { color:#fff; }
.dbg-body { flex:1; overflow-y:auto; padding:8px 12px; display:flex; flex-direction:column; gap:4px; }
.dbg-stats { color:#b5ff4d; line-height:1.7; white-space:pre; }
.dbg-divider { color:rgba(0,212,255,0.3); font-size:10px; margin:4px 0 2px; }
.dbg-log { max-height:110px; overflow-y:auto; display:flex; flex-direction:column; gap:1px; }
.dbg-log-entry { color:#718096; font-size:10px; }
.dbg-log-entry.highlight { color:#a855f7; }
.dbg-input-row { display:flex; align-items:center; gap:6px; }
.dbg-prompt { color:#00d4ff; }
.dbg-input {
  flex:1; background:none; border:none; outline:none;
  color:#e2e8f0; font-family:inherit; font-size:11px;
  caret-color:#00d4ff;
}
.dbg-result { color:#39ff14; font-size:10px; min-height:14px; }
.dbg-result.err { color:#ff2d55; }
`;
    document.head.appendChild(s);
  }

  // ─── Visibility ───────────────────────────────────────────────
  show() {
    this.visible = true;
    this._el.style.display = 'flex';
    this._startUpdate();
    this._inputEl?.focus();
  }

  hide() {
    this.visible = false;
    this._el.style.display = 'none';
    this._stopUpdate();
  }

  toggle() { this.visible ? this.hide() : this.show(); }

  // ─── Live stats update ────────────────────────────────────────
  _startUpdate() {
    const tick = () => {
      if (!this.visible) return;
      this._updateStats();
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  _stopUpdate() {
    if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = null; }
  }

  _updateStats() {
    const G   = window.G;
    if (!G || !this._statsEl) return;

    const pm  = G.physics;
    const draw = G.draw;
    const ball = pm?.ballBody;
    const mem  = performance?.memory;

    const lines = [
      `STATE    ${G.state ?? '—'}`,
      `LEVEL    ${G.levelId ?? '—'}  |  REWINDS ${G.rewindCount ?? 0}`,
      `INK      ${draw ? Math.round(draw.ink) + ' / ' + draw.maxInk : '—'}`,
      `BODIES   ${pm ? Matter.Composite.allBodies(pm.world).length : '—'}  drawn:${pm?.drawnBodies?.length ?? 0}`,
      ball
        ? `BALL     x:${ball.position.x.toFixed(1)} y:${ball.position.y.toFixed(1)}`
        : `BALL     —`,
      ball
        ? `         vx:${ball.velocity.x.toFixed(2)} vy:${ball.velocity.y.toFixed(2)}`
        : '',
      `GRAVITY  y:${pm?.engine?.gravity?.y?.toFixed(2) ?? '—'}  x:${pm?.engine?.gravity?.x?.toFixed(2) ?? '0.00'}`,
      `TIME     ${G.ui?.getElapsedSeconds?.() ?? 0}s`,
      `QUALITY  ${G.renderer?._quality ?? '—'}  dpr:${G.renderer?._dpr ?? '—'}`,
      mem ? `HEAP     ${(mem.usedJSHeapSize/1048576).toFixed(1)} / ${(mem.jsHeapSizeLimit/1048576).toFixed(1)} MB` : '',
    ].filter(Boolean).join('\n');

    this._statsEl.textContent = lines;
  }

  // ─── Event bus log ────────────────────────────────────────────
  _tapBus() {
    // Intercept all events via debug proxy
    const origEmit = this.bus.emit.bind(this.bus);
    this.bus.emit = (event, data) => {
      if (this.visible) this._addLog(event, data);
      return origEmit(event, data);
    };
  }

  _addLog(event, data) {
    const highlight = event.startsWith('level:') || event.startsWith('glitch:');
    const entry = { event, data, highlight };
    this._log.push(entry);
    if (this._log.length > this._maxLog) this._log.shift();

    if (!this._logEl) return;
    const div = document.createElement('div');
    div.className = 'dbg-log-entry' + (highlight ? ' highlight' : '');
    const ds = data ? JSON.stringify(data).slice(0, 48) : '';
    div.textContent = `${event}  ${ds}`;
    this._logEl.appendChild(div);
    if (this._logEl.children.length > this._maxLog) {
      this._logEl.removeChild(this._logEl.firstChild);
    }
    this._logEl.scrollTop = this._logEl.scrollHeight;
  }

  // ─── Command runner ───────────────────────────────────────────
  _runCmd(raw) {
    const parts = raw.trim().split(/\s+/);
    const cmd   = parts[0]?.toLowerCase();
    const arg   = parts[1];
    const resEl = document.getElementById('dbg-result');
    const ok    = (msg) => { if (resEl) { resEl.textContent = msg; resEl.className = 'dbg-result'; } };
    const err   = (msg) => { if (resEl) { resEl.textContent = msg; resEl.className = 'dbg-result err'; } };

    const G = window.G;

    switch (cmd) {
      case 'help':
        ok('level <id> | win | fail | ink <n> | gravity <y> | wind <x> | quality <h|m|l> | skin <id> | shake <n> | glitch <type> | save.reset | bus.debug | fps.target <n>');
        break;

      case 'level': {
        const id  = parseInt(arg);
        const lvl = window.getLevelById(id);
        if (!lvl) { err(`Level ${id} not found`); break; }
        window._startLevel?.(lvl);
        ok(`→ Level ${id}: ${lvl.name}`);
        break;
      }

      case 'win':
        G?.bus?.emit?.(window.EVENTS.BALL_IN_GOAL, {});
        ok('Win triggered');
        break;

      case 'fail':
        G?.bus?.emit?.(window.EVENTS.BALL_OUT_OF_BOUNDS, {});
        ok('Fail triggered');
        break;

      case 'ink': {
        const v = parseFloat(arg);
        if (isNaN(v)) { err('Usage: ink <0-100>'); break; }
        if (G?.draw) {
          G.draw.setInk(v);
          ok(`Ink set to ${G.draw.ink.toFixed(1)}`);
        }
        break;
      }

      case 'gravity': {
        const v = parseFloat(arg);
        if (isNaN(v)) { err('Usage: gravity <y>'); break; }
        G?.physics?.setGravityY?.(v);
        ok(`Gravity Y = ${v}`);
        break;
      }

      case 'wind': {
        const v = parseFloat(arg);
        if (isNaN(v)) { err('Usage: wind <x>'); break; }
        G?.physics?.setGravityX?.(v);
        ok(`Wind (gravity X) = ${v}`);
        break;
      }

      case 'quality': {
        const map = { h:'high', m:'mid', l:'low', high:'high', mid:'mid', low:'low' };
        const q   = map[arg?.toLowerCase()];
        if (!q) { err('Usage: quality <h|m|l>'); break; }
        G?.renderer?.setQuality?.(q);
        ok(`Quality = ${q}`);
        break;
      }

      case 'skin': {
        const id = arg;
        if (!G?.skins) { err('Skins not available'); break; }
        const res = G.skins.setActive(id);
        ok(res ? `Skin equipped: ${id}` : `Skin locked or not found: ${id}`);
        break;
      }

      case 'shake': {
        const mag = parseFloat(arg) || 8;
        G?.renderer?.triggerShake?.(mag, 400);
        ok(`Shake ${mag}px`);
        break;
      }

      case 'glitch': {
        const type = arg;
        if (!type) { err('Usage: glitch <type>'); break; }
        G?.glitch?._execute?.({ type, duration: 3000, message: `⚡ DEBUG: ${type} ⚡` }, performance.now());
        ok(`Glitch: ${type}`);
        break;
      }

      case 'save.reset':
        window.Save?.reset?.();
        ok('Save data cleared');
        break;

      case 'bus.debug':
        G?.bus?.enableDebug?.();
        ok('Bus debug logging enabled (check console)');
        break;

      case 'fps.target': {
        const hz = parseInt(arg) || 120;
        window.GameLoop.STEP_MS = 1000 / hz;
        ok(`Physics Hz = ${hz} (step ${window.GameLoop.STEP_MS.toFixed(2)}ms)`);
        break;
      }

      case 'minimap':
        window.minimap?.toggle?.();
        ok(`Minimap ${window.minimap?.enabled ? 'on' : 'off'}`);
        break;

      default:
        err(cmd ? `Unknown: ${cmd}. Type 'help'.` : '');
    }
  }

  // ─── Keyboard trigger ─────────────────────────────────────────
  _bindKeys() {
    document.addEventListener('keydown', (e) => {
      if (e.key === '`' || e.key === '~') {
        e.preventDefault();
        this.toggle();
      }
    });
  }
};
